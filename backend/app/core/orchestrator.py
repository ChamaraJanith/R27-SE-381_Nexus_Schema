"""
Master LangGraph `StateGraph` orchestrator coordinating the bidirectional
NEXUS pipeline (`C1 -> C3 -> C2` for SQL-to-NoSQL, `C1 -> C4 -> C2` for NoSQL-to-SQL).
"""

from __future__ import annotations

from typing import Any, Literal, TypedDict
from langgraph.graph import END, START, StateGraph

from app.component2_c2.c2_agents import EntityAgentProfile, profile_entity_with_agent
from app.component2_c2.c2_executor import execute_c2_pipeline
from app.component2_c2.dump_loader import load_offline_dataset
from app.component2_c2.universal_profiler import TableProfile, profile_dataset
from app.core.config import settings
from app.core.database import MigrationJobModel, SessionLocal
from app.core.llm_router import _resolve_ollama_target
from app.core.schemas import (
    IrEntityNode,
    IrGraphPayload,
    IrRelationshipEdge,
    StartMigrationRequest,
)
from app.core.ws_manager import telemetry_manager


class PipelineState(TypedDict):
    """Shared graph state passed across Component 1, 3/4, and 2 nodes."""
    job_id: str
    direction: Literal["SQL_TO_NOSQL", "NOSQL_TO_SQL"]
    sql_engine: str
    nosql_engine: str
    ingestion_mode: str
    source_endpoint: str
    target_endpoint: str
    privacy_mode: str
    ir_graph: dict[str, Any]
    target_blueprint: dict[str, Any]
    c2_rules: list[dict[str, Any]]
    audit_report: dict[str, Any]


# Ephemeral per-job execution context kept out of DB JSON columns & cleaned in `finally`.
_JOB_CACHE: dict[str, dict[str, Any]] = {}


def _update_job_record(job_id: str, **fields: Any) -> None:
    """Persist partial job status or JSON artifact updates to `nexus_metadata`."""
    db = SessionLocal()
    try:
        job = db.get(MigrationJobModel, job_id)
        if job is not None:
            for key, value in fields.items():
                setattr(job, key, value)
            db.commit()
    finally:
        db.close()


def _model_label(privacy_mode: str, component: Literal["C1", "C2", "C3", "C4"]) -> str:
    if privacy_mode == "LOCAL_OLLAMA":
        _, model_name = _resolve_ollama_target(component)
        return model_name
    return settings.cloud_llm_provider


async def node_c1_introspect(state: PipelineState) -> dict[str, Any]:
    """Component 1 stage (or swappable Universal Agent bootstrap while C1 is built)."""
    job_id = state["job_id"]
    _update_job_record(job_id, status="RUNNING_C1")

    source_engine = (
        state["sql_engine"]
        if state["direction"] == "SQL_TO_NOSQL"
        else state["nosql_engine"]
    )
    c1_mode = settings.c1_mode

    await telemetry_manager.emit_log(
        job_id,
        "C1",
        "Introspector",
        "INFO",
        f"Mode [{c1_mode}] initialized {state['ingestion_mode']} for {source_engine}.",
    )

    if c1_mode == "real":
        # Lazy import so server startup never fails before Component 1 is merged.
        from app.component1_ir.service import run_c1_introspect  # type: ignore[import-not-found]

        ir_graph, tables, profiles = await run_c1_introspect(
            job_id=job_id,
            ingestion_mode=state["ingestion_mode"],
            source_endpoint=state["source_endpoint"],
            privacy_mode=state["privacy_mode"],
        )
        _JOB_CACHE[job_id] = {"tables": tables, "profiles": profiles, "agent_profiles": {}}
        _update_job_record(job_id, ir_graph_json=ir_graph)
        await telemetry_manager.emit_log(
            job_id,
            "C1",
            "IR_Synthesizer",
            "VERIFIED",
            f"Component 1 produced IR Graph ({len(ir_graph.get('entities', []))} entities, {len(ir_graph.get('edges', []))} edges).",
        )
        return {"ir_graph": ir_graph}

    if state["ingestion_mode"] != "OFFLINE_DUMP":
        raise NotImplementedError(
            "LIVE_URI connector requires C1_MODE=real; switch Tab 1 to OFFLINE_DUMP."
        )

    resolved_path, tables = load_offline_dataset(state["source_endpoint"])
    await telemetry_manager.emit_log(
        job_id,
        "C1",
        "DumpLoader",
        "INFO",
        f"Parsed {len(tables)} entities from '{resolved_path.name}' ({sum(len(t.rows) for t in tables)} rows).",
    )

    profiles: list[TableProfile] = profile_dataset(tables)
    agent_profiles: dict[str, EntityAgentProfile] = {}

    entities: list[IrEntityNode] = []
    edges: list[IrRelationshipEdge] = []
    edge_idx = 1
    fallback_count = 0
    c1_model = _model_label(state["privacy_mode"], "C1")

    for tbl, prof in zip(tables, profiles):
        await telemetry_manager.emit_log(
            job_id,
            "C1",
            "UniversalAgent",
            "INFO",
            f"Profiling '{tbl.name}' ({prof.record_count} rows, {len(prof.columns)} cols) via {c1_model}...",
        )
        plan, used_fallback = await profile_entity_with_agent(
            privacy_mode=state["privacy_mode"],  # type: ignore[arg-type]
            profile=prof,
        )
        agent_profiles[tbl.name] = plan
        if used_fallback:
            fallback_count += 1
            await telemetry_manager.emit_log(
                job_id,
                "C1",
                "UniversalAgent",
                "GUARDRAIL",
                f"LLM validation fallback triggered for '{tbl.name}'; applied statistical baseline.",
            )

        pii_count = sum(1 for d in plan.field_decisions if d.is_pii)
        has_conflict = any(
            c.has_mixed_types or bool(c.repeated_anomaly_tokens) for c in prof.columns
        )
        entities.append(
            IrEntityNode(
                entity_id=f"ent-{tbl.name}",
                name=tbl.name,
                semantic_role=plan.semantic_role,
                record_count=prof.record_count,
                primary_keys=prof.primary_keys,
                pii_field_count=pii_count,
                has_type_conflict=has_conflict,
            )
        )

        # Explicit FKs from DDL
        seen_edge_keys: set[tuple[str, str, str]] = set()
        for fk in tbl.explicit_fks:
            key = (tbl.name, fk.target_table, fk.source_column)
            seen_edge_keys.add(key)
            edges.append(
                IrRelationshipEdge(
                    edge_id=f"edge-{edge_idx:03d}",
                    source_entity=tbl.name,
                    target_entity=fk.target_table,
                    label=f"{fk.source_column} -> {fk.target_column}",
                    cardinality="1:N",
                    origin="EXPLICIT_FK",
                    confidence=1.0,
                )
            )
            edge_idx += 1

        # Agent-inferred FKs from statistical value overlap
        for inf in plan.inferred_fks:
            key = (tbl.name, inf.target_entity, inf.source_column)
            if key in seen_edge_keys:
                continue
            seen_edge_keys.add(key)
            edges.append(
                IrRelationshipEdge(
                    edge_id=f"edge-{edge_idx:03d}",
                    source_entity=tbl.name,
                    target_entity=inf.target_entity,
                    label=f"{inf.source_column} -> {inf.target_column}",
                    cardinality=inf.cardinality,
                    origin="AGENTIC_INFERRED_FK",
                    confidence=round(float(inf.confidence), 3),
                )
            )
            edge_idx += 1

    ir_graph = IrGraphPayload(entities=entities, edges=edges).model_dump()
    _update_job_record(job_id, ir_graph_json=ir_graph)

    _JOB_CACHE[job_id] = {
        "tables": tables,
        "profiles": profiles,
        "agent_profiles": agent_profiles,
    }

    await telemetry_manager.emit_log(
        job_id,
        "C1",
        "IR_Synthesizer",
        "VERIFIED",
        f"Persisted IR Graph ({len(entities)} entities, {len(edges)} edges, LLM fallbacks={fallback_count}) to nexus_metadata.",
    )
    return {"ir_graph": ir_graph}


async def node_c3_plan_nosql(state: PipelineState) -> dict[str, Any]:
    """Component 3 stage (Forward): synthesize query-aware NoSQL target schema plan."""
    job_id = state["job_id"]
    _update_job_record(job_id, status="RUNNING_C3_C4")
    ctx = _JOB_CACHE.get(job_id, {})

    if settings.c3_mode == "real":
        # Lazy import so server startup never fails before Component 3 is merged.
        from app.component3_nosql.service import run_c3_synthesize  # type: ignore[import-not-found]

        blueprint_obj = await run_c3_synthesize(
            job_id=job_id,
            target_engine=state["nosql_engine"],
            ir_graph=state["ir_graph"],
            profiles=ctx.get("profiles", []),
            privacy_mode=state["privacy_mode"],
        )
        blueprint = blueprint_obj.model_dump()
        c3_model = _model_label(state["privacy_mode"], "C3")
        await telemetry_manager.emit_log(
            job_id,
            "C3",
            "NoSQL_Synthesizer",
            "VERIFIED",
            f"Component 3 ({c3_model}) synthesized {len(blueprint.get('collections', []))} collection plan(s) for {state['nosql_engine']}.",
        )
    else:
        entities = state["ir_graph"].get("entities", [])
        blueprint = {
            "target_engine": state["nosql_engine"],
            "collections": [
                {
                    "collection_name": e["name"],
                    "strategy": "REFERENCE",
                    "root_entity": e["name"],
                }
                for e in entities
            ],
        }
        await telemetry_manager.emit_log(
            job_id,
            "C3",
            "NoSQL_Synthesizer",
            "INFO",
            f"Bootstrap blueprint prepared ({len(blueprint['collections'])} collections) for {state['nosql_engine']}.",
        )

    return {"target_blueprint": blueprint}


async def node_c4_plan_sql(state: PipelineState) -> dict[str, Any]:
    """Component 4 stage (Reverse): reconstruct normalized 3NF relational DDL plan."""
    job_id = state["job_id"]
    _update_job_record(job_id, status="RUNNING_C3_C4")
    ctx = _JOB_CACHE.get(job_id, {})

    if settings.c4_mode == "real":
        # Lazy import so server startup never fails before Component 4 is merged.
        from app.component4_sql.service import run_c4_reconstruct  # type: ignore[import-not-found]

        blueprint_obj = await run_c4_reconstruct(
            job_id=job_id,
            target_engine=state["sql_engine"],
            ir_graph=state["ir_graph"],
            profiles=ctx.get("profiles", []),
            privacy_mode=state["privacy_mode"],
        )
        blueprint = blueprint_obj.model_dump()
        c4_model = _model_label(state["privacy_mode"], "C4")
        await telemetry_manager.emit_log(
            job_id,
            "C4",
            "QTRR_Reconstructor",
            "VERIFIED",
            f"Component 4 ({c4_model}) reconstructed {len(blueprint.get('tables', []))} 3NF table plan(s) for {state['sql_engine']}.",
        )
    else:
        blueprint = {"target_engine": state["sql_engine"], "tables": []}
        await telemetry_manager.emit_log(
            job_id,
            "C4",
            "QTRR_Reconstructor",
            "INFO",
            f"Bootstrap blueprint prepared for {state['sql_engine']}.",
        )

    return {"target_blueprint": blueprint}


async def node_c2_execute_verify(state: PipelineState) -> dict[str, Any]:
    """Component 2 stage: execute AI-driven guardrails, Reflexion retries, quarantine & audit."""
    job_id = state["job_id"]
    _update_job_record(job_id, status="RUNNING_C2")

    ctx = _JOB_CACHE.get(job_id)
    if not ctx:
        raise RuntimeError(f"Missing in-memory profiling context for job '{job_id}'.")

    target_engine = (
        state["nosql_engine"]
        if state["direction"] == "SQL_TO_NOSQL"
        else state["sql_engine"]
    )
    model_label = _model_label(state["privacy_mode"], "C2")
    await telemetry_manager.emit_log(
        job_id,
        "C2",
        "Profiler_Planner",
        "GUARDRAIL",
        f"Privacy mode [{state['privacy_mode']}] ({model_label}) executing type consensus, precision & PII masking rules for {target_engine}.",
    )

    c2_rules, audit_report, output_path, meta = await execute_c2_pipeline(
        job_id=job_id,
        privacy_mode=state["privacy_mode"],  # type: ignore[arg-type]
        tables=ctx["tables"],
        profiles=ctx["profiles"],
        agent_profiles=ctx.get("agent_profiles", {}),
        target_engine=target_engine,
        target_blueprint=state.get("target_blueprint"),
    )

    if audit_report["reflexion_retries"] > 0:
        await telemetry_manager.emit_log(
            job_id,
            "C2",
            "ReflexionLoop",
            "REFLEXION",
            (
                f"Reflexion executed {audit_report['reflexion_retries']} pass(es); "
                f"recovered={meta['reflexion_recovered']} row(s) "
                f"(fallback={meta['reflexion_used_fallback']})."
            ),
        )

    _update_job_record(
        job_id,
        status="COMPLETED",
        c2_rules_json=c2_rules,
        audit_report_json=audit_report,
    )

    await telemetry_manager.emit_log(
        job_id,
        "C2",
        "SemanticVerifier",
        "VERIFIED",
        (
            f"Migrated={audit_report['total_migrated']}, "
            f"Quarantined={audit_report['total_quarantined']} "
            f"(DB saved={meta['persisted_quarantine_rows']}), "
            f"Rules={len(c2_rules)}, MaskedCols={meta['masked_column_count']}. "
            f"Output: {output_path.name}"
        ),
    )
    return {"c2_rules": c2_rules, "audit_report": audit_report}


def route_after_c1(state: PipelineState) -> Literal["c3_plan_nosql", "c4_plan_sql"]:
    if state["direction"] == "SQL_TO_NOSQL":
        return "c3_plan_nosql"
    return "c4_plan_sql"


def build_migration_graph():
    builder = StateGraph(PipelineState)
    builder.add_node("c1_introspect", node_c1_introspect)
    builder.add_node("c3_plan_nosql", node_c3_plan_nosql)
    builder.add_node("c4_plan_sql", node_c4_plan_sql)
    builder.add_node("c2_execute_verify", node_c2_execute_verify)

    builder.add_edge(START, "c1_introspect")
    builder.add_conditional_edges("c1_introspect", route_after_c1)
    builder.add_edge("c3_plan_nosql", "c2_execute_verify")
    builder.add_edge("c4_plan_sql", "c2_execute_verify")
    builder.add_edge("c2_execute_verify", END)

    return builder.compile()


migration_workflow = build_migration_graph()


async def run_migration_pipeline(job_id: str, req: StartMigrationRequest) -> None:
    initial_state: PipelineState = {
        "job_id": job_id,
        "direction": req.direction,
        "sql_engine": req.sql_engine,
        "nosql_engine": req.nosql_engine,
        "ingestion_mode": req.ingestion_mode,
        "source_endpoint": req.source_endpoint,
        "target_endpoint": req.target_endpoint,
        "privacy_mode": req.privacy_mode,
        "ir_graph": {},
        "target_blueprint": {},
        "c2_rules": [],
        "audit_report": {},
    }

    try:
        await migration_workflow.ainvoke(initial_state)
        await telemetry_manager.emit_complete(job_id)
    except Exception as exc:
        detail = f"Pipeline execution failed: {exc}"
        _update_job_record(job_id, status="FAILED", error_detail=detail)
        await telemetry_manager.emit_error(job_id, detail)
    finally:
        _JOB_CACHE.pop(job_id, None)
