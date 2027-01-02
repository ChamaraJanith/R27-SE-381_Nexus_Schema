/**
 * Persistent top application bar displaying branding, active job ID,
 * migration component flow, backend health status, and dismissible API errors.
 */

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, AlertCircle, X, Play, Square, Server, Wrench, Loader2 } from 'lucide-react';
import { useNexusStore } from '../../store/useNexusStore';
import { splitErrorDetail } from '../../services/nexusApi';
import { VmEngineDrawer } from '../VmEngineDrawer';
import { AzureVmDrawer } from '../AzureVmDrawer';
import { BackendEnvDrawer, type VenvStatusSummary } from '../BackendEnvDrawer';

/** Header bar that automatically probes backend availability on initial mount. */
export function TopHeader() {
    const [isVmDrawerOpen, setIsVmDrawerOpen] = useState(false);
    const [isAzureVmDrawerOpen, setIsAzureVmDrawerOpen] = useState(false);
    const [isEnvDrawerOpen, setIsEnvDrawerOpen] = useState(false);
    const [venvSummary, setVenvSummary] = useState<VenvStatusSummary | null>(null);
    const [startingBackend, setStartingBackend] = useState(false);
    const [startElapsedSec, setStartElapsedSec] = useState(0);
    const [stoppingBackend, setStoppingBackend] = useState(false);
    const backendOnline = useNexusStore((s) => s.backendOnline);
    const apiServerRunning = useNexusStore((s) => s.apiServerRunning);
    const vmPowerState = useNexusStore((s) => s.vmPowerState);
    const setVmPowerState = useNexusStore((s) => s.setVmPowerState);
    const apiError = useNexusStore((s) => s.apiError);
    const direction = useNexusStore((s) => s.direction);
    const currentJobId = useNexusStore((s) => s.currentJobId);
    const pingBackend = useNexusStore((s) => s.pingBackend);
    const setApiError = useNexusStore((s) => s.setApiError);
    const handlePostgresReady = useCallback(() => {
        void pingBackend();
    }, [pingBackend]);

    const handleStartBackend = async () => {
        if (startingBackend) return;
        setStartElapsedSec(0);
        setStartingBackend(true);
        clearError();
        try {
            const res = await fetch('/__dev/start-backend', { method: 'POST' });
            if (!res.ok) {
                const errBody = await res.json().catch(() => ({}));
                setApiError(
                    errBody.error ||
                        `Could not launch backend automatically (HTTP ${res.status}). Start uvicorn manually in backend/.`
                );
                return;
            }
            // Poll while Uvicorn boots (up to ~30s to cover cold Python imports and the 5s DB connect timeout when VM is off).
            for (let i = 0; i < 30; i += 1) {
                await new Promise((r) => setTimeout(r, 1000));
                await pingBackend();
                if (useNexusStore.getState().apiServerRunning) {
                    break;
                }
            }
            if (!useNexusStore.getState().apiServerRunning) {
                setApiError(
                    'Backend process was launched, but FastAPI (localhost:8000) has not responded yet. Wait a moment and click the status badge to refresh, or check backend/uvicorn.dev.log.'
                );
            }
        } catch (err: unknown) {
            setApiError(
                err instanceof Error
                    ? `Failed to trigger backend launcher. | Error log: ${err.message}`
                    : 'Failed to trigger backend launcher.'
            );
        } finally {
            setStartingBackend(false);
            setStartElapsedSec(0);
        }
    };

    const handleStopBackend = async () => {
        if (stoppingBackend) return;
        setStoppingBackend(true);
        try {
            const res = await fetch('/__dev/stop-backend', { method: 'POST' });
            if (!res.ok) {
                const errBody = await res.json().catch(() => ({}));
                setApiError(
                    errBody.error ||
                        `Could not stop backend automatically (HTTP ${res.status}).`
                );
                return;
            }
            await pingBackend();
        } catch (err: unknown) {
            setApiError(
                err instanceof Error
                    ? `Failed to stop backend. | Error log: ${err.message}`
                    : 'Failed to stop backend.'
            );
        } finally {
            setStoppingBackend(false);
        }
    };
    const clearError = useNexusStore((s) => s.clearError);
    const setActiveTab = useNexusStore((s) => s.setActiveTab);

    // Probe the FastAPI health endpoint once on mount so the user sees live connectivity immediately.
    useEffect(() => {
        void pingBackend();
    }, [pingBackend]);

    // Tick an elapsed-seconds counter while the backend startup wait banner is shown.
    useEffect(() => {
        if (!startingBackend) return;
        const timer = window.setInterval(() => {
            setStartElapsedSec((prev) => prev + 1);
        }, 1000);
        return () => window.clearInterval(timer);
    }, [startingBackend]);

    // In local dev mode, probe backend/.venv sync status once so the header indicator stays accurate.
    useEffect(() => {
        if (!import.meta.env.DEV) return;
        let cancelled = false;
        const probeVenv = async () => {
            try {
                const res = await fetch('/__dev/venv-status');
                if (!res.ok) return;
                const data = (await res.json()) as Partial<VenvStatusSummary>;
                if (!cancelled && typeof data.venvExists === 'boolean') {
                    setVenvSummary({
                        venvExists: data.venvExists,
                        requirementsSynced: Boolean(data.requirementsSynced),
                        taskRunning: Boolean(data.taskRunning),
                    });
                }
            } catch {
                // Ignore when dev middleware is unavailable
            }
        };
        void probeVenv();
        return () => {
            cancelled = true;
        };
    }, []);

    // Auto-recheck DB health while the Azure VM is starting/running until PostgreSQL connects,
    // so the Startup Formula and header badge flip to ON without opening VM Engines (7).
    useEffect(() => {
        if (!apiServerRunning || backendOnline) return;
        const state = vmPowerState.toLowerCase();
        if (state !== 'running' && state !== 'starting') return;

        void pingBackend();
        const timer = window.setInterval(() => {
            void pingBackend();
        }, 2000);
        return () => window.clearInterval(timer);
    }, [apiServerRunning, backendOnline, vmPowerState, pingBackend]);

    const activeTab = useNexusStore((s) => s.activeTab);
    const isOverview = activeTab === 'overview';

    return (
        <>
            <header
                className={`relative z-40 border-b px-6 py-4 flex flex-wrap items-center justify-between gap-4 transition-colors duration-250 ${
                    isOverview
                        ? 'border-slate-300/20 dark:border-blue-400/10 bg-transparent'
                        : 'border-slate-200/90 dark:border-[#1b2f5c] bg-white/85 dark:bg-[#09122b]/90 backdrop-blur'
                }`}
            >
                <button
                    type="button"
                    onClick={() => setActiveTab('overview')}
                    className="flex items-center gap-3 text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:focus-visible:ring-sky-400 rounded-lg"
                    title="Return to NEXUS Schema Overview"
                >
                    <div className="h-10 w-10 rounded-xl overflow-hidden border border-blue-500/25 dark:border-sky-400/35 bg-white/80 dark:bg-[#0b1635] flex items-center justify-center shrink-0 group-hover:border-blue-500 dark:group-hover:border-sky-300 transition shadow-sm">
                        <img
                            src="/logos/logo_Lightmode.png"
                            alt="NEXUS Schema Logo"
                            className="h-full w-full object-contain block dark:hidden"
                        />
                        <img
                            src="/logos/logo_Darkmode.png"
                            alt="NEXUS Schema Logo"
                            className="h-full w-full object-contain hidden dark:block"
                        />
                    </div>
                    <div>
                        <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                            NEXUS Schema <span className="text-blue-600 dark:text-sky-400">Agentic DB Migrator</span>
                        </h1>
                        <p className="text-xs text-slate-600 dark:text-blue-200/70">
                            Bi-Directional SQL ↔ NoSQL Conversion &amp; Semantic Preservation Engine
                        </p>
                    </div>
                </button>

                <div className="flex flex-wrap items-center gap-3 text-xs">
                    {currentJobId && (
                        <span className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-[#0e1b3d] border border-slate-200 dark:border-[#243d78] font-mono text-slate-700 dark:text-blue-100">
                            Job: {currentJobId.slice(0, 8)}
                        </span>
                    )}

                    <span className="px-3 py-1.5 rounded-full bg-indigo-500/10 dark:bg-indigo-500/15 border border-indigo-500/25 dark:border-indigo-400/35 text-indigo-700 dark:text-indigo-200 font-medium">
                        {direction === 'SQL_TO_NOSQL' ? 'Flow: C1 → C3 → C2' : 'Flow: C1 → C4 → C2'}
                    </span>

                    <button
                        type="button"
                        onClick={() => setIsAzureVmDrawerOpen(true)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition cursor-pointer flex items-center gap-1.5 ${
                            vmPowerState === 'running'
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                                : vmPowerState === 'starting' || vmPowerState === 'deallocating'
                                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                                    : vmPowerState === 'deallocated' || vmPowerState === 'stopped'
                                        ? 'border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                                        : 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300 hover:bg-indigo-500/20'
                        }`}
                        title="Start/Deallocate Azure VM and view daily uptime"
                    >
                        <span
                            className={`w-2 h-2 rounded-full ${
                                vmPowerState === 'running'
                                    ? 'bg-emerald-400'
                                    : vmPowerState === 'starting' || vmPowerState === 'deallocating'
                                        ? 'bg-amber-400 animate-pulse'
                                        : vmPowerState === 'deallocated' || vmPowerState === 'stopped'
                                            ? 'bg-rose-400'
                                            : 'bg-indigo-400'
                            }`}
                        />
                        <Server className="w-3.5 h-3.5" />
                        <span>
                            Azure VM
                            {vmPowerState === 'running'
                                ? ' · ON'
                                : vmPowerState === 'deallocated' || vmPowerState === 'stopped'
                                    ? ' · OFF'
                                    : vmPowerState === 'starting'
                                        ? ' · Starting'
                                        : vmPowerState === 'deallocating'
                                            ? ' · Stopping'
                                            : ''}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setIsVmDrawerOpen(true)}
                        className="rounded-lg border border-cyan-600/35 dark:border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20 transition cursor-pointer"
                    >
                        VM Engines (7)
                    </button>

                    {import.meta.env.DEV && (
                        <button
                            type="button"
                            onClick={() => setIsEnvDrawerOpen(true)}
                            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition cursor-pointer flex items-center gap-1.5 ${
                                venvSummary?.taskRunning
                                    ? 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300 hover:bg-sky-500/25'
                                    : venvSummary && (!venvSummary.venvExists || !venvSummary.requirementsSynced)
                                        ? 'border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25'
                                        : 'border-slate-400/35 dark:border-slate-600/60 bg-slate-500/10 text-slate-700 dark:text-slate-200 hover:bg-slate-500/20'
                            }`}
                            title="Create/activate backend/.venv and install requirements.txt via setup_venv.bat"
                        >
                            <span
                                className={`w-2 h-2 rounded-full ${
                                    venvSummary?.taskRunning
                                        ? 'bg-sky-400 animate-pulse'
                                        : venvSummary && (!venvSummary.venvExists || !venvSummary.requirementsSynced)
                                            ? 'bg-amber-400 animate-pulse'
                                            : venvSummary
                                                ? 'bg-emerald-400'
                                                : 'bg-slate-400'
                                }`}
                            />
                            <Wrench className="w-3.5 h-3.5" />
                            <span>
                                {venvSummary?.taskRunning
                                    ? 'Syncing Env...'
                                    : venvSummary && !venvSummary.venvExists
                                        ? 'Setup Venv'
                                        : venvSummary && !venvSummary.requirementsSynced
                                            ? 'Sync Env'
                                            : 'Backend Env'}
                            </span>
                        </button>
                    )}

                    {import.meta.env.DEV && (
                        apiServerRunning ? (
                            <button
                                type="button"
                                onClick={() => void handleStopBackend()}
                                disabled={stoppingBackend}
                                className="rounded-lg border border-rose-600/35 dark:border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/25 transition cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                                title="Stop local FastAPI Uvicorn server"
                            >
                                <Square className="w-3 h-3" />
                                {stoppingBackend ? 'Stopping...' : 'Stop Backend'}
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => void handleStartBackend()}
                                disabled={startingBackend}
                                className="rounded-lg border border-emerald-600/35 dark:border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 transition cursor-pointer flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-wait"
                                title={
                                    startingBackend
                                        ? 'Starting local FastAPI Uvicorn server — please wait...'
                                        : 'Launch local FastAPI Uvicorn server from Vite dev mode'
                                }
                            >
                                {startingBackend ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                    <Play className="w-3 h-3" />
                                )}
                                {startingBackend ? 'Starting Backend...' : 'Start Backend'}
                            </button>
                        )
                    )}

                    <button
                        type="button"
                        onClick={() => void pingBackend()}
                        className={`px-3 py-1.5 rounded-full border flex items-center gap-1.5 transition cursor-pointer ${backendOnline
                                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                                : apiServerRunning
                                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                                    : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                            }`}
                        title="Click to re-check FastAPI backend status"
                    >
                        <span
                            className={`w-2 h-2 rounded-full ${backendOnline
                                    ? 'bg-emerald-500 dark:bg-emerald-400'
                                    : apiServerRunning
                                        ? 'bg-amber-500 dark:bg-amber-400'
                                        : 'bg-rose-500 dark:bg-rose-400'
                                }`}
                        />
                        {backendOnline
                            ? 'FastAPI Online'
                            : apiServerRunning
                                ? 'API Up · DB Offline'
                                : 'Backend Offline'}
                        <RefreshCw className="w-3 h-3 ml-1 opacity-75" />
                    </button>
                </div>
            </header>

            {/* Startup wait-up banner while FastAPI Uvicorn boots */}
            {startingBackend && (
                <div
                    role="status"
                    aria-live="polite"
                    className="relative z-40 bg-sky-50 dark:bg-sky-950/80 border-b border-sky-200 dark:border-sky-800/70 px-6 py-2.5 flex items-center justify-between gap-4 text-xs text-sky-900 dark:text-sky-100"
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <Loader2 className="w-4 h-4 text-sky-600 dark:text-sky-400 animate-spin shrink-0" />
                        <p className="font-medium">
                            Starting local FastAPI backend server — please wait, this can take 10–30 seconds on first launch. You don&apos;t need to click Start Backend again.
                        </p>
                    </div>
                    <span className="font-mono text-[11px] text-sky-700 dark:text-sky-300 shrink-0">
                        {startElapsedSec}s
                    </span>
                </div>
            )}

            {/* Global dismissible error banner: plain-English reason first, technical error log below */}
            {!startingBackend && apiError && (() => {
                const { reason, rawLog } = splitErrorDetail(apiError);
                return (
                    <div className="relative z-40 bg-rose-50 dark:bg-rose-950/80 border-b border-rose-200 dark:border-rose-800/70 px-6 py-2.5 flex items-start justify-between gap-4 text-xs text-rose-800 dark:text-rose-100">
                        <div className="flex items-start gap-2 min-w-0">
                            <AlertCircle className="w-4 h-4 text-rose-500 dark:text-rose-400 shrink-0 mt-0.5" />
                            <div className="min-w-0">
                                <p className="font-medium">{reason}</p>
                                {rawLog && (
                                    <p className="mt-1 font-mono text-[11px] text-rose-600/85 dark:text-rose-300/80 break-all">
                                        Error log: {rawLog}
                                    </p>
                                )}
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={clearError}
                            className="text-rose-600 hover:text-rose-900 dark:text-rose-300 dark:hover:text-white p-1 cursor-pointer shrink-0"
                            aria-label="Dismiss error"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                );
            })()}

            <VmEngineDrawer
                isOpen={isVmDrawerOpen}
                onClose={() => setIsVmDrawerOpen(false)}
                onPostgresReady={handlePostgresReady}
            />

            <AzureVmDrawer
                isOpen={isAzureVmDrawerOpen}
                onClose={() => setIsAzureVmDrawerOpen(false)}
                onPowerStateChange={setVmPowerState}
                onRefreshHealth={handlePostgresReady}
            />

            {import.meta.env.DEV && (
                <BackendEnvDrawer
                    isOpen={isEnvDrawerOpen}
                    onClose={() => setIsEnvDrawerOpen(false)}
                    onStatusChange={setVenvSummary}
                    onBackendRefresh={handlePostgresReady}
                />
            )}
        </>
    );
}
