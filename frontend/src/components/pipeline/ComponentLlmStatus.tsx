/**
 * Displays live plug-in and Ollama endpoint readiness for all four NEXUS
 * components (C1, C3, C4, C2), highlighting components not yet plugged in.
 */

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Cpu, RefreshCw, Unplug } from 'lucide-react';

interface ComponentLlmStatusItem {
    component: 'C1' | 'C2' | 'C3' | 'C4';
    label: string;
    mode: string;
    module_present: boolean;
    plugged_in: boolean;
    base_url: string;
    model_name: string;
    endpoint_reachable: boolean;
    model_installed: boolean;
}

const API_BASE_URL = 'http://localhost:8000';

export function ComponentLlmStatus() {
    const [items, setItems] = useState<ComponentLlmStatusItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [fetchError, setFetchError] = useState<string | null>(null);

    const fetchStatus = useCallback(async () => {
        setLoading(true);
        setFetchError(null);
        try {
            const res = await fetch(`${API_BASE_URL}/api/v1/infra/llm/status`);
            if (!res.ok) {
                throw new Error(`HTTP ${res.status}`);
            }
            const data = (await res.json()) as { components?: ComponentLlmStatusItem[] };
            setItems(data.components ?? []);
        } catch {
            setFetchError('Backend offline — start FastAPI to inspect component LLM plug-in status.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void fetchStatus();
    }, [fetchStatus]);

    const notPluggedCount = items.filter((i) => !i.plugged_in).length;

    return (
        <div className="bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl p-4 shadow-sm dark:shadow-none space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                    <span className="text-xs font-semibold text-slate-800 dark:text-blue-100">
                        4-Component LLM &amp; Service Plug-in Status
                    </span>
                    {items.length > 0 && notPluggedCount > 0 && (
                        <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                            {notPluggedCount} Not Plugged In (Bootstrap Active)
                        </span>
                    )}
                </div>
                <button
                    type="button"
                    onClick={() => void fetchStatus()}
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#243d78] bg-slate-50 dark:bg-[#07102a] px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-blue-200 hover:bg-slate-100 dark:hover:bg-[#10204d] disabled:opacity-50 cursor-pointer"
                >
                    <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                    Refresh
                </button>
            </div>

            {fetchError ? (
                <p className="text-xs text-slate-500 dark:text-blue-200/65">{fetchError}</p>
            ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {items.map((item) => {
                        const isReady = item.plugged_in && item.endpoint_reachable && item.model_installed;
                        const isNotPlugged = !item.plugged_in;

                        const cardStyle = isNotPlugged
                            ? 'border-amber-400/50 bg-amber-50/50 dark:border-amber-500/35 dark:bg-amber-950/20'
                            : isReady
                                ? 'border-emerald-400/50 bg-emerald-50/40 dark:border-emerald-500/35 dark:bg-emerald-950/20'
                                : 'border-rose-400/50 bg-rose-50/40 dark:border-rose-500/35 dark:bg-rose-950/20';

                        return (
                            <div
                                key={item.component}
                                className={`rounded-lg border p-3 space-y-1.5 text-xs ${cardStyle}`}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-slate-900 dark:text-white">
                                        {item.component} · {item.label}
                                    </span>
                                    {isNotPlugged ? (
                                        <Unplug className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                    ) : isReady ? (
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                    ) : (
                                        <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                                    )}
                                </div>

                                <div>
                                    {isNotPlugged ? (
                                        <span className="inline-block rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200">
                                            Not Plugged In ({item.mode})
                                        </span>
                                    ) : isReady ? (
                                        <span className="inline-block rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200">
                                            Plugged In · Model Ready
                                        </span>
                                    ) : !item.endpoint_reachable ? (
                                        <span className="inline-block rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800 dark:text-rose-200">
                                            Endpoint Unreachable
                                        </span>
                                    ) : (
                                        <span className="inline-block rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800 dark:text-rose-200">
                                            Model Not Installed
                                        </span>
                                    )}
                                </div>

                                <div className="font-mono text-[10px] text-slate-600 dark:text-blue-200/75 truncate">
                                    {item.model_name} @ {item.base_url.replace(/^https?:\/\//, '')}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
