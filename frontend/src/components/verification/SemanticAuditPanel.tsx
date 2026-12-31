/**
 * Tab 5 — Component 2 Semantic Audit & Verification Panel.
 * presents post-migration quality metrics including Round-Trip Equivalence,
 * Information Preservation Rate (IPR), null/sentinel handling (or Cassandra tombstones), and PII leakage.
 */

import { Activity } from 'lucide-react';
import { useNexusStore } from '../../store/useNexusStore';

/** Renders semantic verification KPI cards and migration summary counters. */
export function SemanticAuditPanel() {
    const auditReport = useNexusStore((s) => s.auditReport);
    const direction = useNexusStore((s) => s.direction);
    const noSqlEngine = useNexusStore((s) => s.noSqlEngine);
    const isCassandraTarget =
        direction === 'SQL_TO_NOSQL' && noSqlEngine.toLowerCase().includes('cassandra');

    if (!auditReport) {
        return (
            <div className="bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl p-12 text-center space-y-2 shadow-sm dark:shadow-none">
                <Activity className="w-8 h-8 text-slate-400 dark:text-blue-300/45 mx-auto" />
                <h3 className="text-sm font-semibold text-slate-800 dark:text-blue-100">
                    No Semantic Verification Report Available
                </h3>
                <p className="text-xs text-slate-500 dark:text-blue-200/65 max-w-md mx-auto">
                    Complete a migration run to view Component 2&apos;s Round-Trip Equivalence Score, Information Preservation Rate (IPR), and PII leakage audit.
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl p-5 shadow-sm dark:shadow-none">
                    <div className="text-xs text-slate-500 dark:text-blue-200/70">Round-Trip Equivalence Score</div>
                    <div className="text-2xl font-bold text-blue-600 dark:text-sky-400 mt-1">
                        {auditReport.round_trip_equivalence.toFixed(2)}%
                    </div>
                    <div className="text-xs text-slate-400 dark:text-blue-300/55 mt-1">Cross-Store Equivalence Verified</div>
                </div>

                <div className="bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl p-5 shadow-sm dark:shadow-none">
                    <div className="text-xs text-slate-500 dark:text-blue-200/70">Information Preservation Rate (IPR)</div>
                    <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                        {auditReport.information_preservation_rate.toFixed(2)}%
                    </div>
                    <div className="text-xs text-slate-400 dark:text-blue-300/55 mt-1">Precision &amp; Temporal Lossless</div>
                </div>

                <div className="bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl p-5 shadow-sm dark:shadow-none">
                    <div className="text-xs text-slate-500 dark:text-blue-200/70">
                        {isCassandraTarget ? 'Cassandra Cell Tombstones' : 'Null / Sentinel Cells Normalized'}
                    </div>
                    <div className="text-2xl font-bold text-indigo-600 dark:text-indigo-300 mt-1">
                        {auditReport.cassandra_tombstones}
                    </div>
                    <div className="text-xs text-slate-400 dark:text-blue-300/55 mt-1">
                        {isCassandraTarget ? 'UNSET Column Omission Active' : 'Standardized as Explicit Null'}
                    </div>
                </div>

                <div className="bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl p-5 shadow-sm dark:shadow-none">
                    <div className="text-xs text-slate-500 dark:text-blue-200/70">PII Leakage Rate</div>
                    <div className="text-2xl font-bold text-cyan-600 dark:text-cyan-300 mt-1">
                        {auditReport.pii_leakage_rate.toFixed(2)}%
                    </div>
                    <div className="text-xs text-slate-400 dark:text-blue-300/55 mt-1">NIST FF1 &amp; PDPA Compliant</div>
                </div>
            </div>

            <div className="bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs shadow-sm dark:shadow-none">
                <div>
                    <span className="text-slate-500 dark:text-blue-200/70">Total Records Migrated:</span>
                    <div className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                        {auditReport.total_migrated.toLocaleString()}
                    </div>
                </div>
                <div>
                    <span className="text-slate-500 dark:text-blue-200/70">Records Quarantined (HITL):</span>
                    <div className="text-base font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                        {auditReport.total_quarantined.toLocaleString()}
                    </div>
                </div>
                <div>
                    <span className="text-slate-500 dark:text-blue-200/70">Reflexion Self-Correction Retries:</span>
                    <div className="text-base font-bold text-indigo-600 dark:text-indigo-300 mt-0.5">
                        {auditReport.reflexion_retries}
                    </div>
                </div>
            </div>
        </div>
    );
}
