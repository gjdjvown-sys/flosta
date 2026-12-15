import { useEffect, useRef } from 'react';

export interface StackEntry {
  id: string;
  close: () => void | boolean;
}

const stack: StackEntry[] = [];
let seq = 0;
let listenerAttached = false;
let currentHistoryDepth = 0;
let pendingSyntheticBacks = 0;
let reconcileScheduled = false;

function scheduleReconcile() {
  if (reconcileScheduled || typeof window === 'undefined') return;
  reconcileScheduled = true;
  queueMicrotask(() => {
    reconcileScheduled = false;
    const targetDepth = stack.length;
    const diff = targetDepth - currentHistoryDepth;
    if (diff > 0) {
      for (let i = 0; i < diff; i += 1) {
        currentHistoryDepth += 1;
        try {
          window.history.pushState(
            { ...(window.history.state || {}), flostaDepth: currentHistoryDepth },
            ''
          );
        } catch {
          // Ignore history pushState restriction in sandboxed frames
        }
      }
    } else if (diff < 0) {
      pendingSyntheticBacks += 1;
      currentHistoryDepth = targetDepth;
      try {
        window.history.go(diff);
      } catch {
        pendingSyntheticBacks = Math.max(0, pendingSyntheticBacks - 1);
      }
    }
  });
}

function ensurePopstateListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  listenerAttached = true;

  window.addEventListener('popstate', () => {
    if (pendingSyntheticBacks > 0) {
      pendingSyntheticBacks -= 1;
      return;
    }

    currentHistoryDepth = Math.max(0, currentHistoryDepth - 1);

    const top = stack.pop();
    if (!top) return;

    let shouldStayArmed = false;
    try {
      const result = top.close();
      if (result === false) {
        shouldStayArmed = true;
      }
    } finally {
      if (shouldStayArmed) {
        stack.push(top);
        scheduleReconcile();
      }
    }
  });
}

/**
 * Registers a LIFO overlay/modal/screen with browser & Android WebView history so
 * pressing the hardware Back button navigates step-by-step instead of exiting.
 * Uses a coalesced depth reconciler so simultaneous unmounts and mounts never
 * collide with asynchronous popstate events.
 */
export function useBackHandler(isOpen: boolean, onClose: () => void | boolean) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    ensurePopstateListener();

    const entryId = `flosta_back_${++seq}`;
    const entry: StackEntry = {
      id: entryId,
      close: () => onCloseRef.current(),
    };

    stack.push(entry);
    scheduleReconcile();

    return () => {
      const idx = stack.findIndex((e) => e.id === entryId);
      if (idx !== -1) {
        stack.splice(idx, 1);
        scheduleReconcile();
      }
    };
  }, [isOpen]);
}
