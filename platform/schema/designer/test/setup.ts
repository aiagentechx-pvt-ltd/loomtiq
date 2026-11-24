// jsdom has no ResizeObserver, and antd 6 reads it through its resize wrapper.
// Tests that need observer callbacks stub their own with vi.stubGlobal.
if (typeof window !== 'undefined' && typeof globalThis.ResizeObserver === 'undefined') {
  class ResizeObserverStub implements ResizeObserver {
    static readonly isStub = true
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = ResizeObserverStub
}

if (typeof window !== 'undefined') {
  // Large fixtures and shared CI machines are slower than the one-second default.
  const { configure } = await import('@testing-library/react')
  configure({ asyncUtilTimeout: 10_000 })
}

export {}
