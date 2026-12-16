/**
 * Horizontal navigation bar switching between the five NEXUS migration stages
 * and surfacing a live badge count for pending HITL quarantine records.
 */

import {
    Compass,
    ArrowRightLeft,
    GitBranch,
    Network,
    ShieldCheck,
    Activity,
} from 'lucide-react';
import { useNexusStore } from '../../store/useNexusStore';
import type { ActiveTab } from '../../store/useNexusStore';

/** Ordered tab definitions matching the Overview landing page and 5-stage NEXUS workflow. */
const TABS: { key: ActiveTab; label: string; icon: typeof ArrowRightLeft }[] = [
    { key: 'overview', label: 'Overview', icon: Compass },
    { key: 'setup', label: '1. Migration Setup', icon: ArrowRightLeft },
    { key: 'pipeline', label: '2. Agentic Pipeline', icon: GitBranch },
    { key: 'ir_graph', label: '3. C1 Unified IR Graph', icon: Network },
    { key: 'c2_guardrails', label: '4. C2 Guardrails & Quarantine', icon: ShieldCheck },
    { key: 'audit', label: '5. Semantic Audit', icon: Activity },
];

/** Renders workflow stage tabs and displays pending quarantine item counts. */
export function TabNav() {
    const activeTab = useNexusStore((s) => s.activeTab);
    const setActiveTab = useNexusStore((s) => s.setActiveTab);
    // Count only unresolved quarantine items to highlight required HITL review.
    const quarantineCount = useNexusStore(
        (s) => s.quarantineRecords.filter((r) => r.resolution_status === 'PENDING').length
    );

    return (
        <nav className="border-b border-slate-800 bg-slate-900/40 px-6 flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.key;
                return (
                    <button
                        key={tab.key}
                        type="button"
                        onClick={() => setActiveTab(tab.key)}
                        className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${isActive
                                ? 'border-teal-400 text-teal-400'
                                : 'border-transparent text-slate-400 hover:text-slate-200'
                            }`}
                    >
                        <Icon className="w-4 h-4" />
                        <span>{tab.label}</span>
                        {tab.key === 'c2_guardrails' && quarantineCount > 0 && (
                            <span className="ml-1 px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
                                {quarantineCount}
                            </span>
                        )}
                    </button>
                );
            })}
        </nav>
    );
}
