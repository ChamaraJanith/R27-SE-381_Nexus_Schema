"""
Universal offline dataset loader for SQL dumps (PostgreSQL COPY & INSERT),
CSV, JSON, and JSONL files. Preserves empty string ("") vs NULL (None)
and keeps raw string representations for Decimal precision inspection.
"""

from __future__ import annotations

import csv
import json
import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import urlparse


@dataclass
class ForeignKeyRef:
    source_column: str
    target_table: str
    target_column: str


@dataclass
class TableData:
    name: str
    columns: list[str] = field(default_factory=list)
    declared_types: dict[str, str] = field(default_factory=dict)
    primary_keys: list[str] = field(default_factory=list)
    explicit_fks: list[ForeignKeyRef] = field(default_factory=list)
    rows: list[dict[str, Any]] = field(default_factory=list)


_BACKEND_ROOT = Path(__file__).resolve().parents[2]
_SQL_CONSTRAINT_STARTS = (
    "CONSTRAINT ",
    "PRIMARY KEY",
    "FOREIGN KEY",
    "UNIQUE ",
    "UNIQUE(",
    "CHECK ",
    "CHECK(",
    "EXCLUDE ",
)


def _norm_ident(raw: str) -> str:
    cleaned = raw.strip().strip('"').strip("`").strip("[]")
    if "." in cleaned:
        parts = [p.strip().strip('"').strip("`").strip("[]") for p in cleaned.split(".")]
        cleaned = parts[-1]
    return cleaned.lower()


def resolve_endpoint_path(source_endpoint: str) -> Path:
    """Resolve local file paths, relative paths, file:// URIs, or uploaded filenames."""
    raw = source_endpoint.strip()
    if raw.lower().startswith("file://"):
        parsed = urlparse(raw)
        raw = parsed.path.lstrip("/") if os.name == "nt" and re.match(r"^/[A-Za-z]:", parsed.path) else parsed.path

    candidates: list[Path] = [Path(raw), Path.cwd() / raw, _BACKEND_ROOT / raw]
    basename = Path(raw.replace("\\", "/")).name
    if basename:
        candidates.extend([
            _BACKEND_ROOT / "data" / "uploads" / basename,
            _BACKEND_ROOT / "data" / "dumps" / basename,
        ])

    for cand in candidates:
        if cand.is_file():
            return cand.resolve()

    data_dir = _BACKEND_ROOT / "data"
    if basename and data_dir.exists():
        matches = list(data_dir.rglob(basename))
        if matches:
            return matches[0].resolve()

    raise FileNotFoundError(
        f"Offline dataset file not found for source_endpoint='{source_endpoint}'."
    )


def _split_top_level_commas(text: str) -> list[str]:
    parts: list[str] = []
    buf: list[str] = []
    depth = 0
    in_quote = False
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if in_quote:
            buf.append(ch)
            if ch == "'":
                if i + 1 < n and text[i + 1] == "'":
                    buf.append("'")
                    i += 2
                    continue
                in_quote = False
        else:
            if ch == "'":
                in_quote = True
                buf.append(ch)
            elif ch == "(":
                depth += 1
                buf.append(ch)
            elif ch == ")":
                depth = max(0, depth - 1)
                buf.append(ch)
            elif ch == "," and depth == 0:
                item = "".join(buf).strip()
                if item:
                    parts.append(item)
                buf = []
                i += 1
                continue
            else:
                buf.append(ch)
        i += 1

    tail = "".join(buf).strip()
    if tail:
        parts.append(tail)
    return parts


def _unescape_copy_value(token: str) -> str | None:
    if token == r"\N":
        return None
    if token == "":
        return ""
    return (
        token.replace(r"\t", "\t")
        .replace(r"\n", "\n")
        .replace(r"\r", "\r")
        .replace(r"\\", "\\")
    )


def _parse_sql_literal(raw_token: str) -> Any:
    s = raw_token.strip()
    if not s:
        return None

    # Strip unquoted PostgreSQL type casts such as '2025-01-01'::date or 10::numeric(10,2)
    if not (s.startswith("'") and s.endswith("'")):
        if s.startswith("'") or s.startswith(("E'", "e'")):
            end_q = -1
            i = 2 if s[0] in ("E", "e") else 1
            while i < len(s):
                if s[i] == "'":
                    if i + 1 < len(s) and s[i + 1] == "'":
                        i += 2
                        continue
                    end_q = i
                    break
                if s[0] in ("E", "e") and s[i] == "\\":
                    i += 2
                    continue
                i += 1
            if end_q != -1 and s[end_q + 1 :].lstrip().startswith("::"):
                s = s[: end_q + 1]
        elif "::" in s:
            s = s.split("::", 1)[0].strip()

    upper = s.upper()
    if upper in ("NULL", "DEFAULT"):
        return None
    if upper == "TRUE":
        return True
    if upper == "FALSE":
        return False

    if s.startswith(("E'", "e'")) and s.endswith("'"):
        inner = s[2:-1]
        return (
            inner.replace("''", "'")
            .replace(r"\'", "'")
            .replace(r"\n", "\n")
            .replace(r"\r", "\r")
            .replace(r"\t", "\t")
            .replace(r"\\", "\\")
        )
    if s.startswith("'") and s.endswith("'"):
        return s[1:-1].replace("''", "'")

    # Keep numeric literals as strings so exact decimal scale survives until C2 execution.
    return s


def _extract_value_tuples(values_sql: str) -> list[list[Any]]:
    tuples: list[list[Any]] = []
    i = 0
    n = len(values_sql)
    while i < n:
        if values_sql[i] != "(":
            i += 1
            continue
        start = i + 1
        depth = 1
        in_quote = False
        i += 1
        while i < n and depth > 0:
            ch = values_sql[i]
            if in_quote:
                if ch == "'":
                    if i + 1 < n and values_sql[i + 1] == "'":
                        i += 2
                        continue
                    in_quote = False
            else:
                if ch == "'":
                    in_quote = True
                elif ch == "(":
                    depth += 1
                elif ch == ")":
                    depth -= 1
            i += 1
        inner = values_sql[start : i - 1]
        raw_items = _split_top_level_commas(inner)
        tuples.append([_parse_sql_literal(tok) for tok in raw_items])
    return tuples


def _get_or_create_table(tables: dict[str, TableData], name: str) -> TableData:
    if name not in tables:
        tables[name] = TableData(name=name)
    return tables[name]


def _parse_create_table(stmt: str, tables: dict[str, TableData]) -> None:
    m = re.match(
        r"^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([\"`\[\]\w.]+)\s*\((.*)\)\s*$",
        stmt,
        flags=re.IGNORECASE | re.DOTALL,
    )
    if not m:
        return
    tbl_name = _norm_ident(m.group(1))
    tbl = _get_or_create_table(tables, tbl_name)
    body = m.group(2)

    for item in _split_top_level_commas(body):
        upper = item.upper().lstrip()

        if upper.startswith(_SQL_CONSTRAINT_STARTS):
            pk_match = re.search(r"PRIMARY\s+KEY\s*\(([^)]+)\)", item, flags=re.IGNORECASE)
            if pk_match:
                for c in pk_match.group(1).split(","):
                    col = _norm_ident(c)
                    if col and col not in tbl.primary_keys:
                        tbl.primary_keys.append(col)

            fk_match = re.search(
                r"FOREIGN\s+KEY\s*\(([^)]+)\)\s*REFERENCES\s+([\"`\[\]\w.]+)\s*\(([^)]+)\)",
                item,
                flags=re.IGNORECASE,
            )
            if fk_match:
                src_col = _norm_ident(fk_match.group(1).split(",")[0])
                tgt_tbl = _norm_ident(fk_match.group(2))
                tgt_col = _norm_ident(fk_match.group(3).split(",")[0])
                tbl.explicit_fks.append(ForeignKeyRef(src_col, tgt_tbl, tgt_col))
            continue

        col_match = re.match(r"^([\"`\[\]\w]+)\s+(.+)$", item.strip(), flags=re.DOTALL)
        if not col_match:
            continue
        col_name = _norm_ident(col_match.group(1))
        rest = col_match.group(2).strip()
        type_match = re.split(
            r"\b(?:NOT\s+NULL|NULL|DEFAULT|PRIMARY\s+KEY|UNIQUE|CHECK|REFERENCES|CONSTRAINT)\b",
            rest,
            maxsplit=1,
            flags=re.IGNORECASE,
        )
        col_type = type_match[0].strip() if type_match else "TEXT"

        if col_name not in tbl.columns:
            tbl.columns.append(col_name)
        tbl.declared_types[col_name] = col_type or "TEXT"

        if re.search(r"\bPRIMARY\s+KEY\b", rest, flags=re.IGNORECASE):
            if col_name not in tbl.primary_keys:
                tbl.primary_keys.append(col_name)

        inline_fk = re.search(
            r"\bREFERENCES\s+([\"`\[\]\w.]+)\s*\(([^)]+)\)",
            rest,
            flags=re.IGNORECASE,
        )
        if inline_fk:
            tbl.explicit_fks.append(
                ForeignKeyRef(
                    col_name,
                    _norm_ident(inline_fk.group(1)),
                    _norm_ident(inline_fk.group(2).split(",")[0]),
                )
            )


def _parse_alter_table(stmt: str, tables: dict[str, TableData]) -> None:
    m = re.match(
        r"^\s*ALTER\s+TABLE\s+(?:ONLY\s+)?([\"`\[\]\w.]+)\s+(.+)$",
        stmt,
        flags=re.IGNORECASE | re.DOTALL,
    )
    if not m:
        return
    tbl = _get_or_create_table(tables, _norm_ident(m.group(1)))
    action = m.group(2)

    pk_match = re.search(r"PRIMARY\s+KEY\s*\(([^)]+)\)", action, flags=re.IGNORECASE)
    if pk_match:
        for c in pk_match.group(1).split(","):
            col = _norm_ident(c)
            if col and col not in tbl.primary_keys:
                tbl.primary_keys.append(col)

    fk_match = re.search(
        r"FOREIGN\s+KEY\s*\(([^)]+)\)\s*REFERENCES\s+([\"`\[\]\w.]+)\s*\(([^)]+)\)",
        action,
        flags=re.IGNORECASE,
    )
    if fk_match:
        src_col = _norm_ident(fk_match.group(1).split(",")[0])
        tgt_tbl = _norm_ident(fk_match.group(2))
        tgt_col = _norm_ident(fk_match.group(3).split(",")[0])
        tbl.explicit_fks.append(ForeignKeyRef(src_col, tgt_tbl, tgt_col))


def _parse_insert_into(stmt: str, tables: dict[str, TableData]) -> None:
    m = re.match(
        r"^\s*INSERT\s+INTO\s+([\"`\[\]\w.]+)\s*(?:\(([^)]*)\))?\s*VALUES\s*(.+)$",
        stmt,
        flags=re.IGNORECASE | re.DOTALL,
    )
    if not m:
        return
    tbl = _get_or_create_table(tables, _norm_ident(m.group(1)))
    col_list = (
        [_norm_ident(c) for c in m.group(2).split(",") if c.strip()]
        if m.group(2)
        else list(tbl.columns)
    )
    for col in col_list:
        if col not in tbl.columns:
            tbl.columns.append(col)
            tbl.declared_types.setdefault(col, "UNKNOWN")

    for row_vals in _extract_value_tuples(m.group(3)):
        if not col_list:
            col_list = [f"col_{idx}" for idx in range(len(row_vals))]
            tbl.columns = list(col_list)
        row_dict: dict[str, Any] = {}
        for idx, col in enumerate(col_list):
            row_dict[col] = row_vals[idx] if idx < len(row_vals) else None
        tbl.rows.append(row_dict)


def parse_sql_dump(path: Path) -> list[TableData]:
    """Parse SQL dumps containing CREATE/ALTER TABLE, INSERT INTO, and/or pg_dump COPY blocks."""
    text = path.read_text(encoding="utf-8", errors="replace")
    tables: dict[str, TableData] = {}
    lines = text.splitlines(keepends=True)

    stmt_buf: list[str] = []
    in_quote = False
    in_block_comment = False
    in_copy = False
    copy_table: TableData | None = None
    copy_cols: list[str] = []

    def _flush_statement() -> None:
        raw = "".join(stmt_buf).strip()
        stmt_buf.clear()
        if not raw:
            return
        head = raw.lstrip()[:20].upper()
        if head.startswith("CREATE TABLE"):
            _parse_create_table(raw, tables)
        elif head.startswith("ALTER TABLE"):
            _parse_alter_table(raw, tables)
        elif head.startswith("INSERT INTO"):
            _parse_insert_into(raw, tables)

    for line in lines:
        if in_copy and copy_table is not None:
            stripped = line.rstrip("\r\n")
            if stripped == r"\.":
                in_copy = False
                copy_table = None
                copy_cols = []
                continue
            parts = stripped.split("\t")
            cols = copy_cols or copy_table.columns or [f"col_{i}" for i in range(len(parts))]
            row = {
                col: (_unescape_copy_value(parts[i]) if i < len(parts) else None)
                for i, col in enumerate(cols)
            }
            copy_table.rows.append(row)
            continue

        if not in_quote and not in_block_comment and not "".join(stmt_buf).strip():
            copy_match = re.match(
                r"^\s*COPY\s+([\"`\[\]\w.]+)\s*(?:\(([^)]*)\))?\s+FROM\s+stdin\s*;\s*$",
                line,
                flags=re.IGNORECASE,
            )
            if copy_match:
                copy_table = _get_or_create_table(tables, _norm_ident(copy_match.group(1)))
                copy_cols = (
                    [_norm_ident(c) for c in copy_match.group(2).split(",") if c.strip()]
                    if copy_match.group(2)
                    else list(copy_table.columns)
                )
                for c in copy_cols:
                    if c not in copy_table.columns:
                        copy_table.columns.append(c)
                        copy_table.declared_types.setdefault(c, "UNKNOWN")
                in_copy = True
                continue

        i = 0
        n = len(line)
        while i < n:
            ch = line[i]
            nxt = line[i + 1] if i + 1 < n else ""

            if in_block_comment:
                if ch == "*" and nxt == "/":
                    in_block_comment = False
                    i += 2
                    continue
                i += 1
                continue

            if in_quote:
                stmt_buf.append(ch)
                if ch == "'":
                    if nxt == "'":
                        stmt_buf.append("'")
                        i += 2
                        continue
                    in_quote = False
                i += 1
                continue

            if ch == "-" and nxt == "-":
                break
            if ch == "/" and nxt == "*":
                in_block_comment = True
                i += 2
                continue
            if ch == "'":
                in_quote = True
                stmt_buf.append(ch)
                i += 1
                continue
            if ch == ";":
                _flush_statement()
                i += 1
                continue

            stmt_buf.append(ch)
            i += 1

    _flush_statement()
    return [t for t in tables.values() if t.columns or t.rows]


def parse_csv_file(path: Path) -> list[TableData]:
    table_name = path.stem.lower()
    with path.open("r", encoding="utf-8", errors="replace", newline="") as fh:
        reader = csv.DictReader(fh)
        cols = [c.strip() for c in (reader.fieldnames or [])]
        rows = [{k.strip(): v for k, v in row.items() if k is not None} for row in reader]
    return [
        TableData(
            name=table_name,
            columns=cols,
            declared_types={c: "TEXT" for c in cols},
            rows=rows,
        )
    ]


def parse_json_file(path: Path) -> list[TableData]:
    data = json.loads(path.read_text(encoding="utf-8", errors="replace"))
    tables: list[TableData] = []
    if isinstance(data, list):
        rows = [r for r in data if isinstance(r, dict)]
        cols = list(dict.fromkeys(k for r in rows for k in r.keys()))
        tables.append(
            TableData(
                name=path.stem.lower(),
                columns=cols,
                declared_types={c: "VARIANT" for c in cols},
                rows=rows,
            )
        )
    elif isinstance(data, dict):
        for key, value in data.items():
            if isinstance(value, list) and all(isinstance(r, dict) for r in value):
                cols = list(dict.fromkeys(k for r in value for k in r.keys()))
                tables.append(
                    TableData(
                        name=key.lower(),
                        columns=cols,
                        declared_types={c: "VARIANT" for c in cols},
                        rows=value,
                    )
                )
    return tables


def parse_jsonl_file(path: Path) -> list[TableData]:
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8", errors="replace") as fh:
        for line in fh:
            stripped = line.strip()
            if stripped:
                obj = json.loads(stripped)
                if isinstance(obj, dict):
                    rows.append(obj)
    cols = list(dict.fromkeys(k for r in rows for k in r.keys()))
    return [
        TableData(
            name=path.stem.lower(),
            columns=cols,
            declared_types={c: "VARIANT" for c in cols},
            rows=rows,
        )
    ]


def load_offline_dataset(source_endpoint: str) -> tuple[Path, list[TableData]]:
    """Universal entry point returning resolved file path and parsed tables."""
    path = resolve_endpoint_path(source_endpoint)
    ext = path.suffix.lower()
    if ext == ".sql":
        return path, parse_sql_dump(path)
    if ext == ".csv":
        return path, parse_csv_file(path)
    if ext == ".json":
        return path, parse_json_file(path)
    if ext in (".jsonl", ".ndjson"):
        return path, parse_jsonl_file(path)
    raise ValueError(f"Unsupported offline dataset extension '{ext}' for {path.name}.")
