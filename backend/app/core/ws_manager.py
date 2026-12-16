"""
WebSocket telemetry manager for streaming real-time LangGraph execution logs
and terminal completion/error frames to subscribed frontend clients.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Literal
from fastapi import WebSocket

from app.core.schemas import AgentLogEntry


class JobTelemetryManager:
    """Manages per-job WebSocket connections, frame replay history, and broadcasts."""

    def __init__(self) -> None:
        self._connections: dict[str, list[WebSocket]] = defaultdict(list)
        # Buffer past frames so clients connecting slightly after job start still receive logs.
        self._history: dict[str, list[dict[str, Any]]] = defaultdict(list)
        self._terminal_frames: dict[str, dict[str, Any]] = {}

    async def connect(self, job_id: str, websocket: WebSocket) -> None:
        """Accept a WebSocket client, register it for `job_id`, and replay buffered frames."""
        await websocket.accept()
        self._connections[job_id].append(websocket)

        for frame in list(self._history.get(job_id, [])):
            await websocket.send_json(frame)

        terminal = self._terminal_frames.get(job_id)
        if terminal is not None:
            await websocket.send_json(terminal)

    def disconnect(self, job_id: str, websocket: WebSocket) -> None:
        """Remove a closed or broken WebSocket connection from the job registry."""
        if job_id in self._connections and websocket in self._connections[job_id]:
            self._connections[job_id].remove(websocket)

    async def emit_log(
        self,
        job_id: str,
        component: Literal["C1", "C2", "C3", "C4"],
        node: str,
        level: Literal["INFO", "GUARDRAIL", "REFLEXION", "VERIFIED"],
        message: str,
    ) -> None:
        """Record and broadcast a structured `LOG` telemetry frame for a pipeline node."""
        entry = AgentLogEntry(
            timestamp=datetime.now(timezone.utc).strftime("%H:%M:%S"),
            component=component,
            node=node,
            level=level,
            message=message,
        )
        frame = {"type": "LOG", "payload": entry.model_dump()}
        self._history[job_id].append(frame)
        await self._broadcast(job_id, frame)

    async def emit_complete(self, job_id: str) -> None:
        """Broadcast a terminal `COMPLETE` frame indicating the pipeline finished cleanly."""
        frame = {"type": "COMPLETE"}
        self._terminal_frames[job_id] = frame
        await self._broadcast(job_id, frame)

    async def emit_error(self, job_id: str, detail: str) -> None:
        """Broadcast a terminal `ERROR` frame with the failure reason."""
        frame = {"type": "ERROR", "detail": detail}
        self._terminal_frames[job_id] = frame
        await self._broadcast(job_id, frame)

    async def _broadcast(self, job_id: str, frame: dict[str, Any]) -> None:
        """Send a frame to all active sockets for `job_id`, pruning disconnected clients."""
        stale: list[WebSocket] = []
        for ws in list(self._connections.get(job_id, [])):
            try:
                await ws.send_json(frame)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.disconnect(job_id, ws)


telemetry_manager = JobTelemetryManager()