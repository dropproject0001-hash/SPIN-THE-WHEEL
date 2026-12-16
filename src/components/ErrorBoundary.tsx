import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected application error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#071910] text-[#FAF3E0] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#0C2618] border border-[#D4AF37]/30 rounded-xl p-6 space-y-4">
            <h2 className="text-xl font-display font-bold text-[#D4AF37]">
              System Safeguard Triggered
            </h2>
            <p className="text-sm text-[#B7C4BA] leading-relaxed">
              An operation could not be completed. Your existing records remain safe.
            </p>
            <pre className="text-xs font-mono bg-[#071910] border border-[#1D4A31] rounded-lg p-3 overflow-auto max-h-48 text-[#FAF3E0]/80">
              {this.state.message}
            </pre>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-sm font-semibold hover:bg-[#E5C158] transition-colors cursor-pointer"
            >
              Return to Workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
