/**
 * Tab 1 — Migration Setup panel.
 * Configures migration direction, SQL/NoSQL engines, ingestion mode,
 * source/target connection strings, and PDPA/GDPR LLM privacy settings.
 */

import { useRef, useState } from 'react';
import { Play, Lock, Layers, Server, FileCode2, Upload, CheckCircle2, X } from 'lucide-react';
import { useNexusStore } from '../../store/useNexusStore';
import { nexusApi, extractApiError } from '../../services/nexusApi';
import type { SqlEngine, NoSqlEngine } from '../../types/nexus';

/** Supported relational database engines selectable in the setup form. */
const SQL_ENGINES: SqlEngine[] = ['PostgreSQL', 'MySQL', 'MS SQL Server'];

/** Supported NoSQL database engines selectable in the setup form. */
const NOSQL_ENGINES: NoSqlEngine[] = ['MongoDB', 'Redis', 'Neo4j', 'Apache Cassandra'];

/** Renders the bidirectional migration configuration form and execution summary card. */
export function MigrationSetup() {
    const direction = useNexusStore((s) => s.direction);
    const sqlEngine = useNexusStore((s) => s.sqlEngine);
    const noSqlEngine = useNexusStore((s) => s.noSqlEngine);
    const ingestionMode = useNexusStore((s) => s.ingestionMode);
    const sourceEndpoint = useNexusStore((s) => s.sourceEndpoint);
    const targetEndpoint = useNexusStore((s) => s.targetEndpoint);
    const privacyMode = useNexusStore((s) => s.privacyMode);
    const jobStatus = useNexusStore((s) => s.jobStatus);

    const setDirection = useNexusStore((s) => s.setDirection);
    const setSqlEngine = useNexusStore((s) => s.setSqlEngine);
    const setNoSqlEngine = useNexusStore((s) => s.setNoSqlEngine);
    const setIngestionMode = useNexusStore((s) => s.setIngestionMode);
    const setSourceEndpoint = useNexusStore((s) => s.setSourceEndpoint);
    const setTargetEndpoint = useNexusStore((s) => s.setTargetEndpoint);
    const setPrivacyMode = useNexusStore((s) => s.setPrivacyMode);
    const startRealMigration = useNexusStore((s) => s.startRealMigration);

    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [uploadingDump, setUploadingDump] = useState(false);
    const [uploadedFileMeta, setUploadedFileMeta] = useState<{ name: string; sizeBytes: number } | null>(null);
    const [uploadError, setUploadError] = useState<string | null>(null);
    const [isDragging, setIsDragging] = useState(false);

    const handleDumpFileUpload = async (file: File | undefined) => {
        if (!file || uploadingDump) return;
        setUploadingDump(true);
        setUploadError(null);
        try {
            const res = await nexusApi.uploadOfflineDump(file);
            setSourceEndpoint(res.path);
            setUploadedFileMeta({ name: res.filename, sizeBytes: res.size_bytes });
        } catch (err) {
            setUploadError(extractApiError(err, 'Failed to upload dump file. Ensure FastAPI backend is running.'));
        } finally {
            setUploadingDump(false);
        }
    };

    // Derive execution lock and effective source/target engine labels from current store state.
    const isRunning = jobStatus === 'RUNNING';
    const sourceDb = direction === 'SQL_TO_NOSQL' ? sqlEngine : noSqlEngine;
    const targetDb = direction === 'SQL_TO_NOSQL' ? noSqlEngine : sqlEngine;

    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl p-6 space-y-6 shadow-sm dark:shadow-none">
                <div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                        Configure Bidirectional Migration Pipeline
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-blue-200/70 mt-1">
                        Each run executes one explicit direction across 3 SQL and 4 NoSQL paradigms.
                    </p>
                </div>

                {/* Direction Selection */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                        type="button"
                        onClick={() => setDirection('SQL_TO_NOSQL')}
                        className={`p-4 rounded-xl border text-left transition cursor-pointer ${direction === 'SQL_TO_NOSQL'
                                ? 'bg-blue-50 dark:bg-sky-500/15 border-blue-500 dark:border-sky-400 text-slate-900 dark:text-white'
                                : 'bg-slate-50 dark:bg-[#07102a] border-slate-200 dark:border-[#1b2f5c] text-slate-600 dark:text-blue-200/70 hover:border-blue-300 dark:hover:border-blue-400/40'
                            }`}
                    >
                        <div className="font-semibold text-sm">Forward: SQL → NoSQL</div>
                        <div className="text-xs opacity-80 mt-1">
                            Pipeline: C1 (IR) → C3 (NoSQL Synthesis) → C2 (Execute &amp; Verify)
                        </div>
                    </button>

                    <button
                        type="button"
                        onClick={() => setDirection('NOSQL_TO_SQL')}
                        className={`p-4 rounded-xl border text-left transition cursor-pointer ${direction === 'NOSQL_TO_SQL'
                                ? 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-500 dark:border-indigo-400 text-slate-900 dark:text-white'
                                : 'bg-slate-50 dark:bg-[#07102a] border-slate-200 dark:border-[#1b2f5c] text-slate-600 dark:text-blue-200/70 hover:border-indigo-300 dark:hover:border-blue-400/40'
                            }`}
                    >
                        <div className="font-semibold text-sm">Reverse: NoSQL → SQL</div>
                        <div className="text-xs opacity-80 mt-1">
                            Pipeline: C1 (IR) → C4 (QTRR 3NF Plan) → C2 (Execute &amp; Verify)
                        </div>
                    </button>
                </div>

                {/* Engine Selectors */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-slate-50 dark:bg-[#07102a] p-4 rounded-xl border border-slate-200 dark:border-[#1b2f5c]">
                        <label
                            htmlFor="sql-engine-select"
                            className="text-xs uppercase tracking-wider text-slate-600 dark:text-blue-200/70 font-semibold"
                        >
                            Relational Engine (SQL)
                        </label>
                        <select
                            id="sql-engine-select"
                            value={sqlEngine}
                            onChange={(e) => setSqlEngine(e.target.value as SqlEngine)}
                            className="mt-2 w-full bg-white dark:bg-[#0b1533] border border-slate-300 dark:border-[#243d78] rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-sky-400"
                        >
                            {SQL_ENGINES.map((db) => (
                                <option key={db} value={db}>
                                    {db}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="bg-slate-50 dark:bg-[#07102a] p-4 rounded-xl border border-slate-200 dark:border-[#1b2f5c]">
                        <label
                            htmlFor="nosql-engine-select"
                            className="text-xs uppercase tracking-wider text-slate-600 dark:text-blue-200/70 font-semibold"
                        >
                            NoSQL Paradigm Engine
                        </label>
                        <select
                            id="nosql-engine-select"
                            value={noSqlEngine}
                            onChange={(e) => setNoSqlEngine(e.target.value as NoSqlEngine)}
                            className="mt-2 w-full bg-white dark:bg-[#0b1533] border border-slate-300 dark:border-[#243d78] rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-sky-400"
                        >
                            {NOSQL_ENGINES.map((db) => (
                                <option key={db} value={db}>
                                    {db}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                {/* Ingestion Mode & Endpoints */}
                <div className="bg-slate-50 dark:bg-[#07102a] p-4 rounded-xl border border-slate-200 dark:border-[#1b2f5c] space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs uppercase tracking-wider text-slate-600 dark:text-blue-200/70 font-semibold">
                            Ingestion Mode &amp; Connection Targets
                        </span>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => setIngestionMode('LIVE_URI')}
                                className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 border cursor-pointer ${ingestionMode === 'LIVE_URI'
                                        ? 'bg-blue-500/15 dark:bg-sky-500/20 border-blue-500 dark:border-sky-400 text-blue-700 dark:text-sky-300'
                                        : 'bg-white dark:bg-[#0b1533] border-slate-300 dark:border-[#243d78] text-slate-600 dark:text-blue-200/70'
                                    }`}
                            >
                                <Server className="w-3.5 h-3.5" /> Live DB URI
                            </button>
                            <button
                                type="button"
                                onClick={() => setIngestionMode('OFFLINE_DUMP')}
                                className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 border cursor-pointer ${ingestionMode === 'OFFLINE_DUMP'
                                        ? 'bg-blue-500/15 dark:bg-sky-500/20 border-blue-500 dark:border-sky-400 text-blue-700 dark:text-sky-300'
                                        : 'bg-white dark:bg-[#0b1533] border-slate-300 dark:border-[#243d78] text-slate-600 dark:text-blue-200/70'
                                    }`}
                            >
                                <FileCode2 className="w-3.5 h-3.5" /> Offline Dump Path
                            </button>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                            <label
                                htmlFor="source-endpoint"
                                className="block text-xs text-slate-600 dark:text-blue-200/70 mb-1"
                            >
                                Source ({sourceDb}) {ingestionMode === 'LIVE_URI' ? 'URI' : 'Dump File Path'}
                            </label>
                            <input
                                id="source-endpoint"
                                type="text"
                                value={sourceEndpoint}
                                onChange={(e) => setSourceEndpoint(e.target.value)}
                                placeholder={
                                    ingestionMode === 'LIVE_URI'
                                        ? 'e.g. mssql+pyodbc://sa:Pass@100.89.18.35:1433/db'
                                        : 'e.g. /data/dumps/schema.sql or upload below'
                                }
                                className="w-full bg-white dark:bg-[#0b1533] border border-slate-300 dark:border-[#243d78] rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-sky-400"
                            />

                            {ingestionMode === 'OFFLINE_DUMP' && (
                                <div className="mt-2.5">
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept=".sql,.json,.csv,.cql,.cypher,.dump,.txt,.bson,.rdb"
                                        className="hidden"
                                        onChange={(e) => {
                                            void handleDumpFileUpload(e.target.files?.[0]);
                                            e.target.value = '';
                                        }}
                                    />
                                    <div
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => fileInputRef.current?.click()}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                fileInputRef.current?.click();
                                            }
                                        }}
                                        onDragOver={(e) => {
                                            e.preventDefault();
                                            setIsDragging(true);
                                        }}
                                        onDragLeave={() => setIsDragging(false)}
                                        onDrop={(e) => {
                                            e.preventDefault();
                                            setIsDragging(false);
                                            void handleDumpFileUpload(e.dataTransfer.files?.[0]);
                                        }}
                                        className={`rounded-lg border border-dashed px-3 py-2.5 text-xs transition cursor-pointer flex items-center justify-between gap-2 ${
                                            isDragging
                                                ? 'border-blue-500 bg-blue-500/10 dark:border-sky-400 dark:bg-sky-500/15'
                                                : 'border-slate-300 dark:border-[#2b4686] bg-white/70 dark:bg-[#0b1533]/70 hover:border-blue-400 dark:hover:border-sky-400'
                                        }`}
                                    >
                                        <div className="flex items-center gap-2 min-w-0">
                                            <Upload className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
                                            <span className="truncate text-slate-700 dark:text-blue-100/85">
                                                {uploadingDump
                                                    ? 'Uploading dump file...'
                                                    : 'Drop a dump file here or click to browse (.sql, .json, .csv, .cql, .cypher)'}
                                            </span>
                                        </div>
                                        <span className="shrink-0 rounded bg-blue-500/10 dark:bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:text-sky-300">
                                            Browse
                                        </span>
                                    </div>

                                    {uploadedFileMeta && (
                                        <div className="mt-1.5 flex items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                                            <span className="flex items-center gap-1.5 truncate">
                                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                                Uploaded {uploadedFileMeta.name} ({(uploadedFileMeta.sizeBytes / 1024).toFixed(1)} KB)
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setUploadedFileMeta(null);
                                                    setSourceEndpoint('');
                                                }}
                                                className="text-emerald-600 hover:text-emerald-900 dark:text-emerald-300 dark:hover:text-white cursor-pointer"
                                                aria-label="Clear uploaded file"
                                            >
                                                <X className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    )}

                                    {uploadError && (
                                        <p className="mt-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                                            {uploadError}
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>

                        <div>
                            <label
                                htmlFor="target-endpoint"
                                className="block text-xs text-slate-600 dark:text-blue-200/70 mb-1"
                            >
                                Target ({targetDb}) {ingestionMode === 'LIVE_URI' ? 'URI' : 'Output Path'}
                            </label>
                            <input
                                id="target-endpoint"
                                type="text"
                                value={targetEndpoint}
                                onChange={(e) => setTargetEndpoint(e.target.value)}
                                placeholder={
                                    ingestionMode === 'LIVE_URI'
                                        ? 'e.g. mongodb://100.89.18.35:27017/target_db'
                                        : 'e.g. /data/output/migrated.json'
                                }
                                className="w-full bg-white dark:bg-[#0b1533] border border-slate-300 dark:border-[#243d78] rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-sky-400"
                            />
                        </div>
                    </div>
                </div>

                {/* Control Plane Privacy Mode */}
                <div className="bg-slate-50 dark:bg-[#07102a] p-4 rounded-xl border border-slate-200 dark:border-[#1b2f5c] flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <div className="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-2">
                            <Lock className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                            Control Plane LLM Mode (PDPA / GDPR)
                        </div>
                        <p className="text-xs text-slate-600 dark:text-blue-200/70 mt-0.5">
                            Local Ollama keeps all schema metadata inside your VM; Cloud mode sends only synthetic samples.
                        </p>
                    </div>
                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={() => setPrivacyMode('LOCAL_OLLAMA')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${privacyMode === 'LOCAL_OLLAMA'
                                    ? 'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-white dark:bg-[#0b1533] border-slate-300 dark:border-[#243d78] text-slate-600 dark:text-blue-200/70'
                                }`}
                        >
                            Local Ollama (PDPA Safe)
                        </button>
                        <button
                            type="button"
                            onClick={() => setPrivacyMode('CLOUD_SYNTHETIC')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${privacyMode === 'CLOUD_SYNTHETIC'
                                    ? 'bg-sky-500/15 dark:bg-sky-500/20 border-sky-500 dark:border-sky-400 text-sky-700 dark:text-sky-300'
                                    : 'bg-white dark:bg-[#0b1533] border-slate-300 dark:border-[#243d78] text-slate-600 dark:text-blue-200/70'
                                }`}
                        >
                            Cloud LLM (Synthetic)
                        </button>
                    </div>
                </div>

                <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => void startRealMigration()}
                    className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 dark:bg-sky-400 dark:hover:bg-sky-300 disabled:opacity-50 text-white dark:text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
                >
                    <Play className="w-4 h-4 fill-current" />
                    {isRunning
                        ? 'Pipeline Executing...'
                        : `Start Migration (${sourceDb} → ${targetDb})`}
                </button>
            </div>

            {/* Active Route Overview Card */}
            <div className="bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl p-6 space-y-4 shadow-sm dark:shadow-none">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <Layers className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                    Execution Contract Summary
                </h3>
                <div className="space-y-3 text-xs">
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#07102a] border border-slate-200 dark:border-[#1b2f5c]">
                        <span className="text-slate-600 dark:text-blue-200/70">Source Engine:</span>
                        <div className="text-sm font-semibold text-blue-600 dark:text-sky-400 mt-0.5">{sourceDb}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#07102a] border border-slate-200 dark:border-[#1b2f5c]">
                        <span className="text-slate-600 dark:text-blue-200/70">Target Engine:</span>
                        <div className="text-sm font-semibold text-indigo-600 dark:text-indigo-300 mt-0.5">{targetDb}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#07102a] border border-slate-200 dark:border-[#1b2f5c]">
                        <span className="text-slate-600 dark:text-blue-200/70">Active Synthesis Engine:</span>
                        <div className="text-sm font-medium text-slate-800 dark:text-blue-50 mt-0.5">
                            {direction === 'SQL_TO_NOSQL'
                                ? 'Component 3 (Query-Aware NoSQL Model)'
                                : 'Component 4 (QTRR 3NF Reconstruction)'}
                        </div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#07102a] border border-slate-200 dark:border-[#1b2f5c]">
                        <span className="text-slate-600 dark:text-blue-200/70">System Metadata &amp; Quarantine Store:</span>
                        <div className="text-sm font-medium text-slate-800 dark:text-blue-50 mt-0.5">
                            PostgreSQL (nexus_metadata)
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
