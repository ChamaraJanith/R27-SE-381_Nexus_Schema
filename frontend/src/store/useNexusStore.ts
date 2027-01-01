/**
 * Global Zustand state store for the NEXUS migration workspace.
 * Contains zero mock/fake data: all domain artifacts initialize to `null` or `[]`
 * and are populated strictly from real FastAPI and `nexus_metadata` responses.
 */

import { create } from 'zustand';
import axios from 'axios';
import type {
    MigrationDirection,
    SqlEngine,
    NoSqlEngine,
    PrivacyMode,
    IngestionMode,
    JobExecutionStatus,
    QuarantineRecord,
    AgentLogEntry,
    SemanticAuditReport,
    C2GuardrailRule,
    IrEntityNode,
    IrRelationshipEdge,
} from '../types/nexus';
import { nexusApi, apiClient, extractApiError } from '../services/nexusApi';
import type { JobStreamHandle } from '../services/nexusApi';

/** Top-level navigation tabs corresponding to each migration workflow stage. */
export type ActiveTab = 'overview' | 'setup' | 'pipeline' | 'ir_graph' | 'c2_guardrails' | 'audit' | 'deploy';

/** Supported UI color themes persisted in localStorage. */
export type ThemeMode = 'dark' | 'light';

const THEME_STORAGE_KEY = 'nexus-theme';

function applyThemeToDocument(theme: ThemeMode) {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
}

function getInitialTheme(): ThemeMode {
    if (typeof window === 'undefined') return 'dark';
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    const initial: ThemeMode = saved === 'light' ? 'light' : 'dark';
    applyThemeToDocument(initial);
    return initial;
}

/** Shape of the global Zustand store including configuration, telemetry, and domain artifacts. */
interface NexusState {
    activeTab: ActiveTab;
    theme: ThemeMode;
    backendOnline: boolean;
    apiServerRunning: boolean;
    vmPowerState: string;
    apiError: string | null;

    // Job Configuration Inputs
    direction: MigrationDirection;
    sqlEngine: SqlEngine;
    noSqlEngine: NoSqlEngine;
    ingestionMode: IngestionMode;
    sourceEndpoint: string;
    targetEndpoint: string;
    privacyMode: PrivacyMode;

    // Real Execution & Telemetry State
    currentJobId: string | null;
    streamHandle: JobStreamHandle | null;
    jobStatus: JobExecutionStatus;
    activeStage: 0 | 1 | 2 | 3; // 0: Idle, 1: C1, 2: C3/C4, 3: C2
    logs: AgentLogEntry[];
    resolvingQuarantineIds: Record<string, boolean>;

    // Real Domain Artifacts
    irEntities: IrEntityNode[];
    irEdges: IrRelationshipEdge[];
    c2Rules: C2GuardrailRule[];
    quarantineRecords: QuarantineRecord[];
    auditReport: SemanticAuditReport | null;

    // Actions
    setActiveTab: (tab: ActiveTab) => void;
    setTheme: (theme: ThemeMode) => void;
    toggleTheme: () => void;
    setDirection: (dir: MigrationDirection) => void;
    setSqlEngine: (engine: SqlEngine) => void;
    setNoSqlEngine: (engine: NoSqlEngine) => void;
    setIngestionMode: (mode: IngestionMode) => void;
    setSourceEndpoint: (val: string) => void;
    setTargetEndpoint: (val: string) => void;
    setPrivacyMode: (mode: PrivacyMode) => void;
    setApiError: (msg: string | null) => void;
    setVmPowerState: (state: string) => void;
    clearError: () => void;
    disconnectStream: () => void;

    pingBackend: () => Promise<void>;
    startRealMigration: () => Promise<void>;
    refreshJobSnapshot: (jobId: string) => Promise<void>;
    resolveQuarantineRecord: (
        quarantineId: string,
        status: 'APPROVED' | 'REJECTED',
        correctedPayload?: Record<string, unknown>
    ) => Promise<void>;
}

/** Central Zustand store coordinating migration setup, live execution, and HITL actions. */
export const useNexusStore = create<NexusState>((set, get) => ({
    activeTab: 'overview',
    theme: getInitialTheme(),
    backendOnline: false,
    apiServerRunning: false,
    vmPowerState: 'unknown',
    apiError: null,

    direction: 'SQL_TO_NOSQL',
    sqlEngine: 'MS SQL Server',
    noSqlEngine: 'MongoDB',
    ingestionMode: 'LIVE_URI',
    sourceEndpoint: '',
    targetEndpoint: '',
    privacyMode: 'LOCAL_OLLAMA',

    currentJobId: null,
    streamHandle: null,
    jobStatus: 'IDLE',
    activeStage: 0,
    logs: [],
    resolvingQuarantineIds: {},

    irEntities: [],
    irEdges: [],
    c2Rules: [],
    quarantineRecords: [],
    auditReport: null,

    setActiveTab: (activeTab) => set({ activeTab }),
    setTheme: (theme) => {
        applyThemeToDocument(theme);
        if (typeof window !== 'undefined') {
            window.localStorage.setItem(THEME_STORAGE_KEY, theme);
        }
        set({ theme });
    },
    toggleTheme: () => {
        const next: ThemeMode = get().theme === 'dark' ? 'light' : 'dark';
        get().setTheme(next);
    },
    setDirection: (direction) => set({ direction }),
    setSqlEngine: (sqlEngine) => set({ sqlEngine }),
    setNoSqlEngine: (noSqlEngine) => set({ noSqlEngine }),
    setIngestionMode: (ingestionMode) => set({ ingestionMode }),
    setSourceEndpoint: (sourceEndpoint) => set({ sourceEndpoint }),
    setTargetEndpoint: (targetEndpoint) => set({ targetEndpoint }),
    setPrivacyMode: (privacyMode) => set({ privacyMode }),
    setApiError: (apiError) => set({ apiError }),
    setVmPowerState: (vmPowerState) => set({ vmPowerState }),
    clearError: () => set({ apiError: null }),

    /** Cleanly tears down any active WebSocket telemetry stream and clears its handle. */
    disconnectStream: () => {
        const existing = get().streamHandle;
        if (existing) {
            existing.disconnect();
        }
        set({ streamHandle: null });
    },

    /** Checks FastAPI backend, metadata DB, and Azure VM power state. */
    pingBackend: async () => {
        let serverResponded: boolean;
        try {
            await nexusApi.checkHealth();
            serverResponded = true;
            set({ backendOnline: true, apiServerRunning: true, apiError: null });
        } catch (err) {
            // An HTTP 503 response means FastAPI itself IS running, even though nexus_postgres is offline.
            serverResponded = axios.isAxiosError(err) && Boolean(err.response);
            set({
                backendOnline: false,
                apiServerRunning: serverResponded,
                apiError: extractApiError(
                    err,
                    "FastAPI backend (localhost:8000) is offline. Click 'Start Backend' in the header or run uvicorn in backend/."
                ),
            });
        }

        if (serverResponded) {
            try {
                const { data } = await apiClient.get<{ authenticated: boolean; power_state: string }>(
                    '/infra/vm/status'
                );
                set({ vmPowerState: data.authenticated ? data.power_state : 'unknown' });
            } catch {
                // Non-fatal: VM status probe may fail if Azure session is unauthenticated.
            }
        } else {
            set({ vmPowerState: 'unknown' });
        }
    },

    /** Validates endpoints, starts a migration job, and subscribes to live telemetry logs. */
    startRealMigration: async () => {
        const {
            direction,
            sqlEngine,
            noSqlEngine,
            ingestionMode,
            sourceEndpoint,
            targetEndpoint,
            privacyMode,
            disconnectStream,
        } = get();

        if (!sourceEndpoint.trim() || !targetEndpoint.trim()) {
            set({ apiError: 'Both Source and Target endpoints/files are required before starting.' });
            return;
        }

        // Close any lingering stream before resetting state for the new migration run.
        disconnectStream();

        set({
            jobStatus: 'RUNNING',
            apiError: null,
            activeTab: 'pipeline',
            activeStage: 1,
            currentJobId: null,
            logs: [],
            irEntities: [],
            irEdges: [],
            c2Rules: [],
            quarantineRecords: [],
            auditReport: null,
        });

        try {
            const { job_id } = await nexusApi.startMigration({
                direction,
                sql_engine: sqlEngine,
                nosql_engine: noSqlEngine,
                ingestion_mode: ingestionMode,
                source_endpoint: sourceEndpoint,
                target_endpoint: targetEndpoint,
                privacy_mode: privacyMode,
            });

            set({ currentJobId: job_id });

            const handle = nexusApi.subscribeToJobLogs(job_id, {
                onLog: (entry) => {
                    // Ignore late frames if the user has already started a different job.
                    if (get().currentJobId !== job_id) return;
                    // Map the emitting component (C1 -> 1, C3/C4 -> 2, C2 -> 3) to UI stage progress.
                    const nextStage =
                        entry.component === 'C1'
                            ? 1
                            : entry.component === 'C3' || entry.component === 'C4'
                                ? 2
                                : 3;

                    set((state) => ({
                        activeStage: nextStage,
                        logs: [...state.logs, entry],
                    }));
                },
                onComplete: async () => {
                    if (get().currentJobId !== job_id) return;
                    await get().refreshJobSnapshot(job_id);
                    set({ jobStatus: 'COMPLETED', streamHandle: null });
                },
                onError: (errMsg) => {
                    if (get().currentJobId !== job_id) return;
                    set({ jobStatus: 'FAILED', streamHandle: null, apiError: errMsg });
                },
                onUnexpectedClose: () => {
                    if (get().currentJobId !== job_id) return;
                    set({
                        jobStatus: 'FAILED',
                        streamHandle: null,
                        apiError: 'Telemetry stream closed unexpectedly before migration finished.',
                    });
                },
            });

            set({ streamHandle: handle });
        } catch (err) {
            set({
                jobStatus: 'FAILED',
                streamHandle: null,
                apiError: extractApiError(err, 'Failed to initiate migration job on backend.'),
            });
        }
    },

    /** Reloads the latest IR graph, C2 guardrails, quarantine queue, and audit report. */
    refreshJobSnapshot: async (jobId: string) => {
        try {
            const snapshot = await nexusApi.getJobSnapshot(jobId);
            set({
                irEntities: snapshot.ir_graph?.entities ?? [],
                irEdges: snapshot.ir_graph?.edges ?? [],
                c2Rules: snapshot.c2_rules ?? [],
                quarantineRecords: snapshot.quarantine_records ?? [],
                auditReport: snapshot.audit_report ?? null,
            });
        } catch (err) {
            set({
                apiError: extractApiError(err, 'Failed to fetch job artifacts from nexus_metadata.'),
            });
        }
    },

    /** Submits a HITL quarantine resolution (`APPROVED` or `REJECTED`) with duplicate-click protection. */
    resolveQuarantineRecord: async (quarantineId, status, correctedPayload) => {
        // Prevent duplicate PATCH requests while a resolution for this record is already in flight.
        if (get().resolvingQuarantineIds[quarantineId]) return;

        set((state) => ({
            apiError: null,
            resolvingQuarantineIds: { ...state.resolvingQuarantineIds, [quarantineId]: true },
        }));

        try {
            const updated = await nexusApi.resolveQuarantine(quarantineId, status, correctedPayload);
            set((state) => ({
                quarantineRecords: state.quarantineRecords.map((rec) =>
                    rec.quarantine_id === quarantineId ? updated : rec
                ),
            }));
        } catch (err) {
            set({
                apiError: extractApiError(err, 'Failed to update quarantine record in database.'),
            });
        } finally {
            set((state) => {
                const next = { ...state.resolvingQuarantineIds };
                delete next[quarantineId];
                return { resolvingQuarantineIds: next };
            });
        }
    },
}));