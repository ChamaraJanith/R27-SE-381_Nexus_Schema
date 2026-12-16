/**
 * Database engine logo visuals for the NEXUS Overview:
 * 1. `DatabaseFlowBar`: Continuous marquee bar above the Hero card with engine names & badges.
 * 2. `FloatingDatabaseLogos`: Logo-only ambient icons drifting smoothly across the entire Overview UI.
 */

import type { ReactNode } from 'react';

interface DbEngineItem {
    name: string;
    category: 'SQL' | 'NoSQL';
    accentClass: string;
    badgeClass: string;
    floatColor: string;
    floatPositionClass: string;
    floatAnimClass: string;
    floatDelay: string;
    icon: ReactNode;
}

const DATABASE_ENGINES: DbEngineItem[] = [
    {
        name: 'MS SQL Server',
        category: 'SQL',
        accentClass: 'text-rose-600 dark:text-rose-400 bg-rose-500/10 dark:bg-rose-500/15 border-rose-500/25 dark:border-rose-400/30',
        badgeClass: 'text-blue-700 dark:text-sky-300 bg-blue-500/10 dark:bg-sky-500/10 border-blue-500/25 dark:border-sky-400/25',
        floatColor: 'text-rose-600 dark:text-rose-400 bg-rose-500/15 dark:bg-rose-500/20 border-rose-500/40 dark:border-rose-400/50 shadow-[0_10px_30px_-6px_rgba(244,63,94,0.35)] dark:shadow-[0_0_36px_-2px_rgba(244,63,94,0.65)]',
        floatPositionClass: 'top-[10%] left-[2%]',
        floatAnimClass: 'animate-db-float-a',
        floatDelay: '0s',
        icon: (
            <svg viewBox="0 0 24 24" className="w-full h-full" fill="none" stroke="currentColor" strokeWidth="2">
                <ellipse cx="12" cy="5.5" rx="7.5" ry="2.8" />
                <path d="M4.5 5.5v6.5c0 1.55 3.36 2.8 7.5 2.8s7.5-1.25 7.5-2.8V5.5" />
                <path d="M4.5 12v6.5c0 1.55 3.36 2.8 7.5 2.8s7.5-1.25 7.5-2.8V12" />
            </svg>
        ),
    },
    {
        name: 'MySQL',
        category: 'SQL',
        accentClass: 'text-amber-600 dark:text-amber-300 bg-amber-500/10 dark:bg-amber-500/15 border-amber-500/25 dark:border-amber-400/30',
        badgeClass: 'text-blue-700 dark:text-sky-300 bg-blue-500/10 dark:bg-sky-500/10 border-blue-500/25 dark:border-sky-400/25',
        floatColor: 'text-amber-600 dark:text-amber-300 bg-amber-500/15 dark:bg-amber-500/20 border-amber-500/40 dark:border-amber-300/50 shadow-[0_10px_30px_-6px_rgba(245,158,11,0.35)] dark:shadow-[0_0_36px_-2px_rgba(251,191,36,0.6)]',
        floatPositionClass: 'top-[18%] right-[3%]',
        floatAnimClass: 'animate-db-float-b',
        floatDelay: '-4s',
        icon: (
            <svg viewBox="0 0 24 24" className="w-full h-full" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M4 17c2.5-6.5 6.8-10.5 12-11 2.2-.2 3.5.7 4 2-1.8.4-3.1 1.6-3.7 3.3 1.4.4 2.5 1.3 3.2 2.6-1.8.2-3.4-.1-4.8-.9-1.6 1.8-3.8 3.2-6.7 4-1.3.4-2.7.3-4 0Z" />
                <circle cx="15.2" cy="8.5" r="0.9" fill="currentColor" stroke="none" />
            </svg>
        ),
    },
    {
        name: 'PostgreSQL',
        category: 'SQL',
        accentClass: 'text-blue-600 dark:text-blue-400 bg-blue-500/10 dark:bg-blue-500/15 border-blue-500/25 dark:border-blue-400/30',
        badgeClass: 'text-blue-700 dark:text-sky-300 bg-blue-500/10 dark:bg-sky-500/10 border-blue-500/25 dark:border-sky-400/25',
        floatColor: 'text-blue-600 dark:text-blue-400 bg-blue-500/15 dark:bg-blue-500/20 border-blue-500/40 dark:border-blue-400/50 shadow-[0_10px_30px_-6px_rgba(59,130,246,0.35)] dark:shadow-[0_0_36px_-2px_rgba(96,165,250,0.65)]',
        floatPositionClass: 'top-[50%] left-[2%]',
        floatAnimClass: 'animate-db-float-c',
        floatDelay: '-7s',
        icon: (
            <svg viewBox="0 0 24 24" className="w-full h-full" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M7.5 19.5V11a4.5 4.5 0 0 1 9 0c0 2.8-.6 4.5-1.6 5.2-.9.6-1.9.1-1.9-1.1V12" />
                <path d="M7.5 12c-2.2 0-3.5-1.4-3.5-3.4C4 6.1 6.1 4.5 9 4.5c1.5 0 2.6.5 3.3 1.2" />
                <path d="M16.5 12c2.2 0 3.5-1.4 3.5-3.4 0-2.5-2.1-4.1-5-4.1-1.2 0-2.2.3-3 .9" />
                <circle cx="10.2" cy="9.2" r="0.8" fill="currentColor" stroke="none" />
            </svg>
        ),
    },
    {
        name: 'MongoDB',
        category: 'NoSQL',
        accentClass: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 dark:bg-emerald-500/15 border-emerald-500/25 dark:border-emerald-400/30',
        badgeClass: 'text-purple-700 dark:text-purple-300 bg-purple-500/10 border-purple-500/25 dark:border-purple-400/25',
        floatColor: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/40 dark:border-emerald-400/50 shadow-[0_10px_30px_-6px_rgba(16,185,129,0.35)] dark:shadow-[0_0_36px_-2px_rgba(52,211,153,0.65)]',
        floatPositionClass: 'bottom-[10%] left-[6%]',
        floatAnimClass: 'animate-db-float-a',
        floatDelay: '-11s',
        icon: (
            <svg viewBox="0 0 24 24" className="w-full h-full" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 3c3.8 3.6 5.5 7 5.5 10.2 0 3.1-2.1 5.6-5.5 7.3-3.4-1.7-5.5-4.2-5.5-7.3C6.5 10 8.2 6.6 12 3Z" />
                <path d="M12 7v14" />
            </svg>
        ),
    },
    {
        name: 'Redis',
        category: 'NoSQL',
        accentClass: 'text-red-600 dark:text-red-400 bg-red-500/10 dark:bg-red-500/15 border-red-500/25 dark:border-red-400/30',
        badgeClass: 'text-purple-700 dark:text-purple-300 bg-purple-500/10 border-purple-500/25 dark:border-purple-400/25',
        floatColor: 'text-red-600 dark:text-red-400 bg-red-500/15 dark:bg-red-500/20 border-red-500/40 dark:border-red-400/50 shadow-[0_10px_30px_-6px_rgba(239,68,68,0.35)] dark:shadow-[0_0_36px_-2px_rgba(248,113,113,0.65)]',
        floatPositionClass: 'bottom-[12%] right-[6%]',
        floatAnimClass: 'animate-db-float-d',
        floatDelay: '-5s',
        icon: (
            <svg viewBox="0 0 24 24" className="w-full h-full" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 3.5 20 7.2 12 11 4 7.2 12 3.5Z" />
                <path d="M4 11.8 12 15.5 20 11.8" />
                <path d="M4 16.3 12 20 20 16.3" />
            </svg>
        ),
    },
    {
        name: 'Neo4j',
        category: 'NoSQL',
        accentClass: 'text-cyan-700 dark:text-cyan-300 bg-cyan-500/10 dark:bg-cyan-500/15 border-cyan-500/25 dark:border-cyan-400/30',
        badgeClass: 'text-purple-700 dark:text-purple-300 bg-purple-500/10 border-purple-500/25 dark:border-purple-400/25',
        floatColor: 'text-cyan-700 dark:text-cyan-300 bg-cyan-500/15 dark:bg-cyan-500/20 border-cyan-500/40 dark:border-cyan-300/50 shadow-[0_10px_30px_-6px_rgba(6,182,212,0.35)] dark:shadow-[0_0_36px_-2px_rgba(34,211,238,0.65)]',
        floatPositionClass: 'top-[38%] left-[44%]',
        floatAnimClass: 'animate-db-float-c',
        floatDelay: '-14s',
        icon: (
            <svg viewBox="0 0 24 24" className="w-full h-full" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="6.5" cy="7" r="2.5" />
                <circle cx="17.5" cy="7.5" r="2.5" />
                <circle cx="12" cy="17.5" r="2.7" />
                <path d="M8.7 8.4 15 7.7M7.8 9.2l3 6M16.2 9.7l-2.9 5.5" />
            </svg>
        ),
    },
    {
        name: 'Apache Cassandra',
        category: 'NoSQL',
        accentClass: 'text-purple-600 dark:text-purple-400 bg-purple-500/10 dark:bg-purple-500/15 border-purple-500/25 dark:border-purple-400/30',
        badgeClass: 'text-purple-700 dark:text-purple-300 bg-purple-500/10 border-purple-500/25 dark:border-purple-400/25',
        floatColor: 'text-purple-600 dark:text-purple-400 bg-purple-500/15 dark:bg-purple-500/20 border-purple-500/40 dark:border-purple-400/50 shadow-[0_10px_30px_-6px_rgba(168,85,247,0.35)] dark:shadow-[0_0_36px_-2px_rgba(192,132,252,0.65)]',
        floatPositionClass: 'top-[62%] right-[4%]',
        floatAnimClass: 'animate-db-float-b',
        floatDelay: '-9s',
        icon: (
            <svg viewBox="0 0 24 24" className="w-full h-full" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M2.5 12s3.8-6 9.5-6 9.5 6 9.5 6-3.8 6-9.5 6-9.5-6-9.5-6Z" />
                <circle cx="12" cy="12" r="2.7" />
            </svg>
        ),
    },
];

/** Renders a continuous horizontal marquee of the 7 supported SQL & NoSQL engine badges. */
export function DatabaseFlowBar() {
    const marqueeItems = [...DATABASE_ENGINES, ...DATABASE_ENGINES];

    return (
        <div
            aria-label="Supported SQL and NoSQL database engines"
            className="animate-flow-pop db-marquee-wrap db-marquee-mask w-full overflow-hidden py-1"
        >
            <div className="animate-db-marquee gap-3.5 items-center">
                {marqueeItems.map((db, idx) => (
                    <div
                        key={`${db.name}-${idx}`}
                        className="nexus-glass shrink-0 flex items-center gap-3 px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-blue-400/15 hover:border-blue-500/50 dark:hover:border-sky-400/50 transition-colors"
                    >
                        <span
                            className={`w-9 h-9 p-2 rounded-xl border ${db.accentClass} flex items-center justify-center`}
                        >
                            {db.icon}
                        </span>
                        <div className="flex items-center gap-2.5">
                            <span className="text-sm font-bold text-slate-800 dark:text-blue-50 whitespace-nowrap">
                                {db.name}
                            </span>
                            <span
                                className={`px-2 py-0.5 rounded-md border text-[11px] font-mono font-semibold ${db.badgeClass}`}
                            >
                                {db.category}
                            </span>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

/**
 * Renders 3D floating logo objects of the 7 databases drifting smoothly across the Overview
 * with layered extruded depth, specular highlights, and 3D shadows so they stand out crisply.
 */
export function FloatingDatabaseLogos() {
    return (
        <div
            aria-hidden="true"
            className="pointer-events-none fixed top-28 inset-x-0 bottom-0 z-[12] overflow-hidden"
            style={{ perspective: '1000px' }}
        >
            {DATABASE_ENGINES.map((db) => (
                <div
                    key={db.name}
                    style={{ animationDelay: db.floatDelay, transformStyle: 'preserve-3d' }}
                    className={`absolute ${db.floatPositionClass} ${db.floatAnimClass}`}
                >
                    <div className="relative w-16 h-16 sm:w-[72px] sm:h-[72px]" style={{ transformStyle: 'preserve-3d' }}>
                        {/* 3D Extruded Back Depth Plate */}
                        <div
                            style={{ transform: 'translate3d(6px, 7px, -12px)' }}
                            className={`absolute inset-0 rounded-2xl border opacity-55 dark:opacity-70 blur-[1px] ${db.floatColor}`}
                        />

                        {/* Main Glossy 3D Front Tile */}
                        <div
                            className={`relative w-full h-full p-3.5 rounded-2xl border backdrop-blur-md shadow-[0_20px_35px_-10px_rgba(2,6,23,0.55),inset_0_2px_4px_rgba(255,255,255,0.45),inset_0_-3px_6px_rgba(2,6,23,0.35)] ${db.floatColor}`}
                        >
                            {/* Top-left specular 3D glass highlight */}
                            <div
                                className="pointer-events-none absolute inset-0 rounded-2xl"
                                style={{
                                    background:
                                        'linear-gradient(135deg, rgba(255,255,255,0.42) 0%, rgba(255,255,255,0.06) 45%, transparent 70%)',
                                }}
                            />
                            <div className="relative z-10 w-full h-full drop-shadow-[0_4px_8px_rgba(2,6,23,0.45)]">
                                {db.icon}
                            </div>
                        </div>
                    </div>
                </div>
            ))}
        </div>
    );
}
