import asyncio
from datetime import datetime, timedelta, timezone
import getpass
import importlib.util
import logging
import socket
from typing import Literal
import httpx
import paramiko
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import delete, select
from app.core.config import settings
from app.core.database import SessionLocal, VmActiveSessionModel, init_metadata_db
from app.core.llm_router import ComponentId, _resolve_ollama_target
from app.core.azure_vm_service import (
    clear_cached_token,
    get_azure_vm_status,
    get_azure_vm_uptime,
    start_device_code_auth,
    trigger_azure_vm_power,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/infra", tags=["VM Infrastructure"])

ACTIVE_SESSION_TTL_SECONDS = 120
_STALE_SESSION_PRUNE_SECONDS = 3600
_sessions_table_ensured = False
_postgres_autostart_task: asyncio.Task[None] | None = None
_last_known_vm_power_state: str | None = None

# Strict whitelist of allowed containers & RAM footprints (protects 8 GiB VM)
ALLOWED_CONTAINERS: dict[str, dict] = {
    "nexus_postgres": {
        "label": "PostgreSQL 16",
        "role": "Metadata & Source DB",
        "port": 5432,
        "est_ram_mb": 250,
        "locked": True,  # Prevents accidental shutdown of nexus_metadata
    },
    "nexus_mssql": {
        "label": "MS SQL Server 2022",
        "role": "Relational Source (2GB Cap)",
        "port": 1433,
        "est_ram_mb": 2048,
        "locked": False,
    },
    "nexus_mysql": {
        "label": "MySQL 8",
        "role": "Relational Engine",
        "port": 3306,
        "est_ram_mb": 450,
        "locked": False,
    },
    "nexus_mongo": {
        "label": "MongoDB",
        "role": "Document Store",
        "port": 27017,
        "est_ram_mb": 400,
        "locked": False,
    },
    "nexus_redis": {
        "label": "Redis",
        "role": "Key-Value Store",
        "port": 6379,
        "est_ram_mb": 64,
        "locked": False,
    },
    "nexus_neo4j": {
        "label": "Neo4j",
        "role": "Graph Database",
        "port": 7474,
        "est_ram_mb": 1200,
        "locked": False,
    },
    "nexus_cassandra": {
        "label": "Apache Cassandra",
        "role": "Wide-Column Store",
        "port": 9042,
        "est_ram_mb": 2200,
        "locked": False,
    },
}


class VmContainerInfo(BaseModel):
    """Runtime status and RAM footprint metadata for a whitelisted VM container."""
    name: str
    label: str
    role: str
    port: int
    state: Literal["running", "exited", "missing"]
    status_text: str
    est_ram_mb: int
    locked: bool


class VmRamStats(BaseModel):
    """Host memory breakdown returned by `free -m` on the Azure VM."""
    total_mb: int
    used_mb: int
    available_mb: int
    used_percent: float


class VmInfraStatusResponse(BaseModel):
    """Combined VM memory guardrail and container switchboard snapshot."""
    vm_host: str
    ram: VmRamStats
    containers: list[VmContainerInfo]


class VmContainerToggleRequest(BaseModel):
    """Requested lifecycle transition for a whitelisted VM database container."""
    action: Literal["start", "stop"]


class VmPowerStatusResponse(BaseModel):
    """Azure Resource Manager authentication and power state for the shared VM."""
    configured: bool
    authenticated: bool
    auth_method: str
    vm_name: str
    resource_group: str
    power_state: str
    auth_error: str | None = None


class VmDeviceCodeResponse(BaseModel):
    """Microsoft OAuth2 Device Code prompt details shown in the UI."""
    user_code: str
    verification_uri: str
    expires_in: int
    message: str


class VmPowerActionRequest(BaseModel):
    """Requested Azure VM power transition (`start` or billing-free `deallocate`)."""
    action: Literal["start", "deallocate"]
    session_id: str | None = None
    force: bool = False


class VmHeartbeatRequest(BaseModel):
    """Heartbeat payload sent by active team members to mark the shared VM in use."""
    session_id: str
    member_name: str | None = None


class VmActiveSessionItem(BaseModel):
    """Active team member presence record within the TTL window."""
    session_id: str
    member_name: str
    hostname: str
    last_seen: str
    seconds_ago: int
    is_self: bool


class VmActiveSessionsResponse(BaseModel):
    """Snapshot of team members currently using the shared Azure VM."""
    ttl_seconds: int
    active_count: int
    other_active_count: int
    sessions: list[VmActiveSessionItem]
    db_available: bool


class VmDailyUptimeItem(BaseModel):
    """Total VM running seconds for a single local calendar day."""
    date: str
    seconds: int


class VmPowerEventItem(BaseModel):
    """Succeeded Azure Activity Log start/deallocate event for the VM."""
    action: str
    timestamp: str
    caller: str


class VmUptimeResponse(BaseModel):
    """Daily Azure VM uptime summary computed from Azure Activity Log."""
    today_seconds: int
    current_session_seconds: int
    daily_history: list[VmDailyUptimeItem]
    recent_events: list[VmPowerEventItem]
    source: str


def _run_ssh_command(cmd: str) -> str:
    """Execute a strictly controlled command on the Azure VM over Tailscale SSH."""
    if not settings.azure_vm_password:
        raise RuntimeError("AZURE_VM_PASSWORD is not configured in backend/.env")

    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        client.connect(
            hostname=settings.azure_vm_host,
            username=settings.azure_vm_user,
            password=settings.azure_vm_password,
            timeout=8,
        )
        _, stdout, stderr = client.exec_command(cmd, timeout=20)
        exit_status = stdout.channel.recv_exit_status()
        out = stdout.read().decode("utf-8", errors="replace").strip()
        err = stderr.read().decode("utf-8", errors="replace").strip()
        if exit_status != 0:
            raise RuntimeError(err or f"Remote command exited with code {exit_status}")
        return out
    finally:
        client.close()


def _parse_vm_state(raw_output: str) -> VmInfraStatusResponse:
    """Parse `MEM|` and `CNT|` lines from the VM SSH probe into a typed response."""
    lines = [line.strip() for line in raw_output.splitlines() if line.strip()]
    total_mb, used_mb, available_mb = 8192, 0, 8192
    docker_map: dict[str, tuple[str, str]] = {}

    for line in lines:
        if line.startswith("MEM|"):
            parts = line.split("|")
            if len(parts) == 4:
                total_mb = int(parts[1])
                available_mb = int(parts[3])
                used_mb = max(0, total_mb - available_mb)
        elif line.startswith("CNT|"):
            parts = line.split("|", 3)
            if len(parts) == 4:
                _, cname, cstate, cstatus = parts
                docker_map[cname] = (cstate.lower(), cstatus)

    containers: list[VmContainerInfo] = []
    for cname, meta in ALLOWED_CONTAINERS.items():
        if cname in docker_map:
            raw_state, status_text = docker_map[cname]
            state: Literal["running", "exited", "missing"] = (
                "running" if raw_state == "running" else "exited"
            )
        else:
            state = "missing"
            status_text = "Container not created"

        containers.append(
            VmContainerInfo(
                name=cname,
                label=meta["label"],
                role=meta["role"],
                port=meta["port"],
                state=state,
                status_text=status_text,
                est_ram_mb=meta["est_ram_mb"],
                locked=meta["locked"],
            )
        )

    used_percent = round((used_mb / total_mb) * 100, 1) if total_mb > 0 else 0.0
    return VmInfraStatusResponse(
        vm_host=settings.azure_vm_host,
        ram=VmRamStats(
            total_mb=total_mb,
            used_mb=used_mb,
            available_mb=available_mb,
            used_percent=used_percent,
        ),
        containers=containers,
    )


@router.get("/engines", response_model=VmInfraStatusResponse)
async def get_vm_engines_status() -> VmInfraStatusResponse:
    """Query Azure VM RAM usage and Docker container states over Tailscale SSH."""
    cmd = (
        "free -m | awk '/^Mem:/ {print \"MEM|\"$2\"|\"$3\"|\"$7}'; "
        "docker ps -a --format 'CNT|{{.Names}}|{{.State}}|{{.Status}}'"
    )
    try:
        raw = await asyncio.to_thread(_run_ssh_command, cmd)
        return _parse_vm_state(raw)
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=(
                "Cannot reach Azure VM over Tailscale SSH. "
                "Ensure the Azure VM is running and Tailscale VPN is connected. "
                f"| Error log: {exc}"
            ),
        ) from exc


@router.post("/engines/{container_name}/toggle", response_model=VmInfraStatusResponse)
async def toggle_vm_engine(
    container_name: str, payload: VmContainerToggleRequest
) -> VmInfraStatusResponse:
    """Start or stop a whitelisted VM container while enforcing RAM and core-lock guardrails."""
    if container_name not in ALLOWED_CONTAINERS:
        raise HTTPException(status_code=400, detail=f"Container '{container_name}' is not whitelisted.")

    meta = ALLOWED_CONTAINERS[container_name]
    if payload.action == "stop" and meta["locked"]:
        raise HTTPException(
            status_code=403,
            detail="nexus_postgres is locked because it hosts the active nexus_metadata database.",
        )

    try:
        # Check current RAM before starting heavy engines (400MB OS safety buffer)
        if payload.action == "start":
            avail_raw = await asyncio.to_thread(
                _run_ssh_command, "free -m | awk '/^Mem:/ {print $7}'"
            )
            avail_mb = int(avail_raw.strip())
            required_mb = meta["est_ram_mb"] + 400
            if avail_mb < required_mb:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"Insufficient VM RAM ({avail_mb} MB free). "
                        f"Starting {meta['label']} needs ~{required_mb} MB buffer. "
                        f"Stop another heavy engine (e.g. Cassandra/Neo4j/MSSQL) first."
                    ),
                )

        # Strict whitelisted docker command
        docker_cmd = f"docker {payload.action} {container_name}"
        await asyncio.to_thread(_run_ssh_command, docker_cmd)

        # If nexus_postgres was just started from the UI, ensure metadata tables exist.
        if container_name == "nexus_postgres" and payload.action == "start":
            for _ in range(5):
                try:
                    await asyncio.to_thread(init_metadata_db)
                    break
                except Exception as db_exc:
                    logger.debug("Waiting for nexus_postgres readiness: %s", db_exc)
                    await asyncio.sleep(1.5)

        # Return refreshed state
        status_cmd = (
            "free -m | awk '/^Mem:/ {print \"MEM|\"$2\"|\"$3\"|\"$7}'; "
            "docker ps -a --format 'CNT|{{.Names}}|{{.State}}|{{.Status}}'"
        )
        raw = await asyncio.to_thread(_run_ssh_command, status_cmd)
        return _parse_vm_state(raw)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=(
                f"Failed to {payload.action} {container_name} on the Azure VM. "
                f"| Error log: {exc}"
            ),
        ) from exc


def _ensure_postgres_running_sync() -> bool:
    """Start `nexus_postgres` over SSH if it exists and is stopped. Returns True when running."""
    state = _run_ssh_command(
        "docker inspect -f '{{.State.Running}}' nexus_postgres"
    ).strip().lower()
    if state == "true":
        return True
    _run_ssh_command("docker start nexus_postgres")
    return True


async def _auto_start_postgres_worker(max_attempts: int = 90, delay_seconds: float = 2.0) -> None:
    """Wait until the VM's SSH/Docker is reachable, then auto-start `nexus_postgres`."""
    global _sessions_table_ensured
    if not settings.azure_vm_password:
        logger.debug("Skipping nexus_postgres auto-start: AZURE_VM_PASSWORD is not configured.")
        return

    logger.info("Auto-start task started for nexus_postgres.")
    for attempt in range(1, max_attempts + 1):
        try:
            running = await asyncio.to_thread(_ensure_postgres_running_sync)
            if running:
                for _ in range(5):
                    try:
                        await asyncio.to_thread(init_metadata_db)
                        _sessions_table_ensured = True
                        break
                    except Exception as db_exc:
                        logger.debug("Waiting for nexus_postgres readiness: %s", db_exc)
                        await asyncio.sleep(1.0)
                logger.info(
                    "nexus_postgres is running and metadata DB initialized (attempt %d).",
                    attempt,
                )
                return
        except asyncio.CancelledError:
            logger.info("Auto-start task for nexus_postgres cancelled.")
            raise
        except Exception as exc:
            logger.debug(
                "Auto-start waiting for VM/Docker readiness (attempt %d/%d): %s",
                attempt,
                max_attempts,
                exc,
            )
        await asyncio.sleep(delay_seconds)
    logger.warning(
        "Timed out waiting for VM/Docker to auto-start nexus_postgres after %d attempts.",
        max_attempts,
    )


def _schedule_auto_start_postgres() -> None:
    """Schedule a single deduplicated background task to auto-start `nexus_postgres`."""
    global _postgres_autostart_task
    if _postgres_autostart_task is not None and not _postgres_autostart_task.done():
        return
    _postgres_autostart_task = asyncio.create_task(_auto_start_postgres_worker())


def _cancel_auto_start_postgres() -> None:
    """Cancel any pending `nexus_postgres` auto-start task (e.g. on VM deallocate)."""
    global _postgres_autostart_task
    if _postgres_autostart_task is not None and not _postgres_autostart_task.done():
        _postgres_autostart_task.cancel()
    _postgres_autostart_task = None


@router.get("/vm/status", response_model=VmPowerStatusResponse)
async def get_vm_power_status() -> VmPowerStatusResponse:
    """Return Azure ARM sign-in status and live VM power state."""
    global _last_known_vm_power_state
    try:
        data = await get_azure_vm_status()
        power_state = str(data.get("power_state", "unknown")).lower()
        if (
            power_state == "running"
            and _last_known_vm_power_state is not None
            and _last_known_vm_power_state != "running"
        ):
            _schedule_auto_start_postgres()
        elif power_state in ("deallocated", "deallocating", "stopped", "stopping"):
            _cancel_auto_start_postgres()
        if power_state != "unknown":
            _last_known_vm_power_state = power_state
        return VmPowerStatusResponse(**data)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.post("/vm/auth/start", response_model=VmDeviceCodeResponse)
async def start_vm_azure_auth() -> VmDeviceCodeResponse:
    """Initiate Microsoft Device Code login so the user can sign in from the UI."""
    try:
        data = await start_device_code_auth()
        return VmDeviceCodeResponse(**data)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.post("/vm/auth/logout")
async def logout_vm_azure_auth() -> dict[str, bool]:
    """Clear any locally cached Azure ARM token."""
    clear_cached_token()
    return {"ok": True}


def _default_member_name() -> str:
    try:
        user = getpass.getuser().strip()
        if user:
            return user
    except Exception:
        pass
    return socket.gethostname() or "Team Member"


def _ensure_sessions_table() -> None:
    global _sessions_table_ensured
    if _sessions_table_ensured:
        return
    init_metadata_db()
    _sessions_table_ensured = True


def _serialize_sessions(
    rows: list[VmActiveSessionModel],
    current_session_id: str | None,
    now_utc: datetime,
) -> VmActiveSessionsResponse:
    items: list[VmActiveSessionItem] = []
    other_count = 0
    for row in rows:
        last_seen = row.last_seen
        if last_seen.tzinfo is None:
            last_seen = last_seen.replace(tzinfo=timezone.utc)
        seconds_ago = max(0, int((now_utc - last_seen).total_seconds()))
        is_self = bool(current_session_id and row.session_id == current_session_id)
        if not is_self:
            other_count += 1
        items.append(
            VmActiveSessionItem(
                session_id=row.session_id,
                member_name=row.member_name,
                hostname=row.hostname,
                last_seen=last_seen.isoformat(),
                seconds_ago=seconds_ago,
                is_self=is_self,
            )
        )
    items.sort(key=lambda item: (not item.is_self, item.seconds_ago))
    return VmActiveSessionsResponse(
        ttl_seconds=ACTIVE_SESSION_TTL_SECONDS,
        active_count=len(items),
        other_active_count=other_count,
        sessions=items,
        db_available=True,
    )


def _upsert_heartbeat_sync(
    session_id: str,
    member_name: str | None,
) -> VmActiveSessionsResponse:
    global _sessions_table_ensured
    clean_session = session_id.strip()[:64]
    clean_name = (member_name or "").strip()[:100] or _default_member_name()
    host = socket.gethostname()[:120] or "unknown"
    now_utc = datetime.now(timezone.utc)
    cutoff = now_utc - timedelta(seconds=ACTIVE_SESSION_TTL_SECONDS)
    prune_cutoff = now_utc - timedelta(seconds=_STALE_SESSION_PRUNE_SECONDS)

    try:
        _ensure_sessions_table()
        with SessionLocal() as db:
            existing = db.get(VmActiveSessionModel, clean_session)
            if existing is None:
                db.add(
                    VmActiveSessionModel(
                        session_id=clean_session,
                        member_name=clean_name,
                        hostname=host,
                        last_seen=now_utc,
                    )
                )
            else:
                existing.member_name = clean_name
                existing.hostname = host
                existing.last_seen = now_utc

            db.execute(
                delete(VmActiveSessionModel).where(VmActiveSessionModel.last_seen < prune_cutoff)
            )
            db.commit()

            rows = list(
                db.scalars(
                    select(VmActiveSessionModel).where(VmActiveSessionModel.last_seen >= cutoff)
                ).all()
            )
            return _serialize_sessions(rows, clean_session, now_utc)
    except Exception as exc:
        _sessions_table_ensured = False
        logger.debug("VM heartbeat skipped (metadata DB unavailable): %s", exc)
        return VmActiveSessionsResponse(
            ttl_seconds=ACTIVE_SESSION_TTL_SECONDS,
            active_count=0,
            other_active_count=0,
            sessions=[],
            db_available=False,
        )


def _get_active_sessions_sync(current_session_id: str | None) -> VmActiveSessionsResponse:
    global _sessions_table_ensured
    now_utc = datetime.now(timezone.utc)
    cutoff = now_utc - timedelta(seconds=ACTIVE_SESSION_TTL_SECONDS)
    try:
        _ensure_sessions_table()
        with SessionLocal() as db:
            rows = list(
                db.scalars(
                    select(VmActiveSessionModel).where(VmActiveSessionModel.last_seen >= cutoff)
                ).all()
            )
            return _serialize_sessions(rows, current_session_id, now_utc)
    except Exception as exc:
        _sessions_table_ensured = False
        logger.debug("Could not read active VM sessions: %s", exc)
        return VmActiveSessionsResponse(
            ttl_seconds=ACTIVE_SESSION_TTL_SECONDS,
            active_count=0,
            other_active_count=0,
            sessions=[],
            db_available=False,
        )


def _remove_heartbeat_sync(session_id: str) -> None:
    clean_session = session_id.strip()[:64]
    if not clean_session:
        return
    try:
        with SessionLocal() as db:
            db.execute(
                delete(VmActiveSessionModel).where(VmActiveSessionModel.session_id == clean_session)
            )
            db.commit()
    except Exception as exc:
        logger.debug("Failed to remove VM heartbeat for %s: %s", clean_session, exc)


@router.post("/vm/heartbeat", response_model=VmActiveSessionsResponse)
async def send_vm_heartbeat(payload: VmHeartbeatRequest) -> VmActiveSessionsResponse:
    """Record caller activity in `vm_active_sessions` and return currently active teammates."""
    if not payload.session_id.strip():
        raise HTTPException(status_code=400, detail="session_id is required.")
    return await asyncio.to_thread(
        _upsert_heartbeat_sync, payload.session_id, payload.member_name
    )


@router.delete("/vm/heartbeat/{session_id}")
async def remove_vm_heartbeat(session_id: str) -> dict[str, bool]:
    """Remove a caller's presence record when their browser tab closes."""
    await asyncio.to_thread(_remove_heartbeat_sync, session_id)
    return {"ok": True}


@router.get("/vm/sessions", response_model=VmActiveSessionsResponse)
async def list_active_vm_sessions(
    session_id: str | None = Query(default=None),
) -> VmActiveSessionsResponse:
    """Return team members who sent a heartbeat within the last 2 minutes."""
    return await asyncio.to_thread(_get_active_sessions_sync, session_id)


@router.post("/vm/power", response_model=VmPowerStatusResponse)
async def control_vm_power(payload: VmPowerActionRequest) -> VmPowerStatusResponse:
    """Start or deallocate the Azure VM directly via Azure Resource Manager."""
    if payload.action == "deallocate" and not payload.force:
        active = await asyncio.to_thread(_get_active_sessions_sync, payload.session_id)
        others = [s for s in active.sessions if not s.is_self]
        if others:
            names = ", ".join(
                f"{s.member_name} ({s.seconds_ago}s ago)" for s in others
            )
            raise HTTPException(
                status_code=409,
                detail=(
                    f"Cannot deallocate VM while other team members are active: {names}. "
                    "Wait until they finish or use Force Deallocate if you confirmed with them."
                ),
            )
    try:
        data = await trigger_azure_vm_power(payload.action)
        if payload.action == "start":
            _schedule_auto_start_postgres()
        elif payload.action == "deallocate":
            _cancel_auto_start_postgres()
        return VmPowerStatusResponse(**data)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/vm/uptime", response_model=VmUptimeResponse)
async def get_vm_uptime() -> VmUptimeResponse:
    """Return today's and 7-day daily VM uptime from Azure Activity Log."""
    try:
        data = await get_azure_vm_uptime(days=7)
        return VmUptimeResponse(**data)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


class ComponentLlmStatusItem(BaseModel):
    """Plug-in and reachability status for a single NEXUS component LLM."""
    component: ComponentId
    label: str
    mode: str
    module_present: bool
    plugged_in: bool
    base_url: str
    model_name: str
    endpoint_reachable: bool
    model_installed: bool


class AllComponentsLlmStatusResponse(BaseModel):
    """Live plug-in & Ollama readiness matrix for C1, C2, C3, and C4."""
    components: list[ComponentLlmStatusItem]


def _module_exists(dotted_path: str) -> bool:
    try:
        return importlib.util.find_spec(dotted_path) is not None
    except Exception:
        return False


async def _probe_ollama_tags(base_url: str) -> tuple[bool, set[str]]:
    url = f"{base_url.rstrip('/')}/api/tags"
    try:
        async with httpx.AsyncClient(timeout=1.5) as client:
            resp = await client.get(url)
        if resp.status_code != 200:
            return False, set()
        data = resp.json()
        names: set[str] = set()
        for model in data.get("models", []):
            raw_name = str(model.get("name", "")).strip()
            if raw_name:
                names.add(raw_name)
                names.add(raw_name.split(":", 1)[0])
        return True, names
    except Exception:
        return False, set()


@router.get("/llm/status", response_model=AllComponentsLlmStatusResponse)
async def get_components_llm_status() -> AllComponentsLlmStatusResponse:
    """Inspect plug-in status and Ollama endpoint reachability for C1, C2, C3, and C4."""
    specs: list[tuple[ComponentId, str, str, str]] = [
        ("C1", "Introspection & IR", settings.c1_mode, "app.component1_ir.service"),
        ("C3", "SQL → NoSQL Synthesis", settings.c3_mode, "app.component3_nosql.service"),
        ("C4", "NoSQL → SQL Reconstruction", settings.c4_mode, "app.component4_sql.service"),
        ("C2", "Guardrails, PII & Reflexion", "real", "app.component2_c2.c2_executor"),
    ]

    targets = {comp: _resolve_ollama_target(comp) for comp, _, _, _ in specs}
    unique_urls = sorted({url for url, _ in targets.values()})
    probe_results = await asyncio.gather(*(_probe_ollama_tags(u) for u in unique_urls))
    url_map = dict(zip(unique_urls, probe_results))

    items: list[ComponentLlmStatusItem] = []
    for comp, label, mode, module_path in specs:
        base_url, model_name = targets[comp]
        reachable, installed_models = url_map.get(base_url, (False, set()))
        mod_ok = _module_exists(module_path)
        plugged = (comp == "C2" and mod_ok) or (mode == "real" and mod_ok)
        model_ok = reachable and (
            model_name in installed_models or f"{model_name}:latest" in installed_models
        )
        items.append(
            ComponentLlmStatusItem(
                component=comp,
                label=label,
                mode=mode,
                module_present=mod_ok,
                plugged_in=plugged,
                base_url=base_url,
                model_name=model_name,
                endpoint_reachable=reachable,
                model_installed=model_ok,
            )
        )

    return AllComponentsLlmStatusResponse(components=items)