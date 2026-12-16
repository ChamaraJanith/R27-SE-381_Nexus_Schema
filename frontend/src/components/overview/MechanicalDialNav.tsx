/**
 * Machined half-gearwheel (cogwheel) page-wise navigator anchored flush on the right edge.
 * - Shows the current page cog number brightly at 9 o'clock, plus the previous and next
 *   page numbers at +/-54 degrees (3 cogs away) at 60% transparency (opacity-40).
 * - Renders the active page name curved along the inner crescent channel between the
 *   rim and central hub via SVG <textPath>, updating as the wheel rotates.
 */

import { useMemo } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useNexusStore } from '../../store/useNexusStore';

export interface DialSectionItem {
    id: string;
    label: string;
}

const TEETH_COUNT = 20;
const DIAL_STEP_DEG = 54; // 3 cogs (3 * 18deg) places before/after numbers at top-left & bottom-left rim
const CONTAINER_W = 208;
const CONTAINER_H = 388;
const CX = 208;
const CY = 194;
const R_TIP = 186;
const R_ROOT = 158;
const R_RIM_INNER = 122;
const R_RIM_MID = (R_ROOT + R_RIM_INNER) / 2; // 140 — main rim circle aligned with cogs
const R_CRESCENT = 94; // Midpoint of the channel between inner rim (122) and hub (66)
const R_HUB_OUTER = 66;
const R_HUB_INNER = 42;
const SPOKE_COUNT = 6;

/** Builds the outer spur-gear contour path with sturdy trapezoidal cogs. */
function buildGearOuterPath(
    cx: number,
    cy: number,
    teeth: number,
    rRoot: number,
    rTip: number
): string {
    const step = (Math.PI * 2) / teeth;
    const pts: string[] = [];

    for (let i = 0; i < teeth; i += 1) {
        const center = i * step;
        const a0 = center - step * 0.44;
        const a1 = center - step * 0.25;
        const a2 = center - step * 0.14;
        const a3 = center + step * 0.14;
        const a4 = center + step * 0.25;
        const a5 = center + step * 0.44;

        const coords: [number, number][] = [
            [cx + Math.cos(a0) * rRoot, cy + Math.sin(a0) * rRoot],
            [cx + Math.cos(a1) * rRoot, cy + Math.sin(a1) * rRoot],
            [cx + Math.cos(a2) * rTip, cy + Math.sin(a2) * rTip],
            [cx + Math.cos(a3) * rTip, cy + Math.sin(a3) * rTip],
            [cx + Math.cos(a4) * rRoot, cy + Math.sin(a4) * rRoot],
            [cx + Math.cos(a5) * rRoot, cy + Math.sin(a5) * rRoot],
        ];

        coords.forEach(([x, y], idx) => {
            const cmd = i === 0 && idx === 0 ? 'M' : 'L';
            pts.push(`${cmd} ${x.toFixed(2)} ${y.toFixed(2)}`);
        });
    }

    pts.push('Z');
    return pts.join(' ');
}

/** Builds an SVG circle subpath (for evenodd inner rim / hub cutouts). */
function buildCirclePath(cx: number, cy: number, r: number): string {
    return `M ${(cx - r).toFixed(2)} ${cy} A ${r} ${r} 0 1 0 ${(cx + r).toFixed(2)} ${cy} A ${r} ${r} 0 1 0 ${(cx - r).toFixed(2)} ${cy} Z`;
}

/** Builds a smooth crescent arc path from startDeg to endDeg with explicit SVG sweep direction. */
function buildCrescentArcPath(
    cx: number,
    cy: number,
    r: number,
    startDeg: number,
    endDeg: number,
    sweep: 0 | 1 = 0
): string {
    const startRad = (startDeg * Math.PI) / 180;
    const endRad = (endDeg * Math.PI) / 180;
    const sx = cx + Math.cos(startRad) * r;
    const sy = cy + Math.sin(startRad) * r;
    const ex = cx + Math.cos(endRad) * r;
    const ey = cy + Math.sin(endRad) * r;
    return `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${r} ${r} 0 0 ${sweep} ${ex.toFixed(2)} ${ey.toFixed(2)}`;
}

/** Renders a machined half-gearwheel with 60%-transparent adjacent numbers and curved crescent readout. */
export function MechanicalDialNav({
    sections,
    activeSection,
    onSelectSection,
}: {
    sections: readonly DialSectionItem[];
    activeSection: string;
    onSelectSection: (id: string) => void;
}) {
    const theme = useNexusStore((s) => s.theme);
    const isDark = theme === 'dark';

    const {
        rimRingPath,
        hubRingPath,
        crescentBackdropPath,
        crescentOuterEdgePath,
        crescentInnerEdgePath,
    } = useMemo(() => {
        const gearOuter = buildGearOuterPath(CX, CY, TEETH_COUNT, R_ROOT, R_TIP);
        const rimHole = buildCirclePath(CX, CY, R_RIM_INNER);
        const hubOuter = buildCirclePath(CX, CY, R_HUB_OUTER);
        const hubHole = buildCirclePath(CX, CY, R_HUB_INNER);
        return {
            rimRingPath: `${gearOuter} ${rimHole}`,
            hubRingPath: `${hubOuter} ${hubHole}`,
            // Trace top (234deg) counterclockwise down to bottom (126deg) so words read top-to-bottom facing inward.
            crescentBackdropPath: buildCrescentArcPath(CX, CY, R_CRESCENT, 234, 126, 0),
            crescentOuterEdgePath: buildCrescentArcPath(CX, CY, R_CRESCENT + 14, 234, 126, 0),
            crescentInnerEdgePath: buildCrescentArcPath(CX, CY, R_CRESCENT - 14, 234, 126, 0),
        };
    }, []);

    const activeIndex = Math.max(
        sections.findIndex((s) => s.id === activeSection),
        0
    );
    const activeItem = sections[activeIndex] ?? sections[0];
    // Rotate 54deg clockwise per page so active cog sits at 9 o'clock, before at +54deg, after at -54deg.
    const wheelRotation = activeIndex * DIAL_STEP_DEG;

    const stepPage = (delta: -1 | 1) => {
        const nextIdx = Math.min(Math.max(activeIndex + delta, 0), sections.length - 1);
        if (nextIdx !== activeIndex) {
            onSelectSection(sections[nextIdx].id);
        }
    };

    return (
        <nav
            aria-label="Overview sections"
            className="hidden xl:flex fixed right-0 top-1/2 -translate-y-1/2 z-30 items-center select-none"
        >
            {/* Half Gearwheel Container Cut Flush at Right Viewport Edge */}
            <div
                style={{ width: `${CONTAINER_W}px`, height: `${CONTAINER_H}px` }}
                className="relative overflow-hidden"
            >
                <svg
                    viewBox={`0 0 ${CONTAINER_W} ${CONTAINER_H}`}
                    className="absolute inset-0 w-full h-full pointer-events-none drop-shadow-[-8px_6px_16px_rgba(2,6,23,0.45)]"
                    aria-hidden="true"
                >
                    <defs>
                        <linearGradient id="gearMetalLight" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="#f1f5f9" />
                            <stop offset="35%" stopColor="#cbd5e1" />
                            <stop offset="68%" stopColor="#94a3b8" />
                            <stop offset="100%" stopColor="#64748b" />
                        </linearGradient>
                        <linearGradient id="gearMetalDark" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="#264796" />
                            <stop offset="40%" stopColor="#162b61" />
                            <stop offset="75%" stopColor="#0e1d45" />
                            <stop offset="100%" stopColor="#091330" />
                        </linearGradient>
                        <linearGradient id="spokeMetalLight" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#cbd5e1" />
                            <stop offset="50%" stopColor="#e2e8f0" />
                            <stop offset="100%" stopColor="#94a3b8" />
                        </linearGradient>
                        <linearGradient id="spokeMetalDark" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#1c3575" />
                            <stop offset="50%" stopColor="#254694" />
                            <stop offset="100%" stopColor="#10214d" />
                        </linearGradient>
                        <path id="crescentTextArc" d={crescentBackdropPath} fill="none" />
                    </defs>

                    {/* Rotating Gearwheel (Spokes + Outer Cogged Rim + Inner Hub Ring) */}
                    <g
                        style={{
                            transform: `rotate(${wheelRotation}deg)`,
                            transformOrigin: `${CX}px ${CY}px`,
                            transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
                        }}
                        className="transition-transform duration-500"
                    >
                        {/* 6 Sturdy Radial Spokes */}
                        {Array.from({ length: SPOKE_COUNT }).map((_, i) => {
                            const angle = (i * (360 / SPOKE_COUNT) * Math.PI) / 180;
                            const x1 = CX + Math.cos(angle) * (R_HUB_OUTER - 4);
                            const y1 = CY + Math.sin(angle) * (R_HUB_OUTER - 4);
                            const x2 = CX + Math.cos(angle) * (R_RIM_INNER + 4);
                            const y2 = CY + Math.sin(angle) * (R_RIM_INNER + 4);
                            return (
                                <g key={i}>
                                    <line
                                        x1={x1}
                                        y1={y1}
                                        x2={x2}
                                        y2={y2}
                                        stroke={isDark ? 'url(#spokeMetalDark)' : 'url(#spokeMetalLight)'}
                                        strokeWidth="22"
                                        strokeLinecap="butt"
                                    />
                                    <line
                                        x1={x1}
                                        y1={y1}
                                        x2={x2}
                                        y2={y2}
                                        stroke={isDark ? 'rgba(56,189,248,0.28)' : 'rgba(255,255,255,0.65)'}
                                        strokeWidth="2"
                                    />
                                </g>
                            );
                        })}

                        {/* Outer Spur-Gear Rim & Teeth */}
                        <path
                            d={rimRingPath}
                            fillRule="evenodd"
                            fill={isDark ? 'url(#gearMetalDark)' : 'url(#gearMetalLight)'}
                            stroke={isDark ? 'rgba(56, 189, 248, 0.5)' : 'rgba(71, 85, 105, 0.65)'}
                            strokeWidth="1.5"
                        />

                        {/* Machined Bevel Lip Along Inner Rim Edge */}
                        <circle
                            cx={CX}
                            cy={CY}
                            r={R_RIM_INNER + 4}
                            fill="none"
                            stroke={isDark ? 'rgba(147, 197, 253, 0.25)' : 'rgba(255, 255, 255, 0.6)'}
                            strokeWidth="1.2"
                        />

                        {/* Central Machined Hub Ring */}
                        <path
                            d={hubRingPath}
                            fillRule="evenodd"
                            fill={isDark ? 'url(#gearMetalDark)' : 'url(#gearMetalLight)'}
                            stroke={isDark ? 'rgba(56, 189, 248, 0.45)' : 'rgba(71, 85, 105, 0.6)'}
                            strokeWidth="1.5"
                        />
                        <circle
                            cx={CX}
                            cy={CY}
                            r={R_HUB_OUTER - 5}
                            fill="none"
                            stroke={isDark ? 'rgba(147, 197, 253, 0.22)' : 'rgba(255, 255, 255, 0.55)'}
                            strokeWidth="1"
                        />
                    </g>

                    {/* Curved Crescent Readout Ribbon Inside the Inner Wheel Channel */}
                    <path
                        d={crescentBackdropPath}
                        fill="none"
                        stroke={isDark ? 'rgba(7, 17, 46, 0.92)' : 'rgba(255, 255, 255, 0.92)'}
                        strokeWidth="28"
                        strokeLinecap="round"
                    />
                    <path
                        d={crescentBackdropPath}
                        fill="none"
                        stroke={isDark ? 'rgba(56, 189, 248, 0.42)' : 'rgba(37, 99, 235, 0.32)'}
                        strokeWidth="28"
                        strokeLinecap="round"
                        strokeDasharray="1 0"
                        opacity="0.25"
                    />
                    <path
                        d={crescentOuterEdgePath}
                        fill="none"
                        stroke={isDark ? 'rgba(56, 189, 248, 0.45)' : 'rgba(37, 99, 235, 0.35)'}
                        strokeWidth="1.2"
                    />
                    <path
                        d={crescentInnerEdgePath}
                        fill="none"
                        stroke={isDark ? 'rgba(56, 189, 248, 0.35)' : 'rgba(37, 99, 235, 0.25)'}
                        strokeWidth="1.2"
                    />

                    {/* Curved Active Section Name Following the Crescent Channel */}
                    <text
                        key={activeItem.id}
                        className="animate-dial-label font-mono font-extrabold uppercase tracking-[0.2em]"
                        fontSize="11.5"
                        dominantBaseline="central"
                        fill={isDark ? '#bae6fd' : '#1e3a8a'}
                    >
                        <textPath
                            href="#crescentTextArc"
                            startOffset="50%"
                            textAnchor="middle"
                        >
                            {activeItem.label}
                        </textPath>
                    </text>
                </svg>

                {/* Gear Rim Numbers: Before (-1) and After (+1) at 60% Transparent (opacity-40), Current at 100% */}
                <div
                    style={{
                        transform: `rotate(${wheelRotation}deg)`,
                        transformOrigin: `${CX}px ${CY}px`,
                        transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                    className="absolute inset-0 pointer-events-none transition-transform duration-500"
                >
                    {sections.map((sec, idx) => {
                        const angleDeg = -idx * DIAL_STEP_DEG;
                        const angleRad = ((180 + angleDeg) * Math.PI) / 180;
                        const x = CX + Math.cos(angleRad) * R_RIM_MID;
                        const y = CY + Math.sin(angleRad) * R_RIM_MID;
                        const offset = idx - activeIndex;
                        const isActive = offset === 0;
                        const isAdjacent = Math.abs(offset) === 1;

                        return (
                            <button
                                key={sec.id}
                                type="button"
                                onClick={() => onSelectSection(sec.id)}
                                disabled={!isActive && !isAdjacent}
                                title={sec.label}
                                style={{
                                    left: `${x}px`,
                                    top: `${y}px`,
                                    transform: `translate(-50%, -50%) rotate(${-wheelRotation}deg)`,
                                }}
                                className={`absolute w-8 h-8 rounded-full font-mono text-xs font-extrabold flex items-center justify-center border transition-all duration-300 ${
                                    isActive
                                        ? 'pointer-events-auto opacity-100 scale-115 bg-gradient-to-br from-blue-600 to-sky-400 dark:from-sky-400 dark:to-cyan-300 text-white dark:text-slate-950 border-white dark:border-sky-100 shadow-[0_0_16px_rgba(37,99,235,0.75)] dark:shadow-[0_0_20px_rgba(56,189,248,0.95)] cursor-pointer'
                                        : isAdjacent
                                            ? 'pointer-events-auto opacity-40 hover:opacity-75 scale-95 bg-white/85 dark:bg-[#0a1636]/90 text-slate-800 dark:text-blue-100 border-slate-400/75 dark:border-sky-400/45 hover:scale-105 cursor-pointer'
                                            : 'pointer-events-none opacity-0 scale-75'
                                }`}
                            >
                                0{idx + 1}
                            </button>
                        );
                    })}
                </div>

                {/* Compact Prev/Next Step Controls Inside Central Hub */}
                <div className="absolute right-2 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => stepPage(-1)}
                        disabled={activeIndex === 0}
                        aria-label="Previous section"
                        className="p-1 rounded-md bg-white/85 hover:bg-white dark:bg-[#0b183d]/90 dark:hover:bg-[#132963] border border-slate-300/80 dark:border-sky-400/30 text-slate-700 dark:text-sky-300 disabled:opacity-30 transition cursor-pointer disabled:cursor-default"
                    >
                        <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => stepPage(1)}
                        disabled={activeIndex === sections.length - 1}
                        aria-label="Next section"
                        className="p-1 rounded-md bg-white/85 hover:bg-white dark:bg-[#0b183d]/90 dark:hover:bg-[#132963] border border-slate-300/80 dark:border-sky-400/30 text-slate-700 dark:text-sky-300 disabled:opacity-30 transition cursor-pointer disabled:cursor-default"
                    >
                        <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>
        </nav>
    );
}
