import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let display = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(display) as { error?: string };
      if (parsed.error) display = parsed.error;
    } catch {
      // Plain error message
    }
    return { hasError: true, message: display };
  }

  public componentDidCatch(error: Error): void {
    console.error('RiseUp ErrorBoundary caught:', error);
  }

  public render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#06090F] px-6 py-12 text-[#F4F7FB]">
        <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#0D131D] p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FF4D2E]/15 text-[#FF4D2E]">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <h1 className="mt-5 font-display text-3xl font-bold tracking-tight">Something went wrong</h1>
          <p className="mt-3 text-sm leading-relaxed text-[#8FA0B8]">{this.state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[#C6FF00] px-6 text-sm font-semibold text-[#06090F] transition-transform active:scale-[0.98]"
          >
            <RotateCcw className="h-4 w-4" />
            Reload RiseUp
          </button>
        </div>
      </div>
    );
  }
}
