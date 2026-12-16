/**
 * Database-themed mechanical half-circle sprocket wheel navigator anchored on the right edge.
 * Slimmer horizontal footprint with a taller vertical arc, real machined sprocket teeth,
 * sprocket lightening cutouts, DB platter tracks, and scroll-synchronized rotation.
 */

import { useMemo, useState } from 'react';
import { useScrollProgress } from '../../hooks/useScrollProgress';

export interface DialSectionItem {
    id: string;
    label: string;
}

const DIAL_STEP_DEG = 10;
const CONTAINER_W = 126;
const CONTAINER_H = 440;
const DIAL_CENTER_X = 222;
const DIAL_CENTER_Y = 220;
const OUTER_BEZEL_R = 216;
const SPROCKET_TIP_R = 208;
const SPROCKET_ROOT_R = 194;
const PIN_RADIUS = 160;

/** Builds an authentic precision sprocket wheel SVG path with curved gullets. */
function buildSprocketPath(
    cx: number,
    cy: number,
    teeth: number,
    rRoot: number,
    rTip: number
): string {
    const step = (Math.PI * 2) / teeth;
    const segments: string[] = [];

    for (let i = 0; i < teeth; i += 1) {
        const base = i * step;
        const aValleyMid = base;
        const aRiseStart = base + step * 0.22;
        const aTipStart = base + step * 0.38;
        const aTipEnd = base + step * 0.62;
        const aDropEnd = base + step * 0.78;

        const p0x = cx + Math.cos(aValleyMid) * rRoot;
        const p0y = cy + Math.sin(aValleyMid) * rRoot;
        const p1x = cx + Math.cos(aRiseStart) * rRoot;
        const p1y = cy + Math.sin(aRiseStart) * rRoot;
        const p2x = cx + Math.cos(aTipStart) * rTip;
        const p2y = cy + Math.sin(aTipStart) * rTip;
        const p3x = cx + Math.cos(aTipEnd) * rTip;
        const p3y = cy + Math.sin(aTipEnd) * rTip;
        const p4x = cx + Math.cos(aDropEnd) * rRoot;
        const p4y = cy + Math.sin(aDropEnd) * rRoot;

        if (i === 0) {
            segments.push(`M ${p0x.toFixed(2)} ${p0y.toFixed(2)}`);
        } else {
            segments.push(`L ${p0x.toFixed(2)} ${p0y.toFixed(2)}`);
        }
        segments.push(
            `L ${p1x.toFixed(2)} ${p1y.toFixed(2)}`,
            `L ${p2x.toFixed(2)} ${p2y.toFixed(2)}`,
            `L ${p3x.toFixed(2)} ${p3y.toFixed(2)}`,
            `L ${p4x.toFixed(2)} ${p4y.toFixed(2)}`
        );
    }

    segments.push('Z');
    return segments.join(' ');
}

/** Renders a tall, slim database-styled sprocket wheel that rotates smoothly on scroll. */
export function MechanicalDialNav({
    sections,
    activeSection,
    onSelectSection,
}: {
    sections: readonly DialSectionItem[];
    activeSection: string;
    onSelectSection: (id: string) => void;
}) {
    const { progress } = useScrollProgress();
    const [hoveredId, setHoveredId] = useState<string | null>(null);

    const sprocketPath = useMemo(
        () =>
            buildSprocketPath(
                DIAL_CENTER_X,
                DIAL_CENTER_Y,
                40,
                SPROCKET_ROOT_R,
                SPROCKET_TIP_R
            ),
        []
    );

    const maxRotation = Math.max(sections.length - 1, 1) * DIAL_STEP_DEG;
    // Rotate clockwise as the user scrolls down so lower detents sweep into the 9-o'clock pointer.
    const wheelRotation = progress * maxRotation;
    // Secondary inner DB platter gear spins faster for tactile mechanical feedback while scrolling.
    const innerPlatterRotation = progress * 220;

    const activeIndex = Math.max(
        sections.findIndex((s) => s.id === activeSection),
        0
    );
    const activeItem = sections[activeIndex] ?? sections[0];
    const hoveredItem = hoveredId ? sections.find((s) => s.id === hoveredId) : null;
    const readoutLabel = hoveredItem?.label ?? activeItem?.label ?? '';

    return (
        <nav
            aria-label="Overview sections"
            className="hidden xl:flex fixed right-0 top-1/2 -translate-y-1/2 z-30 items-center select-none"
        >
            {/* Fixed 9-o'clock Mechanical Readout Tag + Pointer Reticle */}
            <div className="mr-[-10px] z-20 flex items-center gap-2 pointer-events-none">
                <div className="px-3 py-1.5 rounded-lg border border-slate-300/90 dark:border-sky-400/35 bg-white/92 dark:bg-[#091433]/92 backdrop-blur-md shadow-[0_6px_20px_-6px_rgba(37,99,235,0.3)] dark:shadow-[0_0_24px_-6px_rgba(56,189,248,0.55)] flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-sky-400 animate-pulse" />
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-800 dark:text-sky-200 whitespace-nowrap">
                        {readoutLabel}
                    </span>
                </div>
                <div className="w-3.5 h-[2px] bg-gradient-to-r from-blue-600 to-cyan-400 dark:from-sky-400 dark:to-cyan-300 shadow-[0_0_8px_rgba(56,189,248,0.8)]" />
            </div>

            {/* Slimmer, Taller Sprocket Housing Flush to Right Edge */}
            <div
                style={{ width: `${CONTAINER_W}px`, height: `${CONTAINER_H}px` }}
                className="relative overflow-hidden"
            >
                {/* Stationary Machined Outer Casing */}
                <div
                    style={{
                        width: `${OUTER_BEZEL_R * 2}px`,
                        height: `${OUTER_BEZEL_R * 2}px`,
                        right: `${CONTAINER_W - DIAL_CENTER_X - OUTER_BEZEL_R}px`,
                        top: `${DIAL_CENTER_Y - OUTER_BEZEL_R}px`,
                    }}
                    className="absolute rounded-full border border-slate-300/90 dark:border-blue-400/25 bg-gradient-to-br from-slate-100/95 via-white/90 to-slate-200/95 dark:from-[#0e1f4a]/92 dark:via-[#081330]/94 dark:to-[#040a1c]/96 backdrop-blur-xl shadow-[-10px_0_32px_-12px_rgba(15,23,42,0.22),inset_2px_0_8px_rgba(255,255,255,0.75)] dark:shadow-[-12px_0_38px_-12px_rgba(2,6,23,0.92),inset_2px_0_10px_rgba(147,197,253,0.14)]"
                />

                {/* Rotating Database Sprocket Wheel SVG */}
                <svg
                    viewBox={`0 0 ${CONTAINER_W} ${CONTAINER_H}`}
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    aria-hidden="true"
                >
                    <defs>
                        <linearGradient id="sprocketMetal" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.24" />
                            <stop offset="50%" stopColor="#1e3a8a" stopOpacity="0.28" />
                            <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.18" />
                        </linearGradient>
                        <linearGradient id="dialAccent" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#2563eb" />
                            <stop offset="100%" stopColor="#38bdf8" />
                        </linearGradient>
                    </defs>

                    {/* Outer Rotating Sprocket Teeth + Lightening Holes + Pitch Ring */}
                    <g
                        style={{
                            transform: `rotate(${wheelRotation}deg)`,
                            transformOrigin: `${DIAL_CENTER_X}px ${DIAL_CENTER_Y}px`,
                        }}
                        className="transition-transform duration-75 ease-out"
                    >
                        {/* Real 40-Tooth Machined Sprocket Wheel */}
                        <path
                            d={sprocketPath}
                            fill="url(#sprocketMetal)"
                            stroke="currentColor"
                            strokeWidth="1.4"
                            className="text-slate-400/75 dark:text-sky-400/45"
                        />

                        {/* Sprocket Chain Pitch Circle */}
                        <circle
                            cx={DIAL_CENTER_X}
                            cy={DIAL_CENTER_Y}
                            r={PIN_RADIUS}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.2"
                            strokeDasharray="4 4"
                            className="text-blue-500/45 dark:text-sky-400/35"
                        />

                        {/* Circular Sprocket Web Lightening Cutouts & DB Sector Spokes */}
                        {Array.from({ length: 12 }).map((_, i) => {
                            const angle = (i * 30 * Math.PI) / 180;
                            const holeR = 132;
                            const hx = DIAL_CENTER_X + Math.cos(angle) * holeR;
                            const hy = DIAL_CENTER_Y + Math.sin(angle) * holeR;
                            return (
                                <g key={i}>
                                    <circle
                                        cx={hx}
                                        cy={hy}
                                        r={9}
                                        className="fill-slate-200/80 dark:fill-[#050d22]/90 stroke-slate-400/65 dark:stroke-blue-400/35"
                                        strokeWidth="1.2"
                                    />
                                    <line
                                        x1={DIAL_CENTER_X + Math.cos(angle) * 146}
                                        y1={DIAL_CENTER_Y + Math.sin(angle) * 146}
                                        x2={DIAL_CENTER_X + Math.cos(angle) * 188}
                                        y2={DIAL_CENTER_Y + Math.sin(angle) * 188}
                                        stroke="currentColor"
                                        strokeWidth="1"
                                        className="text-slate-400/45 dark:text-sky-300/20"
                                    />
                                </g>
                            );
                        })}
                    </g>

                    {/* Inner Rotating Database Platter Disk Tracks */}
                    <g
                        style={{
                            transform: `rotate(${innerPlatterRotation}deg)`,
                            transformOrigin: `${DIAL_CENTER_X}px ${DIAL_CENTER_Y}px`,
                        }}
                        className="transition-transform duration-75 ease-out"
                    >
                        <circle
                            cx={DIAL_CENTER_X}
                            cy={DIAL_CENTER_Y}
                            r={108}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeDasharray="18 8 4 8"
                            className="text-blue-600/45 dark:text-sky-400/40"
                        />
                        <circle
                            cx={DIAL_CENTER_X}
                            cy={DIAL_CENTER_Y}
                            r={92}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.2"
                            strokeDasharray="10 6"
                            className="text-slate-400/60 dark:text-blue-300/30"
                        />
                        <circle
                            cx={DIAL_CENTER_X}
                            cy={DIAL_CENTER_Y}
                            r={76}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.2"
                            className="text-blue-500/35 dark:text-sky-400/25"
                        />
                    </g>

                    {/* Stationary 9-o'clock Reticle Pointer */}
                    <polygon
                        points={`14,${DIAL_CENTER_Y - 5} 27,${DIAL_CENTER_Y} 14,${DIAL_CENTER_Y + 5}`}
                        fill="url(#dialAccent)"
                    />
                </svg>

                {/* Rotating Interactive Section Detent Pins (01..05) */}
                <div
                    style={{
                        transform: `rotate(${wheelRotation}deg)`,
                        transformOrigin: `${DIAL_CENTER_X}px ${DIAL_CENTER_Y}px`,
                    }}
                    className="absolute inset-0 pointer-events-none transition-transform duration-75 ease-out"
                >
                    {sections.map((sec, idx) => {
                        const angleDeg = -idx * DIAL_STEP_DEG;
                        const angleRad = ((180 + angleDeg) * Math.PI) / 180;
                        const x = DIAL_CENTER_X + Math.cos(angleRad) * PIN_RADIUS;
                        const y = DIAL_CENTER_Y + Math.sin(angleRad) * PIN_RADIUS;
                        const isActive = activeSection === sec.id;

                        return (
                            <button
                                key={sec.id}
                                type="button"
                                onClick={() => onSelectSection(sec.id)}
                                onMouseEnter={() => setHoveredId(sec.id)}
                                onMouseLeave={() => setHoveredId(null)}
                                title={sec.label}
                                style={{
                                    left: `${x}px`,
                                    top: `${y}px`,
                                    transform: `translate(-50%, -50%) rotate(${-wheelRotation}deg)`,
                                }}
                                className={`pointer-events-auto absolute w-8 h-8 rounded-full font-mono text-[11px] font-extrabold flex items-center justify-center border transition-all duration-200 cursor-pointer ${
                                    isActive
                                        ? 'bg-gradient-to-br from-blue-600 to-sky-400 dark:from-sky-400 dark:to-cyan-300 text-white dark:text-slate-950 border-white/85 dark:border-sky-200 scale-115 shadow-[0_0_16px_rgba(37,99,235,0.65)] dark:shadow-[0_0_18px_rgba(56,189,248,0.9)]'
                                        : 'bg-white/95 dark:bg-[#0b193d] text-slate-700 dark:text-blue-200/85 border-slate-300 dark:border-blue-400/40 hover:border-blue-500 dark:hover:border-sky-300 hover:scale-110'
                                }`}
                            >
                                0{idx + 1}
                            </button>
                        );
                    })}
                </div>

                {/* Top & Bottom Machined Mounting Rivets */}
                <div className="absolute right-2.5 top-12 w-2 h-2 rounded-full bg-slate-400/65 dark:bg-blue-300/35 border border-slate-500/40 dark:border-blue-200/25" />
                <div className="absolute right-2.5 bottom-12 w-2 h-2 rounded-full bg-slate-400/65 dark:bg-blue-300/35 border border-slate-500/40 dark:border-blue-200/25" />
            </div>
        </nav>
    );
}
