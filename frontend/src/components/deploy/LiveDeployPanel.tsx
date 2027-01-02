/**
 * Tab 6 — Live Deploy & Artifact Export Panel.
 * 1) Downloads converted artifacts directly via Chrome (`<input>_Translated_into_<target>.json`).
 * 2) Validates and pushes BSON-typed documents (Decimal128 + ISODate) into a user-provided
 *    MongoDB / MongoDB Atlas connection string with post-deploy live verification.
 */

import { useState } from 'react';
import {
    AlertTriangle,
    CheckCircle2,
    Database,
    Download,
    Eye,
    EyeOff,
    FileJson,
    Lock,
    Rocket,
    ShieldCheck,
    Upload,
} from 'lucide-react';
import { useNexusStore } from '../../store/useNexusStore';
import { splitErrorDetail } from '../../services/nexusApi';

type ArtifactSource = 'latest_job' | 'uploaded_json';
type DeployMode = 'create_only' | 'upsert' | 'drop_replace';

interface CollectionPreflightInfo {
    name: string;
    incoming_rows: number;
    exists_in_target: boolean;
    existing_rows: number;
}

interface DeployValidateResponse {
    ok: boolean;
    server_version: string;
    database_name: string;
    existing_collections: string[];
    collections: CollectionPreflightInfo[];
    total_incoming_rows: number;
    estimated_kb: number;
    warning: string | null;
}

interface CollectionDeploySummary {
    name: string;
    expected_rows: number;
    loaded_rows: number;
    inserted_or_upserted: number;
    skipped_existing: boolean;
    indexes_created: string[];
    verified_decimal128_fields: number;
    verified_isodate_fields: number;
}

interface DeployExecuteResponse {
    ok: boolean;
    database_name: string;
    mode: DeployMode;
    total_expected_rows: number;
    total_loaded_rows: number;
    verified_exact_match: boolean;
    collections: CollectionDeploySummary[];
}

const API_BASE_URL = 'http://localhost:8000';

function formatApiErrorDetail(detail: unknown, fallbackStatus: number): string {
    if (typeof detail === 'string' && detail.trim()) {
        return detail;
    }
    if (Array.isArray(detail)) {
        const msgs = detail
            .map((item) => {
                if (item && typeof item === 'object' && 'msg' in item) {
                    const loc = Array.isArray((item as { loc?: unknown }).loc)
                        ? (item as { loc: unknown[] }).loc.slice(1).join('.')
                        : '';
                    return loc ? `${loc}: ${String((item as { msg: unknown }).msg)}` : String((item as { msg: unknown }).msg);
                }
                return JSON.stringify(item);
            })
            .filter(Boolean);
        if (msgs.length > 0) {
            return msgs.slice(0, 3).join(' | ');
        }
    }
    return `HTTP ${fallbackStatus}`;
}

function buildSuggestedFilename(
    sourceEndpoint: string,
    direction: string,
    sqlEngine: string,
    noSqlEngine: string
): string {
    const raw = sourceEndpoint.trim();
    const base = raw
        ? raw.replace(/\\/g, '/').split('/').pop()?.replace(/\.[^.]+$/, '') || 'dataset'
        : direction === 'SQL_TO_NOSQL'
            ? sqlEngine
            : noSqlEngine;
    const target = direction === 'SQL_TO_NOSQL' ? noSqlEngine : sqlEngine;
    const safeBase = base.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[_.-]+|[_.-]+$/g, '') || 'dataset';
    const safeTarget = target.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[_.-]+|[_.-]+$/g, '') || 'target';
    return `${safeBase}_Translated_into_${safeTarget}.json`;
}

export function LiveDeployPanel() {
    const currentJobId = useNexusStore((s) => s.currentJobId);
    const jobStatus = useNexusStore((s) => s.jobStatus);
    const direction = useNexusStore((s) => s.direction);
    const sqlEngine = useNexusStore((s) => s.sqlEngine);
    const noSqlEngine = useNexusStore((s) => s.noSqlEngine);
    const sourceEndpoint = useNexusStore((s) => s.sourceEndpoint);

    const [deleteAfterDownload, setDeleteAfterDownload] = useState(false);
    const [downloadBusy, setDownloadBusy] = useState(false);

    const [artifactSource, setArtifactSource] = useState<ArtifactSource>('latest_job');
    const [uploadedFilename, setUploadedFilename] = useState<string>('');
    const [uploadedCollections, setUploadedCollections] = useState<Record<string, unknown[]> | null>(null);
    const [uploadedUnhandled, setUploadedUnhandled] = useState<unknown[] | null>(null);

    // Held strictly in React memory — never persisted to localStorage or metadata DB.
    const [connectionUri, setConnectionUri] = useState('');
    const [showUri, setShowUri] = useState(false);
    const [databaseName, setDatabaseName] = useState('nexus_migrated');
    const [deployMode, setDeployMode] = useState<DeployMode>('create_only');
    const [confirmDrop, setConfirmDrop] = useState(false);
    const [includeUnhandled, setIncludeUnhandled] = useState(true);
    const [castNumericIds, setCastNumericIds] = useState(true);
    const [parseNestedJson, setParseNestedJson] = useState(true);

    const [busy, setBusy] = useState<'validate' | 'execute' | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [preflight, setPreflight] = useState<DeployValidateResponse | null>(null);
    const [deployResult, setDeployResult] = useState<DeployExecuteResponse | null>(null);

    const suggestedFilename = buildSuggestedFilename(
        sourceEndpoint,
        direction,
        sqlEngine,
        noSqlEngine
    );
    const targetEngine = direction === 'SQL_TO_NOSQL' ? noSqlEngine : sqlEngine;
    const isMongoTarget = targetEngine === 'MongoDB';
    const hasCompletedJob = Boolean(currentJobId && jobStatus === 'COMPLETED');

    const handleDownloadViaChrome = async () => {
        if (!currentJobId) return;
        setDownloadBusy(true);
        setError(null);
        try {
            const url = `${API_BASE_URL}/api/v1/migrations/${encodeURIComponent(
                currentJobId
            )}/download?delete_after=${deleteAfterDownload ? 'true' : 'false'}`;
            const res = await fetch(url);
            if (!res.ok) {
                const errBody = await res.json().catch(() => ({}));
                throw new Error(errBody.detail || `HTTP ${res.status}`);
            }
            const blob = await res.blob();
            const headerName = res.headers.get('X-Suggested-Filename');
            const finalName = headerName || suggestedFilename;

            const blobUrl = window.URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = blobUrl;
            anchor.download = finalName;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            window.URL.revokeObjectURL(blobUrl);
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : 'Failed to download converted output.');
        } finally {
            setDownloadBusy(false);
        }
    };

    const handleUploadJsonFile = async (file: File | null) => {
        if (!file) return;
        setError(null);
        setPreflight(null);
        setDeployResult(null);
        try {
            const text = await file.text();
            const parsed = JSON.parse(text) as Record<string, unknown>;
            const candidate =
                parsed && typeof parsed === 'object' && parsed.collections && typeof parsed.collections === 'object'
                    ? (parsed.collections as Record<string, unknown>)
                    : (parsed as Record<string, unknown>);
            if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
                throw new Error("Expected a JSON object containing a 'collections' map.");
            }
            const entries = Object.entries(candidate);
            const validArrays = entries.filter(
                ([, val]) => Array.isArray(val) && (val.length === 0 || (typeof val[0] === 'object' && val[0] !== null && !Array.isArray(val[0])))
            );
            if (validArrays.length === 0 || validArrays.length !== entries.length) {
                throw new Error(
                    `"${file.name}" is not a converted NEXUS migration artifact (expected { collections: { tableName: [ {...} ] } }). Use "1. Deploy Latest Migration" or upload the downloaded "*_Translated_into_MongoDB.json" file.`
                );
            }
            setUploadedFilename(file.name);
            setUploadedCollections(candidate as Record<string, unknown[]>);
            setUploadedUnhandled(Array.isArray(parsed?.unhandled) ? parsed.unhandled : null);
        } catch (err: unknown) {
            setUploadedFilename('');
            setUploadedCollections(null);
            setUploadedUnhandled(null);
            setError(err instanceof Error ? err.message : 'Invalid JSON artifact file.');
        }
    };

    const buildDeployBody = () => ({
        connection_uri: connectionUri.trim(),
        database_name: databaseName.trim(),
        job_id: artifactSource === 'latest_job' ? currentJobId : null,
        collections_payload: artifactSource === 'uploaded_json' ? uploadedCollections : null,
        unhandled_payload: artifactSource === 'uploaded_json' ? uploadedUnhandled : null,
        include_unhandled: includeUnhandled,
    });

    const canRunDeploy =
        Boolean(connectionUri.trim()) &&
        Boolean(databaseName.trim()) &&
        (artifactSource === 'latest_job' ? hasCompletedJob : Boolean(uploadedCollections));

    const handleValidate = async () => {
        if (!canRunDeploy || busy) return;
        setBusy('validate');
        setError(null);
        setDeployResult(null);
        try {
            const res = await fetch(`${API_BASE_URL}/api/v1/deploy/validate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(buildDeployBody()),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(formatApiErrorDetail(data.detail, res.status));
            }
            setPreflight(data as DeployValidateResponse);
        } catch (err: unknown) {
            setPreflight(null);
            setError(err instanceof Error ? err.message : 'Pre-flight validation failed.');
        } finally {
            setBusy(null);
        }
    };

    const handleExecute = async () => {
        if (!canRunDeploy || busy) return;
        if (deployMode === 'drop_replace' && !confirmDrop) {
            setError('Please confirm Drop & Replace before overwriting existing collections.');
            return;
        }
        setBusy('execute');
        setError(null);
        try {
            const res = await fetch(`${API_BASE_URL}/api/v1/deploy/execute`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...buildDeployBody(),
                    mode: deployMode,
                    confirm_drop: confirmDrop,
                    cast_numeric_ids: castNumericIds,
                    parse_nested_json: parseNestedJson,
                }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(formatApiErrorDetail(data.detail, res.status));
            }
            setDeployResult(data as DeployExecuteResponse);
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : 'Live deployment failed.');
        } finally {
            setBusy(null);
        }
    };

    return (
        <div className="space-y-6">
            {/* Error Banner */}
            {error && (() => {
                const { reason, rawLog } = splitErrorDetail(error);
                return (
                    <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-xs text-rose-100">
                        <p className="font-semibold">{reason}</p>
                        {rawLog && (
                            <p className="mt-1 font-mono text-[11px] text-rose-300/80 break-all">
                                Error log: {rawLog}
                            </p>
                        )}
                    </div>
                );
            })()}

            {/* Section 1: Chrome Artifact Export */}
            <div className="bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl p-5 shadow-sm dark:shadow-none space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                            <FileJson className="w-5 h-5 text-blue-600 dark:text-sky-400" />
                            Export Converted Output (Chrome Download)
                        </h2>
                        <p className="text-xs text-slate-600 dark:text-blue-200/70 mt-0.5">
                            {hasCompletedJob ? (
                                <>
                                    Downloads as{' '}
                                    <code className="font-mono text-blue-700 dark:text-sky-300">
                                        {suggestedFilename}
                                    </code>
                                </>
                            ) : (
                                <>
                                    Run a migration in <span className="font-medium">1. Migration Setup</span> first (will export for{' '}
                                    <span className="font-mono text-blue-700 dark:text-sky-300">{targetEngine}</span>).
                                </>
                            )}
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={() => void handleDownloadViaChrome()}
                        disabled={!hasCompletedJob || downloadBusy}
                        className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white transition cursor-pointer shrink-0"
                    >
                        <Download className="w-4 h-4" />
                        {downloadBusy ? 'Downloading...' : 'Download via Chrome'}
                    </button>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-blue-200/75 cursor-pointer">
                    <input
                        type="checkbox"
                        checked={deleteAfterDownload}
                        onChange={(e) => setDeleteAfterDownload(e.target.checked)}
                        className="rounded border-slate-400"
                    />
                    Remove server copy after Chrome download (do not keep JSON on backend disk)
                </label>
            </div>

            {/* Section 2: Engine-Aware Live Deploy */}
            <div className="bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl p-6 shadow-sm dark:shadow-none space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                            <Rocket className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                            Live Deploy to {isMongoTarget ? 'MongoDB / MongoDB Atlas' : targetEngine}
                        </h2>
                        <p className="text-xs text-slate-600 dark:text-blue-200/70 mt-0.5">
                            {isMongoTarget ? (
                                <>
                                    Converts <code className="font-mono">$numberDecimal</code> → BSON{' '}
                                    <code className="font-mono">Decimal128</code> and temporal fields → BSON{' '}
                                    <code className="font-mono">ISODate</code>, creates PK/FK indexes, and verifies live counts.
                                </>
                            ) : (
                                <>
                                    Target engine is set to <span className="font-semibold">{targetEngine}</span>. Direct live cluster deployment is currently supported for MongoDB / MongoDB Atlas.
                                </>
                            )}
                        </p>
                    </div>
                    {isMongoTarget && (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                            <Lock className="w-3 h-3" />
                            URI kept in memory only (never logged or saved)
                        </span>
                    )}
                </div>

                {!isMongoTarget ? (
                    <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                            <p className="font-semibold">
                                Live Deploy Adapter Not Active for {targetEngine}
                            </p>
                            <p className="mt-0.5 text-[11px] opacity-90">
                                Use <strong>Download via Chrome</strong> above to export your{' '}
                                <code className="font-mono">*_Translated_into_{targetEngine.replace(/\s+/g, '_')}.json</code>{' '}
                                artifact, or switch the target engine to <strong>MongoDB</strong> in{' '}
                                <strong>1. Migration Setup</strong> for direct Atlas deployment.
                            </p>
                        </div>
                    </div>
                ) : (
                    <>

                {/* Artifact Source Selector */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <button
                        type="button"
                        onClick={() => {
                            setArtifactSource('latest_job');
                            setPreflight(null);
                            setDeployResult(null);
                        }}
                        className={`p-3.5 rounded-xl border text-left transition cursor-pointer ${
                            artifactSource === 'latest_job'
                                ? 'border-blue-500 bg-blue-50/70 dark:bg-[#10204d] dark:border-sky-400'
                                : 'border-slate-200 dark:border-[#1b2f5c] hover:bg-slate-50 dark:hover:bg-[#10204d]/40'
                        }`}
                    >
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                            1. Deploy Latest Migration (One-Click)
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-blue-200/70 mt-0.5 font-mono">
                            {hasCompletedJob ? `Job ${currentJobId?.slice(0, 8)} ready` : 'Run a migration first'}
                        </div>
                    </button>

                    <label
                        onClick={() => setArtifactSource('uploaded_json')}
                        className={`p-3.5 rounded-xl border text-left transition cursor-pointer flex items-center justify-between gap-3 ${
                            artifactSource === 'uploaded_json'
                                ? 'border-blue-500 bg-blue-50/70 dark:bg-[#10204d] dark:border-sky-400'
                                : 'border-slate-200 dark:border-[#1b2f5c] hover:bg-slate-50 dark:hover:bg-[#10204d]/40'
                        }`}
                    >
                        <div>
                            <div className="text-xs font-semibold text-slate-900 dark:text-white">
                                2. Upload Converted Artifact (.json)
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-blue-200/70 mt-0.5">
                                {uploadedFilename ? `Loaded: ${uploadedFilename}` : 'Choose a previously downloaded .json file'}
                            </div>
                        </div>
                        <Upload className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
                        <input
                            type="file"
                            accept=".json,application/json"
                            className="hidden"
                            onChange={(e) => void handleUploadJsonFile(e.target.files?.[0] ?? null)}
                        />
                    </label>
                </div>

                {/* Connection String & Target DB Name */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="md:col-span-2 space-y-1.5">
                        <label className="block text-xs font-medium text-slate-700 dark:text-blue-100">
                            MongoDB / Atlas Connection String
                        </label>
                        <div className="relative">
                            <input
                                type={showUri ? 'text' : 'password'}
                                value={connectionUri}
                                onChange={(e) => {
                                    setConnectionUri(e.target.value);
                                    setPreflight(null);
                                }}
                                placeholder="mongodb+srv://<user>:<password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority"
                                autoComplete="off"
                                className="w-full rounded-lg border border-slate-300 dark:border-[#243d78] bg-slate-50 dark:bg-[#07102a] px-3 py-2 pr-10 font-mono text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:border-blue-500 focus:outline-none"
                            />
                            <button
                                type="button"
                                onClick={() => setShowUri((prev) => !prev)}
                                className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                                aria-label={showUri ? 'Hide connection string' : 'Show connection string'}
                            >
                                {showUri ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-700 dark:text-blue-100">
                            Target Database Name
                        </label>
                        <input
                            type="text"
                            value={databaseName}
                            onChange={(e) => {
                                setDatabaseName(e.target.value);
                                setPreflight(null);
                            }}
                            placeholder="nexus_migrated"
                            className="w-full rounded-lg border border-slate-300 dark:border-[#243d78] bg-slate-50 dark:bg-[#07102a] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white focus:border-blue-500 focus:outline-none"
                        />
                    </div>
                </div>

                {/* Mode & Pre-Push Polish */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-700 dark:text-blue-100">
                            Target Collection Write Mode
                        </label>
                        <select
                            value={deployMode}
                            onChange={(e) => {
                                setDeployMode(e.target.value as DeployMode);
                                setConfirmDrop(false);
                            }}
                            className="w-full rounded-lg border border-slate-300 dark:border-[#243d78] bg-slate-50 dark:bg-[#07102a] px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-blue-500 focus:outline-none"
                        >
                            <option value="create_only">Create Only (Safe Default — skips existing non-empty)</option>
                            <option value="upsert">Append / Upsert (Idempotent by Primary Key)</option>
                            <option value="drop_replace">Drop &amp; Replace (Overwrites existing collections)</option>
                        </select>

                        {deployMode === 'drop_replace' && (
                            <label className="mt-2 flex items-center gap-2 text-[11px] text-rose-600 dark:text-rose-300 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={confirmDrop}
                                    onChange={(e) => setConfirmDrop(e.target.checked)}
                                />
                                Confirm dropping existing collections in &ldquo;{databaseName || 'target'}&rdquo;
                            </label>
                        )}
                    </div>

                    <div className="space-y-2 pt-1">
                        <div className="text-xs font-medium text-slate-700 dark:text-blue-100">
                            Pre-Push BSON Polish
                        </div>
                        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-blue-200/80 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={castNumericIds}
                                onChange={(e) => setCastNumericIds(e.target.checked)}
                            />
                            Cast numeric string PK/FKs to integers (e.g., <code className="font-mono">&quot;1&quot; → 1</code>)
                        </label>
                        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-blue-200/80 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={parseNestedJson}
                                onChange={(e) => setParseNestedJson(e.target.checked)}
                            />
                            Parse JSON string columns into nested MongoDB sub-documents
                        </label>
                        <label className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={includeUnhandled}
                                onChange={(e) => {
                                    setIncludeUnhandled(e.target.checked);
                                    setPreflight(null);
                                }}
                            />
                            Include unhandled / quarantined rows in <code className="font-mono">nexus_unhandled</code> (Zero Data Loss + AI reason)
                        </label>
                    </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                        type="button"
                        onClick={() => void handleValidate()}
                        disabled={!canRunDeploy || busy !== null}
                        className="inline-flex items-center gap-2 rounded-lg border border-blue-500/40 bg-blue-500/10 hover:bg-blue-500/20 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-blue-700 dark:text-sky-300 transition cursor-pointer"
                    >
                        <Database className="w-4 h-4" />
                        {busy === 'validate' ? 'Testing Connection...' : '1. Test Connection & Pre-flight'}
                    </button>

                    <button
                        type="button"
                        onClick={() => void handleExecute()}
                        disabled={!canRunDeploy || busy !== null}
                        className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white transition cursor-pointer"
                    >
                        <Rocket className="w-4 h-4" />
                        {busy === 'execute' ? 'Deploying to MongoDB...' : '2. Deploy & Verify Live'}
                    </button>
                </div>
                    </>
                )}
            </div>

            {/* Pre-flight Check Result */}
            {preflight && (
                <div className="bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl p-5 space-y-3 shadow-sm dark:shadow-none">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                            Pre-flight Check Passed — MongoDB v{preflight.server_version}
                        </h3>
                        <span className="font-mono text-xs text-slate-500 dark:text-blue-200/70">
                            {preflight.total_incoming_rows.toLocaleString()} docs · ~{preflight.estimated_kb} KB
                        </span>
                    </div>

                    {preflight.warning && (
                        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>{preflight.warning}</span>
                        </div>
                    )}

                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 dark:bg-[#07102a] text-slate-600 dark:text-blue-200/70 uppercase">
                                <tr>
                                    <th className="px-3 py-2">Collection</th>
                                    <th className="px-3 py-2">Incoming Rows</th>
                                    <th className="px-3 py-2">Target Status</th>
                                    <th className="px-3 py-2">Existing Docs</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 dark:divide-[#1b2f5c]">
                                {preflight.collections.map((c) => (
                                    <tr key={c.name}>
                                        <td className="px-3 py-2 font-mono text-blue-700 dark:text-sky-300">{c.name}</td>
                                        <td className="px-3 py-2">{c.incoming_rows.toLocaleString()}</td>
                                        <td className="px-3 py-2">
                                            {c.exists_in_target ? 'Already Exists' : 'New Collection'}
                                        </td>
                                        <td className="px-3 py-2">{c.existing_rows.toLocaleString()}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Post-Deploy Live Verification Result */}
            {deployResult && (
                <div className="bg-white dark:bg-[#0b1533] border border-emerald-500/40 rounded-xl p-5 space-y-3 shadow-sm dark:shadow-none">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                            <ShieldCheck className="w-5 h-5" />
                            Live Verification Complete — &ldquo;{deployResult.database_name}&rdquo;
                        </h3>
                        <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                            {deployResult.total_loaded_rows.toLocaleString()} /{' '}
                            {deployResult.total_expected_rows.toLocaleString()} Docs Verified
                            {deployResult.verified_exact_match ? ' (100% Match)' : ''}
                        </span>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 dark:bg-[#07102a] text-slate-600 dark:text-blue-200/70 uppercase">
                                <tr>
                                    <th className="px-3 py-2">Collection</th>
                                    <th className="px-3 py-2">Expected</th>
                                    <th className="px-3 py-2">Loaded in DB</th>
                                    <th className="px-3 py-2">Decimal128 Fields</th>
                                    <th className="px-3 py-2">ISODate Fields</th>
                                    <th className="px-3 py-2">Indexes Created</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 dark:divide-[#1b2f5c]">
                                {deployResult.collections.map((c) => (
                                    <tr key={c.name}>
                                        <td className="px-3 py-2 font-mono text-blue-700 dark:text-sky-300">{c.name}</td>
                                        <td className="px-3 py-2">{c.expected_rows.toLocaleString()}</td>
                                        <td className="px-3 py-2 font-semibold text-emerald-600 dark:text-emerald-400">
                                            {c.loaded_rows.toLocaleString()}
                                            {c.skipped_existing ? ' (skipped existing)' : ''}
                                        </td>
                                        <td className="px-3 py-2 font-mono">{c.verified_decimal128_fields}</td>
                                        <td className="px-3 py-2 font-mono">{c.verified_isodate_fields}</td>
                                        <td className="px-3 py-2 font-mono text-[11px] text-slate-500 dark:text-blue-200/75">
                                            {c.indexes_created.length > 0 ? c.indexes_created.join(', ') : '—'}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}
