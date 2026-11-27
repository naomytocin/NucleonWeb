import React from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import StateButton from './StateButton';

/**
 * ErrorBoundary — React error boundary for the NucleonWeb control room.
 *
 * Wraps the entire application. If any child throws during render or in a
 * lifecycle method, the boundary catches it, reports it via `onError`
 * (and `componentDidCatch` logging), and renders a hardened fallback panel
 * instead of unmounting the whole control room. A RETRY control resets the
 * boundary so children can remount.
 */
export interface ErrorBoundaryProps {
  children: ReactNode;
  /** Optional fallback renderer; receives the caught error and a reset callback. */
  fallback?: (error: Error, reset: () => void) => ReactNode;
  /** Optional notification hook invoked when an error is caught. */
  onError?: (error: Error, info: ErrorInfo) => void;
}

export interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Surface the failure in the console for diagnostics; never rethrow.
    console.error('[ErrorBoundary] Uncaught render error:', error, info);
    this.props.onError?.(error, info);
  }

  reset = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (error) {
      if (this.props.fallback) {
        return this.props.fallback(error, this.reset);
      }
      return (
        <div
          role="alert"
          className="h-screen w-screen overflow-hidden flex flex-col items-center justify-center gap-4 bg-[#09090b] text-zinc-100 select-none p-6 min-h-0 min-w-0"
        >
          <div className="border border-red-500/70 bg-red-950/60 rounded px-6 py-4 max-w-xl w-full">
            <div className="text-red-300 font-mono text-sm tracking-widest mb-2">
              CONTROL ROOM FAULT — RENDER ERROR
            </div>
            <div className="text-zinc-300 font-mono text-xs break-words whitespace-pre-wrap">
              {error.message || String(error)}
            </div>
          </div>
          <StateButton label="RETRY — REMOUNT CONTROL ROOM" state="off" onClick={this.reset} />
        </div>
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
