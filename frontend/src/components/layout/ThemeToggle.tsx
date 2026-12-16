/**
 * Neumorphic single-button Light/Dark theme pill switch.
 * Displays a left-aligned Sun knob with "LIGHT MODE" when light,
 * and a right-aligned Moon-and-stars knob with "DARK MODE" when dark.
 */

import { useNexusStore } from '../../store/useNexusStore';

/** Interactive pill switch toggling global Light and Dark mode. */
export function ThemeToggle() {
    const theme = useNexusStore((s) => s.theme);
    const toggleTheme = useNexusStore((s) => s.toggleTheme);
    const isDark = theme === 'dark';

    return (
        <button
            type="button"
            role="switch"
            aria-checked={isDark}
            aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            onClick={toggleTheme}
            className={`relative inline-flex items-center h-9 w-[108px] rounded-full p-1 transition-all duration-300 cursor-pointer shrink-0 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                isDark
                    ? 'bg-[#232b3b] border border-slate-600/40 shadow-[inset_0_2px_6px_rgba(2,6,23,0.75),0_1px_0_rgba(255,255,255,0.08)]'
                    : 'bg-[#dde3ec] border border-white/90 shadow-[inset_0_2px_6px_rgba(100,116,139,0.28),0_1px_2px_rgba(255,255,255,0.95)]'
            }`}
        >
            {/* Mode label positioned opposite the sliding knob */}
            <span
                className={`w-full text-[9px] font-extrabold uppercase tracking-[0.08em] leading-[1.08] transition-all duration-300 ${
                    isDark
                        ? 'text-left pl-3 pr-8 text-[#8f9bb0]'
                        : 'text-right pr-3 pl-8 text-[#727f94]'
                }`}
            >
                {isDark ? 'DARK' : 'LIGHT'}
                <br />
                MODE
            </span>

            {/* Sliding circular knob with Sun (light) or Crescent Moon + stars (dark) */}
            <span
                className={`absolute top-1 left-1 w-7 h-7 rounded-full flex items-center justify-center transition-all duration-300 ease-[cubic-bezier(0.22,1.28,0.36,1)] ${
                    isDark
                        ? 'translate-x-[70px] bg-gradient-to-br from-[#7b879e] to-[#566278] text-slate-200 shadow-[0_3px_8px_rgba(2,6,23,0.55),inset_0_1px_0_rgba(255,255,255,0.25)]'
                        : 'translate-x-0 bg-gradient-to-br from-white to-[#f1f5f9] text-[#8d99ae] shadow-[0_3px_8px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,1)]'
                }`}
            >
                {isDark ? (
                    <svg
                        viewBox="0 0 24 24"
                        className="w-4 h-4"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    >
                        <path d="M18.5 14.5A6.5 6.5 0 0 1 9.5 5.5a6.5 6.5 0 1 0 9 9Z" />
                        <path d="M16.5 5.5v2M15.5 6.5h2" />
                        <circle cx="19.5" cy="9.5" r="0.6" fill="currentColor" stroke="none" />
                    </svg>
                ) : (
                    <svg
                        viewBox="0 0 24 24"
                        className="w-4 h-4"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    >
                        <circle cx="12" cy="12" r="4" />
                        <path d="M12 3v2M12 19v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M3 12h2M19 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
                    </svg>
                )}
            </span>
        </button>
    );
}
