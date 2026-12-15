import React, { useEffect, useRef, useState } from 'react';

interface UsePullToRefreshOptions {
  containerRef?: React.RefObject<HTMLElement | null>;
  enabled?: boolean;
  threshold?: number;
  onRefresh?: () => Promise<void> | void;
  attachKey?: unknown;
}

function isIgnoredGestureTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'input, textarea, select, canvas, [contenteditable="true"], [data-no-ptr="true"]'
    )
  );
}

function hasScrolledVerticalAncestor(
  target: EventTarget | null,
  boundary: HTMLElement | null
): boolean {
  if (!(target instanceof Element)) return false;
  let el: HTMLElement | null = target instanceof HTMLElement ? target : target.parentElement;
  while (el && el !== boundary && el !== document.body && el !== document.documentElement) {
    if (el.scrollTop > 0) {
      const style = window.getComputedStyle(el);
      if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
        return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

export function usePullToRefresh({
  containerRef,
  enabled = true,
  threshold = 80,
  onRefresh,
  attachKey,
}: UsePullToRefreshOptions) {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const pullDistanceRef = useRef(0);
  const refreshingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!enabled) {
      pullDistanceRef.current = 0;
      setPullDistance(0);
      return;
    }

    const targetEl = containerRef ? containerRef.current : null;
    if (containerRef && !targetEl) {
      return;
    }

    const listenerTarget: HTMLElement | Window = targetEl || window;

    let startX = 0;
    let startY = 0;
    let eligible = false;
    let directionLocked: 'none' | 'vertical' | 'horizontal' = 'none';

    const isAtTop = () => {
      if (targetEl) {
        return targetEl.scrollTop <= 0;
      }
      return (window.scrollY || document.documentElement.scrollTop || 0) <= 0;
    };

    const resetGesture = (permanentlyCancel = true) => {
      if (permanentlyCancel) {
        eligible = false;
        directionLocked = 'none';
      }
      if (!refreshingRef.current) {
        pullDistanceRef.current = 0;
        setPullDistance(0);
      }
    };

    const handleTouchStart = (e: Event) => {
      const te = e as TouchEvent;
      if (refreshingRef.current || te.touches.length !== 1) {
        eligible = false;
        return;
      }
      if (isIgnoredGestureTarget(te.target)) {
        eligible = false;
        return;
      }
      // Strictly require scrollTop <= 0 at touchstart AND no scrolled nested container
      if (!isAtTop() || hasScrolledVerticalAncestor(te.target, targetEl)) {
        eligible = false;
        directionLocked = 'none';
        pullDistanceRef.current = 0;
        setPullDistance(0);
        return;
      }
      startX = te.touches[0].clientX;
      startY = te.touches[0].clientY;
      eligible = true;
      directionLocked = 'none';
    };

    const handleTouchMove = (e: Event) => {
      const te = e as TouchEvent;
      if (!eligible || refreshingRef.current) return;
      if (te.touches.length !== 1) {
        resetGesture(true);
        return;
      }

      // If user scrolled down or scrollTop is no longer <= 0, immediately abort PTR and allow natural scrolling
      if (!isAtTop() || hasScrolledVerticalAncestor(te.target, targetEl)) {
        resetGesture(true);
        return;
      }

      const dx = te.touches[0].clientX - startX;
      const dy = te.touches[0].clientY - startY;

      if (directionLocked === 'none') {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dx) > Math.abs(dy) * 0.9 || dy <= 0 || !isAtTop()) {
          directionLocked = 'horizontal';
          resetGesture(true);
          return;
        }
        directionLocked = 'vertical';
      }

      if (directionLocked === 'vertical') {
        if (dy <= 0 || !isAtTop()) {
          resetGesture(true);
          return;
        }
        const rawPull = Math.min(130, Math.round(dy));
        if (rawPull > 8 && te.cancelable) {
          te.preventDefault();
        }
        pullDistanceRef.current = rawPull;
        setPullDistance(rawPull);
      }
    };

    const handleTouchEnd = async () => {
      if (!eligible) {
        resetGesture(true);
        return;
      }
      const finalDistance = pullDistanceRef.current;
      const stillAtTop = isAtTop();
      eligible = false;
      directionLocked = 'none';

      if (stillAtTop && finalDistance > threshold && !refreshingRef.current) {
        refreshingRef.current = true;
        setRefreshing(true);
        pullDistanceRef.current = threshold;
        setPullDistance(threshold);

        try {
          await Promise.all([
            Promise.resolve(onRefreshRef.current?.()),
            new Promise((resolve) => setTimeout(resolve, 480)),
          ]);
        } catch (err) {
          console.error('Pull-to-refresh error:', err);
        } finally {
          refreshingRef.current = false;
          if (mountedRef.current) {
            setRefreshing(false);
            pullDistanceRef.current = 0;
            setPullDistance(0);
          }
        }
      } else {
        pullDistanceRef.current = 0;
        setPullDistance(0);
      }
    };

    const handleTouchCancel = () => resetGesture(true);

    listenerTarget.addEventListener('touchstart', handleTouchStart, { passive: true });
    listenerTarget.addEventListener('touchmove', handleTouchMove, { passive: false });
    listenerTarget.addEventListener('touchend', handleTouchEnd, { passive: true });
    listenerTarget.addEventListener('touchcancel', handleTouchCancel, { passive: true });

    return () => {
      listenerTarget.removeEventListener('touchstart', handleTouchStart);
      listenerTarget.removeEventListener('touchmove', handleTouchMove);
      listenerTarget.removeEventListener('touchend', handleTouchEnd);
      listenerTarget.removeEventListener('touchcancel', handleTouchCancel);
    };
  }, [enabled, threshold, containerRef, attachKey]);

  return {
    pullDistance,
    refreshing,
    isPulling: pullDistance > 8 || refreshing,
  };
}

interface PullToRefreshIndicatorProps {
  pullDistance: number;
  refreshing: boolean;
  threshold?: number;
  positioning?: 'fixed' | 'absolute';
  topOffsetClass?: string;
}

export function PullToRefreshIndicator({
  pullDistance,
  refreshing,
  threshold = 80,
  positioning = 'fixed',
  topOffsetClass,
}: PullToRefreshIndicatorProps) {
  const visible = refreshing || pullDistance > 8;

  const progress = Math.min(1, pullDistance / threshold);
  const translateY = refreshing ? 20 : Math.max(0, Math.min(54, pullDistance * 0.48));
  const scale = refreshing ? 1 : 0.72 + progress * 0.28;
  const opacity = refreshing ? 1 : Math.min(1, progress * 1.15);

  const radius = 9.5;
  const circumference = 2 * Math.PI * radius;
  const dashLength = refreshing
    ? circumference * 0.72
    : circumference * Math.max(0.14, progress * 0.85);
  const rotation = refreshing ? 0 : progress * 240;

  const defaultTop = positioning === 'fixed' ? 'top-14' : 'top-3';

  return (
    <div
      className={`${positioning} left-1/2 -translate-x-1/2 ${topOffsetClass || defaultTop} z-40 select-none transition-all duration-150`}
      style={
        visible
          ? {
              transform: `translate(-50%, ${translateY}px) scale(${scale})`,
              opacity,
              visibility: 'visible',
              pointerEvents: 'none',
              height: 'auto',
              overflow: 'visible',
            }
          : {
              opacity: 0,
              visibility: 'hidden',
              height: 0,
              overflow: 'hidden',
              pointerEvents: 'none',
              transform: 'translate(-50%, 0) scale(0.5)',
            }
      }
      aria-live="polite"
      aria-label="تحديث المحتوى"
    >
      <div className="w-10 h-10 rounded-full bg-white/95 dark:bg-zinc-900/95 border border-zinc-200 dark:border-zinc-700/80 shadow-[0_8px_24px_rgba(0,0,0,0.22)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.65)] backdrop-blur-md flex items-center justify-center">
        <svg
          className={`w-6 h-6 ${refreshing ? 'animate-spin' : ''}`}
          viewBox="0 0 24 24"
          style={{
            transform: refreshing ? undefined : `rotate(${rotation}deg)`,
          }}
        >
          <circle
            cx="12"
            cy="12"
            r={radius}
            fill="none"
            className="stroke-zinc-200 dark:stroke-white/15"
            strokeWidth="2.4"
          />
          <circle
            cx="12"
            cy="12"
            r={radius}
            fill="none"
            className={
              progress >= 1 || refreshing
                ? 'stroke-[#0095F6]'
                : 'stroke-zinc-800 dark:stroke-white'
            }
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeDasharray={`${dashLength} ${circumference}`}
            transform="rotate(-90 12 12)"
          />
        </svg>
      </div>
    </div>
  );
}
