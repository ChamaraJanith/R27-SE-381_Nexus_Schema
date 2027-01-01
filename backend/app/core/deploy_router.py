"""
Live Target Deployment & Artifact Export Router.

Supports:
1. Streaming converted JSON artifacts directly to Chrome with semantic filenames
   (`<input_name>_Translated_into_<target_db>.json`).
2. Dry-run pre-flight validation (`POST /api/v1/deploy/validate`) against MongoDB / Atlas.
3. Guarded BSON deployment (`POST /api/v1/deploy/execute`) with Decimal128 & ISODate
   conversion, batching, idempotent upsert/create-only/drop-replace modes, index
   creation, SSRF & credential-redaction safeguards, and post-deploy verification.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import ipaddress
import json
from pathlib import Path
import re
from typing import Any, Literal
from urllib.parse import urlparse

from bson import Decimal128, json_util
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from pymongo import MongoClient, UpdateOne
from pymongo.errors import OperationFailure, PyMongoError, ServerSelectionTimeoutError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import MigrationJobModel, QuarantineRecordModel, get_db

router = APIRouter(tags=["Live Deploy & Export"])

_OUTPUT_DIR = Path(__file__).resolve().parents[2] / "data" / "output"
_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_ISO_DATETIME_RE = re.compile(
    r"^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$"
)
_CRED_URI_RE = re.compile(r"(mongodb(?:\+srv)?://)([^:/@\s]+):([^@\s]+)@", re.IGNORECASE)
_SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._-]+")
_BATCH_SIZE = 500
_MAX_UPLOAD_PAYLOAD_BYTES = 50 * 1024 * 1024  # 50 MiB


DeployMode = Literal["create_only", "upsert", "drop_replace"]


class DeployValidateRequest(BaseModel):
    """Dry-run pre-flight request against a MongoDB / MongoDB Atlas cluster."""
    connection_uri: str = Field(..., min_length=10)
    database_name: str = Field(..., min_length=1, max_length=64)
    job_id: str | None = None
    collections_payload: dict[str, list[dict[str, Any]]] | None = None
    unhandled_payload: list[dict[str, Any]] | None = None
    include_unhandled: bool = True


class CollectionPreflightInfo(BaseModel):
    name: str
    incoming_rows: int
    exists_in_target: bool
    existing_rows: int


class DeployValidateResponse(BaseModel):
    ok: bool
    server_version: str
    database_name: str
    existing_collections: list[str]
    collections: list[CollectionPreflightInfo]
    total_incoming_rows: int
    estimated_kb: float
    warning: str | None = None


class DeployExecuteRequest(BaseModel):
    """Live BSON deployment request with safety mode and optional pre-push polish."""
    connection_uri: str = Field(..., min_length=10)
    database_name: str = Field(..., min_length=1, max_length=64)
    mode: DeployMode = "create_only"
    confirm_drop: bool = False
    job_id: str | None = None
    collections_payload: dict[str, list[dict[str, Any]]] | None = None
    unhandled_payload: list[dict[str, Any]] | None = None
    include_unhandled: bool = True
    cast_numeric_ids: bool = True
    parse_nested_json: bool = True


class CollectionDeploySummary(BaseModel):
    name: str
    expected_rows: int
    loaded_rows: int
    inserted_or_upserted: int
    skipped_existing: bool = False
    indexes_created: list[str] = Field(default_factory=list)
    verified_decimal128_fields: int = 0
    verified_isodate_fields: int = 0


class DeployExecuteResponse(BaseModel):
    ok: bool
    database_name: str
    mode: DeployMode
    total_expected_rows: int
    total_loaded_rows: int
    verified_exact_match: bool
    collections: list[CollectionDeploySummary]


def _redact_uri(text: str) -> str:
    """Strip MongoDB username/password from error messages and logs."""
    return _CRED_URI_RE.sub(r"\1***:***@", text)


def _sanitize_filename_part(raw: str, fallback: str) -> str:
    cleaned = _SAFE_FILENAME_RE.sub("_", raw.strip()).strip("._-")
    return cleaned or fallback


def _build_download_filename(job: MigrationJobModel | None, job_id: str) -> str:
    if job is None:
        return f"nexus_{job_id[:8]}_Translated_into_output.json"

    raw_src = (job.source_endpoint or "").strip()
    if raw_src:
        stem = Path(raw_src.replace("\\", "/")).stem
    else:
        stem = job.sql_engine if job.direction == "SQL_TO_NOSQL" else job.nosql_engine

    target_db = job.nosql_engine if job.direction == "SQL_TO_NOSQL" else job.sql_engine
    safe_src = _sanitize_filename_part(stem, "dataset")
    safe_tgt = _sanitize_filename_part(target_db, "target")
    return f"{safe_src}_Translated_into_{safe_tgt}.json"


def _validate_mongo_uri(uri: str) -> str:
    """Validate MongoDB scheme and block cloud metadata / link-local SSRF targets."""
    clean = uri.strip()
    if not (clean.startswith("mongodb://") or clean.startswith("mongodb+srv://")):
        raise HTTPException(
            status_code=400,
            detail="Connection string must start with 'mongodb://' or 'mongodb+srv://'.",
        )

    parsed = urlparse(clean.replace("mongodb+srv://", "https://").replace("mongodb://", "http://"))
    host_part = (parsed.hostname or "").strip().lower()
    if not host_part:
        raise HTTPException(status_code=400, detail="Invalid MongoDB connection string host.")

    # Block cloud metadata / link-local / unspecified addresses (SSRF protection).
    try:
        ip_obj = ipaddress.ip_address(host_part)
        if ip_obj.is_link_local or ip_obj.is_unspecified or str(ip_obj) == "169.254.169.254":
            raise HTTPException(
                status_code=403,
                detail="Target host is blocked by SSRF security policy (link-local/metadata IP).",
            )
    except ValueError:
        if host_part in {"metadata.google.internal", "metadata"}:
            raise HTTPException(
                status_code=403,
                detail="Target host is blocked by SSRF security policy.",
            )

    return clean


def _load_artifact_collections(
    *,
    job_id: str | None,
    collections_payload: dict[str, list[dict[str, Any]]] | None,
    unhandled_payload: list[dict[str, Any]] | None,
    include_unhandled: bool,
    db: Session,
) -> tuple[dict[str, list[dict[str, Any]]], dict[str, set[str]], dict[str, list[str]], dict[str, set[str]]]:
    """
    Load migrated collections either from disk (`{job_id}_migrated.json`) or an uploaded
    JSON payload, and extract C2 ISODate columns, PKs, and FK columns when job metadata exists.
    Returns `(collections, isodate_cols, pk_map, fk_cols)`.
    """
    isodate_cols: dict[str, set[str]] = {}
    pk_map: dict[str, list[str]] = {}
    fk_cols: dict[str, set[str]] = {}

    if job_id:
        job = db.get(MigrationJobModel, job_id)
        if job is not None:
            for rule in job.c2_rules_json or []:
                ent = str(rule.get("entity", ""))
                col = str(rule.get("column", ""))
                if ent and col and rule.get("target_type") == "ISODate":
                    isodate_cols.setdefault(ent, set()).add(col)

            ir_graph = job.ir_graph_json or {}
            for ent_node in ir_graph.get("entities", []):
                name = str(ent_node.get("name", ""))
                pks = [str(p) for p in ent_node.get("primary_keys", []) if p]
                if name and pks:
                    pk_map[name] = pks

            for edge in ir_graph.get("edges", []):
                src = str(edge.get("source_entity", ""))
                label = str(edge.get("label", ""))
                if src and "->" in label:
                    fk_col = label.split("->", 1)[0].strip()
                    if fk_col:
                        fk_cols.setdefault(src, set()).add(fk_col)

    if collections_payload is not None:
        raw_text = json.dumps(collections_payload, default=str)
        if len(raw_text.encode("utf-8")) > _MAX_UPLOAD_PAYLOAD_BYTES:
            raise HTTPException(status_code=413, detail="Uploaded JSON exceeds the 50 MiB limit.")
        # Re-parse with bson.json_util so {"$numberDecimal": "..."} becomes Decimal128.
        parsed = json_util.loads(raw_text)
        if include_unhandled and unhandled_payload:
            parsed["nexus_unhandled"] = json_util.loads(json.dumps(unhandled_payload, default=str))
            pk_map["nexus_unhandled"] = ["entity_path"]
            fk_cols["nexus_unhandled"] = {"source_entity", "resolution_status"}
        return parsed, isodate_cols, pk_map, fk_cols

    if not job_id:
        raise HTTPException(
            status_code=400,
            detail="Provide either a completed job_id or an uploaded converted .json payload.",
        )

    artifact_path = _OUTPUT_DIR / f"{job_id}_migrated.json"
    if not artifact_path.is_file():
        raise HTTPException(
            status_code=404,
            detail=f"Converted artifact for job '{job_id}' was not found on disk.",
        )

    parsed_file = json_util.loads(artifact_path.read_text(encoding="utf-8"))
    collections = parsed_file.get("collections") if isinstance(parsed_file, dict) else None
    if not isinstance(collections, dict):
        raise HTTPException(
            status_code=400,
            detail="Invalid converted artifact format: expected top-level 'collections' object.",
        )

    if include_unhandled:
        unhandled_rows = parsed_file.get("unhandled") if isinstance(parsed_file, dict) else None
        if not unhandled_rows:
            # Backwards compatibility for jobs completed before `unhandled` was written to JSON.
            q_rows = db.scalars(
                select(QuarantineRecordModel).where(QuarantineRecordModel.job_id == job_id)
            ).all()
            if q_rows:
                unhandled_rows = [
                    {
                        "source_entity": r.entity_path.split(".", 1)[0],
                        "entity_path": r.entity_path,
                        "ai_reason": r.conflict_reason,
                        "suggested_fix": r.suggested_fix,
                        "confidence_score": r.confidence_score,
                        "resolution_status": r.resolution_status,
                        "document": json.loads(r.raw_payload) if r.raw_payload else {},
                    }
                    for r in q_rows
                ]
        if isinstance(unhandled_rows, list) and unhandled_rows:
            collections["nexus_unhandled"] = unhandled_rows
            pk_map["nexus_unhandled"] = ["entity_path"]
            fk_cols["nexus_unhandled"] = {"source_entity", "resolution_status"}

    return collections, isodate_cols, pk_map, fk_cols


def _try_parse_iso_datetime(val: str) -> datetime | None:
    s = val.strip()
    if _ISO_DATE_RE.match(s):
        try:
            d = datetime.strptime(s, "%Y-%m-%d")
            return d.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    if _ISO_DATETIME_RE.match(s):
        try:
            norm = s.replace(" ", "T")
            if norm.endswith("Z"):
                norm = norm[:-1] + "+00:00"
            dt = datetime.fromisoformat(norm)
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


def _prepare_document(
    doc: dict[str, Any],
    *,
    iso_cols: set[str],
    id_cols: set[str],
    cast_numeric_ids: bool,
    parse_nested_json: bool,
) -> dict[str, Any]:
    """Convert ISODate strings to UTC `datetime`, cast numeric IDs, and parse JSONB strings."""
    out: dict[str, Any] = {}
    for key, val in doc.items():
        if isinstance(val, str):
            stripped = val.strip()
            if key in iso_cols or _ISO_DATETIME_RE.match(stripped):
                parsed_dt = _try_parse_iso_datetime(stripped)
                if parsed_dt is not None:
                    out[key] = parsed_dt
                    continue

            if cast_numeric_ids and key in id_cols and stripped.isdigit():
                out[key] = int(stripped)
                continue

            if parse_nested_json and (
                (stripped.startswith("{") and stripped.endswith("}"))
                or (stripped.startswith("[") and stripped.endswith("]"))
            ):
                try:
                    out[key] = json.loads(stripped)
                    continue
                except Exception:
                    pass

        out[key] = val
    return out


def _translate_mongo_error(exc: Exception) -> HTTPException:
    raw = _redact_uri(str(exc))
    if isinstance(exc, ServerSelectionTimeoutError):
        return HTTPException(
            status_code=504,
            detail=(
                "Could not reach MongoDB / Atlas cluster (connection timed out). "
                "If using MongoDB Atlas, verify your IP address is allowed in Network Access (IP Access List). "
                f"| Error log: {raw[:240]}"
            ),
        )
    if isinstance(exc, OperationFailure):
        return HTTPException(
            status_code=401,
            detail=(
                "MongoDB rejected authentication or database command. "
                "Check your username, password, and target database permissions. "
                f"| Error log: {raw[:240]}"
            ),
        )
    return HTTPException(status_code=502, detail=f"MongoDB error: {raw[:300]}")


@router.get("/api/v1/migrations/{job_id}/download")
def download_migrated_artifact(
    job_id: str,
    delete_after: bool = Query(default=False),
    db: Session = Depends(get_db),
):
    """Download the converted JSON artifact via Chrome with `<source>_Translated_into_<target>.json`."""
    artifact_path = _OUTPUT_DIR / f"{job_id}_migrated.json"
    if not artifact_path.is_file():
        raise HTTPException(
            status_code=404,
            detail=f"Converted output for job '{job_id}' is not available on disk.",
        )

    job = db.get(MigrationJobModel, job_id)
    filename = _build_download_filename(job, job_id)
    payload_bytes = artifact_path.read_bytes()

    if delete_after:
        try:
            artifact_path.unlink()
        except OSError:
            pass

    return Response(
        content=payload_bytes,
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Suggested-Filename": filename,
        },
    )


def _validate_sync(
    uri: str,
    database_name: str,
    collections: dict[str, list[dict[str, Any]]],
) -> DeployValidateResponse:
    client = MongoClient(uri, serverSelectionTimeoutMS=5000, connectTimeoutMS=5000)
    try:
        client.admin.command("ping")
        build_info = client.admin.command("buildInfo")
        server_version = str(build_info.get("version", "unknown"))

        target_db = client[database_name]
        existing_colls = sorted(target_db.list_collection_names())
        existing_set = set(existing_colls)

        preflight: list[CollectionPreflightInfo] = []
        total_rows = 0
        non_empty_collisions: list[str] = []

        for coll_name, docs in collections.items():
            incoming = len(docs) if isinstance(docs, list) else 0
            total_rows += incoming
            exists = coll_name in existing_set
            existing_rows = target_db[coll_name].count_documents({}) if exists else 0
            if exists and existing_rows > 0:
                non_empty_collisions.append(f"{coll_name} ({existing_rows} docs)")
            preflight.append(
                CollectionPreflightInfo(
                    name=coll_name,
                    incoming_rows=incoming,
                    exists_in_target=exists,
                    existing_rows=existing_rows,
                )
            )

        est_kb = round(len(json_util.dumps(collections).encode("utf-8")) / 1024.0, 1)
        warning = (
            f"Target database '{database_name}' already contains data in: {', '.join(non_empty_collisions)}. "
            "Use 'Append / Upsert' or 'Drop & Replace' if you want to write into existing collections."
            if non_empty_collisions
            else None
        )
        return DeployValidateResponse(
            ok=True,
            server_version=server_version,
            database_name=database_name,
            existing_collections=existing_colls,
            collections=preflight,
            total_incoming_rows=total_rows,
            estimated_kb=est_kb,
            warning=warning,
        )
    finally:
        client.close()


@router.post("/api/v1/deploy/validate", response_model=DeployValidateResponse)
async def validate_mongo_deploy(
    payload: DeployValidateRequest,
    db: Session = Depends(get_db),
) -> DeployValidateResponse:
    """Test MongoDB / Atlas connectivity and inspect existing collections without writing."""
    uri = _validate_mongo_uri(payload.connection_uri)
    collections, _, _, _ = _load_artifact_collections(
        job_id=payload.job_id,
        collections_payload=payload.collections_payload,
        unhandled_payload=payload.unhandled_payload,
        include_unhandled=payload.include_unhandled,
        db=db,
    )
    try:
        return await asyncio.to_thread(
            _validate_sync, uri, payload.database_name.strip(), collections
        )
    except (ServerSelectionTimeoutError, OperationFailure, PyMongoError) as exc:
        raise _translate_mongo_error(exc) from exc


def _execute_sync(
    uri: str,
    database_name: str,
    mode: DeployMode,
    confirm_drop: bool,
    collections: dict[str, list[dict[str, Any]]],
    isodate_cols: dict[str, set[str]],
    pk_map: dict[str, list[str]],
    fk_cols: dict[str, set[str]],
    cast_numeric_ids: bool,
    parse_nested_json: bool,
) -> DeployExecuteResponse:
    if mode == "drop_replace" and not confirm_drop:
        raise HTTPException(
            status_code=400,
            detail="Drop & Replace mode requires explicit confirmation (confirm_drop=true).",
        )

    client = MongoClient(uri, serverSelectionTimeoutMS=5000, connectTimeoutMS=5000)
    try:
        client.admin.command("ping")
        target_db = client[database_name]
        existing_set = set(target_db.list_collection_names())

        summaries: list[CollectionDeploySummary] = []
        total_expected = 0
        total_loaded = 0

        for coll_name, raw_docs in collections.items():
            if not isinstance(raw_docs, list):
                continue
            expected = len(raw_docs)
            total_expected += expected

            pks = pk_map.get(coll_name, [])
            fks = fk_cols.get(coll_name, set())
            id_cols = set(pks) | fks
            iso_cols = isodate_cols.get(coll_name, set())

            prepared = [
                _prepare_document(
                    d,
                    iso_cols=iso_cols,
                    id_cols=id_cols,
                    cast_numeric_ids=cast_numeric_ids,
                    parse_nested_json=parse_nested_json,
                )
                for d in raw_docs
                if isinstance(d, dict)
            ]

            coll = target_db[coll_name]
            already_has_docs = (
                coll_name in existing_set and coll.count_documents({}) > 0
            )

            if mode == "create_only" and already_has_docs:
                loaded_now = coll.count_documents({})
                total_loaded += loaded_now
                summaries.append(
                    CollectionDeploySummary(
                        name=coll_name,
                        expected_rows=expected,
                        loaded_rows=loaded_now,
                        inserted_or_upserted=0,
                        skipped_existing=True,
                    )
                )
                continue

            if mode == "drop_replace" and coll_name in existing_set:
                coll.drop()

            written = 0
            if mode == "upsert" and pks:
                for idx in range(0, len(prepared), _BATCH_SIZE):
                    batch = prepared[idx : idx + _BATCH_SIZE]
                    ops = [
                        UpdateOne(
                            {pk: doc[pk] for pk in pks if pk in doc},
                            {"$set": doc},
                            upsert=True,
                        )
                        for doc in batch
                        if all(pk in doc for pk in pks)
                    ]
                    if ops:
                        res = coll.bulk_write(ops, ordered=False)
                        written += res.upserted_count + res.modified_count + res.matched_count
            else:
                for idx in range(0, len(prepared), _BATCH_SIZE):
                    batch = prepared[idx : idx + _BATCH_SIZE]
                    if batch:
                        res = coll.insert_many(batch, ordered=False)
                        written += len(res.inserted_ids)

            # Create helpful indexes on PKs & FKs
            created_indexes: list[str] = []
            for pk in pks:
                try:
                    coll.create_index([(pk, 1)], unique=True)
                    created_indexes.append(f"{pk} (unique)")
                except PyMongoError:
                    pass
            for fk in sorted(fks):
                try:
                    coll.create_index([(fk, 1)])
                    created_indexes.append(fk)
                except PyMongoError:
                    pass

            # Post-deploy live verification directly from MongoDB / Atlas
            loaded_count = coll.count_documents({})
            total_loaded += loaded_count
            sample_doc = coll.find_one() or {}
            dec_count = sum(1 for v in sample_doc.values() if isinstance(v, Decimal128))
            date_count = sum(1 for v in sample_doc.values() if isinstance(v, datetime))

            summaries.append(
                CollectionDeploySummary(
                    name=coll_name,
                    expected_rows=expected,
                    loaded_rows=loaded_count,
                    inserted_or_upserted=written,
                    skipped_existing=False,
                    indexes_created=created_indexes,
                    verified_decimal128_fields=dec_count,
                    verified_isodate_fields=date_count,
                )
            )

        return DeployExecuteResponse(
            ok=True,
            database_name=database_name,
            mode=mode,
            total_expected_rows=total_expected,
            total_loaded_rows=total_loaded,
            verified_exact_match=(total_expected == total_loaded),
            collections=summaries,
        )
    finally:
        client.close()


@router.post("/api/v1/deploy/execute", response_model=DeployExecuteResponse)
async def execute_mongo_deploy(
    payload: DeployExecuteRequest,
    db: Session = Depends(get_db),
) -> DeployExecuteResponse:
    """Push converted BSON documents (Decimal128 + ISODate) into MongoDB / Atlas and verify."""
    uri = _validate_mongo_uri(payload.connection_uri)
    collections, isodate_cols, pk_map, fk_cols = _load_artifact_collections(
        job_id=payload.job_id,
        collections_payload=payload.collections_payload,
        unhandled_payload=payload.unhandled_payload,
        include_unhandled=payload.include_unhandled,
        db=db,
    )
    try:
        return await asyncio.to_thread(
            _execute_sync,
            uri,
            payload.database_name.strip(),
            payload.mode,
            payload.confirm_drop,
            collections,
            isodate_cols,
            pk_map,
            fk_cols,
            payload.cast_numeric_ids,
            payload.parse_nested_json,
        )
    except HTTPException:
        raise
    except (ServerSelectionTimeoutError, OperationFailure, PyMongoError) as exc:
        raise _translate_mongo_error(exc) from exc
