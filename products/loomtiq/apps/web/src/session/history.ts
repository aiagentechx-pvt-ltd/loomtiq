function persisted(event: Event): boolean {
  return 'persisted' in event && event.persisted === true;
}

/** Blank a back-forward cache snapshot, then mount a fresh tree that refetches the session. */
export function bindPageCache(
  root: HTMLElement,
  hooks: { clear: () => void; mount: () => void },
): () => void {
  const onHide = (event: Event) => {
    if (!persisted(event)) {
      return;
    }
    hooks.clear();
    root.replaceChildren();
  };
  const onShow = (event: Event) => {
    if (!persisted(event)) {
      return;
    }
    hooks.clear();
    hooks.mount();
  };
  window.addEventListener('pagehide', onHide);
  window.addEventListener('pageshow', onShow);
  return () => {
    window.removeEventListener('pagehide', onHide);
    window.removeEventListener('pageshow', onShow);
  };
}
