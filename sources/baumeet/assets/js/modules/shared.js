// Shared browser capabilities. Native content never depends on initialization.
export const plainClick = event => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.defaultPrevented;

export function createMotion(doc, win) {
  const media = win.matchMedia('(prefers-reduced-motion: reduce)');
  return { media, allowed: () => !media.matches && doc.documentElement.dataset.motion !== 'off' };
}

export function onFrame(win, callback) {
  let pending = false;
  return () => {
    if (pending) return;
    pending = true;
    win.requestAnimationFrame(() => { pending = false; callback(); });
  };
}

export function focusWithoutScroll(element) { element?.focus({ preventScroll: true }); }
