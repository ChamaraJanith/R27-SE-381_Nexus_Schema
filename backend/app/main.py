"""
FastAPI entrypoint exposing REST endpoints for health checks, migration job
lifecycle, HITL quarantine resolution, and WebSocket live telemetry streaming.
"""

from __future__ import annotations

import asyncio
import base64
import binascii
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from uuid import uuid4
from fastapi import Depends, FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.core.upload_router import router as upload_router
from app.core.config import settings
from app.core.database import (
    MigrationJobModel,
    QuarantineRecordModel,
    check_metadata_db_health,
    get_db,
    init_metadata_db,
)
from app.core.orchestrator import run_migration_pipeline
from app.core.schemas import (
    JobSnapshotResponse,
    QuarantineRecordSchema,
    QuarantineResolveRequest,
    StartMigrationRequest,
)
from app.core.ws_manager import telemetry_manager
from app.core.infra_router import router as infra_router
from app.core.deploy_router import router as deploy_router

logger = logging.getLogger(__name__)

# Retain strong references to background tasks so GC cannot cancel running pipelines.
_active_tasks: set[asyncio.Task[Any]] = set()


def _format_db_error_detail(exc: Exception) -> str:
    """Return a plain-English reason first, followed by the underlying technical error log."""
    raw = str(exc).splitlines()[0].strip()
    lower = raw.lower()
    if "connection refused" in lower or "10061" in lower:
        reason = (
            "Metadata database (nexus_postgres) is currently stopped on the Azure VM. "
            "Open 'VM Engines (7)' and turn ON PostgreSQL 16."
        )
    elif "timeout" in lower or "timed out" in lower or "10060" in lower:
        reason = (
            "Azure VM (100.89.18.35) is unreachable. "
            "Open 'Azure VM' in the header to start the VM and ensure Tailscale VPN is connected."
        )
    else:
        reason = "Cannot connect to the metadata database (nexus_postgres)."
    return f"{reason} | Error log: {raw}"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize `nexus_metadata` schema tables on startup without crashing if VM/DB is offline."""
    try:
        init_metadata_db()
    except Exception as exc:
        logger.warning(
            "Startup notice: %s",
            _format_db_error_detail(exc),
        )
    yield


app = FastAPI(
    title="NEXUS Agentic Bi-Directional DB Migrator API",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(infra_router)
app.include_router(deploy_router)
@app.get("/api/v1/health")
def health_check():
    """Probe PostgreSQL `nexus_metadata` connectivity and return service health."""
    try:
        check_metadata_db_health()
        return {"status": "ok", "metadata_db": "connected"}
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail=_format_db_error_detail(exc),
        ) from exc

app.include_router(upload_router)

_ALLOWED_DUMP_EXTENSIONS = {".sql", ".json", ".csv", ".cql", ".cypher", ".dump", ".txt", ".bson", ".rdb"}
_MAX_DUMP_BYTES = 25 * 1024 * 1024
_UPLOAD_DIR = Path(__file__).resolve().parents[1] / "uploads"


class DumpUploadRequest(BaseModel):
    """Base64-encoded offline schema/data dump payload uploaded from the Setup UI."""
    filename: str
    content_base64: str


@app.post("/api/v1/migrations/upload-dump")
def upload_offline_dump(payload: DumpUploadRequest):
    """Persist an uploaded offline dump file into `backend/uploads/` and return its server path."""
    safe_name = Path(payload.filename).name.strip()
    if not safe_name:
        raise HTTPException(status_code=400, detail="Filename is required.")

    ext = Path(safe_name).suffix.lower()
    if ext not in _ALLOWED_DUMP_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported dump file extension '{ext or 'none'}'. Allowed: {', '.join(sorted(_ALLOWED_DUMP_EXTENSIONS))}",
        )

    try:
        raw_bytes = base64.b64decode(payload.content_base64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Invalid base64 file payload: {exc}") from exc

    if len(raw_bytes) > _MAX_DUMP_BYTES:
        raise HTTPException(status_code=413, detail="Uploaded dump exceeds the 25 MB limit.")

    _UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    dest_path = _UPLOAD_DIR / f"{uuid4().hex[:8]}_{safe_name}"
    dest_path.write_bytes(raw_bytes)
    return {
        "filename": safe_name,
        "path": str(dest_path),
        "size_bytes": len(raw_bytes),
    }


@app.post("/api/v1/migrations/start")
async def start_migration(
    payload: StartMigrationRequest,
    db: Session = Depends(get_db),
):
    """Persist a new migration job and launch the LangGraph pipeline asynchronously."""
    job_id = str(uuid4())
    job_record = MigrationJobModel(
        job_id=job_id,
        direction=payload.direction,
        sql_engine=payload.sql_engine,
        nosql_engine=payload.nosql_engine,
        ingestion_mode=payload.ingestion_mode,
        source_endpoint=payload.source_endpoint,
        target_endpoint=payload.target_endpoint,
        privacy_mode=payload.privacy_mode,
        status="INITIALIZED",
    )
    db.add(job_record)
    db.commit()

    task = asyncio.create_task(run_migration_pipeline(job_id, payload))
    _active_tasks.add(task)
    task.add_done_callback(_active_tasks.discard)

    return {"job_id": job_id}


@app.get("/api/v1/migrations/{job_id}", response_model=JobSnapshotResponse)
def get_job_snapshot(job_id: str, db: Session = Depends(get_db)):
    """Return full job status, IR graph, C2 rules, quarantine rows, and audit metrics."""
    job = db.get(MigrationJobModel, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail=f"Migration job '{job_id}' not found.")

    q_rows = db.scalars(
        select(QuarantineRecordModel).where(QuarantineRecordModel.job_id == job_id)
    ).all()

    quarantine_list = [
        QuarantineRecordSchema(
            quarantine_id=row.quarantine_id,
            job_id=row.job_id,
            entity_path=row.entity_path,
            raw_payload=row.raw_payload,
            conflict_reason=row.conflict_reason,
            suggested_fix=row.suggested_fix,
            confidence_score=row.confidence_score,
            resolution_status=row.resolution_status,  # type: ignore[arg-type]
        )
        for row in q_rows
    ]

    return JobSnapshotResponse(
        job_id=job.job_id,
        status=job.status,  # type: ignore[arg-type]
        ir_graph=job.ir_graph_json,  # type: ignore[arg-type]
        c2_rules=job.c2_rules_json,  # type: ignore[arg-type]
        quarantine_records=quarantine_list,
        audit_report=job.audit_report_json,  # type: ignore[arg-type]
    )


@app.patch("/api/v1/c2/quarantine/{quarantine_id}", response_model=QuarantineRecordSchema)
def resolve_quarantine_record(
    quarantine_id: str,
    body: QuarantineResolveRequest,
    db: Session = Depends(get_db),
):
    """Persist a Human-in-the-Loop approval or rejection for a quarantined record."""
    record = db.get(QuarantineRecordModel, quarantine_id)
    if record is None:
        raise HTTPException(
            status_code=404,
            detail=f"Quarantine record '{quarantine_id}' not found.",
        )

    record.resolution_status = body.resolution_status
    if body.corrected_payload is not None:
        record.corrected_payload_json = body.corrected_payload

    db.commit()
    db.refresh(record)

    return QuarantineRecordSchema(
        quarantine_id=record.quarantine_id,
        job_id=record.job_id,
        entity_path=record.entity_path,
        raw_payload=record.raw_payload,
        conflict_reason=record.conflict_reason,
        suggested_fix=record.suggested_fix,
        confidence_score=record.confidence_score,
        resolution_status=record.resolution_status,  # type: ignore[arg-type]
    )


@app.websocket("/ws/jobs/{job_id}")
async def job_telemetry_ws(websocket: WebSocket, job_id: str):
    """Stream real-time LangGraph telemetry frames for `job_id` until client disconnect."""
    await telemetry_manager.connect(job_id, websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        telemetry_manager.disconnect(job_id, websocket)