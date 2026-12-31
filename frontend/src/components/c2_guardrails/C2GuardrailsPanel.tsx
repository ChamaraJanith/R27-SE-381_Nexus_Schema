/**
 * Tab 4 — Component 2 Guardrails & Human-in-the-Loop (HITL) Quarantine Panel.
 * Displays engine-aware type consensus / PII masking rules and allows operators
 * to approve or reject quarantined records persisted in `nexus_metadata`.
 */

import { AlertTriangle, CheckCircle2, XCircle, ShieldCheck } from 'lucide-react';
import { useNexusStore } from '../../store/useNexusStore';

/** Renders Component 2 guardrail rules and the interactive HITL quarantine queue. */
export function C2GuardrailsPanel() {
    const c2Rules = useNexusStore((s) => s.c2Rules);
    const quarantineRecords = useNexusStore((s) => s.quarantineRecords);
    const resolvingIds = useNexusStore((s) => s.resolvingQuarantineIds);
    const resolveQuarantineRecord = useNexusStore((s) => s.resolveQuarantineRecord);
    const direction = useNexusStore((s) => s.direction);
    const noSqlEngine = useNexusStore((s) => s.noSqlEngine);
    const isCassandraTarget =
        direction === 'SQL_TO_NOSQL' && noSqlEngine.toLowerCase().includes('cassandra');

    return (
        <div className="space-y-6">
            {/* Type Consensus & Privacy Guardrails Table */}
            <div className="bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl overflow-hidden shadow-sm dark:shadow-none">
                <div className="p-5 border-b border-slate-200 dark:border-[#1b2f5c]">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                        <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-sky-400" />
                        Component 2: Engine-Aware Type Consensus &amp; Privacy Guardrails
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-blue-200/70 mt-0.5">
                        Enforces lossless precision/temporal rules,{' '}
                        {isCassandraTarget
                            ? 'Cassandra UNSET omission'
                            : 'explicit NULL & sentinel preservation'}
                        , and NIST SP 800-38G FF1 masking.
                    </p>
                </div>

                {c2Rules.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500 dark:text-blue-200/60">
                        No Component 2 guardrail rules generated yet. Execute a migration job to view active type consensus &amp; PII policies.
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 dark:bg-[#07102a] text-slate-600 dark:text-blue-200/70 uppercase">
                                <tr>
                                    <th className="px-4 py-3">Entity.Column</th>
                                    <th className="px-4 py-3">Source Type</th>
                                    <th className="px-4 py-3">Target Type</th>
                                    <th className="px-4 py-3">Guardrail &amp; Fallback Policy</th>
                                    <th className="px-4 py-3">PII Strategy</th>
                                    <th className="px-4 py-3">Conf.</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 dark:divide-[#1b2f5c]">
                                {c2Rules.map((rule) => (
                                    <tr key={rule.rule_id} className="hover:bg-slate-50 dark:hover:bg-[#10204d]/50">
                                        <td className="px-4 py-3 font-mono text-blue-700 dark:text-sky-300">
                                            {rule.entity}.{rule.column}
                                        </td>
                                        <td className="px-4 py-3 text-slate-700 dark:text-blue-100/80">{rule.source_type}</td>
                                        <td className="px-4 py-3 text-indigo-600 dark:text-indigo-300 font-medium">{rule.target_type}</td>
                                        <td className="px-4 py-3 text-slate-700 dark:text-blue-100/80">{rule.guardrail_applied}</td>
                                        <td className="px-4 py-3">
                                            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#07102a] border border-slate-200 dark:border-[#243d78] text-amber-700 dark:text-amber-300 font-mono">
                                                {rule.pii_strategy}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-emerald-600 dark:text-emerald-400 font-semibold">
                                            {(rule.confidence * 100).toFixed(0)}%
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Explainable Quarantine Store (HITL) */}
            <div className="bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl overflow-hidden shadow-sm dark:shadow-none">
                <div className="p-5 border-b border-slate-200 dark:border-[#1b2f5c]">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                        Explainable Quarantine Store (Human-in-the-Loop Review)
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-blue-200/70 mt-0.5">
                        Persisted in PostgreSQL (nexus_metadata.quarantine_records). Approving or rejecting updates the database directly.
                    </p>
                </div>

                {quarantineRecords.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500 dark:text-blue-200/60">
                        Quarantine queue is empty. Any anomalous or low-confidence records will appear here for HITL review.
                    </div>
                ) : (
                    <div className="divide-y divide-slate-200 dark:divide-[#1b2f5c]">
                        {quarantineRecords.map((row) => {
                            // Disable action buttons while a PATCH request is active for this record.
                            const isBusy = Boolean(resolvingIds[row.quarantine_id]);
                            return (
                                <div
                                    key={row.quarantine_id}
                                    className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                                >
                                    <div className="space-y-1">
                                        <div className="flex flex-wrap items-center gap-2 text-xs">
                                            <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                                                {row.quarantine_id}
                                            </span>
                                            <span className="text-slate-400 dark:text-blue-300/50">•</span>
                                            <span className="font-mono text-slate-800 dark:text-blue-50">{row.entity_path}</span>
                                            <span className="px-2 py-0.5 rounded bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                                                Confidence: {(row.confidence_score * 100).toFixed(0)}%
                                            </span>
                                        </div>
                                        <div className="font-mono text-xs bg-slate-50 dark:bg-[#07102a] px-3 py-1.5 rounded border border-slate-200 dark:border-[#1b2f5c] text-slate-700 dark:text-blue-100">
                                            {row.raw_payload}
                                        </div>
                                        <p className="text-xs text-slate-600 dark:text-blue-200/75">
                                            <strong className="text-slate-800 dark:text-blue-100">AI Reasoning:</strong>{' '}
                                            {row.conflict_reason}
                                        </p>
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                        {row.resolution_status === 'PENDING' ? (
                                            <>
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() =>
                                                        void resolveQuarantineRecord(row.quarantine_id, 'APPROVED')
                                                    }
                                                    className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-50 border border-emerald-500/40 text-emerald-300 text-xs font-medium flex items-center gap-1 cursor-pointer"
                                                >
                                                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Load
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() =>
                                                        void resolveQuarantineRecord(row.quarantine_id, 'REJECTED')
                                                    }
                                                    className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 disabled:opacity-50 border border-rose-500/40 text-rose-300 text-xs font-medium flex items-center gap-1 cursor-pointer"
                                                >
                                                    <XCircle className="w-3.5 h-3.5" /> Drop Record
                                                </button>
                                            </>
                                        ) : (
                                            <span
                                                className={`px-3 py-1 rounded-full text-xs font-semibold ${row.resolution_status === 'APPROVED'
                                                        ? 'bg-emerald-500/20 text-emerald-300'
                                                        : 'bg-rose-500/20 text-rose-300'
                                                    }`}
                                            >
                                                {row.resolution_status}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}
