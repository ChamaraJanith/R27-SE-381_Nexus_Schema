import React, { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, AlertTriangle, RefreshCw, Terminal, RotateCcw, Square, Play } from "lucide-react";
import { splitErrorDetail } from "../services/nexusApi";

export interface VenvStatusSummary {
    venvExists: boolean;
    requirementsSynced: boolean;
    taskRunning: boolean;
}

interface VenvStatusResponse extends VenvStatusSummary {
    ok: boolean;
    platform: string;
    envFileExists: boolean;
    batScriptExists: boolean;
    requirementsCount: number;
    requirementsHash: string | null;
    syncedHash: string | null;
    pythonVersion: string | null;
    backendRunning: boolean;
    lastMode: "sync" | "rebuild" | null;
    lastExitCode: number | null;
    lastFinishedAt: string | null;
    lastError: string | null;
    logTail: string;
}

interface BackendEnvDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    onStatusChange?: (summary: VenvStatusSummary) => void;
    onBackendRefresh?: () => void;
}

export const BackendEnvDrawer: React.FC<BackendEnvDrawerProps> = ({
    isOpen,
    onClose,
    onStatusChange,
    onBackendRefresh,
}) => {
    const [status, setStatus] = useState<VenvStatusResponse | null>(null);
    const [loading, setLoading] = useState<boolean>(false);
    const [submitting, setSubmitting] = useState<boolean>(false);
    const [autoStartBackend, setAutoStartBackend] = useState<boolean>(true);
    const [autoStartNote, setAutoStartNote] = useState<string | null>(null);
    const [confirmRebuild, setConfirmRebuild] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);

    const logBoxRef = useRef<HTMLPreElement | null>(null);
    const wasRunningRef = useRef<boolean>(false);
    const pendingAutoStartRef = useRef<boolean>(false);
    const onStatusChangeRef = useRef(onStatusChange);
    const onBackendRefreshRef = useRef(onBackendRefresh);

    useEffect(() => {
        onStatusChangeRef.current = onStatusChange;
    }, [onStatusChange]);

    useEffect(() => {
        onBackendRefreshRef.current = onBackendRefresh;
    }, [onBackendRefresh]);

    const fetchStatus = useCallback(async (silent = false) => {
        if (!silent) {
            setLoading(true);
        }
        try {
            const res = await fetch("/__dev/venv-status");
            if (!res.ok) {
                const errBody = await res.json().catch(() => ({}));
                throw new Error(errBody.error || `HTTP ${res.status}`);
            }
            const json: VenvStatusResponse = await res.json();
            setStatus(json);
            setError(null);
            onStatusChangeRef.current?.({
                venvExists: json.venvExists,
                requirementsSynced: json.requirementsSynced,
                taskRunning: json.taskRunning,
            });

            if (wasRunningRef.current && !json.taskRunning) {
                wasRunningRef.current = false;
                if (json.lastExitCode === 0 && pendingAutoStartRef.current) {
                    pendingAutoStartRef.current = false;
                    setAutoStartNote("Starting FastAPI backend via existing launcher...");
                    const startRes = await fetch("/__dev/start-backend", { method: "POST" });
                    const startBody = await startRes.json().catch(() => ({}));
                    if (startRes.ok) {
                        // Poll briefly while Uvicorn finishes importing app.main and binds port 8000.
                        for (let i = 0; i < 10; i += 1) {
                            await new Promise((r) => setTimeout(r, 800));
                            onBackendRefreshRef.current?.();
                            const refreshRes = await fetch("/__dev/venv-status");
                            if (refreshRes.ok) {
                                const refreshed: VenvStatusResponse = await refreshRes.json();
                                setStatus(refreshed);
                                if (refreshed.backendRunning) {
                                    break;
                                }
                            }
                        }
                        setAutoStartNote("FastAPI backend started automatically on port 8000.");
                        onBackendRefreshRef.current?.();
                    } else {
                        setAutoStartNote(
                            `Setup succeeded, but backend auto-start failed: ${startBody.error || `HTTP ${startRes.status}`}`
                        );
                    }
                } else {
                    pendingAutoStartRef.current = false;
                    onBackendRefreshRef.current?.();
                }
            } else {
                wasRunningRef.current = json.taskRunning;
            }
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Failed to inspect backend virtual environment.";
            setError(msg);
        } finally {
            if (!silent) {
                setLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;

        const load = async () => {
            if (!cancelled) {
                setConfirmRebuild(false);
                await fetchStatus(false);
            }
        };
        void load();

        return () => {
            cancelled = true;
        };
    }, [isOpen, fetchStatus]);

    const isTaskRunning = Boolean(status?.taskRunning);

    // Keep polling while setup_venv.bat is actively running (even if the user closes the drawer)
    // so header status and auto-restart complete reliably, and stop polling immediately when idle.
    useEffect(() => {
        if (!isTaskRunning) return;
        const timer = window.setInterval(() => {
            void fetchStatus(true);
        }, 1200);
        return () => window.clearInterval(timer);
    }, [isTaskRunning, fetchStatus]);

    useEffect(() => {
        if (!isOpen || !logBoxRef.current) return;
        logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }, [isOpen, status?.logTail]);

    const triggerSetup = async (mode: "sync" | "rebuild") => {
        if (submitting || isTaskRunning) return;
        setSubmitting(true);
        setConfirmRebuild(false);
        setAutoStartNote(null);
        setError(null);
        try {
            // Probe live backend state before syncing so stale UI state cannot cause a port-8000 conflict.
            const liveStatusRes = await fetch("/__dev/venv-status");
            const liveStatus: Partial<VenvStatusResponse> = liveStatusRes.ok
                ? await liveStatusRes.json().catch(() => ({}))
                : {};
            const isBackendUp = Boolean(liveStatus.backendRunning ?? status?.backendRunning);

            // If FastAPI is currently running, stop it cleanly through the existing /__dev/stop-backend endpoint first
            // so Windows releases file locks inside backend/.venv before pip/rebuild runs.
            if (isBackendUp) {
                const stopRes = await fetch("/__dev/stop-backend", { method: "POST" });
                const stopBody = await stopRes.json().catch(() => ({}));
                if (!stopRes.ok) {
                    throw new Error(
                        stopBody.error ||
                            `Could not stop the running FastAPI server before updating .venv (HTTP ${stopRes.status}).`
                    );
                }
                onBackendRefreshRef.current?.();
            }

            pendingAutoStartRef.current = autoStartBackend;
            const res = await fetch("/__dev/sync-venv", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ mode }),
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) {
                pendingAutoStartRef.current = false;
                throw new Error(body.error || `Could not start setup script (HTTP ${res.status}).`);
            }
            wasRunningRef.current = true;
            await fetchStatus(true);
        } catch (err: unknown) {
            pendingAutoStartRef.current = false;
            setError(err instanceof Error ? err.message : "Failed to trigger backend .venv setup.");
        } finally {
            setSubmitting(false);
        }
    };

    const handleCancel = async () => {
        setSubmitting(true);
        pendingAutoStartRef.current = false;
        try {
            await fetch("/__dev/cancel-venv", { method: "POST" });
            await fetchStatus(true);
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : "Failed to cancel setup task.");
        } finally {
            setSubmitting(false);
        }
    };

    if (!isOpen) return null;

    const venvReady = Boolean(status?.venvExists && status?.requirementsSynced);

    return (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/70 backdrop-blur-sm">
            <div className="flex h-full w-full max-w-lg flex-col border-l border-slate-800 bg-slate-900 text-slate-100 shadow-2xl">
                {/* Header */}
                <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
                    <div>
                        <h2 className="text-base font-semibold tracking-tight text-white flex items-center gap-2">
                            <Terminal className="w-4 h-4 text-sky-400" />
                            Backend Virtual Environment
                        </h2>
                        <p className="text-xs text-slate-400">
                            Runner: <span className="font-mono text-sky-400">backend/setup_venv.bat</span>
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => void fetchStatus(false)}
                            disabled={loading || submitting}
                            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                        >
                            <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
                            Refresh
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

                {/* Environment Status Grid */}
                <div className="grid grid-cols-2 gap-2.5 border-b border-slate-800 bg-slate-900/60 px-5 py-4 text-xs">
                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                        <div className="text-[11px] text-slate-400">Virtual Env (.venv)</div>
                        <div className="mt-1 flex items-center gap-1.5 font-semibold">
                            <span
                                className={`h-2 w-2 rounded-full ${
                                    status?.venvExists ? "bg-emerald-400" : "bg-rose-400"
                                }`}
                            />
                            <span className={status?.venvExists ? "text-emerald-300" : "text-rose-300"}>
                                {status
                                    ? status.venvExists
                                        ? status.pythonVersion
                                            ? `Python ${status.pythonVersion}`
                                            : "Ready"
                                        : "Missing"
                                    : "Checking..."}
                            </span>
                        </div>
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                        <div className="text-[11px] text-slate-400">requirements.txt</div>
                        <div className="mt-1 flex items-center gap-1.5 font-semibold">
                            <span
                                className={`h-2 w-2 rounded-full ${
                                    venvReady ? "bg-emerald-400" : "bg-amber-400 animate-pulse"
                                }`}
                            />
                            <span className={venvReady ? "text-emerald-300" : "text-amber-300"}>
                                {status
                                    ? venvReady
                                        ? `Synced (${status.requirementsCount} pkgs)`
                                        : `Sync Needed (${status.requirementsCount} pkgs)`
                                    : "Checking..."}
                            </span>
                        </div>
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                        <div className="text-[11px] text-slate-400">Config (backend/.env)</div>
                        <div className="mt-1 flex items-center gap-1.5 font-semibold">
                            <span
                                className={`h-2 w-2 rounded-full ${
                                    status?.envFileExists ? "bg-emerald-400" : "bg-amber-400"
                                }`}
                            />
                            <span className={status?.envFileExists ? "text-emerald-300" : "text-amber-300"}>
                                {status ? (status.envFileExists ? "Present" : "Auto-create on sync") : "..."}
                            </span>
                        </div>
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                        <div className="text-[11px] text-slate-400">FastAPI (:8000)</div>
                        <div className="mt-1 flex items-center gap-1.5 font-semibold">
                            <span
                                className={`h-2 w-2 rounded-full ${
                                    status?.backendRunning ? "bg-emerald-400" : "bg-slate-500"
                                }`}
                            />
                            <span className={status?.backendRunning ? "text-emerald-300" : "text-slate-300"}>
                                {status ? (status.backendRunning ? "Running" : "Stopped") : "..."}
                            </span>
                        </div>
                    </div>
                </div>

                {/* Actions */}
                <div className="border-b border-slate-800 px-5 py-4 space-y-3">
                    <p className="text-[11px] leading-relaxed text-slate-400">
                        Runs <span className="font-mono text-slate-200">backend/setup_venv.bat</span>: creates/activates{" "}
                        <span className="font-mono text-slate-200">.venv</span>, installs new packages from{" "}
                        <span className="font-mono text-slate-200">requirements.txt</span>, ensures{" "}
                        <span className="font-mono text-slate-200">.env</span> exists, clears{" "}
                        <span className="font-mono text-slate-200">__pycache__</span>, and verifies FastAPI imports.
                    </p>

                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={autoStartBackend}
                            onChange={(e) => setAutoStartBackend(e.target.checked)}
                            disabled={isTaskRunning}
                            className="rounded border-slate-600 bg-slate-800 text-emerald-500 focus:ring-emerald-500"
                        />
                        <span>Auto-start / restart FastAPI backend after setup succeeds</span>
                    </label>

                    <div className="flex flex-wrap items-center gap-2.5">
                        <button
                            type="button"
                            onClick={() => void triggerSetup("sync")}
                            disabled={submitting || isTaskRunning}
                            className="flex-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
                        >
                            {isTaskRunning ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                                <Play className="w-3.5 h-3.5" />
                            )}
                            {isTaskRunning ? "Running setup_venv.bat..." : "Sync & Activate .venv"}
                        </button>

                        {isTaskRunning ? (
                            <button
                                type="button"
                                onClick={() => void handleCancel()}
                                disabled={submitting}
                                className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                            >
                                <Square className="w-3 h-3" />
                                Cancel
                            </button>
                        ) : confirmRebuild ? (
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => void triggerSetup("rebuild")}
                                    disabled={submitting}
                                    className="rounded-lg border border-amber-500/60 bg-amber-500/25 px-3 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-500/35 transition cursor-pointer"
                                >
                                    Confirm Rebuild
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setConfirmRebuild(false)}
                                    className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-2 text-xs text-slate-300 hover:bg-slate-700 cursor-pointer"
                                >
                                    No
                                </button>
                            </div>
                        ) : (
                            <button
                                type="button"
                                onClick={() => setConfirmRebuild(true)}
                                disabled={submitting}
                                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-300 hover:bg-amber-500/20 transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                                title="Delete backend/.venv and recreate a clean virtual environment"
                            >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Rebuild .venv
                            </button>
                        )}
                    </div>

                    {/* Result Banners */}
                    {error && (() => {
                        const { reason, rawLog } = splitErrorDetail(error);
                        return (
                            <div className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-3 py-2 text-xs text-rose-100">
                                <p className="font-medium">{reason}</p>
                                {rawLog && (
                                    <p className="mt-1 font-mono text-[11px] text-rose-300/80 break-all">
                                        Error log: {rawLog}
                                    </p>
                                )}
                            </div>
                        );
                    })()}

                    {!isTaskRunning && status?.lastError && !error && (
                        <div className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-3 py-2 text-xs text-rose-100 flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                            <span>{status.lastError}</span>
                        </div>
                    )}

                    {!isTaskRunning && status?.lastExitCode === 0 && (
                        <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200 flex items-start gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                            <div>
                                <p className="font-medium">
                                    Backend .venv {status.lastMode === "rebuild" ? "rebuilt" : "synced"} and verified.
                                </p>
                                {autoStartNote && (
                                    <p className="mt-0.5 text-[11px] text-emerald-300/85">{autoStartNote}</p>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* Live Script Output */}
                <div className="flex flex-1 flex-col min-h-0 px-5 py-3.5">
                    <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
                        <span className="font-medium text-slate-300">Live Output (backend/venv_setup.log)</span>
                        {isTaskRunning && (
                            <span className="text-sky-400 animate-pulse font-medium">Streaming...</span>
                        )}
                    </div>
                    <pre
                        ref={logBoxRef}
                        className="flex-1 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-200 whitespace-pre-wrap break-words"
                    >
                        {status?.logTail?.trim()
                            ? status.logTail
                            : "No setup output yet. Click 'Sync & Activate .venv' to run backend/setup_venv.bat."}
                    </pre>
                </div>
            </div>
        </div>
    );
};
