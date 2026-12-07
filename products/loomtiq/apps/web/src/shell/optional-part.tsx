import { Component, type ReactNode } from 'react';

interface OptionalPartState {
  failed: boolean;
}

/**
 * Draws nothing when a courtesy part of the shell fails to render or load, so the error never
 * reaches the router and replaces the whole shell. Handling, not swallowing: the part is only a
 * courtesy, and the idle clock and the server's own idle limit still end the session, so the
 * person loses nothing but the countdown. It has no reset: the parent unmounts the part when it
 * is no longer needed, and a new mount gets a new boundary. Never wrap a part that guards the
 * shell, such as the lock screen.
 */
export class OptionalPart extends Component<{ children: ReactNode }, OptionalPartState> {
  override state: OptionalPartState = { failed: false };

  static getDerivedStateFromError(): OptionalPartState {
    return { failed: true };
  }

  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}
