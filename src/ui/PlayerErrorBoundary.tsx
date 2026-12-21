import { Component, type ReactNode } from 'react';

/**
 * Last-resort safety net for the player subtree. If a render/commit throws while
 * playing (a rare native-recovery edge, a bad status shape, etc.), React would
 * otherwise unmount the WHOLE tree to a blank screen — the founder's "recovery
 * closes the entire app" report, which for live TV means re-finding the channel.
 *
 * Instead we CATCH it and bounce back to browse (exactly what pressing Back does:
 * mode='browse' + player.stop()), so the app survives and the user can re-enter.
 * The native listener guards + the close-before-open state check upstream already
 * stop the common native crash; this covers the React-side render crash.
 */
export class PlayerErrorBoundary extends Component<
  { onRecover: () => void; children: ReactNode },
  { crashed: boolean }
> {
  state = { crashed: false };

  static getDerivedStateFromError(): { crashed: boolean } {
    return { crashed: true };
  }

  componentDidCatch(err: unknown): void {
    try { console.warn('player subtree crashed — recovering to browse:', err); } catch { /* noop */ }
    // Defer: recover (which setState's the parent to browse) must not run during this
    // commit. Once the parent flips to browse, this boundary unmounts anyway.
    setTimeout(() => {
      try { this.props.onRecover(); } catch { /* noop */ }
      try { this.setState({ crashed: false }); } catch { /* noop */ }
    }, 0);
  }

  render(): ReactNode {
    // Brief blank while onRecover switches the parent to the browse screen.
    if (this.state.crashed) return null;
    return this.props.children;
  }
}
