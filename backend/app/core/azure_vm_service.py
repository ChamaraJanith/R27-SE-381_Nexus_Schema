"""Azure Resource Manager (ARM) power control for the shared Azure VM.

Supports Microsoft OAuth2 Device Code sign-in directly from the UI (requiring no
Entra ID App Registration or local `az` CLI installation), with an automatic
fallback to `az account get-access-token` if Azure CLI is installed and logged in.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import shutil
import subprocess
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

# Microsoft's first-party Azure PowerShell public client ID, pre-authorized across Azure tenants.
_AZURE_PUBLIC_CLIENT_ID = "1950a258-227b-4e31-a9cf-717495945fc2"
_ARM_SCOPE = "https://management.azure.com/.default offline_access"
_ARM_API_VERSION = "2024-07-01"
_TOKEN_CACHE_PATH = Path(__file__).resolve().parents[2] / ".azure_token_cache.json"

_resolved_authority: str | None = None
_active_poll_task: asyncio.Task[None] | None = None
_last_auth_error: str | None = None


async def _resolve_oauth_authority() -> str:
    """Discover the subscription's Entra tenant ID from ARM's 401 `WWW-Authenticate` header."""
    global _resolved_authority
    if _resolved_authority:
        return _resolved_authority

    sub_id = settings.azure_subscription_id.strip()
    if sub_id:
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.get(
                    f"https://management.azure.com/subscriptions/{sub_id}?api-version=2020-01-01"
                )
            www_auth = resp.headers.get("www-authenticate", "")
            match = re.search(r"login\.windows\.net/([0-9a-fA-F-]{36})", www_auth)
            if match:
                tenant_id = match.group(1)
                _resolved_authority = f"https://login.microsoftonline.com/{tenant_id}/oauth2/v2.0"
                return _resolved_authority
        except Exception as exc:
            logger.debug("Could not auto-discover Azure tenant ID: %s", exc)

    _resolved_authority = "https://login.microsoftonline.com/common/oauth2/v2.0"
    return _resolved_authority


def is_vm_power_configured() -> bool:
    """Return True when subscription ID, resource group, and VM name are set."""
    return bool(
        settings.azure_subscription_id.strip()
        and settings.azure_resource_group.strip()
        and settings.azure_vm_name.strip()
    )


def _read_token_cache() -> dict[str, Any] | None:
    if not _TOKEN_CACHE_PATH.exists():
        return None
    try:
        return json.loads(_TOKEN_CACHE_PATH.read_text(encoding="utf-8"))
    except Exception:
        return None


def _write_token_cache(payload: dict[str, Any]) -> None:
    expires_in = int(payload.get("expires_in", 3600))
    record = {
        "access_token": payload.get("access_token", ""),
        "refresh_token": payload.get("refresh_token", ""),
        "expires_at": time.time() + max(60, expires_in - 120),
    }
    _TOKEN_CACHE_PATH.write_text(json.dumps(record, indent=2), encoding="utf-8")


def clear_cached_token() -> None:
    """Remove any locally cached Azure OAuth token and reset pending auth errors."""
    global _last_auth_error
    _last_auth_error = None
    if _TOKEN_CACHE_PATH.exists():
        _TOKEN_CACHE_PATH.unlink()


async def _refresh_access_token(refresh_token: str) -> str | None:
    authority = await _resolve_oauth_authority()
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            f"{authority}/token",
            data={
                "client_id": _AZURE_PUBLIC_CLIENT_ID,
                "grant_type": "refresh_token",
                "refresh_token": refresh_token,
                "scope": _ARM_SCOPE,
            },
        )
    if resp.status_code != 200:
        clear_cached_token()
        return None
    data = resp.json()
    _write_token_cache(data)
    return data.get("access_token")


def _try_az_cli_token() -> str | None:
    az_bin = shutil.which("az")
    if not az_bin:
        return None
    try:
        proc = subprocess.run(
            [
                az_bin,
                "account",
                "get-access-token",
                "--resource",
                "https://management.azure.com/",
                "--query",
                "accessToken",
                "-o",
                "tsv",
            ],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        token = proc.stdout.strip()
        return token if proc.returncode == 0 and token else None
    except Exception:
        return None


async def get_arm_access_token() -> tuple[str | None, str]:
    """Return `(access_token, auth_method)` from local cache, refresh token, or `az` CLI."""
    cached = _read_token_cache()
    if cached:
        if cached.get("access_token") and time.time() < float(cached.get("expires_at", 0)):
            return cached["access_token"], "device_code"
        if cached.get("refresh_token"):
            refreshed = await _refresh_access_token(cached["refresh_token"])
            if refreshed:
                return refreshed, "device_code"

    cli_token = await asyncio.to_thread(_try_az_cli_token)
    if cli_token:
        return cli_token, "az_cli"

    return None, "none"


async def _poll_device_code_token(device_code: str, interval: int, expires_in: int) -> None:
    """Poll Microsoft token endpoint in the background until user completes browser login."""
    global _last_auth_error
    authority = await _resolve_oauth_authority()
    deadline = time.time() + expires_in
    poll_interval = max(2, interval)

    async with httpx.AsyncClient(timeout=15.0) as client:
        while time.time() < deadline:
            await asyncio.sleep(poll_interval)
            resp = await client.post(
                f"{authority}/token",
                data={
                    "client_id": _AZURE_PUBLIC_CLIENT_ID,
                    "grant_type": "urn:ietf:params:oauth:grant-type:device_code",
                    "device_code": device_code,
                },
            )
            data = resp.json()
            if resp.status_code == 200 and data.get("access_token"):
                _write_token_cache(data)
                _last_auth_error = None
                return

            err = data.get("error")
            if err == "authorization_pending":
                continue
            if err == "slow_down":
                poll_interval += 2
                continue

            _last_auth_error = data.get("error_description") or err or "Azure sign-in failed."
            logger.warning("Azure device-code login failed: %s", _last_auth_error)
            return

    _last_auth_error = "Azure sign-in timed out before completion. Please try again."


async def start_device_code_auth() -> dict[str, Any]:
    """Start OAuth2 Device Code login and return the verification URI and short user code."""
    global _active_poll_task, _last_auth_error
    _last_auth_error = None
    authority = await _resolve_oauth_authority()

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            f"{authority}/devicecode",
            data={
                "client_id": _AZURE_PUBLIC_CLIENT_ID,
                "scope": _ARM_SCOPE,
            },
        )
    if resp.status_code != 200:
        raise RuntimeError(
            "Could not initiate Microsoft sign-in. "
            f"| Error log: HTTP {resp.status_code} {resp.text}"
        )

    payload = resp.json()
    if _active_poll_task and not _active_poll_task.done():
        _active_poll_task.cancel()

    _active_poll_task = asyncio.create_task(
        _poll_device_code_token(
            device_code=payload["device_code"],
            interval=int(payload.get("interval", 5)),
            expires_in=int(payload.get("expires_in", 600)),
        )
    )
    return {
        "user_code": payload["user_code"],
        "verification_uri": payload["verification_uri"],
        "expires_in": int(payload.get("expires_in", 600)),
        "message": payload.get("message", ""),
    }


def _vm_arm_base_url() -> str:
    return (
        "https://management.azure.com/subscriptions/"
        f"{settings.azure_subscription_id.strip()}/resourceGroups/"
        f"{settings.azure_resource_group.strip()}/providers/Microsoft.Compute/"
        f"virtualMachines/{settings.azure_vm_name.strip()}"
    )


def _extract_power_state(statuses: list[dict[str, Any]]) -> str:
    for item in statuses:
        code = str(item.get("code", ""))
        if code.startswith("PowerState/"):
            return code.split("/", 1)[1].lower()
    return "unknown"


async def get_azure_vm_status() -> dict[str, Any]:
    """Return Azure VM auth status and current ARM power state (never throws on unauth)."""
    configured = is_vm_power_configured()
    base_info: dict[str, Any] = {
        "configured": configured,
        "authenticated": False,
        "auth_method": "none",
        "vm_name": settings.azure_vm_name,
        "resource_group": settings.azure_resource_group,
        "power_state": "unknown",
        "auth_error": _last_auth_error,
    }
    if not configured:
        return base_info

    token, auth_method = await get_arm_access_token()
    if not token:
        return base_info

    base_info["authenticated"] = True
    base_info["auth_method"] = auth_method

    url = f"{_vm_arm_base_url()}/instanceView?api-version={_ARM_API_VERSION}"
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(url, headers={"Authorization": f"Bearer {token}"})

    if resp.status_code == 401:
        clear_cached_token()
        base_info["authenticated"] = False
        base_info["auth_method"] = "none"
        base_info["auth_error"] = "Azure session expired. Please sign in again."
        return base_info

    if resp.status_code != 200:
        raise RuntimeError(
            "Unable to query Azure VM power state. "
            f"| Error log: HTTP {resp.status_code} {resp.text[:300]}"
        )

    data = resp.json()
    base_info["power_state"] = _extract_power_state(data.get("statuses", []))
    return base_info


async def trigger_azure_vm_power(action: Literal["start", "deallocate"]) -> dict[str, Any]:
    """Invoke Azure ARM `start` or `deallocate` on the configured VM and return status."""
    if not is_vm_power_configured():
        raise RuntimeError(
            "AZURE_SUBSCRIPTION_ID and AZURE_RESOURCE_GROUP must be set in backend/.env."
        )

    token, _ = await get_arm_access_token()
    if not token:
        raise PermissionError(
            "Not signed in to Azure. Click 'Sign in to Azure' inside VM Engines (7) first."
        )

    url = f"{_vm_arm_base_url()}/{action}?api-version={_ARM_API_VERSION}"
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(url, headers={"Authorization": f"Bearer {token}"})

    if resp.status_code not in (200, 202, 204):
        raise RuntimeError(
            f"Azure rejected the VM {action} request. "
            f"| Error log: HTTP {resp.status_code} {resp.text[:300]}"
        )

    status = await get_azure_vm_status()
    if status["power_state"] == "unknown":
        status["power_state"] = "starting" if action == "start" else "deallocating"
    return status


def _parse_iso_utc(raw: str) -> datetime | None:
    try:
        return datetime.fromisoformat(raw.replace("Z", "+00:00")).astimezone(timezone.utc)
    except Exception:
        return None


def _accumulate_daily_seconds(
    daily_totals: dict[str, int],
    start_dt: datetime,
    end_dt: datetime,
) -> None:
    """Split a `[start_dt, end_dt]` UTC interval into per-day local-date buckets."""
    if end_dt <= start_dt:
        return
    local_tz = datetime.now().astimezone().tzinfo
    cursor = start_dt.astimezone(local_tz)
    end_local = end_dt.astimezone(local_tz)

    while cursor < end_local:
        next_midnight = (cursor + timedelta(days=1)).replace(
            hour=0, minute=0, second=0, microsecond=0
        )
        segment_end = min(end_local, next_midnight)
        day_key = cursor.strftime("%Y-%m-%d")
        daily_totals[day_key] = daily_totals.get(day_key, 0) + int(
            (segment_end - cursor).total_seconds()
        )
        cursor = next_midnight


async def get_azure_vm_uptime(days: int = 7) -> dict[str, Any]:
    """Compute daily VM ON duration from Azure Activity Log start/deallocate events."""
    now_utc = datetime.now(timezone.utc)
    local_tz = datetime.now().astimezone().tzinfo
    today_key = now_utc.astimezone(local_tz).strftime("%Y-%m-%d")

    empty_days = [
        {
            "date": (now_utc.astimezone(local_tz) - timedelta(days=offset)).strftime("%Y-%m-%d"),
            "seconds": 0,
        }
        for offset in range(days - 1, -1, -1)
    ]

    if not is_vm_power_configured():
        return {
            "today_seconds": 0,
            "current_session_seconds": 0,
            "daily_history": empty_days,
            "recent_events": [],
            "source": "unconfigured",
        }

    token, _ = await get_arm_access_token()
    if not token:
        return {
            "today_seconds": 0,
            "current_session_seconds": 0,
            "daily_history": empty_days,
            "recent_events": [],
            "source": "unauthenticated",
        }

    vm_status = await get_azure_vm_status()
    is_running = vm_status.get("power_state") == "running"

    start_window = (now_utc - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
    end_window = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    resource_uri = (
        f"/subscriptions/{settings.azure_subscription_id.strip()}"
        f"/resourceGroups/{settings.azure_resource_group.strip()}"
        f"/providers/Microsoft.Compute/virtualMachines/{settings.azure_vm_name.strip()}"
    )
    odata_filter = (
        f"eventTimestamp ge '{start_window}' and eventTimestamp le '{end_window}' "
        f"and resourceUri eq '{resource_uri}'"
    )
    url = (
        f"https://management.azure.com/subscriptions/{settings.azure_subscription_id.strip()}"
        f"/providers/Microsoft.Insights/eventtypes/management/values"
        f"?api-version=2015-04-01&$filter={odata_filter}"
    )

    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.get(url, headers={"Authorization": f"Bearer {token}"})

    if resp.status_code != 200:
        raise RuntimeError(
            "Unable to fetch Azure Activity Log for VM uptime. "
            f"| Error log: HTTP {resp.status_code} {resp.text[:300]}"
        )

    raw_events = resp.json().get("value", [])
    power_events: list[dict[str, Any]] = []
    seen_ops: set[str] = set()
    for ev in raw_events:
        op = str(ev.get("operationName", {}).get("value", "")).lower()
        status_val = str(ev.get("status", {}).get("value", "")).lower()
        if status_val != "succeeded":
            continue
        if op.endswith("/virtualmachines/start/action"):
            action = "start"
        elif op.endswith("/virtualmachines/deallocate/action"):
            action = "deallocate"
        else:
            continue

        ts = _parse_iso_utc(str(ev.get("eventTimestamp", "")))
        if not ts:
            continue
        op_id = str(ev.get("operationId") or f"{action}:{ts.isoformat()}")
        if op_id in seen_ops:
            continue
        seen_ops.add(op_id)

        power_events.append(
            {
                "action": action,
                "ts": ts,
                "timestamp": ts.isoformat(),
                "caller": str(ev.get("caller") or "Azure"),
            }
        )

    power_events.sort(key=lambda e: e["ts"])

    # Collapse Azure's duplicate sub-status records for the same action within 2 minutes.
    deduped_events: list[dict[str, Any]] = []
    for ev in power_events:
        if (
            deduped_events
            and deduped_events[-1]["action"] == ev["action"]
            and (ev["ts"] - deduped_events[-1]["ts"]).total_seconds() < 120
        ):
            continue
        deduped_events.append(ev)
    power_events = deduped_events

    window_start = now_utc - timedelta(days=days)
    daily_totals: dict[str, int] = {item["date"]: 0 for item in empty_days}
    active_start: datetime | None = None
    current_session_seconds = 0
    saw_any_start = False

    for idx, ev in enumerate(power_events):
        if ev["action"] == "start":
            saw_any_start = True
            if active_start is None:
                active_start = ev["ts"]
        elif ev["action"] == "deallocate":
            if active_start is not None:
                _accumulate_daily_seconds(daily_totals, active_start, ev["ts"])
                active_start = None
            elif idx == 0 and not saw_any_start:
                # Only if the very first event in the window is a deallocate, count from window_start once.
                _accumulate_daily_seconds(daily_totals, window_start, ev["ts"])

    if is_running:
        session_anchor = active_start if active_start is not None else (window_start if not power_events else None)
        if session_anchor is not None:
            _accumulate_daily_seconds(daily_totals, session_anchor, now_utc)
            if active_start is not None:
                current_session_seconds = max(0, int((now_utc - active_start).total_seconds()))

    daily_history = [
        {"date": item["date"], "seconds": min(86400, daily_totals.get(item["date"], 0))}
        for item in empty_days
    ]
    recent_events = [
        {"action": ev["action"], "timestamp": ev["timestamp"], "caller": ev["caller"]}
        for ev in reversed(power_events[-10:])
    ]

    return {
        "today_seconds": min(86400, daily_totals.get(today_key, 0)),
        "current_session_seconds": current_session_seconds,
        "daily_history": daily_history,
        "recent_events": recent_events,
        "source": "azure_activity_log",
    }
