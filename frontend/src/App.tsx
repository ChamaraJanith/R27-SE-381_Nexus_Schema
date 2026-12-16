/**
 * Root application shell for the NEXUS Agentic DB Migrator dashboard.
 * Renders the persistent header, tab navigation, and the active workflow view.
 */

import { useNexusStore } from './store/useNexusStore';
import { TopHeader } from './components/layout/TopHeader';
import { TabNav } from './components/layout/TabNav';
import { NexusOverview } from './components/overview/NexusOverview';
import { MigrationSetup } from './components/setup/MigrationSetup';
import { LivePipeline } from './components/pipeline/LivePipeline';
import { IrGraphViewer } from './components/ir_graph/IrGraphViewer';
import { C2GuardrailsPanel } from './components/c2_guardrails/C2GuardrailsPanel';
import { SemanticAuditPanel } from './components/verification/SemanticAuditPanel';

/** Renders the active workspace panel based on the Zustand `activeTab` state. */
export default function App() {
  const activeTab = useNexusStore((s) => s.activeTab);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      <TopHeader />
      <TabNav />

      <main className="flex-1 max-w-7xl w-full mx-auto p-6">
        {activeTab === 'overview' && <NexusOverview />}
        {activeTab === 'setup' && <MigrationSetup />}
        {activeTab === 'pipeline' && <LivePipeline />}
        {activeTab === 'ir_graph' && <IrGraphViewer />}
        {activeTab === 'c2_guardrails' && <C2GuardrailsPanel />}
        {activeTab === 'audit' && <SemanticAuditPanel />}
      </main>
    </div>
  );
}
