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
      'input, textarea, select, canvas, [contenteditable="true"], [data-no-ptr="true"], .fixed.inset-0'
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
  threshold = 64,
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
      refreshingRef.current = false;
      setRefreshing(false);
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
        return targetEl.scrollTop <= 1;
      }
      return (window.scrollY || document.documentElement.scrollTop || 0) <= 1;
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
      // Strictly require scrollTop <= 1 at touchstart AND no scrolled nested container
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

      if (!isAtTop() || hasScrolledVerticalAncestor(te.target, targetEl)) {
        resetGesture(true);
        return;
      }

      const dx = te.touches[0].clientX - startX;
      const dy = te.touches[0].clientY - startY;

      if (directionLocked === 'none') {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 12) return;
        if (Math.abs(dx) > Math.abs(dy) * 0.85 || dy <= 0 || !isAtTop()) {
          directionLocked = 'horizontal';
          resetGesture(true);
          return;
        }
        directionLocked = 'vertical';
      }

      if (directionLocked === 'vertical') {
        if (dy <= 12 || !isAtTop()) {
          if (dy <= 0 || !isAtTop()) {
            resetGesture(true);
          }
          return;
        }
        const effectivePull = Math.min(92, Math.round((dy - 12) * 0.56));
        if (effectivePull > 4 && te.cancelable) {
          te.preventDefault();
        }
        pullDistanceRef.current = effectivePull;
        setPullDistance(effectivePull);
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

      if (stillAtTop && finalDistance >= threshold && !refreshingRef.current) {
        refreshingRef.current = true;
        setRefreshing(true);
        pullDistanceRef.current = threshold;
        setPullDistance(threshold);

        try {
          await Promise.all([
            Promise.resolve(onRefreshRef.current?.()),
            new Promise((resolve) => setTimeout(resolve, 520)),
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
    isPulling: pullDistance > 6 || refreshing,
  };
}

interface PullToRefreshIndicatorProps {
  pullDistance: number;
  refreshing: boolean;
  threshold?: number;
  positioning?: 'fixed' | 'absolute' | 'inline';
  topOffsetClass?: string;
}

export function PullToRefreshIndicator({
  pullDistance,
  refreshing,
  threshold = 64,
  positioning = 'inline',
  topOffsetClass,
}: PullToRefreshIndicatorProps) {
  const isPulling = refreshing || pullDistance > 6;
  const progress = Math.min(1, pullDistance / threshold);
  const radius = 10.5;
  const circumference = 2 * Math.PI * radius;
  const dashLength = refreshing
    ? circumference * 0.72
    : circumference * Math.max(0.12, progress * 0.85);
  const rotation = refreshing ? 0 : progress * 260;

  if (positioning === 'inline') {
    const slotHeight = refreshing
      ? 54
      : isPulling
      ? Math.min(68, Math.round(pullDistance * 0.9))
      : 0;
    const scale = refreshing ? 1 : 0.68 + progress * 0.32;
    const opacity = refreshing ? 1 : Math.min(1, Math.max(0, (pullDistance - 6) / 36));
    const shouldAnimate = pullDistance === 0 || refreshing;

    return (
      <div
        className="w-full flex items-center justify-center overflow-hidden select-none shrink-0"
        style={{
          height: `${slotHeight}px`,
          opacity: slotHeight > 0 ? opacity : 0,
          transition: shouldAnimate
            ? 'height 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease-out'
            : 'none',
          pointerEvents: 'none',
        }}
        aria-live="polite"
        aria-label="تحديث المحتوى"
      >
        {slotHeight > 0 && (
          <div
            style={{ transform: `scale(${scale})` }}
            className="w-8 h-8 flex items-center justify-center"
          >
            <svg
              className={`w-7 h-7 ${refreshing ? 'animate-spin' : ''}`}
              viewBox="0 0 28 28"
              style={{
                transform: refreshing ? undefined : `rotate(${rotation}deg)`,
              }}
            >
              <circle
                cx="14"
                cy="14"
                r={radius}
                fill="none"
                className="stroke-zinc-200 dark:stroke-zinc-800"
                strokeWidth="2.2"
              />
              <circle
                cx="14"
                cy="14"
                r={radius}
                fill="none"
                className={
                  progress >= 1 || refreshing
                    ? 'stroke-[#0095F6]'
                    : 'stroke-zinc-600 dark:stroke-zinc-300'
                }
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeDasharray={`${dashLength} ${circumference}`}
                transform="rotate(-90 14 14)"
              />
            </svg>
          </div>
        )}
      </div>
    );
  }

  if (!isPulling) return null;

  const translateY = refreshing ? 20 : Math.max(0, Math.min(54, pullDistance * 0.48));
  const scale = refreshing ? 1 : 0.72 + progress * 0.28;
  const opacity = refreshing ? 1 : Math.min(1, progress * 1.15);
  const defaultTop = positioning === 'fixed' ? 'top-14' : 'top-3';

  return (
    <div
      className={`${positioning} left-1/2 -translate-x-1/2 ${topOffsetClass || defaultTop} z-40 select-none transition-transform duration-150`}
      style={{
        transform: `translate(-50%, ${translateY}px) scale(${scale})`,
        opacity,
        pointerEvents: 'none',
      }}
      aria-live="polite"
      aria-label="تحديث المحتوى"
    >
      <div className="w-10 h-10 rounded-full bg-white/95 dark:bg-zinc-900/95 border border-zinc-200 dark:border-zinc-700/80 shadow-[0_8px_24px_rgba(0,0,0,0.22)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.65)] backdrop-blur-md flex items-center justify-center">
        <svg
          className={`w-6 h-6 ${refreshing ? 'animate-spin' : ''}`}
          viewBox="0 0 28 28"
          style={{
            transform: refreshing ? undefined : `rotate(${rotation}deg)`,
          }}
        >
          <circle
            cx="14"
            cy="14"
            r={radius}
            fill="none"
            className="stroke-zinc-200 dark:stroke-white/15"
            strokeWidth="2.4"
          />
          <circle
            cx="14"
            cy="14"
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
            transform="rotate(-90 14 14)"
          />
        </svg>
      </div>
    </div>
  );
}
