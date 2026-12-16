import asyncio
import logging
from typing import Literal
import paramiko
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from app.core.config import settings
from app.core.database import init_metadata_db
from app.core.azure_vm_service import (
    clear_cached_token,
    get_azure_vm_status,
    get_azure_vm_uptime,
    start_device_code_auth,
    trigger_azure_vm_power,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/infra", tags=["VM Infrastructure"])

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


@router.get("/vm/status", response_model=VmPowerStatusResponse)
async def get_vm_power_status() -> VmPowerStatusResponse:
    """Return Azure ARM sign-in status and live VM power state."""
    try:
        data = await get_azure_vm_status()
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


@router.post("/vm/power", response_model=VmPowerStatusResponse)
async def control_vm_power(payload: VmPowerActionRequest) -> VmPowerStatusResponse:
    """Start or deallocate the Azure VM directly via Azure Resource Manager."""
    try:
        data = await trigger_azure_vm_power(payload.action)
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