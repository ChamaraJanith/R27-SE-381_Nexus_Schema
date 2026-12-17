/**
 * Service layer responsible for direct communication between the React frontend,
 * the Python FastAPI backend, and the `nexus_metadata` PostgreSQL database.
 */

import axios from 'axios';
import type {
    MigrationDirection,
    SqlEngine,
    NoSqlEngine,
    PrivacyMode,
    IngestionMode,
    C2GuardrailRule,
    QuarantineRecord,
    SemanticAuditReport,
    IrEntityNode,
    IrRelationshipEdge,
    AgentLogEntry,
    WsTelemetryFrame,
} from '../types/nexus';

/** Base REST and WebSocket endpoints, overridable via Vite environment variables. */
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1';
const WS_BASE_URL = import.meta.env.VITE_WS_BASE_URL || 'ws://localhost:8000/ws';

/** Pre-configured Axios instance for all FastAPI REST API requests. */
export const apiClient = axios.create({
    baseURL: API_BASE_URL,
    timeout: 30000,
    headers: {
        'Content-Type': 'application/json',
    },
});

/**
 * Normalizes Axios, FastAPI (`detail`), and generic runtime errors into a
 * single user-facing error message, falling back when no detail is available.
 */
export function extractApiError(err: unknown, fallback: string): string {
    if (axios.isAxiosError(err)) {
        const detail = err.response?.data?.detail;
        if (typeof detail === 'string') return detail;
        // Format FastAPI / Pydantic 422 validation error lists into readable text.
        if (Array.isArray(detail) && detail.length > 0) {
            return detail.map((d: { msg?: string }) => d.msg ?? JSON.stringify(d)).join('; ');
        }
        // Prefer the caller's meaningful fallback over Axios's generic "Network Error" when no HTTP response arrived.
        if (!err.response || err.code === 'ERR_NETWORK') {
            return fallback;
        }
        return err.message || fallback;
    }
    return err instanceof Error ? err.message : fallback;
}

/**
 * Splits structured backend errors formatted as `"<reason> | Error log: <raw>"`
 * so the UI can display the plain-English summary before the technical log.
 */
export function splitErrorDetail(message: string): { reason: string; rawLog: string | null } {
    const marker = ' | Error log: ';
    const idx = message.indexOf(marker);
    if (idx === -1) {
        return { reason: message, rawLog: null };
    }
    return {
        reason: message.slice(0, idx),
        rawLog: message.slice(idx + marker.length) || null,
    };
}

/** Request payload sent to initiate a new bidirectional migration job. */
export interface StartMigrationRequest {
    direction: MigrationDirection;
    sql_engine: SqlEngine;
    nosql_engine: NoSqlEngine;
    ingestion_mode: IngestionMode;
    source_endpoint: string;
    target_endpoint: string;
    privacy_mode: PrivacyMode;
}

/** Metadata returned after uploading an offline dump file to the backend. */
export interface DumpUploadResponse {
    filename: string;
    path: string;
    size_bytes: number;
}

/** Full persisted job state returned from `nexus_metadata` for a migration run. */
export interface JobSnapshotResponse {
    job_id: string;
    status: 'INITIALIZED' | 'RUNNING_C1' | 'RUNNING_C3_C4' | 'RUNNING_C2' | 'COMPLETED' | 'FAILED';
    ir_graph: {
        entities: IrEntityNode[];
        edges: IrRelationshipEdge[];
    } | null;
    c2_rules: C2GuardrailRule[] | null;
    quarantine_records: QuarantineRecord[] | null;
    audit_report: SemanticAuditReport | null;
}

/** Handle returned by `subscribeToJobLogs` allowing intentional stream teardown. */
export interface JobStreamHandle {
    disconnect: () => void;
}

/**
 * Runtime type guard verifying incoming WebSocket payloads match `WsTelemetryFrame`
 * before dispatching them to UI state handlers.
 */
function isValidTelemetryFrame(data: unknown): data is WsTelemetryFrame {
    if (typeof data !== 'object' || data === null || !('type' in data)) return false;
    const frame = data as Record<string, unknown>;
    if (frame.type === 'COMPLETE' || frame.type === 'PING') return true;
    if (frame.type === 'ERROR' && typeof frame.detail === 'string') return true;
    if (
        frame.type === 'LOG' &&
        typeof frame.payload === 'object' &&
        frame.payload !== null &&
        'component' in frame.payload &&
        'message' in frame.payload
    ) {
        return true;
    }
    return false;
}

/** REST and WebSocket client methods for orchestrating and auditing NEXUS jobs. */
export const nexusApi = {
    /** Verifies FastAPI server reachability and `nexus_metadata` database health. */
    checkHealth: async (): Promise<{ status: string; metadata_db: string }> => {
        const { data } = await apiClient.get('/health');
        return data;
    },

    /** Uploads an offline schema/data dump file to `backend/uploads/` and returns its server path. */
    uploadOfflineDump: async (file: File): Promise<DumpUploadResponse> => {
        const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const result = typeof reader.result === 'string' ? reader.result : '';
                const commaIdx = result.indexOf(',');
                resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
            };
            reader.onerror = () => reject(new Error('Failed to read selected file.'));
            reader.readAsDataURL(file);
        });
        const { data } = await apiClient.post<DumpUploadResponse>('/migrations/upload-dump', {
            filename: file.name,
            content_base64: base64,
        });
        return data;
    },

    /** Starts a real LangGraph migration pipeline (C1 -> C3/C4 -> C2) and returns its job ID. */
    startMigration: async (payload: StartMigrationRequest): Promise<{ job_id: string }> => {
        const { data } = await apiClient.post('/migrations/start', payload);
        return data;
    },

    /** Fetches the complete job snapshot (IR graph, C2 rules, quarantine, audit) from `nexus_metadata`. */
    getJobSnapshot: async (jobId: string): Promise<JobSnapshotResponse> => {
        const { data } = await apiClient.get(`/migrations/${jobId}`);
        return data;
    },

    /** Persists a Human-in-the-Loop (HITL) quarantine decision (`APPROVED` or `REJECTED`) in PostgreSQL. */
    resolveQuarantine: async (
        quarantineId: string,
        action: 'APPROVED' | 'REJECTED',
        correctedPayload?: Record<string, unknown>
    ): Promise<QuarantineRecord> => {
        const { data } = await apiClient.patch(`/c2/quarantine/${quarantineId}`, {
            resolution_status: action,
            corrected_payload: correctedPayload,
        });
        return data;
    },

    /**
     * Opens a live WebSocket telemetry stream for a job and returns a `JobStreamHandle`
     * whose `disconnect()` suppresses unexpected-close callbacks during intentional teardown.
     */
    subscribeToJobLogs: (
        jobId: string,
        handlers: {
            onLog: (entry: AgentLogEntry) => void;
            onComplete: () => void;
            onError: (err: string) => void;
            onUnexpectedClose: () => void;
        }
    ): JobStreamHandle => {
        const ws = new WebSocket(`${WS_BASE_URL}/jobs/${jobId}`);
        // Guard against duplicate callbacks or firing `onUnexpectedClose` after clean/manual close.
        let terminated = false;

        ws.onmessage = (event) => {
            if (terminated) return;
            try {
                const parsed: unknown = JSON.parse(event.data);
                if (!isValidTelemetryFrame(parsed)) {
                    return;
                }
                if (parsed.type === 'COMPLETE') {
                    terminated = true;
                    ws.close();
                    handlers.onComplete();
                } else if (parsed.type === 'ERROR') {
                    terminated = true;
                    ws.close();
                    handlers.onError(parsed.detail);
                } else if (parsed.type === 'LOG') {
                    handlers.onLog(parsed.payload);
                }
            } catch {
                if (!terminated) {
                    terminated = true;
                    ws.close();
                    handlers.onError('Malformed WebSocket telemetry frame received.');
                }
            }
        };

        ws.onerror = () => {
            if (!terminated) {
                terminated = true;
                handlers.onError('WebSocket telemetry stream encountered a network error.');
            }
        };

        ws.onclose = () => {
            if (!terminated) {
                terminated = true;
                handlers.onUnexpectedClose();
            }
        };

        return {
            disconnect: () => {
                terminated = true;
                if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
                    ws.close();
                }
            },
        };
    },
};