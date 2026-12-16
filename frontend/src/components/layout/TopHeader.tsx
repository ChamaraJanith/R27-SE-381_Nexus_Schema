/**
 * Persistent top application bar displaying branding, active job ID,
 * migration component flow, backend health status, and dismissible API errors.
 */

import { useEffect } from 'react';
import { Database, RefreshCw, AlertCircle, X } from 'lucide-react';
import { useNexusStore } from '../../store/useNexusStore';

/** Header bar that automatically probes backend availability on initial mount. */
export function TopHeader() {
    const backendOnline = useNexusStore((s) => s.backendOnline);
    const apiError = useNexusStore((s) => s.apiError);
    const direction = useNexusStore((s) => s.direction);
    const currentJobId = useNexusStore((s) => s.currentJobId);
    const pingBackend = useNexusStore((s) => s.pingBackend);
    const clearError = useNexusStore((s) => s.clearError);
    const setActiveTab = useNexusStore((s) => s.setActiveTab);

    // Probe the FastAPI health endpoint once on mount so the user sees live connectivity immediately.
    useEffect(() => {
        void pingBackend();
    }, [pingBackend]);

    return (
        <>
            <header className="border-b border-slate-800 bg-slate-900/90 backdrop-blur px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                <button
                    type="button"
                    onClick={() => setActiveTab('overview')}
                    className="flex items-center gap-3 text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 rounded-lg"
                    title="Return to NEXUS Overview"
                >
                    <div className="p-2 rounded-lg bg-teal-500/10 border border-teal-500/30 text-teal-400 group-hover:border-teal-400 transition">
                        <Database className="w-6 h-6" />
                    </div>
                    <div>
                        <h1 className="text-lg font-bold tracking-tight text-white">
                            NEXUS <span className="text-teal-400">Agentic DB Migrator</span>
                        </h1>
                        <p className="text-xs text-slate-400">
                            Bi-Directional SQL ↔ NoSQL Conversion &amp; Semantic Preservation Engine
                        </p>
                    </div>
                </button>

                <div className="flex flex-wrap items-center gap-3 text-xs">
                    {currentJobId && (
                        <span className="px-3 py-1.5 rounded-full bg-slate-800 border border-slate-700 font-mono text-slate-300">
                            Job: {currentJobId.slice(0, 8)}
                        </span>
                    )}

                    <span className="px-3 py-1.5 rounded-full bg-purple-500/10 border border-purple-500/30 text-purple-300 font-medium">
                        {direction === 'SQL_TO_NOSQL' ? 'Flow: C1 → C3 → C2' : 'Flow: C1 → C4 → C2'}
                    </span>

                    <button
                        type="button"
                        onClick={() => void pingBackend()}
                        className={`px-3 py-1.5 rounded-full border flex items-center gap-1.5 transition cursor-pointer ${backendOnline
                                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                                : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                            }`}
                        title="Click to re-check FastAPI backend status"
                    >
                        <span
                            className={`w-2 h-2 rounded-full ${backendOnline ? 'bg-emerald-400' : 'bg-rose-400'
                                }`}
                        />
                        {backendOnline ? 'FastAPI Online' : 'Backend Offline'}
                        <RefreshCw className="w-3 h-3 ml-1 opacity-75" />
                    </button>
                </div>
            </header>

            {/* Global dismissible error banner surfaced by store API/WebSocket actions */}
            {apiError && (
                <div className="bg-rose-950/80 border-b border-rose-800/70 px-6 py-2.5 flex items-center justify-between gap-4 text-xs text-rose-200">
                    <div className="flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                        <span>{apiError}</span>
                    </div>
                    <button
                        type="button"
                        onClick={clearError}
                        className="text-rose-300 hover:text-white p-1 cursor-pointer"
                        aria-label="Dismiss error"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            )}
        </>
    );
}
