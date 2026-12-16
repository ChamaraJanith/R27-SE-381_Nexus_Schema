import React, { useCallback, useEffect, useRef, useState } from "react";
import { splitErrorDetail } from "../services/nexusApi";

interface VmContainerInfo {
    name: string;
    label: string;
    role: string;
    port: number;
    state: "running" | "exited" | "missing";
    status_text: string;
    est_ram_mb: number;
    locked: boolean;
}

interface VmRamStats {
    total_mb: number;
    used_mb: number;
    available_mb: number;
    used_percent: number;
}

interface VmInfraStatusResponse {
    vm_host: string;
    ram: VmRamStats;
    containers: VmContainerInfo[];
}

interface VmEngineDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    onPostgresReady?: () => void;
    apiBaseUrl?: string;
}

export const VmEngineDrawer: React.FC<VmEngineDrawerProps> = ({
    isOpen,
    onClose,
    onPostgresReady,
    apiBaseUrl = "http://localhost:8000",
}) => {
    const [data, setData] = useState<VmInfraStatusResponse | null>(null);
    const [loading, setLoading] = useState<boolean>(false);
    const [toggling, setToggling] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const onPostgresReadyRef = useRef(onPostgresReady);

    useEffect(() => {
        onPostgresReadyRef.current = onPostgresReady;
    }, [onPostgresReady]);

    const fetchStatus = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetch(`${apiBaseUrl}/api/v1/infra/engines`);
            if (!res.ok) {
                const errBody = await res.json().catch(() => ({}));
                throw new Error(errBody.detail || `HTTP ${res.status}`);
            }
            const json: VmInfraStatusResponse = await res.json();
            setData(json);
            if (json.containers.some((c) => c.name === "nexus_postgres" && c.state === "running")) {
                onPostgresReadyRef.current?.();
            }
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Failed to load VM status";
            setError(
                msg === "Failed to fetch"
                    ? "FastAPI backend (localhost:8000) is offline. Click 'Start Backend' in the top header first. | Error log: Failed to fetch"
                    : msg
            );
        } finally {
            setLoading(false);
        }
    }, [apiBaseUrl]);

    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;

        // Defer initial fetch into an async callback so setState does not run synchronously in the effect body.
        const load = async () => {
            if (!cancelled) {
                await fetchStatus();
            }
        };
        void load();

        return () => {
            cancelled = true;
        };
    }, [isOpen, fetchStatus]);

    const handleToggle = async (container: VmContainerInfo) => {
        // Locked core containers (nexus_postgres) can be started when stopped, but never stopped from UI.
        if ((container.locked && container.state === "running") || toggling) return;
        const action = container.state === "running" ? "stop" : "start";
        setToggling(container.name);
        setError(null);

        try {
            const res = await fetch(
                `${apiBaseUrl}/api/v1/infra/engines/${container.name}/toggle`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action }),
                }
            );
            if (!res.ok) {
                const errBody = await res.json().catch(() => ({}));
                throw new Error(errBody.detail || `HTTP ${res.status}`);
            }
            const updated: VmInfraStatusResponse = await res.json();
            setData(updated);
            if (container.name === "nexus_postgres" && action === "start") {
                onPostgresReadyRef.current?.();
            }
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : "Toggle action failed");
        } finally {
            setToggling(null);
        }
    };

    if (!isOpen) return null;

    const ramPercent = data?.ram.used_percent ?? 0;
    const ramBarColor =
        ramPercent > 82
            ? "bg-rose-500"
            : ramPercent > 65
                ? "bg-amber-400"
                : "bg-emerald-400";

    return (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/70 backdrop-blur-sm">
            <div className="flex h-full w-full max-w-md flex-col border-l border-slate-800 bg-slate-900 text-slate-100 shadow-2xl">
                {/* Header */}
                <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
                    <div>
                        <h2 className="text-base font-semibold tracking-tight text-white">
                            Azure VM Database Switchboard
                        </h2>
                        <p className="text-xs text-slate-400">
                            Tailscale Host: <span className="font-mono text-cyan-400">{data?.vm_host ?? "100.89.18.35"}</span>
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={fetchStatus}
                            disabled={loading || Boolean(toggling)}
                            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                        >
                            {loading ? "Syncing..." : "Refresh"}
                        </button>
                        <button
                            onClick={onClose}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                            aria-label="Close drawer"
                        >
                            ✕
                        </button>
                    </div>
                </div>

                {/* 8 GiB RAM Guardrail Meter */}
                <div className="border-b border-slate-800 bg-slate-900/60 px-5 py-3.5">
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-300">VM Memory Guardrail (8 GiB Cap)</span>
                        {data ? (
                            <span className="font-mono text-slate-300">
                                {data.ram.used_mb} / {data.ram.total_mb} MB ({ramPercent}%)
                            </span>
                        ) : (
                            <span className="text-slate-500">-- / 8192 MB</span>
                        )}
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                            className={`h-full transition-all duration-300 ${ramBarColor}`}
                            style={{ width: `${Math.min(100, ramPercent)}%` }}
                        />
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-400">
                        Free RAM: <span className="font-mono text-emerald-400">{data?.ram.available_mb ?? "--"} MB</span> · Stop unused heavy engines before starting Cassandra or Neo4j.
                    </p>
                </div>

                {/* Error Alert: show plain-English reason first, technical error log below */}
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

                {/* Container Switches */}
                <div className="flex-1 space-y-2.5 overflow-y-auto px-5 py-4">
                    {loading && !data ? (
                        <div className="py-12 text-center text-sm text-slate-400">
                            Connecting to Azure VM via Tailscale...
                        </div>
                    ) : (
                        data?.containers.map((c) => {
                            const isRunning = c.state === "running";
                            const isBusy = toggling === c.name;

                            return (
                                <div
                                    key={c.name}
                                    className={`flex items-center justify-between rounded-xl border p-3.5 transition ${isRunning
                                            ? "border-emerald-500/30 bg-slate-800/80"
                                            : "border-slate-800 bg-slate-900/50"
                                        }`}
                                >
                                    <div className="min-w-0 pr-3">
                                        <div className="flex items-center gap-2">
                                            <span
                                                className={`h-2 w-2 rounded-full ${isRunning ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : "bg-slate-600"
                                                    }`}
                                            />
                                            <span className="truncate text-sm font-semibold text-white">
                                                {c.label}
                                            </span>
                                            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                                                :{c.port}
                                            </span>
                                        </div>
                                        <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                                            <span className="font-mono text-[11px] text-cyan-400/90">{c.name}</span>
                                            <span>·</span>
                                            <span>~{c.est_ram_mb} MB</span>
                                        </div>
                                        <p className="mt-0.5 truncate text-[11px] text-slate-500">{c.status_text}</p>
                                    </div>

                                    {/* Switch Control */}
                                    <div className="flex flex-col items-end gap-1">
                                        {c.locked && isRunning ? (
                                            <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] font-medium text-amber-300">
                                                Core Locked
                                            </span>
                                        ) : (
                                            <button
                                                type="button"
                                                role="switch"
                                                aria-checked={isRunning}
                                                disabled={isBusy || c.state === "missing"}
                                                onClick={() => handleToggle(c)}
                                                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:cursor-not-allowed disabled:opacity-40 ${isRunning ? "bg-emerald-500" : "bg-slate-700"
                                                    }`}
                                            >
                                                <span
                                                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${isRunning ? "translate-x-5" : "translate-x-0"
                                                        }`}
                                                />
                                            </button>
                                        )}
                                        <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                                            {isBusy ? "Working..." : isRunning ? "ON" : "OFF"}
                                        </span>
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>
            </div>
        </div>
    );
};