import { useState, useEffect } from "react";
import { api } from "../services/api";
import { motion, AnimatePresence } from "framer-motion";
import {
    Phone, Key, Lock, ArrowRight, Sun, Moon, HelpCircle, ExternalLink, X, Globe, ShieldCheck, AlertCircle
} from "lucide-react";
import { load } from '../utils/store';
import { useTheme } from '../context/ThemeContext';

type Step = "setup" | "phone" | "code" | "password";

export function AuthWizard({ onLogin }: { onLogin: () => void }) {
    const { theme, toggleTheme } = useTheme();
    const [step, setStep] = useState<Step>("setup");
    const [loading, setLoading] = useState(false);

    const [apiId, setApiId] = useState("");
    const [apiHash, setApiHash] = useState("");
    const [phone, setPhone] = useState("");
    const [code, setCode] = useState("");
    const [password, setPassword] = useState("");
    const [proxyUrl, setProxyUrl] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [floodWait, setFloodWait] = useState<number | null>(null);
    const [showHelp, setShowHelp] = useState(false);

    useEffect(() => {
        if (!floodWait) return;
        const interval = setInterval(() => {
            setFloodWait((prev) => (prev === null || prev <= 1 ? null : prev - 1));
        }, 1000);
        return () => clearInterval(interval);
    }, [floodWait]);

    useEffect(() => {
        const initStore = async () => {
            try {
                const store = await load('config.json');
                const savedId = await store.get<string>('api_id');
                const savedHash = await store.get<string>('api_hash');
                const savedProxy = await store.get<string>('proxy_url');
                if (savedId && savedHash) {
                    setApiId(savedId);
                    setApiHash(savedHash);
                }
                if (savedProxy) setProxyUrl(savedProxy);
            } catch {
                // starting fresh
            }
        };
        initStore();
    }, []);

    const saveCredentials = async () => {
        try {
            const store = await load('config.json');
            await store.set('api_id', apiId);
            await store.set('api_hash', apiHash);
            await store.set('proxy_url', proxyUrl || '');
            await store.save();
        } catch {
            // non-critical
        }
    };

    const handleSetupSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const cleanedId = apiId.trim();
        const cleanedHash = apiHash.trim();

        if (cleanedId !== apiId || cleanedHash !== apiHash) {
            setApiId(cleanedId);
            setApiHash(cleanedHash);
        }

        if (!cleanedId || !cleanedHash) {
            setError("Both API ID and API Hash are required.");
            return;
        }
        if (/\s/.test(cleanedId) || /\s/.test(cleanedHash)) {
            setError("API ID and API Hash must not contain spaces.");
            return;
        }
        if (!/^\d+$/.test(cleanedId)) {
            setError("API ID must contain only numbers.");
            return;
        }
        if (!/^[a-fA-F0-9]+$/.test(cleanedHash)) {
            setError("API Hash should contain only hexadecimal characters.");
            return;
        }

        setError(null);
        await saveCredentials();
        setStep("phone");
    };

    const handlePhoneSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError(null);
        try {
            const idInt = parseInt(apiId, 10);
            if (isNaN(idInt)) throw new Error("API ID must be a number");

            await api.setProxy(proxyUrl.trim() || null);
            await api.requestCode(phone.trim(), idInt, apiHash.trim());
            setStep("code");
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            if (msg.includes("FLOOD_WAIT_")) {
                const parts = msg.split("FLOOD_WAIT_");
                const seconds = parseInt(parts[1] || '', 10);
                if (!isNaN(seconds)) {
                    setFloodWait(seconds);
                    return;
                }
            }
            setError(msg);
        } finally {
            setLoading(false);
        }
    };

    const handleCodeSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError(null);
        try {
            const res = await api.signIn(code.trim());
            if (res.success) {
                onLogin();
            } else if (res.next_step === "password") {
                setStep("password");
            } else {
                setError("Verification failed. Please check the code.");
            }
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setLoading(false);
        }
    };

    const handlePasswordSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError(null);
        try {
            const res = await api.checkPassword(password);
            if (res.success) {
                onLogin();
            } else {
                setError("Password verification failed.");
            }
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setLoading(false);
        }
    };

    const steps: { id: Step; label: string }[] = [
        { id: 'setup', label: 'API' },
        { id: 'phone', label: 'Phone' },
        { id: 'code', label: 'Code' },
        { id: 'password', label: '2FA' },
    ];
    const currentStepIdx = steps.findIndex(s => s.id === step);

    return (
        <div className="h-full w-full auth-canvas flex items-center justify-center p-4 sm:p-6 relative overflow-y-auto">
            <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                className="fixed top-4 right-4 w-9 h-9 rounded-lg bg-telegram-surface border border-telegram-border flex items-center justify-center text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
            >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                className="w-full max-w-[420px] bg-telegram-surface border border-telegram-border rounded-xl shadow-2xl p-6 sm:p-7"
            >
                {/* Brand */}
                <div className="flex items-center gap-3 mb-5">
                    <img src="/logo.svg" alt="Telegram Drive" className="w-10 h-10 shrink-0" />
                    <div>
                        <h1 className="text-base font-semibold text-telegram-text tracking-tight">
                            Telegram Drive
                        </h1>
                        <p className="text-xs text-telegram-subtext">
                            Visual file workspace · VPN-optimized
                        </p>
                    </div>
                </div>

                {/* Progress Indicator */}
                {!floodWait && (
                    <div className="flex items-center gap-1.5 mb-6" aria-label="Sign-in steps">
                        {steps.map((s, i) => (
                            <div key={s.id} className="flex-1 flex flex-col gap-1">
                                <div
                                    className={`h-1 rounded-full transition-colors ${
                                        i <= currentStepIdx ? 'bg-telegram-primary' : 'bg-telegram-border'
                                    }`}
                                />
                                <span className={`text-[10px] font-medium ${i === currentStepIdx ? 'text-telegram-text' : 'text-telegram-muted'}`}>
                                    {s.label}
                                </span>
                            </div>
                        ))}
                    </div>
                )}

                <AnimatePresence mode="wait">
                    {floodWait ? (
                        <motion.div
                            key="flood"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="text-center space-y-4 py-4"
                        >
                            <div className="w-12 h-12 rounded-xl bg-telegram-warning/15 text-telegram-warning flex items-center justify-center mx-auto">
                                <AlertCircle className="w-6 h-6" />
                            </div>
                            <div>
                                <h2 className="text-sm font-semibold text-telegram-text mb-1">
                                    Rate Limit Active
                                </h2>
                                <p className="text-xs text-telegram-subtext">
                                    Telegram requested a temporary cooldown before trying again.
                                </p>
                            </div>
                            <div className="text-4xl font-mono font-semibold text-telegram-primary">
                                {Math.floor(floodWait / 60)}:{(floodWait % 60).toString().padStart(2, '0')}
                            </div>
                            <p className="text-[11px] text-telegram-muted">
                                Keep this window open while the countdown completes.
                            </p>
                        </motion.div>
                    ) : step === "setup" ? (
                        <motion.form
                            key="setup"
                            initial={{ opacity: 0, x: 8 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: -8 }}
                            transition={{ duration: 0.15 }}
                            onSubmit={handleSetupSubmit}
                            className="space-y-4"
                        >
                            <div className="space-y-1.5">
                                <label htmlFor="auth-api-id" className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-telegram-subtext">
                                    API ID
                                </label>
                                <div className="relative">
                                    <Key className="w-4 h-4 text-telegram-subtext absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        id="auth-api-id"
                                        type="text"
                                        value={apiId}
                                        onChange={(e) => setApiId(e.target.value)}
                                        placeholder="12345678"
                                        className="w-full h-9 pl-9 pr-3 rounded-md bg-telegram-elevated border border-telegram-border text-sm font-mono text-telegram-text placeholder:text-telegram-muted focus:outline-none focus:border-telegram-focus"
                                    />
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label htmlFor="auth-api-hash" className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-telegram-subtext">
                                    API Hash
                                </label>
                                <div className="relative">
                                    <Key className="w-4 h-4 text-telegram-subtext absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        id="auth-api-hash"
                                        type="text"
                                        value={apiHash}
                                        onChange={(e) => setApiHash(e.target.value)}
                                        placeholder="0123456789abcdef…"
                                        className="w-full h-9 pl-9 pr-3 rounded-md bg-telegram-elevated border border-telegram-border text-sm font-mono text-telegram-text placeholder:text-telegram-muted focus:outline-none focus:border-telegram-focus"
                                    />
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label htmlFor="auth-proxy" className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-telegram-subtext">
                                    SOCKS5 Proxy <span className="normal-case font-normal text-telegram-muted">(optional)</span>
                                </label>
                                <div className="relative">
                                    <Globe className="w-4 h-4 text-telegram-subtext absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        id="auth-proxy"
                                        type="text"
                                        value={proxyUrl}
                                        onChange={(e) => setProxyUrl(e.target.value)}
                                        placeholder="socks5://127.0.0.1:1080"
                                        className="w-full h-9 pl-9 pr-3 rounded-md bg-telegram-elevated border border-telegram-border text-sm font-mono text-telegram-text placeholder:text-telegram-muted focus:outline-none focus:border-telegram-focus"
                                    />
                                </div>
                                <p className="text-[11px] text-telegram-muted">
                                    Recommended for VPN or restricted-network tunnels.
                                </p>
                            </div>

                            <button
                                type="submit"
                                className="btn-primary w-full h-9 rounded-md text-sm font-medium flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                            >
                                Continue <ArrowRight className="w-4 h-4" />
                            </button>

                            <button
                                type="button"
                                onClick={() => setShowHelp(true)}
                                className="w-full h-8 text-xs text-telegram-primary hover:underline flex items-center justify-center gap-1.5"
                            >
                                <HelpCircle className="w-3.5 h-3.5" />
                                How do I get API credentials?
                            </button>
                        </motion.form>
                    ) : step === "phone" ? (
                        <motion.form
                            key="phone"
                            initial={{ opacity: 0, x: 8 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: -8 }}
                            transition={{ duration: 0.15 }}
                            onSubmit={handlePhoneSubmit}
                            className="space-y-4"
                        >
                            <div className="space-y-1.5">
                                <label htmlFor="auth-phone" className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-telegram-subtext">
                                    Phone Number
                                </label>
                                <div className="relative">
                                    <Phone className="w-4 h-4 text-telegram-subtext absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        id="auth-phone"
                                        type="tel"
                                        value={phone}
                                        onChange={(e) => setPhone(e.target.value)}
                                        placeholder="+1 234 567 8900"
                                        autoFocus
                                        className="w-full h-10 pl-9 pr-3 rounded-md bg-telegram-elevated border border-telegram-border text-sm text-telegram-text placeholder:text-telegram-muted focus:outline-none focus:border-telegram-focus"
                                    />
                                </div>
                                <p className="text-[11px] text-telegram-muted">
                                    Include your country code. Telegram will send a login code.
                                </p>
                            </div>

                            <button
                                type="submit"
                                disabled={loading || !phone.trim()}
                                className="btn-primary w-full h-9 rounded-md text-sm font-medium flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                            >
                                {loading ? "Requesting code…" : <>Send Code <ArrowRight className="w-4 h-4" /></>}
                            </button>

                            <button
                                type="button"
                                onClick={() => { setStep("setup"); setError(null); }}
                                className="w-full h-8 text-xs text-telegram-subtext hover:text-telegram-text transition-colors"
                            >
                                Back to API Setup
                            </button>
                        </motion.form>
                    ) : step === "code" ? (
                        <motion.form
                            key="code"
                            initial={{ opacity: 0, x: 8 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: -8 }}
                            transition={{ duration: 0.15 }}
                            onSubmit={handleCodeSubmit}
                            className="space-y-4"
                        >
                            <div className="space-y-1.5">
                                <label htmlFor="auth-code" className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-telegram-subtext">
                                    Telegram Login Code
                                </label>
                                <input
                                    id="auth-code"
                                    type="text"
                                    value={code}
                                    onChange={(e) => setCode(e.target.value)}
                                    placeholder="12345"
                                    autoFocus
                                    className="w-full h-11 px-3 rounded-md bg-telegram-elevated border border-telegram-border text-xl tracking-[0.4em] font-mono text-center text-telegram-text placeholder:text-telegram-muted focus:outline-none focus:border-telegram-focus"
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={loading || !code.trim()}
                                className="btn-primary w-full h-9 rounded-md text-sm font-medium flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                            >
                                {loading ? "Verifying…" : "Sign In"}
                            </button>

                            <button
                                type="button"
                                onClick={() => { setStep("phone"); setError(null); }}
                                className="w-full h-8 text-xs text-telegram-subtext hover:text-telegram-text transition-colors"
                            >
                                Change Phone Number
                            </button>
                        </motion.form>
                    ) : (
                        <motion.form
                            key="password"
                            initial={{ opacity: 0, x: 8 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: -8 }}
                            transition={{ duration: 0.15 }}
                            onSubmit={handlePasswordSubmit}
                            className="space-y-4"
                        >
                            <div className="p-3 rounded-md bg-telegram-primary-soft border border-telegram-primary/25 text-xs text-telegram-text flex items-start gap-2">
                                <ShieldCheck className="w-4 h-4 text-telegram-primary shrink-0 mt-0.5" />
                                <span>Two-factor authentication is enabled. Enter your Telegram cloud password to unlock.</span>
                            </div>

                            <div className="space-y-1.5">
                                <label htmlFor="auth-password" className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-telegram-subtext">
                                    Cloud Password
                                </label>
                                <div className="relative">
                                    <Lock className="w-4 h-4 text-telegram-subtext absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        id="auth-password"
                                        type="password"
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        placeholder="Enter cloud password"
                                        autoFocus
                                        className="w-full h-10 pl-9 pr-3 rounded-md bg-telegram-elevated border border-telegram-border text-sm text-telegram-text placeholder:text-telegram-muted focus:outline-none focus:border-telegram-focus"
                                    />
                                </div>
                            </div>

                            <button
                                type="submit"
                                disabled={loading || !password}
                                className="btn-primary w-full h-9 rounded-md text-sm font-medium flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                            >
                                {loading ? "Unlocking…" : "Unlock"}
                            </button>

                            <button
                                type="button"
                                onClick={() => { setStep("code"); setPassword(""); setError(null); }}
                                className="w-full h-8 text-xs text-telegram-subtext hover:text-telegram-text transition-colors"
                            >
                                Back to Code Entry
                            </button>
                        </motion.form>
                    )}
                </AnimatePresence>

                {error && (
                    <div
                        role="alert"
                        className="mt-4 p-3 rounded-md bg-telegram-danger/10 border border-telegram-danger/25 flex items-start gap-2 text-xs text-telegram-danger"
                    >
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span className="leading-snug break-words">{error}</span>
                    </div>
                )}

                <div className="mt-5 pt-3.5 border-t border-telegram-border flex items-center justify-between text-[11px] text-telegram-muted">
                    <span>Stored locally on device</span>
                    <span>Direct Telegram API</span>
                </div>
            </motion.div>

            {/* Credentials Help Dialog */}
            <AnimatePresence>
                {showHelp && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
                        onClick={() => setShowHelp(false)}
                    >
                        <motion.div
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="auth-help-title"
                            initial={{ scale: 0.96, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.96, opacity: 0 }}
                            className="bg-telegram-surface border border-telegram-border rounded-xl p-5 max-w-md w-full shadow-2xl space-y-4"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center justify-between border-b border-telegram-border pb-3">
                                <h2 id="auth-help-title" className="text-sm font-semibold text-telegram-text">
                                    Getting Telegram API Credentials
                                </h2>
                                <button
                                    type="button"
                                    onClick={() => setShowHelp(false)}
                                    aria-label="Close help"
                                    className="w-7 h-7 flex items-center justify-center rounded-md text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <ol className="space-y-3 text-xs text-telegram-subtext list-decimal list-inside leading-relaxed">
                                <li>
                                    Sign in at <button type="button" onClick={() => window.open('https://my.telegram.org', '_blank')} className="text-telegram-primary underline">my.telegram.org</button> with your phone number.
                                </li>
                                <li>
                                    Open <strong className="text-telegram-text">API development tools</strong> and create an application.
                                </li>
                                <li>
                                    Copy the numeric <strong className="text-telegram-text">API ID</strong> and hexadecimal <strong className="text-telegram-text">API Hash</strong> into this form.
                                </li>
                            </ol>

                            <div className="p-3 rounded-md bg-telegram-elevated border border-telegram-border text-[11px] text-telegram-subtext">
                                Credentials stay on your machine and connect directly to Telegram servers.
                            </div>

                            <button
                                type="button"
                                onClick={() => window.open('https://my.telegram.org', '_blank')}
                                className="btn-primary w-full h-9 rounded-md text-xs font-medium flex items-center justify-center gap-2"
                            >
                                <ExternalLink className="w-3.5 h-3.5" />
                                Open my.telegram.org
                            </button>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
