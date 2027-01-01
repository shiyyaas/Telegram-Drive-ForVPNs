import { Component, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
    children: ReactNode;
}

interface State {
    hasError: boolean;
    error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
    constructor(props: Props) {
        super(props);
        this.state = { hasError: false, error: null };
    }

    static getDerivedStateFromError(error: Error): State {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
        console.error('ErrorBoundary caught an error:', error, errorInfo);
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="h-screen w-screen flex items-center justify-center bg-telegram-bg p-6">
                    <div className="max-w-sm w-full bg-telegram-surface border border-telegram-border rounded-xl p-6 text-center shadow-2xl space-y-4">
                        <div className="w-12 h-12 mx-auto rounded-xl bg-telegram-danger/10 text-telegram-danger flex items-center justify-center">
                            <AlertTriangle className="w-6 h-6" />
                        </div>
                        <div>
                            <h1 className="text-sm font-semibold text-telegram-text">Unexpected Error</h1>
                            <p className="text-xs text-telegram-subtext mt-1">
                                The interface encountered a runtime error. Reload to recover.
                            </p>
                        </div>

                        {this.state.error && (
                            <details className="text-left">
                                <summary className="text-[11px] text-telegram-subtext cursor-pointer hover:text-telegram-text">
                                    Technical details
                                </summary>
                                <pre className="mt-2 p-2.5 bg-telegram-elevated border border-telegram-border rounded-md text-[11px] font-mono text-telegram-danger overflow-auto max-h-32">
                                    {this.state.error.message}
                                </pre>
                            </details>
                        )}

                        <button
                            type="button"
                            onClick={() => window.location.reload()}
                            className="btn-primary h-9 px-4 rounded-md text-xs font-medium inline-flex items-center gap-2"
                        >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Reload Application
                        </button>
                    </div>
                </div>
            );
        }
        return this.props.children;
    }
}
