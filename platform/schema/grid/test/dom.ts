import { vi } from 'vitest'

export function mockViewport(width: number) {
  class Observer implements ResizeObserver {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element) {
      const rect = {
        width,
        height: 640,
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: 640,
        right: width,
        toJSON() {
          return {}
        },
      }
      this.callback([{ target, contentRect: rect } as ResizeObserverEntry], this)
    }
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', Observer)
}

export function mockGridScrollport() {
  Element.prototype.getBoundingClientRect = function () {
    const element = this as HTMLElement
    const height = element.classList?.contains('lmtq-grid-scroll') ? 400 : 36
    return {
      width: 900,
      height,
      top: 0,
      left: 0,
      bottom: height,
      right: 900,
      x: 0,
      y: 0,
      toJSON() {
        return {}
      },
    }
  }
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get() {
      return (this as HTMLElement).classList?.contains('lmtq-grid-scroll') ? 400 : 36
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() {
      return 900
    },
  })
  const current = globalThis.ResizeObserver as (typeof ResizeObserver & { isStub?: boolean }) | undefined
  if (current === undefined || current.isStub) mockViewport(900)
}
