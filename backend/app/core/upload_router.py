from __future__ import annotations

import hashlib
import re
import shutil
import uuid
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from app.core.database import UploadedDatasetModel, get_db

router = APIRouter(prefix="/api/v1/uploads", tags=["Dataset Uploads"])

BACKEND_DIR = Path(__file__).resolve().parents[2]
UPLOADS_DIR = BACKEND_DIR / "data" / "uploads"

ALLOWED_EXTENSIONS = {".sql", ".json", ".jsonl", ".csv"}
MAX_UPLOAD_BYTES = 200 * 1024 * 1024  # 200 MiB safety cap
CHUNK_SIZE = 1024 * 1024  # 1 MiB streaming chunks

SAFE_NAME_RE = re.compile(r"[^a-zA-Z0-9._-]+")
UPLOAD_ID_RE = re.compile(r"^[a-f0-9]{32}$")


class UploadDatasetResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    upload_id: str
    original_filename: str
    stored_filename: str
    extension: str
    stored_path: str
    size_bytes: int
    sha256: str
    created_at: datetime
    file_exists: bool = True


def _sanitize_filename(raw_name: str | None) -> tuple[str, str]:
    base = Path(raw_name or "dataset.sql").name
    ext = Path(base).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        allowed = ", ".join(sorted(ALLOWED_EXTENSIONS))
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext or 'none'}'. Allowed: {allowed}",
        )
    stem = SAFE_NAME_RE.sub("_", Path(base).stem).strip("._-") or "dataset"
    return f"{stem[:80]}{ext}", ext


@router.post("", response_model=UploadDatasetResponse)
async def upload_dataset_file(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> UploadDatasetResponse:
    original_name = Path(file.filename or "dataset.sql").name
    safe_name, ext = _sanitize_filename(original_name)

    upload_id = uuid.uuid4().hex
    target_dir = UPLOADS_DIR / upload_id
    target_path = target_dir / safe_name

    hasher = hashlib.sha256()
    total_bytes = 0

    try:
        target_dir.mkdir(parents=True, exist_ok=True)
        with target_path.open("wb") as out:
            while True:
                chunk = await file.read(CHUNK_SIZE)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail=f"File exceeds the {MAX_UPLOAD_BYTES // (1024 * 1024)} MiB upload limit.",
                    )
                hasher.update(chunk)
                out.write(chunk)

        if total_bytes == 0:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")

        record = UploadedDatasetModel(
            upload_id=upload_id,
            original_filename=original_name,
            stored_filename=safe_name,
            extension=ext,
            stored_path=str(target_path.resolve()),
            size_bytes=total_bytes,
            sha256=hasher.hexdigest(),
        )
        db.add(record)
        db.commit()
        db.refresh(record)

        res = UploadDatasetResponse.model_validate(record)
        res.file_exists = target_path.is_file()
        return res

    except Exception:
        db.rollback()
        shutil.rmtree(target_dir, ignore_errors=True)
        raise
    finally:
        await file.close()


@router.get("", response_model=list[UploadDatasetResponse])
async def list_uploaded_datasets(
    db: Session = Depends(get_db),
) -> list[UploadDatasetResponse]:
    rows = (
        db.query(UploadedDatasetModel)
        .order_by(UploadedDatasetModel.created_at.desc())
        .all()
    )
    items: list[UploadDatasetResponse] = []
    for r in rows:
        item = UploadDatasetResponse.model_validate(r)
        item.file_exists = Path(r.stored_path).is_file()
        items.append(item)
    return items


@router.delete("/{upload_id}")
async def delete_uploaded_dataset(
    upload_id: str,
    db: Session = Depends(get_db),
) -> dict[str, str]:
    if not UPLOAD_ID_RE.match(upload_id):
        raise HTTPException(status_code=400, detail="Invalid upload_id format.")

    record = (
        db.query(UploadedDatasetModel)
        .filter(UploadedDatasetModel.upload_id == upload_id)
        .first()
    )
    if not record:
        raise HTTPException(status_code=404, detail="Upload record not found.")

    # Delete DB row first so a failed commit never orphans a missing disk file
    db.delete(record)
    db.commit()

    # Path traversal guard: only remove folders strictly inside UPLOADS_DIR
    uploads_root = UPLOADS_DIR.resolve()
    target_dir = (uploads_root / upload_id).resolve()
    if target_dir.parent == uploads_root and target_dir.exists():
        shutil.rmtree(target_dir, ignore_errors=True)

    return {"deleted": upload_id}