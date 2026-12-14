import { useEffect, useRef } from 'react';

export interface StackEntry {
  id: string;
  close: () => void | boolean;
}

const stack: StackEntry[] = [];
let seq = 0;
let listenerAttached = false;
let closingFromPopstateId: string | null = null;

function ensurePopstateListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  listenerAttached = true;

  window.addEventListener('popstate', () => {
    const top = stack.pop();
    if (!top) return;
    closingFromPopstateId = top.id;
    let shouldStayArmed = false;
    try {
      const result = top.close();
      if (result === false) {
        shouldStayArmed = true;
      }
    } finally {
      if (shouldStayArmed) {
        stack.push(top);
        try {
          window.history.pushState(
            { ...(window.history.state || {}), flostaBackId: top.id },
            ''
          );
        } catch {
          // Ignore history pushState restriction in sandboxed frames
        }
        closingFromPopstateId = null;
      } else {
        window.setTimeout(() => {
          if (closingFromPopstateId === top.id) {
            closingFromPopstateId = null;
          }
        }, 0);
      }
    }
  });
}

/**
 * Registers a LIFO overlay/modal with browser/Android WebView history so pressing
 * the hardware Back button closes only the topmost active layer step-by-step.
 * Returning `false` from `onClose` re-arms the guard in-place without popping out.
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
    try {
      window.history.pushState(
        { ...(window.history.state || {}), flostaBackId: entryId },
        ''
      );
    } catch {
      // Ignore history pushState restriction in sandboxed frames
    }

    return () => {
      const idx = stack.findIndex((e) => e.id === entryId);
      if (idx !== -1) {
        stack.splice(idx, 1);
        if (
          closingFromPopstateId !== entryId &&
          window.history.state?.flostaBackId === entryId
        ) {
          try {
            window.history.back();
          } catch {
            // Ignore history back error
          }
        }
      }
    };
  }, [isOpen]);
}
