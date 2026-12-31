/**
 * Seamless Full-Screen Glassmorphism NEXUS Schema Overview:
 * - Single unbroken `fixed inset-0` Glassmorphism canvas spanning behind the header & content (no top break line).
 * - Crisp 3D floating database objects (`FloatingDatabaseLogos`) drifting smoothly across the glass.
 * - Genuine continuous vertical site scrolling (`pahalata`), with zero scrollbars and zero stuck blur.
 * - Each section occupies its own full-viewport frame so neighboring parts stay separated while
 *   cards and text pop cleanly into view as you scroll down.
 * - Synchronized with the right-side machined half-gearwheel (`MechanicalDialNav`).
 */

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
    ArrowDown,
    ArrowRight,
    ArrowRightLeft,
    CheckCircle2,
    Cpu,
    Database,
    FileCode2,
    GitBranch,
    Layers,
    Lock,
    Network,
    Play,
    RefreshCw,
    Server,
    ShieldCheck,
    Sparkles,
} from 'lucide-react';
import { useNexusStore } from '../../store/useNexusStore';
import {
    FlowPopupModal,
    ScrollFlowText,
    ScrollRevealCard,
    SpotlightCard,
} from '../ui/MotionPrimitives';
import { DatabaseFlowBar, FloatingDatabaseLogos } from './DatabaseFlowBar';
import { MechanicalDialNav } from './MechanicalDialNav';

const SECTIONS = [
    { id: 'overview-purpose', label: 'Purpose' },
    { id: 'overview-flow', label: 'Flow Blueprint' },
    { id: 'overview-services', label: 'Core Services' },
    { id: 'overview-features', label: 'Features' },
    { id: 'overview-policies', label: 'Policies' },
] as const;

interface FlowModalData {
    badge: string;
    title: string;
    subtitle: string;
    flowSteps: { label: string; detail: string }[];
    highlights: string[];
    ctaLabel: string;
    ctaTab: 'setup' | 'pipeline' | 'ir_graph' | 'c2_guardrails' | 'audit';
}

const FLOW_STAGES: {
    id: string;
    step: string;
    tag: string;
    title: string;
    shortDesc: string;
    accent: string;
    modal: FlowModalData;
}[] = [
    {
        id: 'c1',
        step: '01',
        tag: 'Component 1',
        title: 'Canonical Unified IR & Implicit FK Mining',
        shortDesc:
            'Introspects SQL/NoSQL schemas, infers missing logical foreign keys using Agentic AI, and flags mixed-type conflicts and PII fields.',
        accent: 'from-teal-400 to-cyan-400',
        modal: {
            badge: 'Stage 01 · Component 1',
            title: 'Canonical Unified IR & Implicit FK Mining',
            subtitle: 'Normalizes heterogeneous database schemas into a semantic intermediate graph.',
            flowSteps: [
                { label: 'Schema & Sample Ingest', detail: 'Reads Live DB URI or Offline SQL/JSON Dumps' },
                { label: 'Agentic FK & Type Miner', detail: 'Infers logical foreign keys & mixed-type conflicts' },
                { label: 'Unified IR Graph', detail: 'Emits entities, cardinalities & inline PII tags' },
            ],
            highlights: [
                'Detects mixed-type column conflicts before migration executes.',
                'Automatically tags PII fields for downstream NIST SP 800-38G FF1 masking.',
                'Visualized interactively in Tab 3 (C1 Unified IR Graph).',
            ],
            ctaLabel: 'Open C1 Unified IR Graph',
            ctaTab: 'ir_graph',
        },
    },
    {
        id: 'c3c4',
        step: '02',
        tag: 'Component 3 / 4',
        title: 'Bidirectional Schema Synthesis (C3 / C4)',
        shortDesc:
            'Component 3 synthesizes query-aware NoSQL models (MongoDB, Redis, Neo4j, Cassandra); Component 4 reconstructs normalized 3NF SQL DDL.',
        accent: 'from-sky-400 to-purple-400',
        modal: {
            badge: 'Stage 02 · Component 3 & 4',
            title: 'Query-Aware NoSQL Synthesis & QTRR 3NF Reconstruction',
            subtitle: 'Selects the directional synthesis pipeline based on your configured migration route.',
            flowSteps: [
                { label: 'Unified IR Input', detail: 'Consumes validated entities & relationships from C1' },
                { label: 'C3 (Forward) / C4 (Reverse)', detail: 'Synthesizes target NoSQL or 3NF SQL DDL model' },
                { label: 'Safety Validators', detail: 'Applies denormalization & QTRR role checks' },
            ],
            highlights: [
                'Forward (C3): Generates query-aware MongoDB, Redis, Neo4j, and Apache Cassandra models.',
                'Reverse (C4): Classifies QTRR semantic roles to reconstruct 3NF DDL for PostgreSQL, MySQL, and MS SQL Server.',
                'Configurable in Tab 1 (Migration Setup).',
            ],
            ctaLabel: 'Configure in Migration Setup',
            ctaTab: 'setup',
        },
    },
    {
        id: 'c2',
        step: '03',
        tag: 'Component 2',
        title: 'Guardrails, HITL Quarantine & Semantic Audit',
        shortDesc:
            'Enforces engine-aware type consensus, NIST FF1 PII masking, Cassandra UNSET omission, PostgreSQL HITL quarantine, and round-trip verification.',
        accent: 'from-purple-400 to-emerald-400',
        modal: {
            badge: 'Stage 03 · Component 2',
            title: 'Engine-Aware Guardrails, Quarantine & Semantic Verification',
            subtitle: 'Enforces lossless precision, privacy compliance, and mathematical verification.',
            flowSteps: [
                { label: 'Type & PII Guardrails', detail: 'Precision consensus, UNSET omission & NIST FF1' },
                { label: 'Reflexion & HITL Queue', detail: 'Self-correction retries & nexus_metadata quarantine' },
                { label: 'Semantic Audit', detail: 'Round-Trip Equivalence, IPR & PII Leakage Rate' },
            ],
            highlights: [
                'Cassandra UNSET column omission prevents cell tombstones.',
                'Low-confidence records persist to PostgreSQL (nexus_metadata.quarantine_records) for HITL review.',
                'Verifies migration fidelity in Tab 4 & Tab 5.',
            ],
            ctaLabel: 'Open C2 Guardrails & Quarantine',
            ctaTab: 'c2_guardrails',
        },
    },
];

const CORE_SERVICES: {
    title: string;
    detail: string;
    engines: string[];
    icon: typeof GitBranch;
    modal: FlowModalData;
}[] = [
    {
        title: 'Forward Migration (SQL → NoSQL)',
        detail:
            'Component 3 synthesizes query-aware MongoDB, Redis, Neo4j, and Apache Cassandra models using workload patterns and denormalization safety validators.',
        engines: ['MongoDB', 'Redis', 'Neo4j', 'Cassandra'],
        icon: GitBranch,
        modal: {
            badge: 'Core Service · Forward Flow',
            title: 'Forward Migration (SQL → NoSQL)',
            subtitle: 'Pipeline: C1 (IR) → C3 (NoSQL Synthesis) → C2 (Execute & Verify)',
            flowSteps: [
                { label: 'Relational Source', detail: 'PostgreSQL, MySQL, or MS SQL Server' },
                { label: 'C3 Synthesis', detail: 'Query-aware NoSQL modeling & safety validators' },
                { label: 'Target NoSQL Store', detail: 'MongoDB, Redis, Neo4j, or Apache Cassandra' },
            ],
            highlights: [
                'Preserves numeric precision/scale and temporal timezones across stores.',
                'Uses Cassandra UNSET column omission to prevent cell tombstones.',
                'Streams live LangGraph execution telemetry via WebSocket.',
            ],
            ctaLabel: 'Configure SQL → NoSQL',
            ctaTab: 'setup',
        },
    },
    {
        title: 'Reverse Reconstruction (NoSQL → SQL)',
        detail:
            'Component 4 classifies QTRR semantic roles from semi-structured or graph stores and reconstructs normalized 3NF DDL for PostgreSQL, MySQL, and MS SQL Server.',
        engines: ['PostgreSQL', 'MySQL', 'MS SQL Server'],
        icon: Cpu,
        modal: {
            badge: 'Core Service · Reverse Flow',
            title: 'Reverse Reconstruction (NoSQL → SQL)',
            subtitle: 'Pipeline: C1 (IR) → C4 (QTRR 3NF Plan) → C2 (Execute & Verify)',
            flowSteps: [
                { label: 'NoSQL / Graph Source', detail: 'MongoDB, Redis, Neo4j, or Apache Cassandra' },
                { label: 'C4 QTRR Classifier', detail: 'Classifies semantic roles into 3NF structures' },
                { label: 'Normalized 3NF DDL', detail: 'PostgreSQL, MySQL, or MS SQL Server' },
            ],
            highlights: [
                'Reconstructs normalized 3NF relational tables and foreign keys.',
                'Flags mixed-type conflicts and routes ambiguous records to HITL quarantine.',
                'Audits fidelity with Round-Trip Equivalence and IPR.',
            ],
            ctaLabel: 'Configure NoSQL → SQL',
            ctaTab: 'setup',
        },
    },
    {
        title: 'Live URI & Offline Dump Ingestion',
        detail:
            'Connect directly to live database endpoints or ingest offline schema/data dumps without modifying production workloads.',
        engines: ['Live DB URI', 'Offline Dump Path'],
        icon: Server,
        modal: {
            badge: 'Ingestion Mode · Zero Disruption',
            title: 'Live URI & Offline Dump Ingestion',
            subtitle: 'Supports direct endpoint URIs and offline schema/data dump paths.',
            flowSteps: [
                { label: 'Source Input', detail: 'Live DB URI or Offline Dump File Path' },
                { label: 'Control Plane Mode', detail: 'Local Ollama (PDPA Safe) or Cloud LLM (Synthetic)' },
                { label: 'Metadata Persistence', detail: 'Persisted in PostgreSQL (nexus_metadata)' },
            ],
            highlights: [
                'Connects directly to live source/target endpoints or local dump files.',
                'Local Ollama mode keeps 100% of schema metadata inside your VM.',
                'Full job and quarantine traceability in PostgreSQL (nexus_metadata).',
            ],
            ctaLabel: 'Configure Ingestion Mode',
            ctaTab: 'setup',
        },
    },
];

const ADVANCED_FEATURES = [
    {
        tag: 'Component 1',
        title: 'Canonical Unified IR & Implicit FK Mining',
        detail:
            'Builds a unified Intermediate Representation across paradigms, infers missing logical foreign keys using Agentic AI, and flags mixed-type column conflicts.',
        icon: Network,
        ctaTab: 'ir_graph' as const,
    },
    {
        tag: 'Component 2',
        title: 'Engine-Aware Type Consensus & Guardrails',
        detail:
            'Enforces lossless numeric precision/scale, temporal timezone preservation, and Cassandra UNSET column omission to prevent cell tombstones.',
        icon: ShieldCheck,
        ctaTab: 'c2_guardrails' as const,
    },
    {
        tag: 'LangGraph',
        title: 'Reflexion Self-Correction Loop',
        detail:
            'Automatically detects constraint or schema synthesis failures during execution and triggers bounded self-correction retries.',
        icon: RefreshCw,
        ctaTab: 'pipeline' as const,
    },
    {
        tag: 'HITL Store',
        title: 'Explainable Quarantine Queue',
        detail:
            'Isolates low-confidence or anomalous records in PostgreSQL (nexus_metadata.quarantine_records) with AI reasoning for human approval or rejection.',
        icon: Database,
        ctaTab: 'c2_guardrails' as const,
    },
    {
        tag: 'Verification',
        title: 'Round-Trip Semantic Audit',
        detail:
            'Quantifies migration fidelity using Round-Trip Equivalence, Information Preservation Rate (IPR), and PII Leakage Rate.',
        icon: CheckCircle2,
        ctaTab: 'audit' as const,
    },
    {
        tag: 'Telemetry',
        title: 'Real-Time WebSocket Observability',
        detail:
            'Streams live node-level execution and guardrail events directly from the FastAPI LangGraph runtime to the frontend console.',
        icon: FileCode2,
        ctaTab: 'pipeline' as const,
    },
];

const GOVERNANCE_POLICIES = [
    {
        title: 'PDPA / GDPR Control Plane Policy',
        badge: 'Privacy-First',
        detail:
            'Local Ollama mode keeps 100% of schema metadata inside your VM. Cloud LLM mode transmits only synthetic, non-sensitive structural samples.',
    },
    {
        title: 'NIST SP 800-38G FF1 & PII Masking Policy',
        badge: 'Cryptographic',
        detail:
            'Automatically tags PII fields in C1 and enforces NIST_FF1 format-preserving encryption, HMAC_TOKENIZATION, PARTIAL_MASK, or SKIP_ALREADY_HASHED.',
    },
    {
        title: 'Auditability & Persistence Policy',
        badge: 'Traceable',
        detail:
            'Every migration job, guardrail rule, and HITL quarantine decision is persisted in PostgreSQL (nexus_metadata) for full traceability.',
    },
];

/**
 * Full-viewport section frame that keeps neighboring sections separated while smoothly
 * notifying the active-section gearwheel as the user scrolls vertically down the page.
 */
function FullViewportSection({
    id,
    onVisible,
    children,
}: {
    id: string;
    onVisible: (id: string) => void;
    children: ReactNode;
}) {
    const ref = useRef<HTMLElement | null>(null);

    useEffect(() => {
        const el = ref.current;
        if (!el) return;

        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) {
                    onVisible(id);
                }
            },
            { threshold: 0.45 }
        );

        observer.observe(el);
        return () => observer.disconnect();
    }, [id, onVisible]);

    return (
        <section
            id={id}
            ref={ref}
            className="min-h-screen flex flex-col justify-center py-16 scroll-mt-12"
        >
            {children}
        </section>
    );
}

/** Renders the continuous full-screen Glassmorphism Overview with native vertical scroll and 3D icons. */
export function NexusOverview() {
    const [activeSection, setActiveSection] = useState<string>(SECTIONS[0].id);
    const [modalData, setModalData] = useState<FlowModalData | null>(null);

    const backendOnline = useNexusStore((s) => s.backendOnline);
    const apiServerRunning = useNexusStore((s) => s.apiServerRunning);
    const vmPowerState = useNexusStore((s) => s.vmPowerState);
    const direction = useNexusStore((s) => s.direction);
    const setDirection = useNexusStore((s) => s.setDirection);
    const setActiveTab = useNexusStore((s) => s.setActiveTab);

    const scrollToSection = (id: string) => {
        setActiveSection(id);
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const openFeatureModal = (feat: (typeof ADVANCED_FEATURES)[number]) => {
        setModalData({
            badge: `Feature · ${feat.tag}`,
            title: feat.title,
            subtitle: feat.detail,
            flowSteps: [
                { label: 'Trigger', detail: 'Executed during the LangGraph migration pipeline' },
                { label: feat.tag, detail: feat.title },
                { label: 'Workspace View', detail: 'Results surfaced in the corresponding NEXUS tab' },
            ],
            highlights: [feat.detail],
            ctaLabel: 'Open Related Workspace Tab',
            ctaTab: feat.ctaTab,
        });
    };

    return (
        <div className="relative w-full">
            {/* Seamless Full-Page Glassmorphism Canvas (Spans Behind Header & Entire Scrollable Page) */}
            <div
                aria-hidden="true"
                className="pointer-events-none fixed inset-0 z-0 nexus-fullscreen-glass nexus-grid-bg"
            />

            {/* 3D Floating Database Objects (Unclipped Full-Page Layer Above Glass, Below Foreground Content) */}
            <FloatingDatabaseLogos />

            {/* Machined Half-Gearwheel Navigator Driven Continuously by Page Scroll */}
            <MechanicalDialNav
                sections={SECTIONS}
                activeSection={activeSection}
                onSelectSection={scrollToSection}
            />

            {/* Main Vertical Scroll Flow */}
            <div className="relative z-10 w-full max-w-7xl mx-auto px-6 sm:px-10 xl:pr-56">
                {/* Page 1: Startup Formula Bar + Flowing 7-Database Bar + Purpose & Vision Hero */}
                <FullViewportSection id="overview-purpose" onVisible={setActiveSection}>
                    <div className="space-y-6 -mt-10">
                        {(() => {
                            const vmIsOn =
                                vmPowerState === 'running' ||
                                (vmPowerState === 'unknown' && backendOnline);
                            const vmTransitioning =
                                vmPowerState === 'starting' || vmPowerState === 'deallocating';
                            const pgIsOn = backendOnline && vmIsOn;
                            const pgStarting =
                                apiServerRunning &&
                                !pgIsOn &&
                                (vmPowerState === 'starting' || vmPowerState === 'running');
                            const systemReady = apiServerRunning && pgIsOn && vmIsOn;

                            return (
                                <div className="animate-flow-pop nexus-glass rounded-2xl border border-slate-200/80 dark:border-blue-400/20 px-4 py-3 flex flex-wrap items-center justify-center sm:justify-between gap-3 text-xs">
                                    <span className="font-semibold uppercase tracking-wider text-blue-600 dark:text-sky-400">
                                        Startup Formula
                                    </span>
                                    <div className="flex flex-wrap items-center justify-center gap-2 font-medium">
                                        <span
                                            className={`px-3 py-1.5 rounded-lg border ${
                                                apiServerRunning
                                                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                                                    : 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-200'
                                            }`}
                                        >
                                            1. Start Backend{' '}
                                            <span
                                                className={
                                                    apiServerRunning
                                                        ? 'text-emerald-600 dark:text-emerald-300'
                                                        : 'text-rose-600 dark:text-rose-300'
                                                }
                                            >
                                                ({apiServerRunning ? 'ON' : 'OFF'})
                                            </span>
                                        </span>
                                        <span className="text-slate-400 dark:text-slate-500 font-bold">+</span>
                                        <span
                                            className={`px-3 py-1.5 rounded-lg border ${
                                                vmIsOn
                                                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                                                    : vmTransitioning
                                                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-200'
                                                        : 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-200'
                                            }`}
                                        >
                                            2. Azure VM{' '}
                                            <span
                                                className={
                                                    vmIsOn
                                                        ? 'text-emerald-600 dark:text-emerald-300'
                                                        : vmTransitioning
                                                            ? 'text-amber-600 dark:text-amber-300'
                                                            : 'text-rose-600 dark:text-rose-300'
                                                }
                                            >
                                                ({vmIsOn ? 'ON' : vmTransitioning ? vmPowerState : 'OFF'})
                                            </span>
                                        </span>
                                        <span className="text-slate-400 dark:text-slate-500 font-bold">+</span>
                                        <span
                                            className={`px-3 py-1.5 rounded-lg border ${
                                                pgIsOn
                                                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                                                    : pgStarting
                                                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-200'
                                                        : 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-200'
                                            }`}
                                        >
                                            3. PostgreSQL 16{' '}
                                            <span
                                                className={
                                                    pgIsOn
                                                        ? 'text-emerald-600 dark:text-emerald-300'
                                                        : pgStarting
                                                            ? 'text-amber-600 dark:text-amber-300'
                                                            : 'text-rose-600 dark:text-rose-300'
                                                }
                                            >
                                                ({pgIsOn ? 'ON' : pgStarting ? 'starting' : 'OFF'})
                                            </span>
                                        </span>
                                        <span className="text-slate-400 dark:text-slate-500 font-bold">=</span>
                                        <span
                                            className={`px-3.5 py-1.5 rounded-lg border font-semibold ${
                                                systemReady
                                                    ? 'border-emerald-500/50 dark:border-emerald-400/50 bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 shadow-[0_0_16px_rgba(16,185,129,0.2)]'
                                                    : 'border-rose-500/50 bg-rose-500/20 text-rose-800 dark:text-rose-200'
                                            }`}
                                        >
                                            {systemReady ? 'Application Ready' : 'System Not Ready'}
                                        </span>
                                    </div>
                                </div>
                            );
                        })()}

                        <div className="animate-flow-pop">
                            <DatabaseFlowBar />
                        </div>

                        <div className="space-y-6">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <span
                                    style={{ animationDelay: '100ms' }}
                                    className="animate-text-flow inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-300/90"
                                >
                                    <Sparkles className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                                    01 · Project Purpose &amp; Vision
                                </span>
                                <span
                                    style={{ animationDelay: '140ms' }}
                                    className={`animate-text-flow inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-sm border backdrop-blur-md ${
                                        backendOnline
                                            ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                                            : 'bg-rose-500/10 border-rose-500/35 text-rose-700 dark:text-rose-300'
                                    }`}
                                >
                                    <span
                                        className={`w-2 h-2 rounded-full ${
                                            backendOnline ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-rose-500 dark:bg-rose-400'
                                        }`}
                                    />
                                    {backendOnline ? 'FastAPI Backend Online' : 'Backend Offline'}
                                </span>
                            </div>

                            <div className="space-y-5 max-w-5xl">
                                <div
                                    style={{ animationDelay: '180ms' }}
                                    className="animate-text-flow"
                                >
                                    <h2 className="animate-gradient-text text-3xl sm:text-5xl lg:text-[3.35rem] font-extrabold tracking-tight leading-[1.13] dark:drop-shadow-[0_0_24px_rgba(56,189,248,0.22)]">
                                        NEXUS Schema: Agentic Bi-Directional SQL ↔ NoSQL Migration &amp; Semantic Preservation Engine
                                    </h2>
                                </div>
                                <p
                                    style={{ animationDelay: '260ms' }}
                                    className="animate-text-flow text-base sm:text-lg text-slate-700 dark:text-blue-100/85 leading-relaxed max-w-4xl"
                                >
                                    Traditional database migrations rely on brittle, one-off ETL scripts that silently drop
                                    precision, break implicit relationships, or expose sensitive PII. NEXUS Schema solves this with
                                    a four-component LangGraph agentic architecture that preserves semantic equivalence,
                                    enforces engine-specific guardrails, and verifies every migration mathematically.
                                </p>
                            </div>

                            <div
                                style={{ animationDelay: '340ms' }}
                                className="animate-text-flow flex flex-wrap items-center gap-3.5 pt-2"
                            >
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('setup')}
                                    className="px-6 py-3 rounded-xl bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-500 dark:from-sky-400 dark:via-cyan-400 dark:to-blue-400 hover:brightness-110 text-white dark:text-slate-950 font-bold text-sm inline-flex items-center gap-2 shadow-[0_12px_30px_-8px_rgba(37,99,235,0.45)] dark:shadow-[0_12px_30px_-8px_rgba(56,189,248,0.55)] transition cursor-pointer"
                                >
                                    <Play className="w-4 h-4 fill-current" />
                                    Configure &amp; Start Migration
                                    <ArrowRight className="w-4 h-4" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => scrollToSection('overview-flow')}
                                    className="px-6 py-3 rounded-xl bg-white/80 hover:bg-white dark:bg-[#091433]/80 dark:hover:bg-[#11224d] border border-slate-300 dark:border-blue-400/25 text-slate-800 dark:text-blue-100 font-semibold text-sm inline-flex items-center gap-2 shadow-sm backdrop-blur-md transition cursor-pointer"
                                >
                                    Explore Flow Blueprint
                                    <ArrowDown className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                                </button>
                            </div>
                        </div>
                    </div>
                </FullViewportSection>

                {/* Page 2: Architecture Flow Blueprint */}
                <FullViewportSection id="overview-flow" onVisible={setActiveSection}>
                    <div className="space-y-6">
                        <div className="flex flex-wrap items-start justify-between gap-4">
                            <div className="space-y-1.5">
                                <ScrollFlowText delay={0}>
                                    <span className="text-sm font-semibold uppercase tracking-wider text-blue-600 dark:text-sky-400 inline-flex items-center gap-2">
                                        <Layers className="w-4 h-4" />
                                        02 · Architecture Flow Blueprint
                                    </span>
                                </ScrollFlowText>
                                <ScrollFlowText delay={70}>
                                    <h3 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                                        End-to-End Agentic Pipeline Flow
                                    </h3>
                                </ScrollFlowText>
                                <ScrollFlowText delay={130}>
                                    <p className="text-sm sm:text-base text-slate-600 dark:text-blue-100/80 max-w-3xl">
                                        Follow how schemas flow from Canonical IR extraction through directional
                                        synthesis into guardrailed execution. Click any stage card to inspect its flow pop-up.
                                    </p>
                                </ScrollFlowText>
                            </div>

                            <ScrollFlowText delay={100}>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setDirection(
                                            direction === 'SQL_TO_NOSQL' ? 'NOSQL_TO_SQL' : 'SQL_TO_NOSQL'
                                        )
                                    }
                                    className="px-4 py-2.5 rounded-xl bg-white/85 hover:bg-white dark:bg-[#081230]/85 dark:hover:bg-[#10204d] border border-slate-200 dark:border-blue-400/25 text-sm font-semibold text-blue-700 dark:text-sky-300 inline-flex items-center gap-2 shadow-sm backdrop-blur-md transition cursor-pointer"
                                    title="Toggle migration flow direction"
                                >
                                    <ArrowRightLeft className="w-4 h-4" />
                                    {direction === 'SQL_TO_NOSQL' ? 'Flow: C1 → C3 → C2' : 'Flow: C1 → C4 → C2'}
                                </button>
                            </ScrollFlowText>
                        </div>

                        <div className="space-y-3">
                            {FLOW_STAGES.map((stage, idx) => (
                                <div key={stage.id} className="space-y-3">
                                    <ScrollRevealCard variant="pop" delay={idx * 100}>
                                        <SpotlightCard
                                            onClick={() => setModalData(stage.modal)}
                                            className="p-5 sm:p-6 bg-white/75 dark:bg-[#081230]/70 group"
                                        >
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                                <div className="space-y-1">
                                                    <div className="flex items-center gap-3">
                                                        <span
                                                            className={`w-7 h-7 rounded-lg bg-gradient-to-br ${stage.accent} text-slate-950 font-extrabold text-xs flex items-center justify-center shadow-sm`}
                                                        >
                                                            {stage.step}
                                                        </span>
                                                        <span className="text-xs sm:text-sm font-mono font-semibold text-blue-700 dark:text-sky-300">
                                                            {stage.id === 'c3c4'
                                                                ? direction === 'SQL_TO_NOSQL'
                                                                    ? 'Component 3 · Forward Synthesis'
                                                                    : 'Component 4 · Reverse QTRR'
                                                                : stage.tag}
                                                        </span>
                                                    </div>

                                                    <h4 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white group-hover:text-blue-700 dark:group-hover:text-sky-200 transition-colors">
                                                        {stage.title}
                                                    </h4>

                                                    <p className="text-xs sm:text-sm text-slate-600 dark:text-blue-100/80 leading-relaxed">
                                                        {stage.shortDesc}
                                                    </p>
                                                </div>

                                                <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-blue-600 dark:text-sky-300/85 group-hover:text-blue-700 dark:group-hover:text-sky-300 shrink-0">
                                                    Inspect Pop-up
                                                    <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                                                </span>
                                            </div>
                                        </SpotlightCard>
                                    </ScrollRevealCard>

                                    {idx < FLOW_STAGES.length - 1 && (
                                        <div className="flex items-center justify-center">
                                            <div className="relative h-4 w-px bg-gradient-to-b from-blue-500/65 to-sky-400/65 dark:from-sky-400/75 dark:to-indigo-400/75">
                                                <span className="absolute -left-[2.5px] top-1 w-1.5 h-1.5 rounded-full bg-blue-500 dark:bg-sky-300 animate-ping" />
                                            </div>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                </FullViewportSection>

                {/* Page 3: Core Services */}
                <FullViewportSection id="overview-services" onVisible={setActiveSection}>
                    <div className="space-y-7">
                        <div className="space-y-2">
                            <ScrollFlowText delay={0}>
                                <span className="block text-sm font-semibold uppercase tracking-wider text-blue-600 dark:text-sky-400">
                                    03 · Core Services
                                </span>
                            </ScrollFlowText>
                            <ScrollFlowText delay={70}>
                                <h3 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                                    Bidirectional Multi-Paradigm Migration
                                </h3>
                            </ScrollFlowText>
                            <ScrollFlowText delay={130}>
                                <p className="text-base text-slate-600 dark:text-blue-100/80 max-w-3xl">
                                    End-to-end migration across 3 SQL engines (PostgreSQL, MySQL, MS SQL Server)
                                    and 4 NoSQL paradigms (MongoDB, Redis, Neo4j, Apache Cassandra).
                                </p>
                            </ScrollFlowText>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                            {CORE_SERVICES.map((service, index) => {
                                const Icon = service.icon;
                                return (
                                    <ScrollRevealCard
                                        key={service.title}
                                        variant="pop"
                                        delay={index * 100}
                                    >
                                        <SpotlightCard
                                            onClick={() => setModalData(service.modal)}
                                            className="h-full p-7 flex flex-col justify-between gap-5 group"
                                        >
                                            <div className="space-y-4">
                                                <div className="flex items-center justify-between">
                                                    <div className="p-3 rounded-xl bg-blue-500/10 dark:bg-sky-500/15 border border-blue-500/25 dark:border-sky-400/30 text-blue-600 dark:text-sky-300 group-hover:scale-110 transition-transform duration-300">
                                                        <Icon className="w-6 h-6" />
                                                    </div>
                                                    <ArrowRight className="w-4 h-4 text-slate-400 dark:text-blue-300/40 group-hover:text-blue-600 dark:group-hover:text-sky-300 group-hover:translate-x-1 transition-all" />
                                                </div>

                                                <h4 className="text-lg font-bold text-slate-900 dark:text-white group-hover:text-blue-700 dark:group-hover:text-sky-200 transition-colors">
                                                    {service.title}
                                                </h4>

                                                <p className="text-sm text-slate-600 dark:text-blue-100/80 leading-relaxed">
                                                    {service.detail}
                                                </p>
                                            </div>

                                            <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-200 dark:border-blue-400/15">
                                                {service.engines.map((eng) => (
                                                    <span
                                                        key={eng}
                                                        className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#07102a]/85 border border-slate-200 dark:border-blue-400/20 text-xs font-mono text-slate-700 dark:text-blue-100"
                                                    >
                                                        {eng}
                                                    </span>
                                                ))}
                                            </div>
                                        </SpotlightCard>
                                    </ScrollRevealCard>
                                );
                            })}
                        </div>
                    </div>
                </FullViewportSection>

                {/* Page 4: Advanced System Features */}
                <FullViewportSection id="overview-features" onVisible={setActiveSection}>
                    <div className="space-y-6">
                        <div className="space-y-1.5">
                            <ScrollFlowText delay={0}>
                                <span className="block text-sm font-semibold uppercase tracking-wider text-blue-600 dark:text-sky-400">
                                    04 · Advanced System Features
                                </span>
                            </ScrollFlowText>
                            <ScrollFlowText delay={70}>
                                <h3 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                                    Agentic Intelligence &amp; Verification
                                </h3>
                            </ScrollFlowText>
                            <ScrollFlowText delay={130}>
                                <p className="text-base text-slate-600 dark:text-blue-100/80 max-w-3xl">
                                    Built-in semantic profiling, self-correction, and human-in-the-loop safety mechanisms.
                                </p>
                            </ScrollFlowText>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {ADVANCED_FEATURES.map((feat, index) => {
                                const Icon = feat.icon;
                                return (
                                    <ScrollRevealCard
                                        key={feat.title}
                                        variant={index % 2 === 0 ? 'pop' : 'zoom'}
                                        delay={(index % 3) * 85}
                                    >
                                        <SpotlightCard
                                            onClick={() => openFeatureModal(feat)}
                                            className="h-full p-5 flex flex-col justify-between gap-3 group"
                                        >
                                            <div className="space-y-2.5">
                                                <div className="flex items-center justify-between">
                                                    <span className="px-3 py-0.5 rounded-full bg-blue-50 dark:bg-[#07102a]/90 border border-blue-200 dark:border-sky-400/25 text-xs font-mono text-blue-700 dark:text-sky-300">
                                                        {feat.tag}
                                                    </span>
                                                    <Icon className="w-5 h-5 text-slate-400 dark:text-blue-200/60 group-hover:text-blue-600 dark:group-hover:text-sky-300 transition-colors" />
                                                </div>

                                                <h4 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white group-hover:text-blue-700 dark:group-hover:text-sky-200 transition-colors">
                                                    {feat.title}
                                                </h4>

                                                <p className="text-sm text-slate-600 dark:text-blue-100/80 leading-relaxed">
                                                    {feat.detail}
                                                </p>
                                            </div>

                                            <div className="text-xs font-semibold text-blue-600 dark:text-sky-400/90 group-hover:text-blue-700 dark:group-hover:text-sky-300 flex items-center gap-1.5 pt-1">
                                                Inspect flow <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                                            </div>
                                        </SpotlightCard>
                                    </ScrollRevealCard>
                                );
                            })}
                        </div>
                    </div>
                </FullViewportSection>

                {/* Page 5: Governance, Privacy & Security Policies */}
                <FullViewportSection id="overview-policies" onVisible={setActiveSection}>
                    <div className="space-y-7">
                        <div className="space-y-2">
                            <ScrollFlowText delay={0}>
                                <span className="block text-sm font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                                    05 · Governance &amp; Compliance
                                </span>
                            </ScrollFlowText>
                            <ScrollFlowText delay={70}>
                                <h3 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white flex items-center gap-3 tracking-tight">
                                    <Lock className="w-6 h-6 text-amber-500 dark:text-amber-300" />
                                    Privacy, Security &amp; Governance Policies
                                </h3>
                            </ScrollFlowText>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                            {GOVERNANCE_POLICIES.map((policy, index) => (
                                <ScrollRevealCard
                                    key={policy.title}
                                    variant="pop"
                                    delay={index * 100}
                                >
                                    <SpotlightCard className="h-full p-6 space-y-3 bg-white/80 dark:bg-[#081230]/75">
                                        <span className="inline-block px-2.5 py-1 rounded-md bg-amber-500/10 dark:bg-amber-500/15 border border-amber-500/30 text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                                            {policy.badge}
                                        </span>
                                        <h4 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                                            {policy.title}
                                        </h4>
                                        <p className="text-sm text-slate-600 dark:text-blue-100/80 leading-relaxed">
                                            {policy.detail}
                                        </p>
                                    </SpotlightCard>
                                </ScrollRevealCard>
                            ))}
                        </div>

                        <ScrollFlowText delay={160}>
                            <div className="pt-1">
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('setup')}
                                    className="px-6 py-3 rounded-xl bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-500 dark:from-sky-400 dark:via-cyan-400 dark:to-blue-400 hover:brightness-110 text-white dark:text-slate-950 font-bold text-sm inline-flex items-center gap-2 shadow-[0_12px_30px_-8px_rgba(37,99,235,0.45)] dark:shadow-[0_12px_30px_-8px_rgba(56,189,248,0.5)] transition cursor-pointer"
                                >
                                    Proceed to Migration Setup
                                    <ArrowRight className="w-4 h-4" />
                                </button>
                            </div>
                        </ScrollFlowText>
                    </div>
                </FullViewportSection>
            </div>

            {/* Interactive Center Flow Detail Pop-Up Modal */}
            <FlowPopupModal
                open={Boolean(modalData)}
                onClose={() => setModalData(null)}
                badge={modalData?.badge}
                title={modalData?.title ?? ''}
                subtitle={modalData?.subtitle}
            >
                {modalData && (
                    <div className="space-y-6">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                            {modalData.flowSteps.map((step, idx) => (
                                <div
                                    key={step.label}
                                    className="relative rounded-xl bg-slate-50 dark:bg-[#07102a]/85 border border-slate-200 dark:border-blue-400/20 p-4 space-y-1.5"
                                >
                                    <div className="text-xs font-mono uppercase tracking-wider text-blue-600 dark:text-sky-400">
                                        Step 0{idx + 1}
                                    </div>
                                    <div className="text-sm font-bold text-slate-900 dark:text-white">{step.label}</div>
                                    <p className="text-xs text-slate-600 dark:text-blue-100/80 leading-relaxed">
                                        {step.detail}
                                    </p>
                                </div>
                            ))}
                        </div>

                        <div className="space-y-2.5">
                            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-blue-200/70">
                                Architecture Guarantees
                            </div>
                            <ul className="space-y-2">
                                {modalData.highlights.map((item) => (
                                    <li
                                        key={item}
                                        className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-blue-50"
                                    >
                                        <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0 mt-0.5" />
                                        <span>{item}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>

                        <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-blue-400/15">
                            <button
                                type="button"
                                onClick={() => setModalData(null)}
                                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#091433] dark:hover:bg-[#11224d] border border-slate-300 dark:border-blue-400/25 text-sm font-semibold text-slate-700 dark:text-blue-100 transition cursor-pointer"
                            >
                                Close
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    const targetTab = modalData.ctaTab;
                                    setModalData(null);
                                    setActiveTab(targetTab);
                                }}
                                className="px-5 py-2 rounded-xl bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-500 dark:from-sky-400 dark:via-cyan-400 dark:to-blue-400 hover:brightness-110 text-white dark:text-slate-950 text-sm font-bold inline-flex items-center gap-2 transition cursor-pointer"
                            >
                                {modalData.ctaLabel}
                                <ArrowRight className="w-4 h-4" />
                            </button>
                        </div>
                    </div>
                )}
            </FlowPopupModal>
        </div>
    );
}
