import { bindPageCache } from './history';

function transition(type: string, persisted: boolean): Event {
  const event = new Event(type);
  Object.defineProperty(event, 'persisted', { value: persisted });
  return event;
}

describe('back-forward cache', () => {
  it('blanks a persisted page and remounts on restore', () => {
    const root = document.createElement('div');
    root.textContent = 'Organisation';
    const clear = vi.fn();
    const mount = vi.fn();
    const unbind = bindPageCache(root, { clear, mount });
    window.dispatchEvent(transition('pagehide', false));
    expect(root.textContent).toBe('Organisation');
    expect(clear).not.toHaveBeenCalled();
    window.dispatchEvent(transition('pagehide', true));
    expect(root.childNodes).toHaveLength(0);
    expect(clear).toHaveBeenCalledTimes(1);
    window.dispatchEvent(transition('pageshow', true));
    expect(clear).toHaveBeenCalledTimes(2);
    expect(mount).toHaveBeenCalledTimes(1);
    unbind();
  });
});
