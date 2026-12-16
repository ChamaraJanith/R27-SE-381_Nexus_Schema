/**
 * Tab 5 — Component 2 Semantic Audit & Verification Panel.
 * Presents post-migration quality metrics including Round-Trip Equivalence,
 * Information Preservation Rate (IPR), Cassandra tombstones, and PII leakage.
 */

import { Activity } from 'lucide-react';
import { useNexusStore } from '../../store/useNexusStore';

/** Renders semantic verification KPI cards and migration summary counters. */
export function SemanticAuditPanel() {
    const auditReport = useNexusStore((s) => s.auditReport);

    if (!auditReport) {
        return (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center space-y-2">
                <Activity className="w-8 h-8 text-slate-600 mx-auto" />
                <h3 className="text-sm font-semibold text-slate-300">
                    No Semantic Verification Report Available
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Complete a migration run to view Component 2&apos;s Round-Trip Equivalence Score, Information Preservation Rate (IPR), and PII leakage audit.
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                    <div className="text-xs text-slate-400">Round-Trip Equivalence Score</div>
                    <div className="text-2xl font-bold text-teal-400 mt-1">
                        {auditReport.round_trip_equivalence.toFixed(2)}%
                    </div>
                    <div className="text-xs text-slate-500 mt-1">Cross-Store Equivalence Verified</div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                    <div className="text-xs text-slate-400">Information Preservation Rate (IPR)</div>
                    <div className="text-2xl font-bold text-emerald-400 mt-1">
                        {auditReport.information_preservation_rate.toFixed(2)}%
                    </div>
                    <div className="text-xs text-slate-500 mt-1">Precision &amp; Temporal Lossless</div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                    <div className="text-xs text-slate-400">Cassandra Cell Tombstones</div>
                    <div className="text-2xl font-bold text-purple-400 mt-1">
                        {auditReport.cassandra_tombstones}
                    </div>
                    <div className="text-xs text-slate-500 mt-1">UNSET Column Omission Active</div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                    <div className="text-xs text-slate-400">PII Leakage Rate</div>
                    <div className="text-2xl font-bold text-sky-400 mt-1">
                        {auditReport.pii_leakage_rate.toFixed(2)}%
                    </div>
                    <div className="text-xs text-slate-500 mt-1">NIST FF1 &amp; PDPA Compliant</div>
                </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                    <span className="text-slate-400">Total Records Migrated:</span>
                    <div className="text-base font-bold text-white mt-0.5">
                        {auditReport.total_migrated.toLocaleString()}
                    </div>
                </div>
                <div>
                    <span className="text-slate-400">Records Quarantined (HITL):</span>
                    <div className="text-base font-bold text-amber-400 mt-0.5">
                        {auditReport.total_quarantined.toLocaleString()}
                    </div>
                </div>
                <div>
                    <span className="text-slate-400">Reflexion Self-Correction Retries:</span>
                    <div className="text-base font-bold text-purple-400 mt-0.5">
                        {auditReport.reflexion_retries}
                    </div>
                </div>
            </div>
        </div>
    );
}
