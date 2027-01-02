"""
Universal Component 2 AI Agents built on top of `app.core.llm_router.invoke_structured_agent`.
Works on ANY industry domain by reasoning over privacy-safe column profiles and format shapes.
"""

from __future__ import annotations

import json
import os
from typing import Literal

from pydantic import BaseModel, Field

from app.component2_c2.universal_profiler import TableProfile, is_safe_sentinel
from app.core.config import settings
from app.core.llm_router import invoke_structured_agent
from app.core.schemas import PiiMaskingStrategy, PrivacyMode

AgentGuardrailCategory = Literal[
    "NONE",
    "PRECISION_SCALE",
    "TEMPORAL_PRESERVATION",
    "TOMBSTONE_OMISSION",
    "TYPE_CONSENSUS",
    "PII_PRIVACY",
]


class FieldAgentDecision(BaseModel):
    column_name: str
    guardrail_category: AgentGuardrailCategory = "NONE"
    target_type: str = "String"
    guardrail_applied: str = "Pass-through"
    pii_strategy: PiiMaskingStrategy = "NONE"
    is_pii: bool = False
    detected_tombstones: list[str] = Field(default_factory=list)
    confidence: float = Field(default=0.8, ge=0.0, le=1.0)


class InferredFkDecision(BaseModel):
    source_column: str
    target_entity: str
    target_column: str
    cardinality: Literal["1:1", "1:N", "M:N"] = "1:N"
    confidence: float = Field(default=0.75, ge=0.0, le=1.0)


class EntityAgentProfile(BaseModel):
    entity_name: str
    semantic_role: str = "General Entity"
    inferred_fks: list[InferredFkDecision] = Field(default_factory=list)
    field_decisions: list[FieldAgentDecision] = Field(default_factory=list)


class ReflexionColumnFix(BaseModel):
    entity: str
    column: str
    action: Literal[
        "STRIP_CURRENCY_AND_COMMAS",
        "PARSE_DMY_DATE",
        "TOMBSTONE_TO_NULL",
        "KEEP_QUARANTINED",
    ] = "KEEP_QUARANTINED"
    tombstone_tokens: list[str] = Field(default_factory=list)
    rationale: str = ""


class ReflexionFixProposal(BaseModel):
    fixes: list[ReflexionColumnFix] = Field(default_factory=list)


_PROFILER_SYSTEM_PROMPT = """You are Component 2's Universal Schema, Conflict, and Privacy Profiler Agent.
You analyze ANY dataset domain (finance, healthcare, retail, HR, logistics, IoT, etc.).
Input contains ONLY column metadata, statistics, masked format shapes ('9'=digit, 'A'/'a'=letter),
repeated anomaly tokens, and candidate FK overlaps. Never invent columns or tables.

Return JSON matching EntityAgentProfile with a decision for EVERY column:
1. semantic_role: concise role label (e.g., "Master Entity", "Transaction Ledger", "Event Log", "Reference Lookup").
2. PII detection: set is_pii=true and guardrail_category="PII_PRIVACY" for personal data inferred from semantics+shapes:
   - Already-hashed digests (hashed_like_count > 0 or shape "HASH_DIGEST"): pii_strategy="SKIP_ALREADY_HASHED".
   - Structured IDs/phones/national IDs/account codes needing format preservation: pii_strategy="NIST_FF1".
   - Free-form emails or names where partial readability helps: pii_strategy="PARTIAL_MASK".
   - High-entropy sensitive tokens/keys needing join consistency: pii_strategy="HMAC_TOKENIZATION".
   - Never mask primary keys or foreign keys needed for joins unless using consistent tokenization.
3. Monetary/high-precision decimals (max_decimal_scale >= 2 or decimal/numeric declared type):
   guardrail_category="PRECISION_SCALE", target_type="Decimal128".
4. Temporal/date/timestamp columns:
   guardrail_category="TEMPORAL_PRESERVATION", target_type="ISODate".
5. Mixed-type columns (has_mixed_types=true) or repeated_anomaly_tokens:
   assign guardrail_category="TYPE_CONSENSUS" or "TOMBSTONE_OMISSION" and list sentinel tokens in detected_tombstones.
6. Confirm inferred_fks ONLY from the provided fk_candidates list when semantically valid.
"""

_REFLEXION_SYSTEM_PROMPT = """You are Component 2's Self-Correcting Reflexion Agent.
You inspect privacy-safe summaries of quarantined format-failure shapes (NOT raw unique PII).
Propose ONLY safe, reversible normalization actions:
- "STRIP_CURRENCY_AND_COMMAS": when numeric columns failed solely due to currency symbols or thousands separators.
- "PARSE_DMY_DATE": when temporal columns consistently use DD/MM/YYYY or DD-MM-YYYY shapes.
- "TOMBSTONE_TO_NULL": when repeated placeholder tokens (e.g., "N/A", "TBD", "-") caused cast failures; list exact tokens.
- "KEEP_QUARANTINED": for genuinely corrupt dates, ambiguous garbage, or orphan foreign keys.
Never fabricate missing values. Return JSON matching ReflexionFixProposal.
"""


def _build_statistical_fallback(profile: TableProfile) -> EntityAgentProfile:
    """Deterministic safety net used only if the local LLM fails structured validation."""
    decisions: list[FieldAgentDecision] = []
    for col in profile.columns:
        non_empty = max(1, col.total_rows - col.null_count - col.empty_string_count)
        dtype = col.declared_type.upper()

        if col.hashed_like_count / non_empty >= 0.6:
            decisions.append(
                FieldAgentDecision(
                    column_name=col.column_name,
                    guardrail_category="PII_PRIVACY",
                    target_type="String",
                    guardrail_applied="Preserved existing cryptographic hash digest.",
                    pii_strategy="SKIP_ALREADY_HASHED",
                    is_pii=True,
                    confidence=0.92,
                )
            )
        elif col.max_decimal_scale >= 2 or any(k in dtype for k in ("NUMERIC", "DECIMAL", "MONEY")):
            decisions.append(
                FieldAgentDecision(
                    column_name=col.column_name,
                    guardrail_category="PRECISION_SCALE",
                    target_type="Decimal128",
                    guardrail_applied="Decimal128 precision guard applied (fallback).",
                    detected_tombstones=[
                        tok for tok in col.repeated_anomaly_tokens if is_safe_sentinel(tok)
                    ],
                    confidence=0.80,
                )
            )
        elif (col.date_ok_count / non_empty) >= 0.6 or any(k in dtype for k in ("DATE", "TIME")):
            decisions.append(
                FieldAgentDecision(
                    column_name=col.column_name,
                    guardrail_category="TEMPORAL_PRESERVATION",
                    target_type="ISODate",
                    guardrail_applied="ISO-8601 temporal normalization guard (fallback).",
                    detected_tombstones=[
                        tok for tok in col.repeated_anomaly_tokens if is_safe_sentinel(tok)
                    ],
                    confidence=0.78,
                )
            )
        elif col.has_mixed_types or col.repeated_anomaly_tokens:
            decisions.append(
                FieldAgentDecision(
                    column_name=col.column_name,
                    guardrail_category="TYPE_CONSENSUS",
                    target_type="String",
                    guardrail_applied="Mixed-type consensus quarantine guard (fallback).",
                    detected_tombstones=[
                        tok for tok in col.repeated_anomaly_tokens if is_safe_sentinel(tok)
                    ],
                    confidence=0.70,
                )
            )
        else:
            decisions.append(
                FieldAgentDecision(
                    column_name=col.column_name,
                    guardrail_category="NONE",
                    target_type=col.declared_type or "String",
                    guardrail_applied="Pass-through preserving empty string vs NULL.",
                    confidence=0.75,
                )
            )

    inferred = [
        InferredFkDecision(
            source_column=c.source_column,
            target_entity=c.target_entity,
            target_column=c.target_column,
            cardinality="1:N",
            confidence=c.value_overlap_ratio,
        )
        for c in profile.fk_candidates
        if c.value_overlap_ratio >= 0.70
    ]
    return EntityAgentProfile(
        entity_name=profile.table_name,
        semantic_role="Tabular Entity (Fallback)",
        inferred_fks=inferred,
        field_decisions=decisions,
    )


def _sanitize_agent_profile(
    profile: TableProfile,
    plan: EntityAgentProfile,
) -> EntityAgentProfile:
    """Apply neuro-symbolic safety checks over LLM outputs to prevent hallucinations."""
    valid_cols = {c.column_name: c for c in profile.columns}
    valid_fk_pairs = {
        (c.source_column, c.target_entity, c.target_column) for c in profile.fk_candidates
    }
    pk_set = set(profile.primary_keys)
    fk_set = set(profile.explicit_fk_columns)

    by_col: dict[str, FieldAgentDecision] = {}
    for dec in plan.field_decisions:
        if dec.column_name not in valid_cols:
            continue
        col_stat = valid_cols[dec.column_name]
        non_empty = max(1, col_stat.total_rows - col_stat.null_count - col_stat.empty_string_count)

        # Deterministic guardrail: never re-mask already hashed credentials
        if col_stat.hashed_like_count / non_empty >= 0.6 and dec.pii_strategy != "SKIP_ALREADY_HASHED":
            dec.pii_strategy = "SKIP_ALREADY_HASHED"
            dec.is_pii = True
            dec.guardrail_category = "PII_PRIVACY"
            dec.guardrail_applied = "Deterministic override: value already cryptographically hashed."

        # Keep PKs/FKs join-safe
        if (dec.column_name in pk_set or dec.column_name in fk_set) and dec.pii_strategy == "PARTIAL_MASK":
            dec.pii_strategy = "HMAC_TOKENIZATION"
            dec.guardrail_applied = "Switched to join-safe deterministic HMAC tokenization for key integrity."

        # Deterministic safety net: enforce Decimal128 / ISODate checks when DDL or stats clearly match
        # (unless the column is actively being masked as PII).
        dtype_upper = col_stat.declared_type.upper()
        is_masked = dec.pii_strategy in ("NIST_FF1", "HMAC_TOKENIZATION", "PARTIAL_MASK")
        if not is_masked and dec.guardrail_category not in ("PRECISION_SCALE", "TEMPORAL_PRESERVATION"):
            if col_stat.max_decimal_scale >= 2 or any(k in dtype_upper for k in ("NUMERIC", "DECIMAL", "MONEY")):
                dec.guardrail_category = "PRECISION_SCALE"
                dec.target_type = "Decimal128"
                dec.guardrail_applied = "Enforced Decimal128 precision & numeric cast validation."
            elif (col_stat.date_ok_count / non_empty) >= 0.6 or any(k in dtype_upper for k in ("DATE", "TIME")):
                dec.guardrail_category = "TEMPORAL_PRESERVATION"
                dec.target_type = "ISODate"
                dec.guardrail_applied = "Enforced ISO-8601 temporal parse validation."

        # Keep only explicit missing-value sentinels in detected_tombstones so corrupt
        # dates/numbers (e.g., '1995-13-45', 'ERR_AMT', 'CORRUPT_BAL') route to quarantine.
        dec.detected_tombstones = [
            tok for tok in (dec.detected_tombstones or []) if is_safe_sentinel(tok)
        ]

        by_col[dec.column_name] = dec

    # Ensure every column has a decision
    for col_name, col_stat in valid_cols.items():
        if col_name not in by_col:
            dtype_upper = col_stat.declared_type.upper()
            non_empty = max(1, col_stat.total_rows - col_stat.null_count - col_stat.empty_string_count)
            if col_stat.max_decimal_scale >= 2 or any(k in dtype_upper for k in ("NUMERIC", "DECIMAL", "MONEY")):
                by_col[col_name] = FieldAgentDecision(
                    column_name=col_name,
                    guardrail_category="PRECISION_SCALE",
                    target_type="Decimal128",
                    guardrail_applied="Enforced Decimal128 precision & numeric cast validation.",
                    confidence=0.80,
                )
            elif (col_stat.date_ok_count / non_empty) >= 0.6 or any(k in dtype_upper for k in ("DATE", "TIME")):
                by_col[col_name] = FieldAgentDecision(
                    column_name=col_name,
                    guardrail_category="TEMPORAL_PRESERVATION",
                    target_type="ISODate",
                    guardrail_applied="Enforced ISO-8601 temporal parse validation.",
                    confidence=0.78,
                )
            else:
                by_col[col_name] = FieldAgentDecision(
                    column_name=col_name,
                    guardrail_category="NONE",
                    target_type=col_stat.declared_type or "String",
                    guardrail_applied="Pass-through preserving empty string vs NULL.",
                    confidence=0.6,
                )

    safe_fks = [
        fk
        for fk in plan.inferred_fks
        if (fk.source_column, fk.target_entity, fk.target_column) in valid_fk_pairs
        and fk.target_entity != profile.table_name
    ]

    # Small local models (e.g., 3B) sometimes leave `inferred_fks` empty when sequential
    # integer IDs overlap multiple tables. Recover strong same-column-name FK evidence
    # deterministically (domain-agnostic: no hardcoded table/column names).
    existing_fk_cols = {fk.source_column for fk in safe_fks}
    by_source_col: dict[str, list] = {}
    for cand in profile.fk_candidates:
        if cand.same_column_name and cand.value_overlap_ratio >= 0.70 and cand.target_entity != profile.table_name:
            by_source_col.setdefault(cand.source_column, []).append(cand)
    for src_col, cands in by_source_col.items():
        if src_col in existing_fk_cols:
            continue
        best = max(cands, key=lambda c: c.value_overlap_ratio)
        safe_fks.append(
            InferredFkDecision(
                source_column=best.source_column,
                target_entity=best.target_entity,
                target_column=best.target_column,
                cardinality="1:N",
                confidence=best.value_overlap_ratio,
            )
        )

    return EntityAgentProfile(
        entity_name=profile.table_name,
        semantic_role=plan.semantic_role or "General Entity",
        inferred_fks=safe_fks,
        field_decisions=list(by_col.values()),
    )


async def profile_entity_with_agent(
    *,
    privacy_mode: PrivacyMode,
    profile: TableProfile,
) -> tuple[EntityAgentProfile, bool]:
    """
    Run the Universal C2 Profiler Agent for one table.
    Returns `(sanitized_profile, used_fallback)`.
    """
    payload = json.dumps(profile.model_dump(), indent=2)
    try:
        raw_plan = await invoke_structured_agent(
            privacy_mode=privacy_mode,
            system_prompt=_PROFILER_SYSTEM_PROMPT,
            user_payload=payload,
            response_schema=EntityAgentProfile,
            max_retries=2,
            component="C2",
        )
        return _sanitize_agent_profile(profile, raw_plan), False
    except Exception:
        if settings.c2_strict_llm or os.getenv("C2_STRICT_LLM", "true").strip().lower() == "true":
            raise
        return _sanitize_agent_profile(profile, _build_statistical_fallback(profile)), True


async def run_reflexion_agent(
    *,
    privacy_mode: PrivacyMode,
    failure_summaries: list[dict[str, object]],
) -> tuple[list[ReflexionColumnFix], bool]:
    """
    Inspect aggregated quarantined shape patterns and propose safe reversible fixes.
    Returns `(fixes, used_fallback)`.
    """
    if not failure_summaries:
        return [], False
    try:
        proposal = await invoke_structured_agent(
            privacy_mode=privacy_mode,
            system_prompt=_REFLEXION_SYSTEM_PROMPT,
            user_payload=json.dumps({"failures": failure_summaries}, indent=2),
            response_schema=ReflexionFixProposal,
            max_retries=1,
            component="C2",
        )
        return proposal.fixes, False
    except Exception:
        if settings.c2_strict_llm or os.getenv("C2_STRICT_LLM", "true").strip().lower() == "true":
            raise
        return [], True
