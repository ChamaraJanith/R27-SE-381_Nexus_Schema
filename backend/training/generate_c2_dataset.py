"""
Generate reproducible, privacy-safe, multi-domain synthetic training data
for Component 2 fine-tuning (Profiler Agent + Reflexion Agent).

Output:
  backend/training/data/c2_train.jsonl  (8 seen domains)
  backend/training/data/c2_val.jsonl    (2 held-out domains to test universality)
"""

from __future__ import annotations

import json
import random
import sys
from pathlib import Path
from typing import Any

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.component2_c2.c2_agents import _PROFILER_SYSTEM_PROMPT, _REFLEXION_SYSTEM_PROMPT

OUT_DIR = Path(__file__).resolve().parent / "data"

TRAIN_DOMAINS: dict[str, dict[str, list[str]]] = {
    "banking": {
        "entities": ["customers", "accounts", "transactions", "beneficiaries", "loans", "cards", "audit_logs"],
        "roles": ["Master Entity", "Account Ledger", "Transaction Ledger", "Reference Lookup", "Event Log"],
    },
    "healthcare": {
        "entities": ["patients", "doctors", "appointments", "prescriptions", "lab_results", "billing_invoices"],
        "roles": ["Master Entity", "Clinical Record", "Transaction Ledger", "Event Log", "Reference Lookup"],
    },
    "ecommerce": {
        "entities": ["buyers", "products", "orders", "order_items", "shipments", "payments", "reviews"],
        "roles": ["Master Entity", "Product Catalog", "Transaction Ledger", "Fulfillment Record", "Event Log"],
    },
    "hr": {
        "entities": ["employees", "departments", "payroll_runs", "leave_requests", "candidates", "timesheets"],
        "roles": ["Master Entity", "Reference Lookup", "Transaction Ledger", "Event Log"],
    },
    "logistics": {
        "entities": ["shippers", "warehouses", "parcels", "manifests", "drivers", "tracking_events"],
        "roles": ["Master Entity", "Reference Lookup", "Fulfillment Record", "Event Log"],
    },
    "education": {
        "entities": ["students", "instructors", "courses", "enrollments", "tuition_payments", "submissions"],
        "roles": ["Master Entity", "Reference Lookup", "Transaction Ledger", "Event Log"],
    },
    "telecom": {
        "entities": ["subscribers", "plans", "sim_cards", "call_records", "invoices", "support_tickets"],
        "roles": ["Master Entity", "Reference Lookup", "Transaction Ledger", "Event Log"],
    },
    "insurance": {
        "entities": ["policyholders", "policies", "claims", "premium_payments", "agents", "beneficiary_refs"],
        "roles": ["Master Entity", "Contract Record", "Transaction Ledger", "Event Log"],
    },
}

# Held-out domains to measure true cross-domain generalization
VAL_DOMAINS: dict[str, dict[str, list[str]]] = {
    "aviation": {
        "entities": ["passengers", "flights", "bookings", "tickets", "baggage_items", "crew_members"],
        "roles": ["Master Entity", "Schedule Entity", "Transaction Ledger", "Event Log"],
    },
    "hospitality": {
        "entities": ["guests", "rooms", "reservations", "folios", "housekeeping_logs", "loyalty_accounts"],
        "roles": ["Master Entity", "Reference Lookup", "Transaction Ledger", "Event Log"],
    },
}

# Field templates: (col_names, declared_types, shapes, target_cat, target_type, pii_strat, is_pii, rationale)
PII_SPECS: list[tuple[list[str], list[str], list[str], str, str, str, bool, str]] = [
    (
        ["home_address", "residential_addr", "street_address", "mailing_address", "shipping_addr", "patient_addr", "billing_addr", "cust_addr", "addr_line1"],
        ["VARCHAR(255)", "TEXT", "VARCHAR(300)"],
        ["99999 Aaaaa Aaaaa, Aaa Aaaa, AA 99999", "999 Aaaaa Aaaa, Aaaa", "AA 9999, Aaa 999, Aaaaa"],
        "PII_PRIVACY", "String", "PARTIAL_MASK", True,
        "Masked personal street address to prevent PII exposure.",
    ),
    (
        ["full_name", "cust_name", "patient_name", "emp_name", "buyer_name", "contact_name", "holder_name", "passenger_name", "guest_name", "guardian_name"],
        ["VARCHAR(120)", "VARCHAR(150)", "TEXT"],
        ["Aaaaa Aaaaaaa", "Aaa Aaaaa Aaaaaa", "Aaaaaaa Aaaa"],
        "PII_PRIVACY", "String", "PARTIAL_MASK", True,
        "Partially masked personal name for PDPA/GDPR privacy.",
    ),
    (
        ["email", "email_addr", "contact_email", "usr_mail", "work_email", "billing_email", "personal_email", "notify_email"],
        ["VARCHAR(180)", "VARCHAR(255)", "TEXT"],
        ["aaaaa.aaa@aaaa.aaa", "aaaa99@aaaaaaa.aa", "a_aaaa@aaaaaa.aaa"],
        "PII_PRIVACY", "String", "PARTIAL_MASK", True,
        "Partially masked email address preserving domain structure.",
    ),
    (
        ["nic_number", "national_id", "ssn", "passport_no", "tax_id", "tin_number", "citizen_id", "gov_id_no", "driver_license_no", "pan_number"],
        ["VARCHAR(20)", "VARCHAR(32)", "CHAR(12)"],
        ["999999999A", "999999999999", "999-99-9999", "AA9999999"],
        "PII_PRIVACY", "String", "NIST_FF1", True,
        "Format-preserving FF1 masking applied to government/national identifier.",
    ),
    (
        ["phone", "mobile_no", "ph_num", "contact_tel", "emergency_phone", "tel_number", "sms_number", "whatsapp_no"],
        ["VARCHAR(20)", "VARCHAR(24)", "TEXT"],
        ["+99999999999", "+99-999-999-9999", "9999999999"],
        "PII_PRIVACY", "String", "NIST_FF1", True,
        "Format-preserving FF1 masking applied to personal telephone number.",
    ),
    (
        ["iban", "card_number", "acct_number", "bank_account_no", "routing_acct", "pan_card_no", "member_card_no"],
        ["VARCHAR(34)", "VARCHAR(24)", "CHAR(16)"],
        ["AA99AAAA99999999999999", "9999-9999-9999-9999", "9999999999999999"],
        "PII_PRIVACY", "String", "NIST_FF1", True,
        "Format-preserving FF1 masking applied to sensitive account/card identifier.",
    ),
    (
        ["password_hash", "pwd_digest", "secret_hash", "pin_hash", "auth_hash", "cred_hash"],
        ["VARCHAR(255)", "TEXT", "CHAR(64)"],
        ["HASH_DIGEST"],
        "PII_PRIVACY", "String", "SKIP_ALREADY_HASHED", True,
        "Skipped re-masking because value is already a cryptographic hash digest.",
    ),
    (
        ["external_subject_ref", "biometric_token", "session_user_key", "device_owner_token"],
        ["VARCHAR(64)", "VARCHAR(128)"],
        ["aaaa-9999-aaaa-9999", "AA9999aa9999AA99"],
        "PII_PRIVACY", "String", "HMAC_TOKENIZATION", True,
        "Deterministic HMAC tokenization applied for high-entropy personal reference.",
    ),
]

MONETARY_COLS = [
    "balance", "amount", "unit_price", "total_amount", "salary", "premium_amt",
    "tax_amt", "fare_total", "fee_amount", "outstanding_bal", "credit_limit",
    "discount_val", "refund_amount", "fx_rate", "invoice_total", "principal_amt",
]

DATE_COLS = [
    "date_of_birth", "created_at", "updated_at", "txn_date", "order_date",
    "admission_dt", "discharge_dt", "shipped_at", "hired_date", "expiry_date",
    "deleted_at", "departure_ts", "checkin_date", "checkout_date", "due_date",
]

NON_PII_COLS: list[tuple[list[str], list[str], list[str]]] = [
    (["status", "state", "order_status", "kyc_tier", "plan_type", "priority", "channel"], ["VARCHAR(32)", "VARCHAR(20)"], ["AAAAAA", "AAAA_9", "AAAAAAA"]),
    (["is_deleted", "is_active", "is_verified", "auto_renew", "flag_urgent"], ["BOOLEAN"], ["bool"]),
    (["currency", "currency_code", "country_code", "region_code", "lang_code"], ["CHAR(3)", "CHAR(2)", "VARCHAR(8)"], ["AAA", "AA"]),
    (["quantity", "item_count", "retry_count", "seat_num", "floor_no", "duration_min"], ["INTEGER", "SMALLINT"], ["99", "9", "999"]),
    (["branch_code", "warehouse_code", "dept_code", "sku_code", "product_code", "category"], ["VARCHAR(32)", "VARCHAR(64)"], ["AA-999", "AAAAAAA"]),
    (["description", "notes", "remarks", "product_title", "course_title", "event_type"], ["TEXT", "VARCHAR(255)"], ["Aaaaa aaaa aaaaa", "AAAA_AAAA"]),
]

MIXED_COLS = ["legacy_score", "rating_val", "age_years", "metric_reading", "weight_kg", "sensor_val", "legacy_fee"]
SENTINEL_SETS = [["N/A"], ["TBD", "N/A"], ["-999", "UNKNOWN"], ["NULL", "NA"], ["--", "MISSING"]]


def _col_stat(
    *,
    name: str,
    declared_type: str,
    total_rows: int,
    is_pk: bool = False,
    is_explicit_fk: bool = False,
    null_count: int = 0,
    empty_string_count: int = 0,
    numeric_ok_count: int = 0,
    date_ok_count: int = 0,
    bool_ok_count: int = 0,
    hashed_like_count: int = 0,
    max_decimal_scale: int = 0,
    distinct_sample_count: int = 20,
    has_mixed_types: bool = False,
    top_shapes: list[str] | None = None,
    repeated_anomaly_tokens: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "column_name": name,
        "declared_type": declared_type,
        "is_pk": is_pk,
        "is_explicit_fk": is_explicit_fk,
        "total_rows": total_rows,
        "null_count": null_count,
        "empty_string_count": empty_string_count,
        "numeric_ok_count": numeric_ok_count,
        "date_ok_count": date_ok_count,
        "bool_ok_count": bool_ok_count,
        "hashed_like_count": hashed_like_count,
        "max_decimal_scale": max_decimal_scale,
        "distinct_sample_count": distinct_sample_count,
        "has_mixed_types": has_mixed_types,
        "top_shapes": top_shapes or [],
        "repeated_anomaly_tokens": repeated_anomaly_tokens or [],
    }


def _sample_profiler_example(rng: random.Random, domain_pool: dict[str, dict[str, list[str]]]) -> dict[str, Any]:
    domain = rng.choice(list(domain_pool.keys()))
    info = domain_pool[domain]
    entity = rng.choice(info["entities"])
    other_entities = [e for e in info["entities"] if e != entity]
    total_rows = rng.choice([250, 500, 750, 1000, 1500, 2000, 2500])

    cols: list[dict[str, Any]] = []
    decs: list[dict[str, Any]] = []
    used_names: set[str] = set()
    pk_col = f"{entity.rstrip('s')}_id"
    used_names.add(pk_col)

    # 1. Primary key (never PARTIAL_MASK)
    pk_is_int = rng.random() < 0.75
    cols.append(
        _col_stat(
            name=pk_col,
            declared_type="INTEGER" if pk_is_int else "UUID",
            total_rows=total_rows,
            is_pk=True,
            numeric_ok_count=total_rows if pk_is_int else 0,
            distinct_sample_count=min(total_rows, 600),
            top_shapes=["999"] if pk_is_int else ["aaaaaaaa-9999-aaaa-9999-aaaaaaaaaaaa"],
        )
    )
    decs.append({
        "column_name": pk_col,
        "guardrail_category": "NONE",
        "target_type": "Integer" if pk_is_int else "String",
        "guardrail_applied": "Primary key preserved for relational/join integrity.",
        "pii_strategy": "NONE",
        "is_pii": False,
        "detected_tombstones": [],
        "confidence": round(rng.uniform(0.92, 0.99), 2),
    })

    # 2. Implicit FK candidates (mix of true FKs and occasional noisy false positives)
    fk_candidates: list[dict[str, Any]] = []
    inferred_fks: list[dict[str, Any]] = []
    explicit_fk_cols: list[str] = []

    n_fks = rng.randint(0, 2)
    for tgt in rng.sample(other_entities, k=min(n_fks, len(other_entities))):
        tgt_pk = f"{tgt.rstrip('s')}_id"
        if tgt_pk in used_names:
            continue
        used_names.add(tgt_pk)
        is_explicit = rng.random() < 0.25
        if is_explicit:
            explicit_fk_cols.append(tgt_pk)
        cols.append(
            _col_stat(
                name=tgt_pk,
                declared_type="INTEGER",
                total_rows=total_rows,
                is_explicit_fk=is_explicit,
                null_count=rng.choice([0, 0, rng.randint(1, 20)]),
                numeric_ok_count=total_rows - 20 if total_rows > 20 else total_rows,
                distinct_sample_count=rng.randint(20, min(total_rows, 400)),
                top_shapes=["999", "99"],
            )
        )
        decs.append({
            "column_name": tgt_pk,
            "guardrail_category": "NONE",
            "target_type": "Integer",
            "guardrail_applied": "Foreign key preserved for join integrity.",
            "pii_strategy": "NONE",
            "is_pii": False,
            "detected_tombstones": [],
            "confidence": round(rng.uniform(0.90, 0.98), 2),
        })
        if not is_explicit:
            overlap = round(rng.uniform(0.68, 1.0), 3)
            fk_candidates.append({
                "source_column": tgt_pk,
                "target_entity": tgt,
                "target_column": tgt_pk,
                "value_overlap_ratio": overlap,
                "same_column_name": True,
            })
            inferred_fks.append({
                "source_column": tgt_pk,
                "target_entity": tgt,
                "target_column": tgt_pk,
                "cardinality": "1:N",
                "confidence": round(min(0.98, max(0.70, overlap)), 2),
            })

    # Optional noisy false-positive FK candidate (e.g. small integer column overlapping PKs)
    if rng.random() < 0.35 and other_entities:
        noisy_col = rng.choice(["quantity", "retry_count", "floor_no", "seat_num"])
        if noisy_col not in used_names:
            used_names.add(noisy_col)
            tgt = rng.choice(other_entities)
            fk_candidates.append({
                "source_column": noisy_col,
                "target_entity": tgt,
                "target_column": f"{tgt.rstrip('s')}_id",
                "value_overlap_ratio": round(rng.uniform(0.30, 0.45), 3),
                "same_column_name": False,
            })
            cols.append(
                _col_stat(
                    name=noisy_col,
                    declared_type="INTEGER",
                    total_rows=total_rows,
                    numeric_ok_count=total_rows,
                    distinct_sample_count=rng.randint(2, 15),
                    top_shapes=["9", "99"],
                )
            )
            decs.append({
                "column_name": noisy_col,
                "guardrail_category": "NONE",
                "target_type": "Integer",
                "guardrail_applied": "Pass-through preserving empty string vs NULL.",
                "pii_strategy": "NONE",
                "is_pii": False,
                "detected_tombstones": [],
                "confidence": round(rng.uniform(0.84, 0.96), 2),
            })

    # 3. PII columns (ensure home_address / street address appears often)
    chosen_pii = rng.sample(PII_SPECS, k=rng.randint(1, 4))
    if rng.random() < 0.40 and PII_SPECS[0] not in chosen_pii:
        chosen_pii.append(PII_SPECS[0])

    for names, dtypes, shapes, cat, ttype, strat, is_pii, rationale in chosen_pii:
        cname = rng.choice(names)
        if cname in used_names:
            continue
        used_names.add(cname)
        nulls = rng.choice([0, 0, rng.randint(1, 30)])
        empties = rng.choice([0, 0, rng.randint(1, 15)])
        non_empty = max(1, total_rows - nulls - empties)
        is_hash = strat == "SKIP_ALREADY_HASHED"
        cols.append(
            _col_stat(
                name=cname,
                declared_type=rng.choice(dtypes),
                total_rows=total_rows,
                null_count=nulls,
                empty_string_count=empties,
                hashed_like_count=non_empty if is_hash else 0,
                distinct_sample_count=min(non_empty, 600),
                top_shapes=rng.sample(shapes, k=min(2, len(shapes))),
            )
        )
        decs.append({
            "column_name": cname,
            "guardrail_category": cat,
            "target_type": ttype,
            "guardrail_applied": rationale,
            "pii_strategy": strat,
            "is_pii": is_pii,
            "detected_tombstones": [],
            "confidence": round(rng.uniform(0.88, 0.99), 2),
        })

    # 4. Monetary / high-precision columns
    for cname in rng.sample(MONETARY_COLS, k=rng.randint(0, 2)):
        if cname in used_names:
            continue
        used_names.add(cname)
        has_anom = rng.random() < 0.30
        anom = rng.choice(SENTINEL_SETS) if has_anom else []
        bad_cnt = rng.randint(2, 18) if has_anom else 0
        scale = rng.choice([2, 2, 4, 6])
        cols.append(
            _col_stat(
                name=cname,
                declared_type=rng.choice([f"NUMERIC(18,{scale})", f"DECIMAL(12,{scale})", "VARCHAR(32)" if has_anom else f"NUMERIC(14,{scale})"]),
                total_rows=total_rows,
                null_count=rng.choice([0, rng.randint(1, 20)]),
                numeric_ok_count=max(0, total_rows - bad_cnt - 5),
                max_decimal_scale=scale,
                distinct_sample_count=min(total_rows, 450),
                has_mixed_types=has_anom,
                top_shapes=["9999." + ("9" * min(scale, 4)), "999.99"] + ([anom[0]] if anom else []),
                repeated_anomaly_tokens=anom,
            )
        )
        decs.append({
            "column_name": cname,
            "guardrail_category": "PRECISION_SCALE",
            "target_type": "Decimal128",
            "guardrail_applied": "Decimal128 precision guard prevents floating-point drift.",
            "pii_strategy": "NONE",
            "is_pii": False,
            "detected_tombstones": anom,
            "confidence": round(rng.uniform(0.88, 0.98), 2),
        })

    # 5. Temporal columns (note: date_of_birth stays TEMPORAL_PRESERVATION for strict date checks)
    for cname in rng.sample(DATE_COLS, k=rng.randint(1, 2)):
        if cname in used_names:
            continue
        used_names.add(cname)
        has_anom = rng.random() < 0.25
        anom = rng.choice([["N/A"], ["TBD"], ["--"]]) if has_anom else []
        nulls = rng.choice([0, rng.randint(5, 80)]) if "deleted" in cname or "discharge" in cname else rng.choice([0, rng.randint(0, 12)])
        bad_cnt = rng.randint(1, 10) if has_anom else 0
        has_time = cname.endswith("_at") or cname.endswith("_ts")
        cols.append(
            _col_stat(
                name=cname,
                declared_type="TIMESTAMP" if has_time else "DATE",
                total_rows=total_rows,
                null_count=nulls,
                date_ok_count=max(0, total_rows - nulls - bad_cnt),
                distinct_sample_count=min(max(1, total_rows - nulls), 400),
                has_mixed_types=has_anom,
                top_shapes=["9999-99-99 99:99:99" if has_time else "9999-99-99"] + (["99/99/9999"] if has_anom else []),
                repeated_anomaly_tokens=anom,
            )
        )
        decs.append({
            "column_name": cname,
            "guardrail_category": "TEMPORAL_PRESERVATION",
            "target_type": "ISODate",
            "guardrail_applied": "Normalized to ISO-8601 date/timestamp preserving NULL semantics.",
            "pii_strategy": "NONE",
            "is_pii": False,
            "detected_tombstones": anom,
            "confidence": round(rng.uniform(0.88, 0.98), 2),
        })

    # 6. Mixed-type / tombstone column (hard case)
    if rng.random() < 0.45:
        cname = rng.choice(MIXED_COLS)
        if cname not in used_names:
            used_names.add(cname)
            anom = rng.choice(SENTINEL_SETS)
            cat = "TOMBSTONE_OMISSION" if rng.random() < 0.5 else "TYPE_CONSENSUS"
            cols.append(
                _col_stat(
                    name=cname,
                    declared_type="VARCHAR(32)",
                    total_rows=total_rows,
                    null_count=rng.randint(0, 15),
                    empty_string_count=rng.randint(0, 10),
                    numeric_ok_count=int(total_rows * 0.72),
                    distinct_sample_count=rng.randint(30, 200),
                    has_mixed_types=True,
                    top_shapes=["99.9", "99", anom[0]],
                    repeated_anomaly_tokens=anom,
                )
            )
            decs.append({
                "column_name": cname,
                "guardrail_category": cat,
                "target_type": "String",
                "guardrail_applied": "Detected mixed types and sentinel tokens; apply consensus/tombstone omission.",
                "pii_strategy": "NONE",
                "is_pii": False,
                "detected_tombstones": anom,
                "confidence": round(rng.uniform(0.76, 0.90), 2),
            })

    # 7. Hard negative non-PII columns (teach model NOT to over-flag)
    for names, dtypes, shapes in rng.sample(NON_PII_COLS, k=rng.randint(2, 4)):
        cname = rng.choice(names)
        if cname in used_names:
            continue
        used_names.add(cname)
        dtype = rng.choice(dtypes)
        is_bool = dtype == "BOOLEAN"
        is_int = dtype in ("INTEGER", "SMALLINT")
        cols.append(
            _col_stat(
                name=cname,
                declared_type=dtype,
                total_rows=total_rows,
                null_count=rng.choice([0, 0, rng.randint(1, 20)]),
                empty_string_count=rng.choice([0, 0, rng.randint(1, 10)]) if not (is_bool or is_int) else 0,
                numeric_ok_count=total_rows if is_int else 0,
                bool_ok_count=total_rows if is_bool else 0,
                distinct_sample_count=2 if is_bool else rng.randint(2, 40),
                top_shapes=shapes[:2],
            )
        )
        decs.append({
            "column_name": cname,
            "guardrail_category": "NONE",
            "target_type": "Boolean" if is_bool else ("Integer" if is_int else "String"),
            "guardrail_applied": "Pass-through preserving empty string vs NULL.",
            "pii_strategy": "NONE",
            "is_pii": False,
            "detected_tombstones": [],
            "confidence": round(rng.uniform(0.86, 0.97), 2),
        })

    # Shuffle column order so model never relies on position
    paired = list(zip(cols, decs))
    rng.shuffle(paired)
    cols_shuffled = [p[0] for p in paired]
    decs_shuffled = [p[1] for p in paired]

    profile_payload = {
        "table_name": entity,
        "record_count": total_rows,
        "primary_keys": [pk_col],
        "explicit_fk_columns": explicit_fk_cols,
        "columns": cols_shuffled,
        "fk_candidates": fk_candidates,
    }
    target_output = {
        "entity_name": entity,
        "semantic_role": rng.choice(info["roles"]),
        "inferred_fks": inferred_fks,
        "field_decisions": decs_shuffled,
    }
    return {
        "messages": [
            {"role": "system", "content": _PROFILER_SYSTEM_PROMPT},
            {"role": "user", "content": json.dumps(profile_payload, indent=2)},
            {"role": "assistant", "content": json.dumps(target_output)},
        ]
    }


def _sample_reflexion_example(rng: random.Random, domain_pool: dict[str, dict[str, list[str]]]) -> dict[str, Any]:
    domain = rng.choice(list(domain_pool.keys()))
    entities = domain_pool[domain]["entities"]

    failures: list[dict[str, Any]] = []
    fixes: list[dict[str, Any]] = []

    patterns = ["currency", "dmy_date", "tombstone_num", "tombstone_dt", "corrupt_date", "garbage_num", "orphan_fk"]
    for pat in rng.sample(patterns, k=rng.randint(1, 4)):
        ent = rng.choice(entities)
        if pat == "currency":
            col = rng.choice(MONETARY_COLS)
            failures.append({
                "entity": ent, "column": col, "failure_type": "INVALID_DECIMAL",
                "top_shapes": rng.sample(["LKR 9,999.99", "$9,999.99", "USD 999.99", "9,999.99"], k=2),
                "count": rng.randint(1, 25),
            })
            fixes.append({
                "entity": ent, "column": col, "action": "STRIP_CURRENCY_AND_COMMAS",
                "tombstone_tokens": [], "rationale": "Numeric values failed only due to currency prefixes or commas.",
            })
        elif pat == "dmy_date":
            col = rng.choice(DATE_COLS)
            failures.append({
                "entity": ent, "column": col, "failure_type": "INVALID_DATE",
                "top_shapes": rng.sample(["99/99/9999", "99-99-9999", "9/9/9999"], k=2),
                "count": rng.randint(1, 20),
            })
            fixes.append({
                "entity": ent, "column": col, "action": "PARSE_DMY_DATE",
                "tombstone_tokens": [], "rationale": "Consistent DD/MM/YYYY format detected across quarantined dates.",
            })
        elif pat == "tombstone_num":
            col = rng.choice(MONETARY_COLS + MIXED_COLS)
            toks = rng.choice([["N/A"], ["TBD", "N/A"], ["-"]])
            failures.append({
                "entity": ent, "column": col, "failure_type": "INVALID_DECIMAL",
                "top_shapes": toks, "count": rng.randint(2, 15),
            })
            fixes.append({
                "entity": ent, "column": col, "action": "TOMBSTONE_TO_NULL",
                "tombstone_tokens": toks, "rationale": "Repeated sentinel placeholder tokens should map to NULL.",
            })
        elif pat == "tombstone_dt":
            col = rng.choice(DATE_COLS)
            toks = rng.choice([["TBD"], ["N/A"], ["--"]])
            failures.append({
                "entity": ent, "column": col, "failure_type": "INVALID_DATE",
                "top_shapes": toks, "count": rng.randint(2, 12),
            })
            fixes.append({
                "entity": ent, "column": col, "action": "TOMBSTONE_TO_NULL",
                "tombstone_tokens": toks, "rationale": "Placeholder date strings represent missing timestamps.",
            })
        elif pat == "corrupt_date":
            col = rng.choice(DATE_COLS)
            failures.append({
                "entity": ent, "column": col, "failure_type": "INVALID_DATE",
                "top_shapes": ["9999-99-99"], "count": rng.randint(1, 8),
            })
            fixes.append({
                "entity": ent, "column": col, "action": "KEEP_QUARANTINED",
                "tombstone_tokens": [], "rationale": "Out-of-range calendar date requires human review.",
            })
        elif pat == "garbage_num":
            col = rng.choice(MONETARY_COLS)
            failures.append({
                "entity": ent, "column": col, "failure_type": "INVALID_DECIMAL",
                "top_shapes": ["aaaa", "99aa99"], "count": rng.randint(1, 6),
            })
            fixes.append({
                "entity": ent, "column": col, "action": "KEEP_QUARANTINED",
                "tombstone_tokens": [], "rationale": "Non-recoverable corrupt string cannot be safely coerced.",
            })
        else:
            parent = rng.choice(entities)
            col = f"{parent.rstrip('s')}_id"
            failures.append({
                "entity": ent, "column": col, "failure_type": "ORPHAN_FK",
                "top_shapes": ["99999"], "count": rng.randint(1, 15),
            })
            fixes.append({
                "entity": ent, "column": col, "action": "KEEP_QUARANTINED",
                "tombstone_tokens": [], "rationale": "Orphan foreign key must remain quarantined for parent backfill.",
            })

    return {
        "messages": [
            {"role": "system", "content": _REFLEXION_SYSTEM_PROMPT},
            {"role": "user", "content": json.dumps({"failures": failures}, indent=2)},
            {"role": "assistant", "content": json.dumps({"fixes": fixes})},
        ]
    }


def write_jsonl(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as fh:
        for row in rows:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")


def main() -> None:
    rng = random.Random(42)

    train_rows = [_sample_profiler_example(rng, TRAIN_DOMAINS) for _ in range(1000)]
    train_rows += [_sample_reflexion_example(rng, TRAIN_DOMAINS) for _ in range(250)]
    rng.shuffle(train_rows)

    val_rows = [_sample_profiler_example(rng, VAL_DOMAINS) for _ in range(150)]
    val_rows += [_sample_reflexion_example(rng, VAL_DOMAINS) for _ in range(50)]
    rng.shuffle(val_rows)

    write_jsonl(OUT_DIR / "c2_train.jsonl", train_rows)
    write_jsonl(OUT_DIR / "c2_val.jsonl", val_rows)
    print(f"Generated {len(train_rows)} train examples -> {OUT_DIR / 'c2_train.jsonl'}")
    print(f"Generated {len(val_rows)} val examples   -> {OUT_DIR / 'c2_val.jsonl'}")


if __name__ == "__main__":
    main()