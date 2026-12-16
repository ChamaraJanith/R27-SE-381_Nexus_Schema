/**
 * Reusable motion, scroll-reveal, upward letter-flow, spotlight glass card,
 * and pop-up modal primitives for the NEXUS Overview.
 */

import { useEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { X } from 'lucide-react';

export type RevealVariant = 'pop' | 'slide-up' | 'slide-left' | 'slide-right' | 'zoom';

const HIDDEN_TRANSFORMS: Record<RevealVariant, string> = {
    pop: 'opacity-0 translate-y-10 scale-[0.91] blur-[4px]',
    'slide-up': 'opacity-0 translate-y-10 scale-[0.97]',
    'slide-left': 'opacity-0 -translate-x-10 scale-[0.95]',
    'slide-right': 'opacity-0 translate-x-10 scale-[0.95]',
    zoom: 'opacity-0 scale-[0.86] blur-[4px]',
};

const VISIBLE_TRANSFORM = 'opacity-100 translate-y-0 translate-x-0 scale-100 blur-0';

/**
 * Scroll-reactive container that pops cards into view with spring physics as the user scrolls.
 * Resets only when scrolled below the viewport so re-scrolling down replays the effect smoothly.
 */
export function ScrollRevealCard({
    children,
    delay = 0,
    variant = 'pop',
    className = '',
    replayOnScroll = true,
}: {
    children: ReactNode;
    delay?: number;
    variant?: RevealVariant;
    className?: string;
    replayOnScroll?: boolean;
}) {
    const ref = useRef<HTMLDivElement | null>(null);
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        const el = ref.current;
        if (!el) return;

        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) {
                    setVisible(true);
                } else if (replayOnScroll && entry.boundingClientRect.top > window.innerHeight * 0.96) {
                    setVisible(false);
                }
            },
            { threshold: 0.14, rootMargin: '0px 0px -24px 0px' }
        );

        observer.observe(el);
        return () => observer.disconnect();
    }, [replayOnScroll]);

    return (
        <div ref={ref} className={className}>
            <div
                style={{
                    transitionDelay: `${visible ? delay : 0}ms`,
                    transitionTimingFunction: 'cubic-bezier(0.22, 1.28, 0.36, 1)',
                }}
                className={`h-full transition-all duration-700 will-change-transform ${
                    visible ? VISIBLE_TRANSFORM : HIDDEN_TRANSFORMS[variant]
                }`}
            >
                {children}
            </div>
        </div>
    );
}

/**
 * Text/letter reveal wrapper that flows headings, labels, and paragraphs upwards smoothly on scroll.
 * Attaches the IntersectionObserver ref to the un-transformed outer wrapper so short headings never clip or miss intersection.
 */
export function ScrollFlowText({
    children,
    delay = 0,
    className = '',
}: {
    children: ReactNode;
    delay?: number;
    className?: string;
}) {
    const ref = useRef<HTMLDivElement | null>(null);
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        const el = ref.current;
        if (!el) return;

        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) {
                    setVisible(true);
                } else if (entry.boundingClientRect.top > window.innerHeight * 0.98) {
                    setVisible(false);
                }
            },
            { threshold: 0.01 }
        );

        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    return (
        <div ref={ref} className={className}>
            <div
                style={{
                    transitionDelay: `${visible ? delay : 0}ms`,
                    transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
                }}
                className={`transition-all duration-700 will-change-transform ${
                    visible
                        ? 'opacity-100 translate-y-0 blur-0'
                        : 'opacity-0 translate-y-6 blur-[2px]'
                }`}
            >
                {children}
            </div>
        </div>
    );
}

/**
 * Frosted glass card with interactive cursor-tracking spotlight illumination.
 */
export function SpotlightCard({
    children,
    className = '',
    onClick,
}: {
    children: ReactNode;
    className?: string;
    onClick?: () => void;
}) {
    const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        e.currentTarget.style.setProperty('--mouse-x', `${x}px`);
        e.currentTarget.style.setProperty('--mouse-y', `${y}px`);
    };

    return (
        <div
            onMouseMove={handleMouseMove}
            onClick={onClick}
            role={onClick ? 'button' : undefined}
            tabIndex={onClick ? 0 : undefined}
            onKeyDown={
                onClick
                    ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onClick();
                          }
                      }
                    : undefined
            }
            className={`nexus-glass nexus-spotlight-card rounded-2xl ${
                onClick ? 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400' : ''
            } ${className}`}
        >
            {children}
        </div>
    );
}

/**
 * Centered spring pop-up modal with blurred dark glass backdrop and Escape-to-close support.
 */
export function FlowPopupModal({
    open,
    onClose,
    title,
    subtitle,
    badge,
    children,
}: {
    open: boolean;
    onClose: () => void;
    title: string;
    subtitle?: string;
    badge?: string;
    children: ReactNode;
}) {
    useEffect(() => {
        if (!open) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [open, onClose]);

    if (!open) return null;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 animate-backdrop-fade bg-slate-950/75 backdrop-blur-md"
            onClick={onClose}
            role="dialog"
            aria-modal="true"
            aria-label={title}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="animate-modal-pop w-full max-w-2xl nexus-glass rounded-3xl border border-teal-400/25 shadow-[0_32px_90px_-15px_rgba(20,184,166,0.3)] overflow-hidden"
            >
                <div className="px-6 py-5 border-b border-slate-800/80 flex items-start justify-between gap-4 bg-gradient-to-r from-teal-500/10 via-sky-500/5 to-purple-500/10">
                    <div>
                        {badge && (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wider bg-teal-500/15 text-teal-300 border border-teal-500/30 mb-2">
                                {badge}
                            </span>
                        )}
                        <h3 className="text-lg sm:text-xl font-bold text-white">{title}</h3>
                        {subtitle && <p className="text-xs sm:text-sm text-slate-400 mt-1">{subtitle}</p>}
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close pop-up"
                        className="p-2 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 text-slate-400 hover:text-white transition cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="p-6 max-h-[75vh] overflow-y-auto">{children}</div>
            </div>
        </div>
    );
}
