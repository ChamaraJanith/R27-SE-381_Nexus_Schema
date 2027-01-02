"""
Pydantic v2 API and telemetry contracts aligned 1:1 with `frontend/src/types/nexus.ts`
and `frontend/src/services/nexusApi.ts`.
"""

from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field

MigrationDirection = Literal["SQL_TO_NOSQL", "NOSQL_TO_SQL"]
SqlEngine = Literal["PostgreSQL", "MySQL", "MS SQL Server"]
NoSqlEngine = Literal["MongoDB", "Redis", "Neo4j", "Apache Cassandra"]
PrivacyMode = Literal["LOCAL_OLLAMA", "CLOUD_SYNTHETIC"]
IngestionMode = Literal["LIVE_URI", "OFFLINE_DUMP"]

PiiMaskingStrategy = Literal[
    "NONE",
    "NIST_FF1",
    "HMAC_TOKENIZATION",
    "PARTIAL_MASK",
    "SKIP_ALREADY_HASHED",
]

GuardrailCategory = Literal[
    "PRECISION_SCALE",
    "TEMPORAL_PRESERVATION",
    "TOMBSTONE_OMISSION",
    "TYPE_CONSENSUS",
    "PII_PRIVACY",
]


class StartMigrationRequest(BaseModel):
    """Payload received from the frontend to initiate a bidirectional migration job."""
    direction: MigrationDirection
    sql_engine: SqlEngine
    nosql_engine: NoSqlEngine
    ingestion_mode: IngestionMode
    source_endpoint: str = Field(min_length=1)
    target_endpoint: str = Field(min_length=1)
    privacy_mode: PrivacyMode


class IrEntityNode(BaseModel):
    """Entity vertex extracted by Component 1 into the Canonical Unified IR Graph."""
    entity_id: str
    name: str
    semantic_role: str
    record_count: int
    primary_keys: list[str]
    pii_field_count: int
    has_type_conflict: bool


class IrRelationshipEdge(BaseModel):
    """Directed relationship edge between IR entities (explicit or AI-inferred)."""
    edge_id: str
    source_entity: str
    target_entity: str
    label: str
    cardinality: Literal["1:1", "1:N", "M:N"]
    origin: Literal[
        "EXPLICIT_FK",
        "AGENTIC_INFERRED_FK",
        "EMBEDDED_ARRAY",
        "GRAPH_EDGE",
    ]
    confidence: float


class IrGraphPayload(BaseModel):
    """Container holding all extracted IR entity nodes and relationship edges."""
    entities: list[IrEntityNode]
    edges: list[IrRelationshipEdge]


class C2GuardrailRule(BaseModel):
    """Type consensus or privacy guardrail decision produced by Component 2."""
    rule_id: str
    entity: str
    column: str
    source_type: str
    target_type: str
    guardrail_category: GuardrailCategory
    guardrail_applied: str
    pii_strategy: PiiMaskingStrategy
    confidence: float


class QuarantineRecordSchema(BaseModel):
    """Serialized HITL quarantine row exposed to the frontend review table."""
    quarantine_id: str
    job_id: str
    entity_path: str
    raw_payload: str
    conflict_reason: str
    suggested_fix: str
    confidence_score: float
    resolution_status: Literal["PENDING", "APPROVED", "REJECTED"]


class QuarantineResolveRequest(BaseModel):
    """Operator decision payload submitted when approving or rejecting a quarantined row."""
    resolution_status: Literal["APPROVED", "REJECTED"]
    corrected_payload: dict[str, Any] | None = None


class SemanticAuditReport(BaseModel):
    """Post-execution semantic preservation and PII compliance metrics."""
    job_id: str
    round_trip_equivalence: float
    information_preservation_rate: float
    constraint_satisfaction_rate: float
    cassandra_tombstones: int
    pii_leakage_rate: float
    total_migrated: int
    total_quarantined: int
    reflexion_retries: int


class JobSnapshotResponse(BaseModel):
    """Full persisted job state returned by `GET /api/v1/migrations/{job_id}`."""
    job_id: str
    status: Literal[
        "INITIALIZED",
        "RUNNING_C1",
        "RUNNING_C3_C4",
        "RUNNING_C2",
        "COMPLETED",
        "FAILED",
    ]
    ir_graph: IrGraphPayload | None = None
    c2_rules: list[C2GuardrailRule] | None = None
    quarantine_records: list[QuarantineRecordSchema] | None = None
    audit_report: SemanticAuditReport | None = None


class AgentLogEntry(BaseModel):
    """Structured telemetry event streamed over WebSocket during LangGraph execution."""
    timestamp: str
    component: Literal["C1", "C2", "C3", "C4"]
    node: str
    level: Literal["INFO", "GUARDRAIL", "REFLEXION", "VERIFIED"]
    message: str


class TargetFieldMapping(BaseModel):
    """Column-to-target field mapping emitted by C3 (NoSQL) or C4 (SQL)."""
    source_entity: str
    source_column: str
    target_path: str
    target_type_hint: str = ""


class NoSqlCollectionPlan(BaseModel):
    """Target NoSQL collection/node/family synthesis plan emitted by Component 3."""
    collection_name: str
    strategy: Literal[
        "EMBED", "REFERENCE", "HYBRID", "KEY_VALUE", "GRAPH_NODE", "WIDE_COLUMN"
    ]
    root_entity: str
    embedded_entities: list[str] = Field(default_factory=list)
    referenced_entities: list[str] = Field(default_factory=list)
    field_mappings: list[TargetFieldMapping] = Field(default_factory=list)
    indexes: list[str] = Field(default_factory=list)
    validator_schema: dict[str, Any] | None = None


class TargetNoSqlBlueprint(BaseModel):
    """Validated Component 3 output contract passed to Component 2."""
    target_engine: NoSqlEngine
    collections: list[NoSqlCollectionPlan] = Field(default_factory=list)


class SqlTablePlan(BaseModel):
    """Normalized 3NF target SQL table plan emitted by Component 4."""
    table_name: str
    ddl: str
    primary_keys: list[str] = Field(default_factory=list)
    foreign_keys: list[str] = Field(default_factory=list)
    field_mappings: list[TargetFieldMapping] = Field(default_factory=list)


class TargetSqlBlueprint(BaseModel):
    """Validated Component 4 output contract passed to Component 2."""
    target_engine: SqlEngine
    tables: list[SqlTablePlan] = Field(default_factory=list)