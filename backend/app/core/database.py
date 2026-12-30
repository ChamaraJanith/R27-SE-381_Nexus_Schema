"""
SQLAlchemy 2.0 engine, ORM models, and session helpers for the centralized
`nexus_metadata` PostgreSQL database (job state, IR graphs, quarantine, and audits).
"""

from __future__ import annotations
from datetime import datetime, timezone
from typing import Any, Generator
from sqlalchemy import (
    BigInteger,
    Column,
    DateTime,
    Float,
    ForeignKey,
    JSON,
    String,
    Text,
    create_engine,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from app.core.config import settings

# `pool_pre_ping` prevents stale connection errors across Tailscale/Azure VM idle drops;
# `connect_timeout=5` ensures fast failure when the VM or VPN is offline.
engine = create_engine(
    settings.metadata_db_url,
    pool_pre_ping=True,
    pool_recycle=300,
    pool_size=5,
    max_overflow=10,
    connect_args={"connect_timeout": 5},
)

SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


class Base(DeclarativeBase):
    """Shared SQLAlchemy declarative base for `nexus_metadata` tables."""

    pass


class MigrationJobModel(Base):
    """Persists configuration, lifecycle status, and JSON artifacts per migration run."""

    __tablename__ = "migration_jobs"

    job_id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, index=True)
    direction: Mapped[str] = mapped_column(String(32), nullable=False)
    sql_engine: Mapped[str] = mapped_column(String(32), nullable=False)
    nosql_engine: Mapped[str] = mapped_column(String(32), nullable=False)
    ingestion_mode: Mapped[str] = mapped_column(String(32), nullable=False)
    source_endpoint: Mapped[str] = mapped_column(Text, nullable=False)
    target_endpoint: Mapped[str] = mapped_column(Text, nullable=False)
    privacy_mode: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="INITIALIZED", nullable=False)

    ir_graph_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    c2_rules_json: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    audit_report_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    error_detail: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class QuarantineRecordModel(Base):
    """Stores low-confidence or uncastable records routed for Component 2 HITL review."""

    __tablename__ = "quarantine_records"

    quarantine_id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True)
    job_id: Mapped[str] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("migration_jobs.job_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    entity_path: Mapped[str] = mapped_column(String(255), nullable=False)
    raw_payload: Mapped[str] = mapped_column(Text, nullable=False)
    conflict_reason: Mapped[str] = mapped_column(Text, nullable=False)
    suggested_fix: Mapped[str] = mapped_column(Text, nullable=False)
    confidence_score: Mapped[float] = mapped_column(Float, nullable=False)
    resolution_status: Mapped[str] = mapped_column(
        String(32), default="PENDING", nullable=False
    )
    corrected_payload_json: Mapped[dict[str, Any] | None] = mapped_column(
        JSON, nullable=True
    )


class UploadedDatasetModel(Base):
    """Stores metadata for uploaded offline schema/data dump files."""

    __tablename__ = "uploaded_datasets"

    upload_id = Column(String(64), primary_key=True, index=True)
    original_filename = Column(String(255), nullable=False)
    stored_filename = Column(String(120), nullable=False)
    extension = Column(String(16), nullable=False)
    stored_path = Column(Text, nullable=False)
    size_bytes = Column(BigInteger, nullable=False)
    sha256 = Column(String(64), nullable=False, index=True)
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class VmActiveSessionModel(Base):
    """Tracks active team member heartbeats to prevent accidental shared VM deallocation."""

    __tablename__ = "vm_active_sessions"

    session_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    member_name: Mapped[str] = mapped_column(String(100), nullable=False)
    hostname: Mapped[str] = mapped_column(String(120), nullable=False, default="unknown")
    last_seen: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
        index=True,
    )


def init_metadata_db() -> None:
    """Create metadata tables in `nexus_metadata` if they do not already exist."""
    Base.metadata.create_all(bind=engine)


def check_metadata_db_health() -> bool:
    """Verify PostgreSQL connectivity with a lightweight `SELECT 1` probe."""
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    return True


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a scoped SQLAlchemy session closed after request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()