/**
 * Informative Project Overview with full-viewport sections and scroll-reveal animations.
 * Each major topic (Purpose, Core Services, Advanced Features, Governance Policies)
 * occupies its own dedicated viewport section with smooth IntersectionObserver transitions.
 */

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
    ArrowDown,
    ArrowRight,
    CheckCircle2,
    Cpu,
    Database,
    FileCode2,
    GitBranch,
    Lock,
    Network,
    Play,
    RefreshCw,
    Server,
    ShieldCheck,
} from 'lucide-react';
import { useNexusStore } from '../../store/useNexusStore';

const SECTIONS = [
    { id: 'overview-purpose', label: 'Purpose' },
    { id: 'overview-services', label: 'Core Services' },
    { id: 'overview-features', label: 'Advanced Features' },
    { id: 'overview-policies', label: 'Policies' },
] as const;

const CORE_SERVICES = [
    {
        title: 'Forward Migration (SQL → NoSQL)',
        detail:
            'Component 3 synthesizes query-aware MongoDB, Redis, Neo4j, and Apache Cassandra models using workload patterns and denormalization safety validators.',
        icon: GitBranch,
    },
    {
        title: 'Reverse Reconstruction (NoSQL → SQL)',
        detail:
            'Component 4 classifies QTRR semantic roles from semi-structured or graph stores and reconstructs normalized 3NF DDL for PostgreSQL, MySQL, and MS SQL Server.',
        icon: Cpu,
    },
    {
        title: 'Live URI & Offline Dump Ingestion',
        detail:
            'Connect directly to live database endpoints or ingest offline schema/data dumps without modifying production workloads.',
        icon: Server,
    },
];

const ADVANCED_FEATURES = [
    {
        tag: 'Component 1',
        title: 'Canonical Unified IR & Implicit FK Mining',
        detail:
            'Builds a unified Intermediate Representation across paradigms, infers missing logical foreign keys using Agentic AI, and flags mixed-type column conflicts.',
        icon: Network,
    },
    {
        tag: 'Component 2',
        title: 'Engine-Aware Type Consensus & Guardrails',
        detail:
            'Enforces lossless numeric precision/scale, temporal timezone preservation, and Cassandra UNSET column omission to prevent cell tombstones.',
        icon: ShieldCheck,
    },
    {
        tag: 'LangGraph',
        title: 'Reflexion Self-Correction Loop',
        detail:
            'Automatically detects constraint or schema synthesis failures during execution and triggers bounded self-correction retries.',
        icon: RefreshCw,
    },
    {
        tag: 'HITL Store',
        title: 'Explainable Quarantine Queue',
        detail:
            'Isolates low-confidence or anomalous records in PostgreSQL (nexus_metadata.quarantine_records) with AI reasoning for human approval or rejection.',
        icon: Database,
    },
    {
        tag: 'Verification',
        title: 'Round-Trip Semantic Audit',
        detail:
            'Quantifies migration fidelity using Round-Trip Equivalence, Information Preservation Rate (IPR), and PII Leakage Rate.',
        icon: CheckCircle2,
    },
    {
        tag: 'Telemetry',
        title: 'Real-Time WebSocket Observability',
        detail:
            'Streams live node-level execution and guardrail events directly from the FastAPI LangGraph runtime to the frontend console.',
        icon: FileCode2,
    },
];

const GOVERNANCE_POLICIES = [
    {
        title: 'PDPA / GDPR Control Plane Policy',
        detail:
            'Local Ollama mode keeps 100% of schema metadata inside your VM. Cloud LLM mode transmits only synthetic, non-sensitive structural samples.',
    },
    {
        title: 'NIST SP 800-38G FF1 & PII Masking Policy',
        detail:
            'Automatically tags PII fields in C1 and enforces NIST_FF1 format-preserving encryption, HMAC_TOKENIZATION, PARTIAL_MASK, or SKIP_ALREADY_HASHED.',
    },
    {
        title: 'Auditability & Persistence Policy',
        detail:
            'Every migration job, guardrail rule, and HITL quarantine decision is persisted in PostgreSQL (nexus_metadata) for full traceability.',
    },
];

/**
 * Full-viewport section wrapper that animates into view on scroll via IntersectionObserver
 * and notifies the parent when it becomes the active section.
 */
function AnimatedPageSection({
    id,
    onVisible,
    children,
}: {
    id: string;
    onVisible: (id: string) => void;
    children: ReactNode;
}) {
    const ref = useRef<HTMLElement | null>(null);
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        const el = ref.current;
        if (!el) return;

        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) {
                    setVisible(true);
                    onVisible(id);
                }
            },
            { threshold: 0.35 }
        );

        observer.observe(el);
        return () => observer.disconnect();
    }, [id, onVisible]);

    return (
        <section
            id={id}
            ref={ref}
            className={`min-h-[calc(100vh-150px)] flex flex-col justify-center py-10 transition-all duration-700 ease-out ${visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-8'
                }`}
        >
            {children}
        </section>
    );
}

/** Renders the 4-page scrollable NEXUS overview with vertical section indicators. */
export function NexusOverview() {
    const [activeSection, setActiveSection] = useState<string>(SECTIONS[0].id);
    const backendOnline = useNexusStore((s) => s.backendOnline);
    const setActiveTab = useNexusStore((s) => s.setActiveTab);

    const scrollToSection = (id: string) => {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    return (
        <div className="relative">
            {/* Floating Right-Side Section Progress Dots */}
            <nav
                aria-label="Overview sections"
                className="hidden xl:flex fixed right-6 top-1/2 -translate-y-1/2 z-20 flex-col gap-3"
            >
                {SECTIONS.map((sec) => {
                    const isActive = activeSection === sec.id;
                    return (
                        <button
                            key={sec.id}
                            type="button"
                            onClick={() => scrollToSection(sec.id)}
                            title={sec.label}
                            className="group flex items-center justify-end gap-2 cursor-pointer"
                        >
                            <span
                                className={`text-[11px] font-medium transition-opacity ${isActive
                                        ? 'opacity-100 text-teal-300'
                                        : 'opacity-0 group-hover:opacity-100 text-slate-400'
                                    }`}
                            >
                                {sec.label}
                            </span>
                            <span
                                className={`block rounded-full transition-all ${isActive
                                        ? 'w-2.5 h-2.5 bg-teal-400 shadow-[0_0_8px_rgba(45,212,191,0.7)]'
                                        : 'w-2 h-2 bg-slate-700 group-hover:bg-slate-500'
                                    }`}
                            />
                        </button>
                    );
                })}
            </nav>

            {/* Page 1: Purpose & Vision */}
            <AnimatedPageSection id="overview-purpose" onVisible={setActiveSection}>
                <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 sm:p-10 space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="text-xs font-semibold uppercase tracking-wider text-teal-400">
                            01 · Project Purpose &amp; Vision
                        </span>
                        <span
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs border ${backendOnline
                                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                                }`}
                        >
                            <span
                                className={`w-2 h-2 rounded-full ${backendOnline ? 'bg-emerald-400' : 'bg-rose-400'
                                    }`}
                            />
                            {backendOnline ? 'FastAPI Backend Online' : 'Backend Offline'}
                        </span>
                    </div>

                    <div className="space-y-4 max-w-3xl">
                        <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-white leading-tight">
                            NEXUS: Agentic Bi-Directional SQL ↔ NoSQL Migration &amp; Semantic Preservation Engine
                        </h2>
                        <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                            Traditional database migrations rely on brittle, one-off ETL scripts that silently drop
                            precision, break implicit relationships, or expose sensitive PII. NEXUS solves this with
                            a four-component LangGraph agentic architecture that preserves semantic equivalence,
                            enforces engine-specific guardrails, and verifies every migration mathematically.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pt-2">
                        <button
                            type="button"
                            onClick={() => setActiveTab('setup')}
                            className="px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-xs inline-flex items-center gap-2 transition cursor-pointer"
                        >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            Configure &amp; Start Migration
                            <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                            type="button"
                            onClick={() => scrollToSection('overview-services')}
                            className="px-5 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold text-xs inline-flex items-center gap-2 transition cursor-pointer"
                        >
                            Explore Services
                            <ArrowDown className="w-3.5 h-3.5 text-teal-400" />
                        </button>
                    </div>
                </div>
            </AnimatedPageSection>

            {/* Page 2: Core Services */}
            <AnimatedPageSection id="overview-services" onVisible={setActiveSection}>
                <div className="space-y-6">
                    <div>
                        <span className="text-xs font-semibold uppercase tracking-wider text-teal-400">
                            02 · Core Services
                        </span>
                        <h3 className="text-2xl font-bold text-white mt-1">
                            Bidirectional Multi-Paradigm Migration
                        </h3>
                        <p className="text-sm text-slate-400 mt-1">
                            End-to-end migration across 3 SQL engines (PostgreSQL, MySQL, MS SQL Server)
                            and 4 NoSQL paradigms (MongoDB, Redis, Neo4j, Apache Cassandra).
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                        {CORE_SERVICES.map((service) => {
                            const Icon = service.icon;
                            return (
                                <div
                                    key={service.title}
                                    className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-3 hover:border-teal-500/40 transition"
                                >
                                    <Icon className="w-6 h-6 text-teal-400" />
                                    <h4 className="text-base font-bold text-white">{service.title}</h4>
                                    <p className="text-xs text-slate-400 leading-relaxed">{service.detail}</p>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </AnimatedPageSection>

            {/* Page 3: Advanced System Features */}
            <AnimatedPageSection id="overview-features" onVisible={setActiveSection}>
                <div className="space-y-6">
                    <div>
                        <span className="text-xs font-semibold uppercase tracking-wider text-teal-400">
                            03 · Advanced System Features
                        </span>
                        <h3 className="text-2xl font-bold text-white mt-1">
                            Agentic Intelligence &amp; Verification
                        </h3>
                        <p className="text-sm text-slate-400 mt-1">
                            Built-in semantic profiling, self-correction, and human-in-the-loop safety mechanisms.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {ADVANCED_FEATURES.map((feat) => {
                            const Icon = feat.icon;
                            return (
                                <div
                                    key={feat.title}
                                    className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-2.5 hover:border-slate-700 transition"
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] font-mono text-teal-300">
                                            {feat.tag}
                                        </span>
                                        <Icon className="w-4 h-4 text-slate-400" />
                                    </div>
                                    <h4 className="text-sm font-bold text-white">{feat.title}</h4>
                                    <p className="text-xs text-slate-400 leading-relaxed">{feat.detail}</p>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </AnimatedPageSection>

            {/* Page 4: Governance, Privacy & Security Policies */}
            <AnimatedPageSection id="overview-policies" onVisible={setActiveSection}>
                <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 space-y-6">
                    <div>
                        <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                            04 · Governance &amp; Compliance
                        </span>
                        <h3 className="text-2xl font-bold text-white mt-1 flex items-center gap-2.5">
                            <Lock className="w-5 h-5 text-amber-400" />
                            Privacy, Security &amp; Governance Policies
                        </h3>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                        {GOVERNANCE_POLICIES.map((policy) => (
                            <div
                                key={policy.title}
                                className="rounded-xl border border-slate-800 bg-slate-950/70 p-5 space-y-2"
                            >
                                <h4 className="text-sm font-bold text-slate-200">{policy.title}</h4>
                                <p className="text-xs text-slate-400 leading-relaxed">{policy.detail}</p>
                            </div>
                        ))}
                    </div>

                    <div className="pt-2">
                        <button
                            type="button"
                            onClick={() => setActiveTab('setup')}
                            className="px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-xs inline-flex items-center gap-2 transition cursor-pointer"
                        >
                            Proceed to Migration Setup
                            <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>
            </AnimatedPageSection>
        </div>
    );
}
