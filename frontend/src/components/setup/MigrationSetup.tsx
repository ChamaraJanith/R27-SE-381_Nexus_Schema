/**
 * Tab 1 — Migration Setup panel.
 * Configures migration direction, SQL/NoSQL engines, ingestion mode,
 * source/target connection strings, and PDPA/GDPR LLM privacy settings.
 */

import { Play, Lock, Layers, Server, FileCode2 } from 'lucide-react';
import { useNexusStore } from '../../store/useNexusStore';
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

    // Derive execution lock and effective source/target engine labels from current store state.
    const isRunning = jobStatus === 'RUNNING';
    const sourceDb = direction === 'SQL_TO_NOSQL' ? sqlEngine : noSqlEngine;
    const targetDb = direction === 'SQL_TO_NOSQL' ? noSqlEngine : sqlEngine;

    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-6">
                <div>
                    <h2 className="text-base font-semibold text-white">
                        Configure Bidirectional Migration Pipeline
                    </h2>
                    <p className="text-xs text-slate-400 mt-1">
                        Each run executes one explicit direction across 3 SQL and 4 NoSQL paradigms.
                    </p>
                </div>

                {/* Direction Selection */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                        type="button"
                        onClick={() => setDirection('SQL_TO_NOSQL')}
                        className={`p-4 rounded-xl border text-left transition cursor-pointer ${direction === 'SQL_TO_NOSQL'
                                ? 'bg-teal-500/10 border-teal-500 text-white'
                                : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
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
                                ? 'bg-purple-500/10 border-purple-500 text-white'
                                : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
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
                    <div className="bg-slate-950 p-4 rounded-xl border border-slate-800">
                        <label
                            htmlFor="sql-engine-select"
                            className="text-xs uppercase tracking-wider text-slate-400 font-semibold"
                        >
                            Relational Engine (SQL)
                        </label>
                        <select
                            id="sql-engine-select"
                            value={sqlEngine}
                            onChange={(e) => setSqlEngine(e.target.value as SqlEngine)}
                            className="mt-2 w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-teal-400"
                        >
                            {SQL_ENGINES.map((db) => (
                                <option key={db} value={db}>
                                    {db}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="bg-slate-950 p-4 rounded-xl border border-slate-800">
                        <label
                            htmlFor="nosql-engine-select"
                            className="text-xs uppercase tracking-wider text-slate-400 font-semibold"
                        >
                            NoSQL Paradigm Engine
                        </label>
                        <select
                            id="nosql-engine-select"
                            value={noSqlEngine}
                            onChange={(e) => setNoSqlEngine(e.target.value as NoSqlEngine)}
                            className="mt-2 w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-teal-400"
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
                <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs uppercase tracking-wider text-slate-400 font-semibold">
                            Ingestion Mode &amp; Connection Targets
                        </span>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => setIngestionMode('LIVE_URI')}
                                className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 border cursor-pointer ${ingestionMode === 'LIVE_URI'
                                        ? 'bg-teal-500/20 border-teal-500 text-teal-300'
                                        : 'bg-slate-900 border-slate-700 text-slate-400'
                                    }`}
                            >
                                <Server className="w-3.5 h-3.5" /> Live DB URI
                            </button>
                            <button
                                type="button"
                                onClick={() => setIngestionMode('OFFLINE_DUMP')}
                                className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 border cursor-pointer ${ingestionMode === 'OFFLINE_DUMP'
                                        ? 'bg-teal-500/20 border-teal-500 text-teal-300'
                                        : 'bg-slate-900 border-slate-700 text-slate-400'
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
                                className="block text-xs text-slate-400 mb-1"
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
                                        : 'e.g. /data/dumps/schema.sql'
                                }
                                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-teal-400"
                            />
                        </div>

                        <div>
                            <label
                                htmlFor="target-endpoint"
                                className="block text-xs text-slate-400 mb-1"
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
                                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-teal-400"
                            />
                        </div>
                    </div>
                </div>

                {/* Control Plane Privacy Mode */}
                <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <div className="text-sm font-medium text-white flex items-center gap-2">
                            <Lock className="w-4 h-4 text-amber-400" />
                            Control Plane LLM Mode (PDPA / GDPR)
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">
                            Local Ollama keeps all schema metadata inside your VM; Cloud mode sends only synthetic samples.
                        </p>
                    </div>
                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={() => setPrivacyMode('LOCAL_OLLAMA')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${privacyMode === 'LOCAL_OLLAMA'
                                    ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                                    : 'bg-slate-900 border-slate-700 text-slate-400'
                                }`}
                        >
                            Local Ollama (PDPA Safe)
                        </button>
                        <button
                            type="button"
                            onClick={() => setPrivacyMode('CLOUD_SYNTHETIC')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${privacyMode === 'CLOUD_SYNTHETIC'
                                    ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                                    : 'bg-slate-900 border-slate-700 text-slate-400'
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
                    className="w-full py-3 rounded-xl bg-teal-500 hover:bg-teal-400 disabled:opacity-50 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
                >
                    <Play className="w-4 h-4 fill-current" />
                    {isRunning
                        ? 'Pipeline Executing...'
                        : `Start Migration (${sourceDb} → ${targetDb})`}
                </button>
            </div>

            {/* Active Route Overview Card */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    <Layers className="w-4 h-4 text-teal-400" />
                    Execution Contract Summary
                </h3>
                <div className="space-y-3 text-xs">
                    <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <span className="text-slate-400">Source Engine:</span>
                        <div className="text-sm font-semibold text-teal-400 mt-0.5">{sourceDb}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <span className="text-slate-400">Target Engine:</span>
                        <div className="text-sm font-semibold text-purple-400 mt-0.5">{targetDb}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <span className="text-slate-400">Active Synthesis Engine:</span>
                        <div className="text-sm font-medium text-slate-200 mt-0.5">
                            {direction === 'SQL_TO_NOSQL'
                                ? 'Component 3 (Query-Aware NoSQL Model)'
                                : 'Component 4 (QTRR 3NF Reconstruction)'}
                        </div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <span className="text-slate-400">System Metadata &amp; Quarantine Store:</span>
                        <div className="text-sm font-medium text-slate-200 mt-0.5">
                            PostgreSQL (nexus_metadata)
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
