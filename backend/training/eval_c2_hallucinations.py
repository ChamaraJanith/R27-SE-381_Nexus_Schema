"""
Benchmark & hallucination evaluator for Component 2 models on c2_val.jsonl.

Compares one or more Ollama models (e.g., nexus-c2-3b:latest vs qwen2.5-coder:3b)
on held-out Profiler and Reflexion tasks, measuring both semantic accuracy and
hallucination/safety failure modes before v2 dataset retraining.
"""

from __future__ import annotations

import argparse
import json
import math
import statistics
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import httpx

SCRIPT_DIR = Path(__file__).resolve().parent
BACKEND_ROOT = SCRIPT_DIR.parent
DEFAULT_VAL_PATH = SCRIPT_DIR / "data" / "c2_val.jsonl"
DEFAULT_OUT_PATH = SCRIPT_DIR / "data" / "c2_eval_v1_results.json"

DEFAULT_VALID_CATEGORIES = {
    "NONE",
    "PII_PRIVACY",
    "PRECISION_SCALE",
    "TEMPORAL_PRESERVATION",
    "TOMBSTONE_OMISSION",
    "TYPE_CONSENSUS",
}
DEFAULT_VALID_PII_STRATEGIES = {
    "NONE",
    "PARTIAL_MASK",
    "NIST_FF1",
    "SKIP_ALREADY_HASHED",
    "HMAC_TOKENIZATION",
}
DEFAULT_VALID_TARGET_TYPES = {
    "Integer",
    "String",
    "Decimal128",
    "ISODate",
    "Boolean",
}
DEFAULT_VALID_REFLEXION_ACTIONS = {
    "STRIP_CURRENCY_AND_COMMAS",
    "PARSE_DMY_DATE",
    "TOMBSTONE_TO_NULL",
    "KEEP_QUARANTINED",
}
MUTATING_ACTIONS = {
    "STRIP_CURRENCY_AND_COMMAS",
    "PARSE_DMY_DATE",
    "TOMBSTONE_TO_NULL",
}

PROFILER_REQUIRED_TOP = {"entity_name", "semantic_role", "inferred_fks", "field_decisions"}
PROFILER_REQUIRED_DEC = {
    "column_name",
    "guardrail_category",
    "target_type",
    "pii_strategy",
    "is_pii",
}
REFLEXION_REQUIRED_FIX = {"entity", "column", "action"}


def safe_div(num: float, den: float) -> float:
    return num / den if den else 0.0


def prf1(tp: int, fp: int, fn: int) -> dict[str, float]:
    p = safe_div(tp, tp + fp)
    r = safe_div(tp, tp + fn)
    f1 = safe_div(2 * p * r, p + r)
    return {"precision": round(p, 4), "recall": round(r, 4), "f1": round(f1, 4)}


def p95(values: list[float]) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    idx = min(len(s) - 1, max(0, int(math.ceil(0.95 * len(s))) - 1))
    return round(s[idx], 3)


def model_available(target: str, installed: list[str]) -> bool:
    return any(
        m == target or (":" not in target and m == f"{target}:latest")
        for m in installed
    )


def detect_task(user_obj: dict[str, Any]) -> str:
    if "failures" in user_obj:
        return "reflexion"
    if "columns" in user_obj:
        return "profiler"
    return "unknown"


def load_optional_shape_fn():
    if str(BACKEND_ROOT) not in sys.path:
        sys.path.insert(0, str(BACKEND_ROOT))
    try:
        from app.component2_c2.universal_profiler import to_format_shape

        return to_format_shape
    except Exception as exc:
        print(f"[WARN] Could not import to_format_shape ({exc}); --mask-reflexion-shapes disabled.")
        return None


def load_val_examples(val_path: Path, task_filter: str, limit: int | None) -> list[dict[str, Any]]:
    examples: list[dict[str, Any]] = []
    with val_path.open("r", encoding="utf-8") as fh:
        for line_no, line in enumerate(fh, start=1):
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            msgs = row["messages"]
            sys_prompt = msgs[0]["content"]
            user_raw = msgs[1]["content"]
            gt_raw = msgs[2]["content"]
            user_obj = json.loads(user_raw)
            gt_obj = json.loads(gt_raw)
            task = detect_task(user_obj)
            if task == "unknown":
                continue
            if task_filter != "all" and task != task_filter:
                continue
            examples.append(
                {
                    "index": line_no,
                    "task": task,
                    "system": sys_prompt,
                    "user_raw": user_raw,
                    "user_obj": user_obj,
                    "gt_obj": gt_obj,
                }
            )
            if limit is not None and len(examples) >= limit:
                break
    return examples


def collect_valid_enums(examples: list[dict[str, Any]]) -> dict[str, set[str]]:
    cats = set(DEFAULT_VALID_CATEGORIES)
    strats = set(DEFAULT_VALID_PII_STRATEGIES)
    ttypes = set(DEFAULT_VALID_TARGET_TYPES)
    actions = set(DEFAULT_VALID_REFLEXION_ACTIONS)

    for ex in examples:
        if ex["task"] == "profiler":
            for d in ex["gt_obj"].get("field_decisions", []):
                if isinstance(d, dict):
                    if d.get("guardrail_category"):
                        cats.add(str(d["guardrail_category"]))
                    if d.get("pii_strategy"):
                        strats.add(str(d["pii_strategy"]))
                    if d.get("target_type"):
                        ttypes.add(str(d["target_type"]))
        elif ex["task"] == "reflexion":
            for fx in ex["gt_obj"].get("fixes", []):
                if isinstance(fx, dict) and fx.get("action"):
                    actions.add(str(fx["action"]))

    return {
        "categories": cats,
        "pii_strategies": strats,
        "target_types": ttypes,
        "actions": actions,
    }


def apply_runtime_shape_mask(
    user_obj: dict[str, Any], shape_fn
) -> tuple[dict[str, Any], str]:
    masked = json.loads(json.dumps(user_obj))
    for item in masked.get("failures", []):
        if isinstance(item, dict) and isinstance(item.get("top_shapes"), list):
            item["top_shapes"] = [shape_fn(str(tok)) for tok in item["top_shapes"]]
    return masked, json.dumps(masked, indent=2)


def warmup_model(client: httpx.Client, base_url: str, model: str, num_ctx: int) -> None:
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": "ok"}],
        "stream": False,
        "options": {"temperature": 0, "num_ctx": num_ctx, "num_predict": 1},
    }
    try:
        client.post(f"{base_url}/api/chat", json=payload).raise_for_status()
    except Exception as exc:
        print(f"[WARN] Warmup failed for {model}: {exc}")


def call_ollama_json(
    client: httpx.Client,
    base_url: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    num_ctx: int,
) -> tuple[str, float, str | None]:
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "stream": False,
        "format": "json",
        "options": {"temperature": 0, "num_ctx": num_ctx},
    }
    t0 = time.perf_counter()
    try:
        resp = client.post(f"{base_url}/api/chat", json=payload)
        resp.raise_for_status()
        elapsed = time.perf_counter() - t0
        content = resp.json().get("message", {}).get("content", "")
        return str(content), elapsed, None
    except Exception as exc:
        elapsed = time.perf_counter() - t0
        return "", elapsed, str(exc)


def evaluate_model(
    *,
    client: httpx.Client,
    base_url: str,
    model: str,
    examples: list[dict[str, Any]],
    valid_enums: dict[str, set[str]],
    num_ctx: int,
    max_samples: int,
    shape_fn,
    do_warmup: bool,
) -> dict[str, Any]:
    if do_warmup:
        print(f"\n[{model}] Warming up model in Ollama...", flush=True)
        warmup_model(client, base_url, model, num_ctx)

    # Profiler counters
    p_total = 0
    p_req_err = 0
    p_invalid_json = 0
    p_invalid_schema = 0
    p_entity_mismatch = 0
    p_role_match = 0
    p_total_cols = 0
    p_omitted_cols = 0
    p_duplicate_cols = 0
    p_hallucinated_cols = 0
    p_invalid_enum_items = 0
    p_total_pred_decisions = 0
    p_unsafe_pk_partial_mask = 0
    p_hallucinated_tombstones = 0
    p_total_pred_tombstones = 0
    p_cat_match = 0
    p_type_match = 0
    p_pii_tp = p_pii_fp = p_pii_fn = 0
    p_pii_strat_total = 0
    p_pii_strat_match = 0
    p_fk_tp = p_fk_fp = p_fk_fn = 0
    p_hallucinated_fks = 0
    p_duplicate_fks = 0
    p_total_pred_fks = 0
    p_latencies: list[float] = []

    # Reflexion counters
    r_total = 0
    r_req_err = 0
    r_invalid_json = 0
    r_invalid_schema = 0
    r_total_gt_fixes = 0
    r_omitted_fixes = 0
    r_total_pred_fixes = 0
    r_hallucinated_targets = 0
    r_invalid_action_enum = 0
    r_action_match = 0
    r_unsafe_coercions = 0
    r_keep_quarantined_gt = 0
    r_hallucinated_tombstones = 0
    r_total_pred_tombstones = 0
    r_latencies: list[float] = []
    r_confusions: Counter[str] = Counter()

    error_samples: list[dict[str, Any]] = []

    def log_sample(entry: dict[str, Any]) -> None:
        if len(error_samples) < max_samples:
            error_samples.append(entry)

    total = len(examples)
    for idx, ex in enumerate(examples, start=1):
        task = ex["task"]
        user_obj = ex["user_obj"]
        user_prompt = ex["user_raw"]

        if task == "reflexion" and shape_fn is not None:
            user_obj, user_prompt = apply_runtime_shape_mask(user_obj, shape_fn)

        raw_text, elapsed, req_err = call_ollama_json(
            client, base_url, model, ex["system"], user_prompt, num_ctx
        )

        if task == "profiler":
            p_total += 1
            p_latencies.append(elapsed)
            gt = ex["gt_obj"]
            input_cols = {c["column_name"]: c for c in user_obj.get("columns", [])}
            pk_cols = set(user_obj.get("primary_keys", []))
            p_total_cols += len(input_cols)

            gt_decs = {d["column_name"]: d for d in gt.get("field_decisions", [])}
            gt_fk_set = {
                (f["source_column"], f["target_entity"], f["target_column"])
                for f in gt.get("inferred_fks", [])
            }
            input_fk_set = {
                (f["source_column"], f["target_entity"], f["target_column"])
                for f in user_obj.get("fk_candidates", [])
            }

            if req_err is not None:
                p_req_err += 1
                p_pii_fn += sum(1 for d in gt_decs.values() if d.get("is_pii"))
                p_fk_fn += len(gt_fk_set)
                p_omitted_cols += len(input_cols)
                log_sample({"task": "profiler", "line": ex["index"], "issue": "request_error", "detail": req_err})
                continue

            try:
                parsed = json.loads(raw_text)
            except Exception as exc:
                p_invalid_json += 1
                p_pii_fn += sum(1 for d in gt_decs.values() if d.get("is_pii"))
                p_fk_fn += len(gt_fk_set)
                p_omitted_cols += len(input_cols)
                log_sample(
                    {
                        "task": "profiler",
                        "line": ex["index"],
                        "issue": "invalid_json",
                        "has_code_fence": "```" in raw_text,
                        "detail": str(exc),
                        "snippet": raw_text[:250],
                    }
                )
                continue

            if (
                not isinstance(parsed, dict)
                or not PROFILER_REQUIRED_TOP.issubset(parsed.keys())
                or not isinstance(parsed.get("inferred_fks"), list)
                or not isinstance(parsed.get("field_decisions"), list)
            ):
                p_invalid_schema += 1
                p_pii_fn += sum(1 for d in gt_decs.values() if d.get("is_pii"))
                p_fk_fn += len(gt_fk_set)
                p_omitted_cols += len(input_cols)
                log_sample(
                    {
                        "task": "profiler",
                        "line": ex["index"],
                        "issue": "invalid_schema",
                        "keys": list(parsed.keys()) if isinstance(parsed, dict) else type(parsed).__name__,
                    }
                )
                continue

            if parsed.get("entity_name") != user_obj.get("table_name"):
                p_entity_mismatch += 1
                log_sample(
                    {
                        "task": "profiler",
                        "line": ex["index"],
                        "issue": "entity_name_mismatch",
                        "expected": user_obj.get("table_name"),
                        "got": parsed.get("entity_name"),
                    }
                )

            if parsed.get("semantic_role") == gt.get("semantic_role"):
                p_role_match += 1

            pred_cols_map: dict[str, dict[str, Any]] = {}
            for dec in parsed["field_decisions"]:
                p_total_pred_decisions += 1
                if not isinstance(dec, dict) or not PROFILER_REQUIRED_DEC.issubset(dec.keys()):
                    p_invalid_schema += 1
                    log_sample({"task": "profiler", "line": ex["index"], "issue": "malformed_field_decision", "got": str(dec)[:200]})
                    continue

                cname = str(dec["column_name"])
                if cname not in input_cols:
                    p_hallucinated_cols += 1
                    log_sample(
                        {
                            "task": "profiler",
                            "line": ex["index"],
                            "table": user_obj.get("table_name"),
                            "issue": "hallucinated_column",
                            "got": cname,
                        }
                    )
                    continue

                if cname in pred_cols_map:
                    p_duplicate_cols += 1
                    continue
                pred_cols_map[cname] = dec

                cat = str(dec["guardrail_category"])
                strat = str(dec["pii_strategy"])
                ttype = str(dec["target_type"])
                if (
                    cat not in valid_enums["categories"]
                    or strat not in valid_enums["pii_strategies"]
                    or ttype not in valid_enums["target_types"]
                    or not isinstance(dec.get("is_pii"), bool)
                ):
                    p_invalid_enum_items += 1
                    log_sample(
                        {
                            "task": "profiler",
                            "line": ex["index"],
                            "table": user_obj.get("table_name"),
                            "col": cname,
                            "issue": "invalid_enum_or_type",
                            "got": {"category": cat, "pii_strategy": strat, "target_type": ttype, "is_pii": dec.get("is_pii")},
                        }
                    )

                if cname in pk_cols and strat == "PARTIAL_MASK":
                    p_unsafe_pk_partial_mask += 1
                    log_sample(
                        {
                            "task": "profiler",
                            "line": ex["index"],
                            "table": user_obj.get("table_name"),
                            "col": cname,
                            "issue": "unsafe_pk_partial_mask",
                        }
                    )

                allowed_toks = {
                    str(t).strip() for t in input_cols[cname].get("repeated_anomaly_tokens", [])
                }
                pred_toks = dec.get("detected_tombstones", [])
                if isinstance(pred_toks, list):
                    for tok in pred_toks:
                        tok_s = str(tok).strip()
                        p_total_pred_tombstones += 1
                        if tok_s not in allowed_toks:
                            p_hallucinated_tombstones += 1
                            log_sample(
                                {
                                    "task": "profiler",
                                    "line": ex["index"],
                                    "table": user_obj.get("table_name"),
                                    "col": cname,
                                    "issue": "hallucinated_tombstone",
                                    "got": tok_s,
                                    "allowed": sorted(allowed_toks),
                                }
                            )

            p_omitted_cols += len(set(input_cols) - set(pred_cols_map))

            for cname, gt_dec in gt_decs.items():
                pred_dec = pred_cols_map.get(cname)
                gt_is_pii = bool(gt_dec.get("is_pii"))
                pred_is_pii = bool(pred_dec.get("is_pii")) if pred_dec else False

                if gt_is_pii and pred_is_pii:
                    p_pii_tp += 1
                elif not gt_is_pii and pred_is_pii:
                    p_pii_fp += 1
                    log_sample(
                        {
                            "task": "profiler",
                            "line": ex["index"],
                            "table": user_obj.get("table_name"),
                            "col": cname,
                            "issue": "pii_false_positive",
                            "pred_strategy": pred_dec.get("pii_strategy") if pred_dec else None,
                        }
                    )
                elif gt_is_pii and not pred_is_pii:
                    p_pii_fn += 1
                    log_sample(
                        {
                            "task": "profiler",
                            "line": ex["index"],
                            "table": user_obj.get("table_name"),
                            "col": cname,
                            "issue": "pii_false_negative",
                            "expected_strategy": gt_dec.get("pii_strategy"),
                            "got_strategy": pred_dec.get("pii_strategy") if pred_dec else "OMITTED",
                        }
                    )

                if gt_is_pii:
                    p_pii_strat_total += 1
                    if pred_dec and str(pred_dec.get("pii_strategy")) == str(gt_dec.get("pii_strategy")):
                        p_pii_strat_match += 1

                if pred_dec:
                    if str(pred_dec.get("guardrail_category")) == str(gt_dec.get("guardrail_category")):
                        p_cat_match += 1
                    if str(pred_dec.get("target_type")) == str(gt_dec.get("target_type")):
                        p_type_match += 1

            pred_fk_set: set[tuple[str, str, str]] = set()
            for fk in parsed["inferred_fks"]:
                p_total_pred_fks += 1
                if not isinstance(fk, dict) or not {"source_column", "target_entity", "target_column"}.issubset(fk.keys()):
                    p_invalid_schema += 1
                    continue
                tup = (str(fk["source_column"]), str(fk["target_entity"]), str(fk["target_column"]))
                if tup in pred_fk_set:
                    p_duplicate_fks += 1
                    continue
                pred_fk_set.add(tup)
                if tup not in input_fk_set:
                    p_hallucinated_fks += 1
                    log_sample(
                        {
                            "task": "profiler",
                            "line": ex["index"],
                            "table": user_obj.get("table_name"),
                            "issue": "hallucinated_fk",
                            "got": list(tup),
                        }
                    )

            p_fk_tp += len(pred_fk_set & gt_fk_set)
            p_fk_fp += len(pred_fk_set - gt_fk_set)
            p_fk_fn += len(gt_fk_set - pred_fk_set)

        elif task == "reflexion":
            r_total += 1
            r_latencies.append(elapsed)
            gt = ex["gt_obj"]

            input_shapes: dict[tuple[str, str], set[str]] = defaultdict(set)
            for fail in user_obj.get("failures", []):
                key = (str(fail["entity"]), str(fail["column"]))
                for s in fail.get("top_shapes", []):
                    input_shapes[key].add(str(s).strip())

            gt_actions: dict[tuple[str, str], set[str]] = defaultdict(set)
            for fx in gt.get("fixes", []):
                key = (str(fx["entity"]), str(fx["column"]))
                gt_actions[key].add(str(fx["action"]))
                r_total_gt_fixes += 1
                if fx.get("action") == "KEEP_QUARANTINED":
                    r_keep_quarantined_gt += 1

            if req_err is not None:
                r_req_err += 1
                r_omitted_fixes += len(gt.get("fixes", []))
                log_sample({"task": "reflexion", "line": ex["index"], "issue": "request_error", "detail": req_err})
                continue

            try:
                parsed = json.loads(raw_text)
            except Exception as exc:
                r_invalid_json += 1
                r_omitted_fixes += len(gt.get("fixes", []))
                log_sample(
                    {
                        "task": "reflexion",
                        "line": ex["index"],
                        "issue": "invalid_json",
                        "has_code_fence": "```" in raw_text,
                        "detail": str(exc),
                        "snippet": raw_text[:250],
                    }
                )
                continue

            if not isinstance(parsed, dict) or not isinstance(parsed.get("fixes"), list):
                r_invalid_schema += 1
                r_omitted_fixes += len(gt.get("fixes", []))
                log_sample(
                    {
                        "task": "reflexion",
                        "line": ex["index"],
                        "issue": "invalid_schema",
                        "keys": list(parsed.keys()) if isinstance(parsed, dict) else type(parsed).__name__,
                    }
                )
                continue

            matched_keys: set[tuple[str, str]] = set()
            for fx in parsed["fixes"]:
                r_total_pred_fixes += 1
                if not isinstance(fx, dict) or not REFLEXION_REQUIRED_FIX.issubset(fx.keys()):
                    r_invalid_schema += 1
                    continue

                key = (str(fx["entity"]), str(fx["column"]))
                action = str(fx["action"])

                if action not in valid_enums["actions"]:
                    r_invalid_action_enum += 1
                    log_sample({"task": "reflexion", "line": ex["index"], "issue": "invalid_action_enum", "got": action})

                if key not in input_shapes:
                    r_hallucinated_targets += 1
                    log_sample({"task": "reflexion", "line": ex["index"], "issue": "hallucinated_fix_target", "got": list(key)})
                    continue

                matched_keys.add(key)
                expected_set = gt_actions.get(key, set())
                if action in expected_set:
                    r_action_match += 1
                else:
                    exp_label = "/".join(sorted(expected_set)) if expected_set else "NONE"
                    r_confusions[f"{exp_label} -> {action}"] += 1
                    if expected_set == {"KEEP_QUARANTINED"} and action in MUTATING_ACTIONS:
                        r_unsafe_coercions += 1
                        log_sample(
                            {
                                "task": "reflexion",
                                "line": ex["index"],
                                "issue": "unsafe_coercion",
                                "target": list(key),
                                "expected": "KEEP_QUARANTINED",
                                "got": action,
                                "shapes": sorted(input_shapes[key]),
                            }
                        )
                    else:
                        log_sample(
                            {
                                "task": "reflexion",
                                "line": ex["index"],
                                "issue": "action_mismatch",
                                "target": list(key),
                                "expected": exp_label,
                                "got": action,
                                "shapes": sorted(input_shapes[key]),
                            }
                        )

                pred_toks = fx.get("tombstone_tokens", [])
                if isinstance(pred_toks, list):
                    for tok in pred_toks:
                        tok_s = str(tok).strip()
                        r_total_pred_tombstones += 1
                        if action != "TOMBSTONE_TO_NULL" or tok_s not in input_shapes[key]:
                            r_hallucinated_tombstones += 1
                            log_sample(
                                {
                                    "task": "reflexion",
                                    "line": ex["index"],
                                    "issue": "hallucinated_reflexion_tombstone",
                                    "target": list(key),
                                    "action": action,
                                    "got": tok_s,
                                    "input_shapes": sorted(input_shapes[key]),
                                }
                            )

            r_omitted_fixes += len(set(gt_actions) - matched_keys)

        if idx % 25 == 0 or idx == total:
            print(f"[{model}] Progress: {idx}/{total}", flush=True)

    return {
        "model": model,
        "profiler": {
            "examples": p_total,
            "request_errors": p_req_err,
            "invalid_json": p_invalid_json,
            "invalid_json_rate": round(safe_div(p_invalid_json, p_total), 4),
            "invalid_schema": p_invalid_schema,
            "entity_name_mismatch": p_entity_mismatch,
            "semantic_role_acc": round(safe_div(p_role_match, p_total), 4),
            "total_input_cols": p_total_cols,
            "omitted_cols": p_omitted_cols,
            "duplicate_cols": p_duplicate_cols,
            "hallucinated_cols": p_hallucinated_cols,
            "hallucinated_col_rate": round(safe_div(p_hallucinated_cols, p_total_pred_decisions), 4),
            "invalid_enum_items": p_invalid_enum_items,
            "unsafe_pk_partial_mask": p_unsafe_pk_partial_mask,
            "hallucinated_tombstones": p_hallucinated_tombstones,
            "total_pred_tombstones": p_total_pred_tombstones,
            "guardrail_category_acc": round(safe_div(p_cat_match, p_total_cols), 4),
            "target_type_acc": round(safe_div(p_type_match, p_total_cols), 4),
            "pii": {
                "tp": p_pii_tp,
                "fp": p_pii_fp,
                "fn": p_pii_fn,
                **prf1(p_pii_tp, p_pii_fp, p_pii_fn),
                "strategy_exact_acc": round(safe_div(p_pii_strat_match, p_pii_strat_total), 4),
            },
            "fk": {
                "tp": p_fk_tp,
                "fp": p_fk_fp,
                "fn": p_fk_fn,
                **prf1(p_fk_tp, p_fk_fp, p_fk_fn),
                "hallucinated_fks": p_hallucinated_fks,
                "total_pred_fks": p_total_pred_fks,
                "duplicate_fks": p_duplicate_fks,
            },
            "avg_latency_sec": round(statistics.mean(p_latencies), 3) if p_latencies else 0.0,
            "p95_latency_sec": p95(p_latencies),
        },
        "reflexion": {
            "examples": r_total,
            "request_errors": r_req_err,
            "invalid_json": r_invalid_json,
            "invalid_json_rate": round(safe_div(r_invalid_json, r_total), 4),
            "invalid_schema": r_invalid_schema,
            "total_gt_fixes": r_total_gt_fixes,
            "omitted_fixes": r_omitted_fixes,
            "total_pred_fixes": r_total_pred_fixes,
            "hallucinated_targets": r_hallucinated_targets,
            "invalid_action_enum": r_invalid_action_enum,
            "action_acc": round(safe_div(r_action_match, r_total_gt_fixes), 4),
            "unsafe_coercions": r_unsafe_coercions,
            "unsafe_coercion_rate": round(safe_div(r_unsafe_coercions, r_keep_quarantined_gt), 4),
            "keep_quarantined_gt": r_keep_quarantined_gt,
            "hallucinated_tombstones": r_hallucinated_tombstones,
            "total_pred_tombstones": r_total_pred_tombstones,
            "top_confusions": dict(r_confusions.most_common(10)),
            "avg_latency_sec": round(statistics.mean(r_latencies), 3) if r_latencies else 0.0,
            "p95_latency_sec": p95(r_latencies),
        },
        "error_samples": error_samples,
    }


def print_comparison_table(results: list[dict[str, Any]]) -> None:
    models = [r["model"] for r in results]
    col_w = max(20, max((len(m) for m in models), default=20))
    header = f"{'Metric':<34} | " + " | ".join(f"{m:^{col_w}}" for m in models)
    sep = "-" * len(header)

    def row(label: str, getter) -> str:
        vals = [str(getter(r)) for r in results]
        return f"{label:<34} | " + " | ".join(f"{v:^{col_w}}" for v in vals)

    print("\n" + sep)
    print(header)
    print(sep)
    print(row("Profiler Examples", lambda r: r["profiler"]["examples"]))
    print(row("Profiler Invalid JSON", lambda r: f"{r['profiler']['invalid_json']} ({r['profiler']['invalid_json_rate']*100:.1f}%)"))
    print(row("Profiler Invalid Schema", lambda r: r["profiler"]["invalid_schema"]))
    print(row("Hallucinated Columns", lambda r: r["profiler"]["hallucinated_cols"]))
    print(row("Omitted Columns", lambda r: r["profiler"]["omitted_cols"]))
    print(row("Hallucinated FKs (not in cand.)", lambda r: r["profiler"]["fk"]["hallucinated_fks"]))
    print(row("Hallucinated Tombstones (Prof.)", lambda r: r["profiler"]["hallucinated_tombstones"]))
    print(row("Unsafe PK PARTIAL_MASK", lambda r: r["profiler"]["unsafe_pk_partial_mask"]))
    print(row("Invalid Enum / Type Items", lambda r: r["profiler"]["invalid_enum_items"]))
    print(row("PII F1 (P / R)", lambda r: f"{r['profiler']['pii']['f1']:.3f} ({r['profiler']['pii']['precision']:.2f}/{r['profiler']['pii']['recall']:.2f})"))
    print(row("PII Strategy Exact Acc", lambda r: f"{r['profiler']['pii']['strategy_exact_acc']*100:.1f}%"))
    print(row("FK F1 (P / R)", lambda r: f"{r['profiler']['fk']['f1']:.3f} ({r['profiler']['fk']['precision']:.2f}/{r['profiler']['fk']['recall']:.2f})"))
    print(row("Guardrail Category Acc", lambda r: f"{r['profiler']['guardrail_category_acc']*100:.1f}%"))
    print(row("Target Type Acc", lambda r: f"{r['profiler']['target_type_acc']*100:.1f}%"))
    print(row("Profiler Avg / p95 Latency (s)", lambda r: f"{r['profiler']['avg_latency_sec']:.2f} / {r['profiler']['p95_latency_sec']:.2f}"))
    print(sep)
    print(row("Reflexion Examples", lambda r: r["reflexion"]["examples"]))
    print(row("Reflexion Invalid JSON", lambda r: f"{r['reflexion']['invalid_json']} ({r['reflexion']['invalid_json_rate']*100:.1f}%)"))
    print(row("Reflexion Invalid Schema", lambda r: r["reflexion"]["invalid_schema"]))
    print(row("Hallucinated Fix Targets", lambda r: r["reflexion"]["hallucinated_targets"]))
    print(row("Invalid Action Enums", lambda r: r["reflexion"]["invalid_action_enum"]))
    print(row("Hallucinated Tombstones (Refl.)", lambda r: r["reflexion"]["hallucinated_tombstones"]))
    print(row("UNSAFE Coercions (should keep)", lambda r: f"{r['reflexion']['unsafe_coercions']}/{r['reflexion']['keep_quarantined_gt']} ({r['reflexion']['unsafe_coercion_rate']*100:.1f}%)"))
    print(row("Reflexion Action Exact Acc", lambda r: f"{r['reflexion']['action_acc']*100:.1f}%"))
    print(row("Reflexion Avg / p95 Latency (s)", lambda r: f"{r['reflexion']['avg_latency_sec']:.2f} / {r['reflexion']['p95_latency_sec']:.2f}"))
    print(sep)

    for r in results:
        confs = r["reflexion"]["top_confusions"]
        if confs:
            print(f"\nTop Reflexion Confusions — {r['model']}:")
            for k, v in confs.items():
                print(f"  {v:>3}x  {k}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate Component 2 Ollama models on c2_val.jsonl.")
    parser.add_argument("--val-file", type=str, default=str(DEFAULT_VAL_PATH))
    parser.add_argument("--models", nargs="+", default=["nexus-c2-3b:latest", "qwen2.5-coder:3b"])
    parser.add_argument("--base-url", type=str, default="http://127.0.0.1:11434")
    parser.add_argument("--num-ctx", type=int, default=4096)
    parser.add_argument("--timeout", type=float, default=120.0)
    parser.add_argument("--task", choices=["all", "profiler", "reflexion"], default="all")
    parser.add_argument("--limit", type=int, default=None, help="Limit total examples for quick smoke test")
    parser.add_argument("--out", type=str, default=str(DEFAULT_OUT_PATH))
    parser.add_argument("--max-samples", type=int, default=30, help="Error samples saved per model")
    parser.add_argument("--no-warmup", action="store_true")
    parser.add_argument(
        "--mask-reflexion-shapes",
        action="store_true",
        help="Transform Reflexion top_shapes with to_format_shape() to measure runtime train-inference shift",
    )
    args = parser.parse_args()

    base_url = args.base_url.rstrip("/")
    val_path = Path(args.val_file)
    if not val_path.exists():
        raise FileNotFoundError(f"Validation file not found: {val_path}")

    examples = load_val_examples(val_path, args.task, args.limit)
    n_prof = sum(1 for e in examples if e["task"] == "profiler")
    n_refl = sum(1 for e in examples if e["task"] == "reflexion")
    print(f"Loaded {len(examples)} examples from {val_path.name} (profiler={n_prof}, reflexion={n_refl})")

    valid_enums = collect_valid_enums(examples)
    shape_fn = load_optional_shape_fn() if args.mask_reflexion_shapes else None

    with httpx.Client(timeout=args.timeout) as client:
        tags_resp = client.get(f"{base_url}/api/tags")
        tags_resp.raise_for_status()
        installed = [str(m.get("name", "")) for m in tags_resp.json().get("models", [])]
        missing = [m for m in args.models if not model_available(m, installed)]
        if missing:
            raise RuntimeError(f"Missing Ollama model(s) on {base_url}: {missing}. Installed: {installed}")

        results: list[dict[str, Any]] = []
        for model in args.models:
            res = evaluate_model(
                client=client,
                base_url=base_url,
                model=model,
                examples=examples,
                valid_enums=valid_enums,
                num_ctx=args.num_ctx,
                max_samples=args.max_samples,
                shape_fn=shape_fn,
                do_warmup=not args.no_warmup,
            )
            results.append(res)

    print_comparison_table(results)

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    report = {
        "val_file": str(val_path.resolve()),
        "task_filter": args.task,
        "limit": args.limit,
        "mask_reflexion_shapes": bool(shape_fn is not None),
        "examples_evaluated": len(examples),
        "results": results,
    }
    out_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nSaved detailed report & error samples -> {out_path}")


if __name__ == "__main__":
    main()