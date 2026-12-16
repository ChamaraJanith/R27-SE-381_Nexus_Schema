/**
 * Tab 2 — Agentic Pipeline monitor.
 * Visualizes live 3-stage execution progress (C1 -> C3/C4 -> C2) with explicit
 * running/completed/failed states and streams WebSocket telemetry logs.
 */

import { CheckCircle2, RefreshCw, Terminal, XCircle } from 'lucide-react';
import { useNexusStore } from '../../store/useNexusStore';

/** Displays stage progression cards and the live agent telemetry log console. */
export function LivePipeline() {
    const direction = useNexusStore((s) => s.direction);
    const sqlEngine = useNexusStore((s) => s.sqlEngine);
    const noSqlEngine = useNexusStore((s) => s.noSqlEngine);
    const activeStage = useNexusStore((s) => s.activeStage);
    const jobStatus = useNexusStore((s) => s.jobStatus);
    const logs = useNexusStore((s) => s.logs);

    const sourceDb = direction === 'SQL_TO_NOSQL' ? sqlEngine : noSqlEngine;
    const targetDb = direction === 'SQL_TO_NOSQL' ? noSqlEngine : sqlEngine;

    // Build stage descriptions dynamically based on the active SQL <-> NoSQL direction.
    const stages = [
        {
            step: 1,
            title: 'Component 1: Unified IR Graph',
            desc: `Introspects ${sourceDb}, mines implicit FKs, profiles mixed types & tags PII.`,
        },
        {
            step: 2,
            title:
                direction === 'SQL_TO_NOSQL'
                    ? 'Component 3: NoSQL Synthesis'
                    : 'Component 4: QTRR SQL Reconstruction',
            desc:
                direction === 'SQL_TO_NOSQL'
                    ? `Synthesizes optimal ${targetDb} schema using workloads & safety validators.`
                    : `Classifies QTRR semantic roles & builds normalized 3NF DDL for ${targetDb}.`,
        },
        {
            step: 3,
            title: 'Component 2: Guardrailed Execution',
            desc: 'Type Consensus, NIST FF1 masking, Quarantine HITL & Round-Trip Verification.',
        },
    ];

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {stages.map((st) => {
                    // Derive mutually exclusive stage visuals from explicit `jobStatus` and `activeStage`.
                    const isCompleted =
                        jobStatus === 'COMPLETED' ||
                        (jobStatus !== 'IDLE' && activeStage > st.step);
                    const isFailed = jobStatus === 'FAILED' && activeStage === st.step;
                    const isCurrent = jobStatus === 'RUNNING' && activeStage === st.step;

                    const borderClass = isFailed
                        ? 'bg-rose-950/30 border-rose-500/60'
                        : isCompleted || isCurrent
                            ? 'bg-slate-900 border-teal-500/50'
                            : 'bg-slate-900/40 border-slate-800 opacity-60';

                    return (
                        <div key={st.step} className={`p-5 rounded-xl border transition ${borderClass}`}>
                            <div className="flex items-center justify-between">
                                <span
                                    className={`text-xs font-bold uppercase tracking-wider ${isFailed ? 'text-rose-400' : 'text-teal-400'
                                        }`}
                                >
                                    Stage 0{st.step}
                                </span>
                                {isCompleted && <CheckCircle2 className="w-5 h-5 text-emerald-400" />}
                                {isCurrent && <RefreshCw className="w-4 h-4 text-teal-400 animate-spin" />}
                                {isFailed && <XCircle className="w-5 h-5 text-rose-400" />}
                            </div>
                            <h3 className="font-semibold text-white mt-2">{st.title}</h3>
                            <p className="text-xs text-slate-400 mt-1">{st.desc}</p>
                        </div>
                    );
                })}
            </div>

            {/* Real-Time Telemetry Log Console */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                <div className="text-xs font-semibold text-slate-300 mb-3 flex items-center justify-between">
                    <span className="flex items-center gap-2">
                        <Terminal className="w-4 h-4 text-teal-400" />
                        LangGraph Execution &amp; Component 2 Reflexion Telemetry Stream
                    </span>
                    <span
                        className={
                            jobStatus === 'RUNNING'
                                ? 'text-amber-400'
                                : jobStatus === 'FAILED'
                                    ? 'text-rose-400'
                                    : jobStatus === 'COMPLETED'
                                        ? 'text-emerald-400'
                                        : 'text-slate-400'
                        }
                    >
                        {jobStatus === 'RUNNING'
                            ? '● Streaming Live...'
                            : jobStatus === 'FAILED'
                                ? `● Failed (${logs.length} Events)`
                                : jobStatus === 'COMPLETED'
                                    ? `● Completed (${logs.length} Events)`
                                    : '● Idle'}
                    </span>
                </div>

                {logs.length === 0 ? (
                    <div className="bg-slate-950 border border-slate-800 rounded-lg p-8 text-center text-xs text-slate-500">
                        No active telemetry frames yet. Configure endpoints in Migration Setup and start a run.
                    </div>
                ) : (
                    <div className="bg-slate-950 border border-slate-800 rounded-lg p-4 max-h-96 overflow-y-auto space-y-1.5 font-mono text-xs">
                        {logs.map((entry, idx) => (
                            <div key={`${entry.timestamp}-${idx}`} className="flex items-start gap-2">
                                <span className="text-slate-500 shrink-0">{entry.timestamp}</span>
                                <span className="px-1.5 py-0.2 rounded bg-slate-800 text-teal-300 shrink-0">
                                    {entry.component}.{entry.node}
                                </span>
                                <span
                                    className={
                                        entry.level === 'REFLEXION'
                                            ? 'text-amber-300'
                                            : entry.level === 'GUARDRAIL'
                                                ? 'text-purple-300'
                                                : entry.level === 'VERIFIED'
                                                    ? 'text-emerald-300'
                                                    : 'text-slate-300'
                                    }
                                >
                                    {entry.message}
                                </span>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
