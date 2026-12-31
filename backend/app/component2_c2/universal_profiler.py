"""
Domain-agnostic statistical profiler for Component 2.
Generates privacy-safe column profiles (format shapes, type ratios,
empty-string vs NULL counts, hash detection) and empirical FK overlap candidates.
"""

from __future__ import annotations

import re
from collections import Counter
from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Any

from pydantic import BaseModel, Field

from app.component2_c2.dump_loader import TableData

SAFE_SENTINEL_TOKENS: frozenset[str] = frozenset({
    "N/A", "NA", "NULL", "NONE", "TBD", "UNKNOWN", "MISSING", "-", "--",
})


def is_safe_sentinel(value: str) -> bool:
    """Return True only for explicit missing-value sentinels (never corrupt data or '')."""
    return value.strip().upper() in SAFE_SENTINEL_TOKENS


_HASH_RE = re.compile(
    r"^(?:\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}|\$argon2(?:i|d|id)\$.+|[a-fA-F0-9]{64}|pbkdf2:.+)$"
)
_BOOL_TOKENS = {"true", "false", "t", "f", "yes", "no", "0", "1"}
_GENERIC_PLACEHOLDERS = {
    "N/A", "NA", "NULL", "NONE", "TBD", "UNKNOWN", "MISSING", "-", "--", "INVALID", "ERR", "ERROR"
}
_DATE_FORMATS = (
    "%Y-%m-%d",
    "%Y-%m-%d %H:%M:%S",
    "%Y-%m-%dT%H:%M:%S",
    "%Y-%m-%dT%H:%M:%SZ",
    "%d/%m/%Y",
    "%d-%m-%Y",
    "%m/%d/%Y",
    "%d/%m/%Y %H:%M:%S",
)


class ColumnProfileStats(BaseModel):
    column_name: str
    declared_type: str = "UNKNOWN"
    is_pk: bool = False
    is_explicit_fk: bool = False
    total_rows: int = 0
    null_count: int = 0
    empty_string_count: int = 0
    numeric_ok_count: int = 0
    date_ok_count: int = 0
    bool_ok_count: int = 0
    hashed_like_count: int = 0
    max_decimal_scale: int = 0
    distinct_sample_count: int = 0
    has_mixed_types: bool = False
    top_shapes: list[str] = Field(default_factory=list)
    repeated_anomaly_tokens: list[str] = Field(default_factory=list)


class FkOverlapCandidate(BaseModel):
    source_column: str
    target_entity: str
    target_column: str
    value_overlap_ratio: float
    same_column_name: bool


class TableProfile(BaseModel):
    table_name: str
    record_count: int
    primary_keys: list[str]
    explicit_fk_columns: list[str]
    columns: list[ColumnProfileStats]
    fk_candidates: list[FkOverlapCandidate] = Field(default_factory=list)


def to_format_shape(value: str) -> str:
    """Convert raw text to privacy-safe structural shape ('9'=digit, 'A'/'a'=letter)."""
    chars: list[str] = []
    for ch in value[:32]:
        if ch.isdigit():
            chars.append("9")
        elif ch.isalpha():
            chars.append("A" if ch.isupper() else "a")
        else:
            chars.append(ch)
    return "".join(chars)


def parse_decimal_strict(raw: Any) -> tuple[bool, Decimal | None, int]:
    if raw is None or isinstance(raw, bool):
        return False, None, 0
    text = str(raw).strip()
    if not text:
        return False, None, 0
    try:
        dec = Decimal(text)
        if not dec.is_finite():
            return False, None, 0
        exp = dec.as_tuple().exponent
        scale = abs(exp) if isinstance(exp, int) and exp < 0 else 0
        return True, dec, scale
    except InvalidOperation:
        return False, None, 0


def parse_date_strict(raw: Any) -> tuple[bool, str | None]:
    if raw is None or isinstance(raw, bool):
        return False, None
    text = str(raw).strip()
    if not text:
        return False, None
    cleaned = re.sub(r"\.\d+(?=(?:Z|[+-]\d{2}:?\d{2})?$)", "", text)
    cleaned_no_tz = re.sub(r"(?:Z|[+-]\d{2}:?\d{2})$", "", cleaned)
    for fmt in _DATE_FORMATS:
        try:
            dt = datetime.strptime(cleaned_no_tz, fmt)
            has_time = any(tok in fmt for tok in ("%H", "%M", "%S"))
            return True, dt.isoformat() + "Z" if has_time else dt.date().isoformat()
        except ValueError:
            continue
    return False, None


def is_already_hashed(value: str) -> bool:
    return bool(_HASH_RE.match(value.strip()))


def profile_dataset(tables: list[TableData], sample_limit: int = 2500) -> list[TableProfile]:
    """Compute column statistics and cross-table FK overlap evidence for all tables."""
    pk_value_index: dict[tuple[str, str], set[str]] = {}
    for tbl in tables:
        if len(tbl.primary_keys) == 1:
            pk_col = tbl.primary_keys[0]
            vals: set[str] = set()
            for r in tbl.rows[:sample_limit]:
                v = r.get(pk_col)
                if v is not None and str(v) != "":
                    vals.add(str(v))
                    if len(vals) >= 1500:
                        break
            if vals:
                pk_value_index[(tbl.name, pk_col)] = vals

    profiles: list[TableProfile] = []
    for tbl in tables:
        explicit_fk_cols = {fk.source_column for fk in tbl.explicit_fks}
        stats_map: dict[str, ColumnProfileStats] = {
            col: ColumnProfileStats(
                column_name=col,
                declared_type=tbl.declared_types.get(col, "UNKNOWN"),
                is_pk=col in tbl.primary_keys,
                is_explicit_fk=col in explicit_fk_cols,
            )
            for col in tbl.columns
        }
        shapes: dict[str, Counter[str]] = {c: Counter() for c in tbl.columns}
        tokens: dict[str, Counter[str]] = {c: Counter() for c in tbl.columns}
        seen_vals: dict[str, set[str]] = {c: set() for c in tbl.columns}

        for row in tbl.rows[:sample_limit]:
            for col in tbl.columns:
                st = stats_map[col]
                st.total_rows += 1
                raw = row.get(col)
                if raw is None:
                    st.null_count += 1
                    continue
                if isinstance(raw, bool):
                    st.bool_ok_count += 1
                    shapes[col]["bool"] += 1
                    continue

                text = str(raw)
                if text == "":
                    st.empty_string_count += 1
                    continue

                if len(seen_vals[col]) < 600:
                    seen_vals[col].add(text)

                if is_already_hashed(text):
                    st.hashed_like_count += 1
                    shapes[col]["HASH_DIGEST"] += 1
                    continue

                num_ok, _, scale = parse_decimal_strict(text)
                dt_ok = False if num_ok else parse_date_strict(text)[0]
                bool_ok = text.strip().lower() in _BOOL_TOKENS

                if num_ok:
                    st.numeric_ok_count += 1
                    if scale > st.max_decimal_scale:
                        st.max_decimal_scale = scale
                elif dt_ok:
                    st.date_ok_count += 1
                if bool_ok:
                    st.bool_ok_count += 1

                shapes[col][to_format_shape(text)] += 1
                if len(text) <= 20:
                    tokens[col][text.strip()] += 1

        col_profiles: list[ColumnProfileStats] = []
        for col in tbl.columns:
            st = stats_map[col]
            st.distinct_sample_count = len(seen_vals[col])
            st.top_shapes = [s for s, _ in shapes[col].most_common(5)]

            non_empty = max(1, st.total_rows - st.null_count - st.empty_string_count)
            typed_best = max(st.numeric_ok_count, st.date_ok_count)
            mostly_typed = (typed_best / non_empty) >= 0.55
            st.has_mixed_types = mostly_typed and (typed_best < (st.total_rows - st.null_count - st.empty_string_count))

            anomalies: list[str] = []
            for tok, cnt in tokens[col].most_common(15):
                if cnt < 2:
                    continue
                is_num = parse_decimal_strict(tok)[0]
                is_dt = parse_date_strict(tok)[0]
                if tok.upper() in _GENERIC_PLACEHOLDERS:
                    anomalies.append(tok)
                elif (st.numeric_ok_count / non_empty) >= 0.55 and not is_num:
                    anomalies.append(tok)
                elif (st.date_ok_count / non_empty) >= 0.55 and not is_dt:
                    anomalies.append(tok)
            st.repeated_anomaly_tokens = anomalies[:8]
            col_profiles.append(st)

        # Discover implicit FK overlap candidates without hardcoding column/table names
        fk_candidates: list[FkOverlapCandidate] = []
        for col in tbl.columns:
            if col in tbl.primary_keys or col in explicit_fk_cols:
                continue
            sample_vals = seen_vals[col]
            if not sample_vals:
                continue
            for (tgt_tbl, tgt_pk), tgt_vals in pk_value_index.items():
                if tgt_tbl == tbl.name and col == tgt_pk:
                    continue
                overlap = len(sample_vals & tgt_vals) / len(sample_vals)
                same_name = col == tgt_pk
                if overlap >= 0.30 or (same_name and overlap >= 0.05):
                    fk_candidates.append(
                        FkOverlapCandidate(
                            source_column=col,
                            target_entity=tgt_tbl,
                            target_column=tgt_pk,
                            value_overlap_ratio=round(overlap, 3),
                            same_column_name=same_name,
                        )
                    )

        profiles.append(
            TableProfile(
                table_name=tbl.name,
                record_count=len(tbl.rows),
                primary_keys=list(tbl.primary_keys),
                explicit_fk_columns=sorted(explicit_fk_cols),
                columns=col_profiles,
                fk_candidates=fk_candidates[:10],
            )
        )

    return profiles
