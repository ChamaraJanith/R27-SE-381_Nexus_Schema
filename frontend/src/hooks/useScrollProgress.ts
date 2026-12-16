/**
 * Tracks vertical scroll position and normalized page scroll progress [0..1]
 * using requestAnimationFrame for smooth 60fps scroll-driven effects.
 */

import { useEffect, useState } from 'react';

export function useScrollProgress() {
    const [scrollState, setScrollState] = useState({ scrollY: 0, progress: 0 });

    useEffect(() => {
        let frameId = 0;

        const update = () => {
            frameId = 0;
            const y = window.scrollY || window.pageYOffset || 0;
            const maxScroll = Math.max(
                document.documentElement.scrollHeight - window.innerHeight,
                1
            );
            setScrollState({
                scrollY: y,
                progress: Math.min(Math.max(y / maxScroll, 0), 1),
            });
        };

        const handleScroll = () => {
            if (!frameId) {
                frameId = window.requestAnimationFrame(update);
            }
        };

        update();
        window.addEventListener('scroll', handleScroll, { passive: true });
        window.addEventListener('resize', handleScroll, { passive: true });
        return () => {
            window.removeEventListener('scroll', handleScroll);
            window.removeEventListener('resize', handleScroll);
            if (frameId) window.cancelAnimationFrame(frameId);
        };
    }, []);

    return scrollState;
}
