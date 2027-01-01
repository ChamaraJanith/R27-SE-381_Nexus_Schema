/**
 * Root application shell for the NEXUS Agentic DB Migrator dashboard.
 * Renders the persistent header, tab navigation, and the active workflow view.
 */

import { useEffect } from 'react';
import { useNexusStore } from './store/useNexusStore';
import { TopHeader } from './components/layout/TopHeader';
import { TabNav } from './components/layout/TabNav';
import { NexusOverview } from './components/overview/NexusOverview';
import { MigrationSetup } from './components/setup/MigrationSetup';
import { LivePipeline } from './components/pipeline/LivePipeline';
import { IrGraphViewer } from './components/ir_graph/IrGraphViewer';
import { C2GuardrailsPanel } from './components/c2_guardrails/C2GuardrailsPanel';
import { SemanticAuditPanel } from './components/verification/SemanticAuditPanel';
import { LiveDeployPanel } from './components/deploy/LiveDeployPanel';
import {
  getOrCreateVmSessionId,
  getStoredVmMemberName,
  VM_HEARTBEAT_INTERVAL_MS,
} from './lib/vmPresence';

const API_BASE_URL = 'http://localhost:8000';

/** Renders the active workspace panel based on the Zustand `activeTab` state. */
export default function App() {
  const activeTab = useNexusStore((s) => s.activeTab);

  // Send periodic presence heartbeats so teammates cannot accidentally deallocate the shared VM.
  useEffect(() => {
    const sessionId = getOrCreateVmSessionId();

    const sendHeartbeat = () => {
      const memberName = getStoredVmMemberName();
      void fetch(`${API_BASE_URL}/api/v1/infra/vm/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sessionId,
          member_name: memberName || null,
        }),
      }).catch(() => {
        // Best-effort heartbeat: silently ignore when backend or VM is offline.
      });
    };

    const removeHeartbeat = () => {
      void fetch(`${API_BASE_URL}/api/v1/infra/vm/heartbeat/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        keepalive: true,
      }).catch(() => {
        // Best-effort cleanup on tab close.
      });
    };

    sendHeartbeat();
    const timer = window.setInterval(sendHeartbeat, VM_HEARTBEAT_INTERVAL_MS);
    window.addEventListener('pagehide', removeHeartbeat);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', removeHeartbeat);
    };
  }, []);

  return (
    <div
      className={`min-h-screen text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors duration-250 ${
        activeTab === 'overview'
          ? 'bg-[#f4f7fc] dark:bg-[#060d1f]'
          : 'bg-[#f4f7fc] bg-[radial-gradient(ellipse_85%_55%_at_50%_0%,rgba(96,165,250,0.22),transparent)] dark:bg-[#060d1f] dark:bg-[radial-gradient(ellipse_85%_55%_at_50%_0%,rgba(30,64,175,0.2),transparent)]'
      }`}
    >
      <TopHeader />
      <TabNav />

      <main
        className={
          activeTab === 'overview'
            ? 'flex-1 w-full flex flex-col'
            : 'flex-1 max-w-7xl w-full mx-auto p-6'
        }
      >
        {activeTab === 'overview' && <NexusOverview />}
        {activeTab === 'setup' && <MigrationSetup />}
        {activeTab === 'pipeline' && <LivePipeline />}
        {activeTab === 'ir_graph' && <IrGraphViewer />}
        {activeTab === 'c2_guardrails' && <C2GuardrailsPanel />}
        {activeTab === 'audit' && <SemanticAuditPanel />}
        {activeTab === 'deploy' && <LiveDeployPanel />}
      </main>
    </div>
  );
}
