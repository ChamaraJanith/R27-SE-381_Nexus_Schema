import React, { useCallback, useEffect, useState } from "react";
import { splitErrorDetail } from "../services/nexusApi";
import {
    getOrCreateVmSessionId,
    getStoredVmMemberName,
    setStoredVmMemberName,
} from "../lib/vmPresence";

interface VmPowerStatusResponse {
    configured: boolean;
    authenticated: boolean;
    auth_method: string;
    vm_name: string;
    resource_group: string;
    power_state: string;
    auth_error?: string | null;
}

interface VmDeviceCodeResponse {
    user_code: string;
    verification_uri: string;
    expires_in: number;
    message: string;
}

interface VmDailyUptimeItem {
    date: string;
    seconds: number;
}

interface VmPowerEventItem {
    action: string;
    timestamp: string;
    caller: string;
}

interface VmUptimeResponse {
    today_seconds: number;
    current_session_seconds: number;
    daily_history: VmDailyUptimeItem[];
    recent_events: VmPowerEventItem[];
    source: string;
}

interface VmActiveSessionItem {
    session_id: string;
    member_name: string;
    hostname: string;
    last_seen: string;
    seconds_ago: number;
    is_self: boolean;
}

interface VmActiveSessionsResponse {
    ttl_seconds: number;
    active_count: number;
    other_active_count: number;
    sessions: VmActiveSessionItem[];
    db_available: boolean;
}

interface AzureVmDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    onPowerStateChange?: (powerState: string) => void;
    onRefreshHealth?: () => void;
    apiBaseUrl?: string;
}

function formatDuration(totalSeconds: number): string {
    const safe = Math.max(0, Math.floor(totalSeconds));
    const hours = Math.floor(safe / 3600);
    const minutes = Math.floor((safe % 3600) / 60);
    const secs = safe % 60;
    if (hours > 0) return `${hours}h ${minutes}m`;
    if (minutes > 0) return `${minutes}m ${secs}s`;
    return `${secs}s`;
}

/** Dedicated slide-over drawer for Azure VM power control (Start/Deallocate) and daily uptime tracking. */
export const AzureVmDrawer: React.FC<AzureVmDrawerProps> = ({
    isOpen,
    onClose,
    onPowerStateChange,
    onRefreshHealth,
    apiBaseUrl = "http://localhost:8000",
}) => {
    const [vmPower, setVmPower] = useState<VmPowerStatusResponse | null>(null);
    const [uptime, setUptime] = useState<VmUptimeResponse | null>(null);
    const [deviceCode, setDeviceCode] = useState<VmDeviceCodeResponse | null>(null);
    const [codeCopied, setCodeCopied] = useState(false);
    const [loading, setLoading] = useState(false);
    const [vmBusy, setVmBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [liveTickOffset, setLiveTickOffset] = useState(0);
    const [activeSessions, setActiveSessions] = useState<VmActiveSessionsResponse | null>(null);
    const [memberNameInput, setMemberNameInput] = useState<string>(() => getStoredVmMemberName());
    const [forceConfirmMessage, setForceConfirmMessage] = useState<string | null>(null);

    const fetchSessions = useCallback(async () => {
        try {
            const sessionId = getOrCreateVmSessionId();
            const res = await fetch(
                `${apiBaseUrl}/api/v1/infra/vm/sessions?session_id=${encodeURIComponent(sessionId)}`
            );
            if (res.ok) {
                const json: VmActiveSessionsResponse = await res.json();
                setActiveSessions(json);
            }
        } catch {
            // Silently ignore if backend is unreachable.
        }
    }, [apiBaseUrl]);

    const handleSaveMemberName = async () => {
        const clean = memberNameInput.trim();
        setStoredVmMemberName(clean);
        try {
            const sessionId = getOrCreateVmSessionId();
            const res = await fetch(`${apiBaseUrl}/api/v1/infra/vm/heartbeat`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    session_id: sessionId,
                    member_name: clean || null,
                }),
            });
            if (res.ok) {
                const json: VmActiveSessionsResponse = await res.json();
                setActiveSessions(json);
            }
        } catch {
            // Ignore when offline.
        }
    };

    const fetchAll = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const statusRes = await fetch(`${apiBaseUrl}/api/v1/infra/vm/status`);
            if (!statusRes.ok) {
                const errBody = await statusRes.json().catch(() => ({}));
                throw new Error(errBody.detail || `HTTP ${statusRes.status}`);
            }
            const statusJson: VmPowerStatusResponse = await statusRes.json();
            setVmPower(statusJson);
            onPowerStateChange?.(statusJson.authenticated ? statusJson.power_state : "unknown");
            if (statusJson.authenticated) {
                setDeviceCode(null);
                const uptimeRes = await fetch(`${apiBaseUrl}/api/v1/infra/vm/uptime`);
                if (uptimeRes.ok) {
                    const uptimeJson: VmUptimeResponse = await uptimeRes.json();
                    setUptime(uptimeJson);
                    setLiveTickOffset(0);
                }
            } else {
                setUptime(null);
            }
            if (statusJson.auth_error) {
                setError(statusJson.auth_error);
                setDeviceCode(null);
            }
            await fetchSessions();
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Failed to load Azure VM status";
            setError(
                msg === "Failed to fetch"
                    ? "FastAPI backend (localhost:8000) is offline. Click 'Start Backend' in the top header first. | Error log: Failed to fetch"
                    : msg
            );
        } finally {
            setLoading(false);
        }
    }, [apiBaseUrl, onPowerStateChange, fetchSessions]);

    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        const load = async () => {
            if (!cancelled) {
                await fetchAll();
            }
        };
        void load();
        return () => {
            cancelled = true;
        };
    }, [isOpen, fetchAll]);

    // Poll while Device Code sign-in is pending or VM power state is transitioning.
    useEffect(() => {
        if (!isOpen) return;
        const isTransitioning =
            vmPower?.power_state === "starting" || vmPower?.power_state === "deallocating";
        if (!deviceCode && !isTransitioning) return;

        const timer = window.setInterval(() => {
            void fetchAll();
        }, 2500);
        return () => window.clearInterval(timer);
    }, [isOpen, deviceCode, vmPower?.power_state, fetchAll]);

    // Tick live session/today timers smoothly every second while the VM is running.
    useEffect(() => {
        if (!isOpen || vmPower?.power_state !== "running") return;
        const ticker = window.setInterval(() => {
            setLiveTickOffset((prev) => prev + 1);
        }, 1000);
        return () => window.clearInterval(ticker);
    }, [isOpen, vmPower?.power_state]);

    const handleAzureSignIn = async () => {
        setVmBusy(true);
        setError(null);
        try {
            const res = await fetch(`${apiBaseUrl}/api/v1/infra/vm/auth/start`, { method: "POST" });
            if (!res.ok) {
                const errBody = await res.json().catch(() => ({}));
                throw new Error(errBody.detail || `HTTP ${res.status}`);
            }
            const payload: VmDeviceCodeResponse = await res.json();
            setDeviceCode(payload);
            setCodeCopied(false);
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : "Failed to start Azure sign-in");
        } finally {
            setVmBusy(false);
        }
    };

    const handleAzureSignOut = async () => {
        setVmBusy(true);
        try {
            await fetch(`${apiBaseUrl}/api/v1/infra/vm/auth/logout`, { method: "POST" });
            setDeviceCode(null);
            setUptime(null);
            await fetchAll();
        } finally {
            setVmBusy(false);
        }
    };

    const handleVmPowerAction = async (action: "start" | "deallocate", force = false) => {
        if (vmBusy) return;
        setVmBusy(true);
        setError(null);
        if (force || action === "start") {
            setForceConfirmMessage(null);
        }
        try {
            const sessionId = getOrCreateVmSessionId();
            const res = await fetch(`${apiBaseUrl}/api/v1/infra/vm/power`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action, session_id: sessionId, force }),
            });
            if (res.status === 409 && action === "deallocate") {
                const errBody = await res.json().catch(() => ({}));
                setForceConfirmMessage(
                    errBody.detail ||
                        "Another team member is currently active on the shared VM."
                );
                await fetchSessions();
                return;
            }
            if (!res.ok) {
                const errBody = await res.json().catch(() => ({}));
                throw new Error(errBody.detail || `HTTP ${res.status}`);
            }
            const updated: VmPowerStatusResponse = await res.json();
            setVmPower(updated);
            onPowerStateChange?.(updated.authenticated ? updated.power_state : "unknown");
            onRefreshHealth?.();
            await fetchAll();
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : `Failed to ${action} Azure VM`);
        } finally {
            setVmBusy(false);
        }
    };

    if (!isOpen) return null;

    const todaySeconds = (uptime?.today_seconds ?? 0) + (vmPower?.power_state === "running" ? liveTickOffset : 0);
    const sessionSeconds =
        (uptime?.current_session_seconds ?? 0) +
        (vmPower?.power_state === "running" && (uptime?.current_session_seconds ?? 0) > 0 ? liveTickOffset : 0);
    const maxDaySeconds = Math.max(
        3600,
        ...(uptime?.daily_history.map((d) => d.seconds) ?? [0])
    );

    return (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/70 backdrop-blur-sm">
            <div className="flex h-full w-full max-w-md flex-col border-l border-slate-800 bg-slate-900 text-slate-100 shadow-2xl">
                {/* Header */}
                <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
                    <div>
                        <h2 className="text-base font-semibold tracking-tight text-white">
                            Azure VM Control &amp; Uptime
                        </h2>
                        <p className="text-xs text-slate-400">
                            VM: <span className="font-mono text-cyan-400">{vmPower?.vm_name ?? "nexus-db-server"}</span>
                            {vmPower?.resource_group ? ` · ${vmPower.resource_group}` : ""}
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => void fetchAll()}
                            disabled={loading || vmBusy}
                            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
                        >
                            {loading ? "Syncing..." : "Refresh"}
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
                            aria-label="Close drawer"
                        >
                            ✕
                        </button>
                    </div>
                </div>

                {/* Error Alert */}
                {error && (() => {
                    const { reason, rawLog } = splitErrorDetail(error);
                    return (
                        <div className="mx-5 mt-3 rounded-lg border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-100">
                            <p className="font-medium">{reason}</p>
                            {rawLog && (
                                <p className="mt-1 font-mono text-[11px] text-rose-300/80 break-all">
                                    Error log: {rawLog}
                                </p>
                            )}
                        </div>
                    );
                })()}

                <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                    {/* Power Control Card */}
                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                        <div className="flex items-center justify-between gap-2">
                            <div>
                                <p className="text-xs font-medium text-slate-400">Power State</p>
                                <span
                                    className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase ${
                                        vmPower?.power_state === "running"
                                            ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                                            : vmPower?.power_state === "starting" || vmPower?.power_state === "deallocating"
                                                ? "bg-amber-500/15 text-amber-300 border border-amber-500/30 animate-pulse"
                                                : "bg-slate-800 text-slate-300 border border-slate-700"
                                    }`}
                                >
                                    {vmPower?.authenticated ? vmPower.power_state : "Not Signed In"}
                                </span>
                            </div>

                            {!vmPower?.authenticated ? (
                                <button
                                    type="button"
                                    onClick={() => void handleAzureSignIn()}
                                    disabled={vmBusy || !vmPower?.configured}
                                    className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50 cursor-pointer"
                                >
                                    {vmBusy ? "Starting..." : "Sign in to Azure"}
                                </button>
                            ) : (
                                <div className="flex items-center gap-2">
                                    {vmPower.power_state === "running" ? (
                                        <button
                                            type="button"
                                            onClick={() => void handleVmPowerAction("deallocate", false)}
                                            disabled={vmBusy}
                                            title={
                                                activeSessions && activeSessions.other_active_count > 0
                                                    ? `${activeSessions.other_active_count} other teammate(s) active on this VM`
                                                    : "Deallocate VM (stops Azure compute billing)"
                                            }
                                            className={`rounded-lg border px-3 py-2 text-xs font-medium disabled:opacity-50 cursor-pointer ${
                                                activeSessions && activeSessions.other_active_count > 0
                                                    ? "border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                                                    : "border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                                            }`}
                                        >
                                            {vmBusy
                                                ? "Working..."
                                                : activeSessions && activeSessions.other_active_count > 0
                                                    ? `Deallocate (${activeSessions.other_active_count} active)`
                                                    : "Deallocate VM"}
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => void handleVmPowerAction("start")}
                                            disabled={vmBusy || vmPower.power_state === "starting" || vmPower.power_state === "deallocating"}
                                            className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50 cursor-pointer"
                                        >
                                            {vmPower.power_state === "starting" ? "Booting VM..." : vmBusy ? "Starting..." : "Start VM"}
                                        </button>
                                    )}
                                    {vmPower.auth_method === "device_code" && (
                                        <button
                                            type="button"
                                            onClick={() => void handleAzureSignOut()}
                                            disabled={vmBusy}
                                            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-2 text-[11px] text-slate-400 hover:text-white cursor-pointer"
                                        >
                                            Sign out
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>

                        {vmPower && !vmPower.configured && (
                            <p className="mt-2.5 text-[11px] text-amber-300">
                                Set <code className="font-mono">AZURE_SUBSCRIPTION_ID</code> and{' '}
                                <code className="font-mono">AZURE_RESOURCE_GROUP</code> in{' '}
                                <code className="font-mono">backend/.env</code> to enable Azure VM control.
                            </p>
                        )}

                        {deviceCode && !vmPower?.authenticated && (
                            <div className="mt-3 rounded-lg border border-cyan-500/30 bg-cyan-950/30 p-3 text-xs text-slate-200 space-y-2">
                                <p className="text-[11px] text-slate-300">
                                    1. Copy this code and paste it at Microsoft Device Login:
                                </p>
                                <div className="flex items-center justify-between gap-2">
                                    <code className="rounded bg-slate-900 px-2.5 py-1 font-mono text-sm font-bold tracking-widest text-cyan-300 border border-slate-700">
                                        {deviceCode.user_code}
                                    </code>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                void navigator.clipboard.writeText(deviceCode.user_code);
                                                setCodeCopied(true);
                                            }}
                                            className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700 cursor-pointer"
                                        >
                                            {codeCopied ? "Copied!" : "Copy Code"}
                                        </button>
                                        <a
                                            href={deviceCode.verification_uri}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="rounded bg-cyan-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-cyan-500"
                                        >
                                            Open Microsoft Login ↗
                                        </a>
                                    </div>
                                </div>
                                <p className="text-[11px] text-slate-400">
                                    Waiting for sign-in confirmation... updates automatically.
                                </p>
                            </div>
                        )}

                        {forceConfirmMessage && (
                            <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-950/40 p-3 text-xs text-amber-100 space-y-2.5">
                                <p className="font-semibold text-amber-200">
                                    Active Team Member Detected
                                </p>
                                <p className="text-[11px] leading-relaxed text-amber-100/90">
                                    {forceConfirmMessage}
                                </p>
                                <div className="flex items-center justify-end gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setForceConfirmMessage(null)}
                                        disabled={vmBusy}
                                        className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => void handleVmPowerAction("deallocate", true)}
                                        disabled={vmBusy}
                                        className="rounded-md border border-rose-500/50 bg-rose-600/80 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
                                    >
                                        Force Deallocate Anyway
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Active Team Members Card */}
                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                            <h3 className="text-xs font-semibold text-slate-200">
                                Active Team Members
                            </h3>
                            <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                    activeSessions && activeSessions.other_active_count > 0
                                        ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                                        : activeSessions?.db_available
                                            ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                                            : "bg-slate-800 text-slate-400 border border-slate-700"
                                }`}
                            >
                                {!activeSessions?.db_available
                                    ? "DB Offline"
                                    : activeSessions.other_active_count > 0
                                        ? `${activeSessions.active_count} active (${activeSessions.other_active_count} other)`
                                        : `${activeSessions.active_count} active (only you)`}
                            </span>
                        </div>

                        <div className="flex items-center gap-2">
                            <input
                                type="text"
                                value={memberNameInput}
                                onChange={(e) => setMemberNameInput(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                        void handleSaveMemberName();
                                    }
                                }}
                                placeholder="Your name (e.g. Chamara)"
                                maxLength={60}
                                className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                            />
                            <button
                                type="button"
                                onClick={() => void handleSaveMemberName()}
                                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
                            >
                                Save
                            </button>
                        </div>

                        {activeSessions?.db_available && activeSessions.sessions.length > 0 ? (
                            <div className="space-y-1.5">
                                {activeSessions.sessions.map((s) => (
                                    <div
                                        key={s.session_id}
                                        className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-900/60 px-2.5 py-1.5 text-[11px]"
                                    >
                                        <div className="flex items-center gap-2 min-w-0">
                                            <span
                                                className={`h-2 w-2 rounded-full ${
                                                    s.is_self ? "bg-emerald-400" : "bg-amber-400 animate-pulse"
                                                }`}
                                            />
                                            <span className="truncate font-medium text-slate-100">
                                                {s.member_name}
                                            </span>
                                            {s.is_self && (
                                                <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-cyan-300">
                                                    You
                                                </span>
                                            )}
                                        </div>
                                        <span className="font-mono text-[10px] text-slate-400 shrink-0">
                                            {s.seconds_ago < 5 ? "just now" : `${s.seconds_ago}s ago`}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="text-[11px] text-slate-400">
                                {activeSessions?.db_available
                                    ? "No active sessions recorded yet."
                                    : "Start nexus_postgres to track live team presence."}
                            </p>
                        )}
                    </div>

                    {/* Daily Uptime & 7-Day History */}
                    {vmPower?.authenticated && uptime && (
                        <>
                            <div className="grid grid-cols-2 gap-3">
                                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                                    <p className="text-[11px] text-slate-400">Today&apos;s ON Time</p>
                                    <p className="mt-1 font-mono text-lg font-bold text-emerald-400">
                                        {formatDuration(todaySeconds)}
                                    </p>
                                </div>
                                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                                    <p className="text-[11px] text-slate-400">Current Session</p>
                                    <p className="mt-1 font-mono text-lg font-bold text-cyan-300">
                                        {vmPower.power_state === "running" && sessionSeconds > 0
                                            ? formatDuration(sessionSeconds)
                                            : "Offline"}
                                    </p>
                                </div>
                            </div>

                            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                                <h3 className="text-xs font-semibold text-slate-200 mb-3">
                                    Last 7 Days VM Runtime (Azure Activity Log)
                                </h3>
                                <div className="space-y-2">
                                    {uptime.daily_history.map((day) => {
                                        const pct = Math.min(100, Math.round((day.seconds / maxDaySeconds) * 100));
                                        return (
                                            <div key={day.date} className="space-y-1">
                                                <div className="flex items-center justify-between text-[11px]">
                                                    <span className="font-mono text-slate-400">{day.date}</span>
                                                    <span className="font-mono text-slate-200">
                                                        {day.seconds > 0 ? formatDuration(day.seconds) : "0m"}
                                                    </span>
                                                </div>
                                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                                                    <div
                                                        className="h-full rounded-full bg-cyan-400 transition-all duration-300"
                                                        style={{ width: `${pct}%` }}
                                                    />
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {uptime.recent_events.length > 0 && (
                                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                                    <h3 className="text-xs font-semibold text-slate-200 mb-2.5">
                                        Recent Start / Deallocate Events
                                    </h3>
                                    <div className="space-y-2">
                                        {uptime.recent_events.map((ev, idx) => (
                                            <div
                                                key={`${ev.timestamp}-${idx}`}
                                                className="flex items-center justify-between border-b border-slate-800/70 pb-1.5 last:border-0 last:pb-0 text-[11px]"
                                            >
                                                <span
                                                    className={`font-medium uppercase ${
                                                        ev.action === "start" ? "text-emerald-400" : "text-rose-400"
                                                    }`}
                                                >
                                                    {ev.action}
                                                </span>
                                                <span className="font-mono text-slate-400">
                                                    {new Date(ev.timestamp).toLocaleString()}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};
