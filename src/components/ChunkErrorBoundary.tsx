import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

interface ChunkErrorBoundaryProps {
  children: React.ReactNode;
  variant?: 'light' | 'dark' | 'inline';
  resetKey?: string;
}

interface ChunkErrorBoundaryState {
  hasError: boolean;
}

export class ChunkErrorBoundary extends React.Component<
  ChunkErrorBoundaryProps,
  ChunkErrorBoundaryState
> {
  state: ChunkErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ChunkErrorBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: ChunkErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { variant = 'light' } = this.props;

    if (variant === 'inline') {
      return null;
    }

    const isDark = variant === 'dark';

    return (
      <div
        className={`min-h-[60vh] flex flex-col items-center justify-center px-6 py-20 text-center ${
          isDark ? 'bg-[#071A2B] text-white' : 'bg-[#F7F8FA] text-[#071A2B]'
        }`}
      >
        <div
          className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-4 ${
            isDark ? 'bg-white/10 text-[#EF233C]' : 'bg-red-50 text-[#EF233C]'
          }`}
        >
          <AlertCircle className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-extrabold tracking-tight mb-2">
          Unable to Load Page Module
        </h2>
        <p
          className={`text-sm max-w-md mb-6 ${
            isDark ? 'text-gray-300' : 'text-gray-600'
          }`}
        >
          Your connection interrupted loading this section. Check your network and try again.
        </p>
        <button
          type="button"
          onClick={this.handleRetry}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#EF233C] hover:bg-[#d91b32] text-white text-xs font-bold uppercase tracking-wider transition cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Retry</span>
        </button>
      </div>
    );
  }
}
