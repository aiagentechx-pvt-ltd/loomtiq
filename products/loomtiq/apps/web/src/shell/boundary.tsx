import { Component, type ReactNode } from 'react';
import { UnexpectedError } from '@loomtiq/ui/shell';

export class ShellError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = 'ShellError';
    this.code = code;
  }
}

interface BoundaryState {
  code: string | null;
}

/**
 * Catches a screen that throws while rendering and shows the error panel in its place. A new
 * `resetKey` (the route's path) clears the panel, so moving to another screen shows that screen;
 * the screen is not remounted on an ordinary move within it.
 */
export class OutletBoundary extends Component<
  { children: ReactNode; resetKey: string },
  BoundaryState
> {
  override state: BoundaryState = { code: null };

  override componentDidUpdate(previous: Readonly<{ resetKey: string }>): void {
    if (this.state.code !== null && previous.resetKey !== this.props.resetKey) {
      this.setState({ code: null });
    }
  }

  static getDerivedStateFromError(error: unknown): BoundaryState {
    if (error instanceof ShellError) {
      return { code: error.code };
    }
    return { code: 'SHELL-001' };
  }

  override render(): ReactNode {
    if (this.state.code) {
      return <UnexpectedError code={this.state.code} />;
    }
    return this.props.children;
  }
}
