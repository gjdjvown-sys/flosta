import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class FlostaErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: unknown) {
    console.error('Flosta UI recovery boundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-[100dvh] w-screen bg-black text-zinc-100 flex flex-col items-center justify-center p-6 text-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#5B21B6] via-[#D91F88] to-[#F97316] flex items-center justify-center text-white text-2xl font-display font-extrabold shadow-xl">
            F
          </div>
          <div className="space-y-2 max-w-md">
            <h1 className="text-base font-display font-bold text-white">
              حدث خلل مؤقت في عرض الواجهة
            </h1>
            <p className="text-xs text-rose-400 font-mono bg-zinc-900 p-3 rounded-xl border border-zinc-800 break-all text-start max-h-40 overflow-y-auto">
              {this.state.error?.message || String(this.state.error)}
            </p>
            <p className="text-xs text-zinc-400 leading-relaxed">
              تم حماية التطبيق من التوقف. اضغط لإعادة تنشيط الشاشة فوراً.
            </p>
          </div>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, error: null })}
            className="px-5 h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-white text-xs font-bold transition-colors"
          >
            إعادة فتح الواجهة
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <FlostaErrorBoundary>
    <App />
  </FlostaErrorBoundary>
);
