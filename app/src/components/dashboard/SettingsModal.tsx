import { useState, useEffect } from 'react';
import { X, Globe, Trash2, Sun, Moon, Wifi, WifiOff, LogOut, Check } from 'lucide-react';
import { api } from '../../services/api';
import { useTheme } from '../../context/ThemeContext';
import { thumbnailCache } from '../../services/thumbnailCache';
import { load } from '../../utils/store';
import { toast } from 'sonner';

interface SettingsModalProps {
    isConnected: boolean;
    onClose: () => void;
    onLogout: () => void;
}

export function SettingsModal({ isConnected, onClose, onLogout }: SettingsModalProps) {
    const { theme, setTheme } = useTheme();
    const [proxyUrl, setProxyUrl] = useState('');
    const [savingProxy, setSavingProxy] = useState(false);
    const [cleaningCache, setCleaningCache] = useState(false);

    useEffect(() => {
        load('config.json')
            .then((s) => s.get<string>('proxy_url'))
            .then((saved) => {
                if (saved) setProxyUrl(saved);
            })
            .catch(() => { /* ignore */ });
    }, []);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [onClose]);

    const handleSaveProxy = async (e: React.FormEvent) => {
        e.preventDefault();
        setSavingProxy(true);
        const trimmed = proxyUrl.trim();
        try {
            await api.setProxy(trimmed || null);
            const store = await load('config.json');
            await store.set('proxy_url', trimmed);
            await store.save();
            toast.success(trimmed ? 'Proxy updated' : 'Proxy cleared');
        } catch (err) {
            toast.error(`Failed to update proxy: ${err}`);
        } finally {
            setSavingProxy(false);
        }
    };

    const handleCleanCache = async () => {
        setCleaningCache(true);
        try {
            await api.cleanCache();
            thumbnailCache.clear();
            toast.success('Local thumbnail and preview cache cleared');
        } catch (err) {
            toast.error(`Failed to clean cache: ${err}`);
        } finally {
            setCleaningCache(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-[150] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="settings-title"
                className="bg-telegram-surface border border-telegram-border rounded-xl w-full max-w-md shadow-2xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="px-5 py-3.5 border-b border-telegram-border flex items-center justify-between">
                    <h2 id="settings-title" className="text-sm font-semibold text-telegram-text">
                        Settings & Connection
                    </h2>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close settings"
                        className="w-8 h-8 flex items-center justify-center rounded-md text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
                    {/* Connection Status */}
                    <div className="p-3 rounded-lg bg-telegram-elevated border border-telegram-border flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                            {isConnected ? (
                                <Wifi className="w-4 h-4 text-telegram-success" />
                            ) : (
                                <WifiOff className="w-4 h-4 text-telegram-danger" />
                            )}
                            <div>
                                <div className="text-xs font-medium text-telegram-text">
                                    {isConnected ? 'Connected to Telegram' : 'Disconnected'}
                                </div>
                                <div className="text-[11px] text-telegram-subtext">
                                    {isConnected ? 'Session active' : 'Check VPN or proxy settings'}
                                </div>
                            </div>
                        </div>
                        <span
                            className={`w-2 h-2 rounded-full ${isConnected ? 'bg-telegram-success' : 'bg-telegram-danger'}`}
                        />
                    </div>

                    {/* Theme */}
                    <div className="space-y-2">
                        <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-telegram-subtext">
                            Appearance
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                onClick={() => setTheme('dark')}
                                className={`h-9 px-3 rounded-md border text-xs font-medium flex items-center justify-center gap-2 transition-colors ${
                                    theme === 'dark'
                                        ? 'bg-telegram-primary-soft border-telegram-primary text-telegram-text'
                                        : 'bg-telegram-elevated border-telegram-border text-telegram-subtext hover:text-telegram-text'
                                }`}
                            >
                                <Moon className="w-3.5 h-3.5" />
                                Dark Charcoal
                                {theme === 'dark' && <Check className="w-3.5 h-3.5 text-telegram-primary" />}
                            </button>
                            <button
                                type="button"
                                onClick={() => setTheme('light')}
                                className={`h-9 px-3 rounded-md border text-xs font-medium flex items-center justify-center gap-2 transition-colors ${
                                    theme === 'light'
                                        ? 'bg-telegram-primary-soft border-telegram-primary text-telegram-text'
                                        : 'bg-telegram-elevated border-telegram-border text-telegram-subtext hover:text-telegram-text'
                                }`}
                            >
                                <Sun className="w-3.5 h-3.5" />
                                Light
                                {theme === 'light' && <Check className="w-3.5 h-3.5 text-telegram-primary" />}
                            </button>
                        </div>
                    </div>

                    {/* Proxy */}
                    <form onSubmit={handleSaveProxy} className="space-y-2">
                        <label
                            htmlFor="settings-proxy-input"
                            className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-telegram-subtext"
                        >
                            SOCKS5 Proxy
                        </label>
                        <div className="flex gap-2">
                            <div className="relative flex-1">
                                <Globe className="w-4 h-4 text-telegram-subtext absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                    id="settings-proxy-input"
                                    type="text"
                                    value={proxyUrl}
                                    onChange={(e) => setProxyUrl(e.target.value)}
                                    placeholder="socks5://127.0.0.1:1080"
                                    className="w-full h-9 pl-9 pr-3 rounded-md bg-telegram-elevated border border-telegram-border text-xs font-mono text-telegram-text placeholder:text-telegram-muted focus:outline-none focus:border-telegram-focus"
                                />
                            </div>
                            <button
                                type="submit"
                                disabled={savingProxy}
                                className="btn-primary h-9 px-3.5 rounded-md text-xs font-medium shrink-0"
                            >
                                {savingProxy ? 'Saving…' : 'Apply'}
                            </button>
                        </div>
                        <p className="text-[11px] text-telegram-subtext">
                            Optional local SOCKS5 proxy for VPN tunnels. Leave empty for direct connection.
                        </p>
                    </form>

                    {/* Local Cache */}
                    <div className="pt-3 border-t border-telegram-border space-y-2">
                        <div className="flex items-center justify-between">
                            <div>
                                <div className="text-xs font-medium text-telegram-text">Local Cache</div>
                                <div className="text-[11px] text-telegram-subtext">
                                    Clears local thumbnails and temp previews. Does not delete Telegram files.
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={handleCleanCache}
                                disabled={cleaningCache}
                                className="h-8 px-3 rounded-md bg-telegram-elevated hover:bg-telegram-hover border border-telegram-border text-xs font-medium text-telegram-text flex items-center gap-1.5 shrink-0 transition-colors"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                                {cleaningCache ? 'Clearing…' : 'Clear Cache'}
                            </button>
                        </div>
                    </div>

                    {/* Account */}
                    <div className="pt-3 border-t border-telegram-border flex items-center justify-between">
                        <div>
                            <div className="text-xs font-medium text-telegram-text">Telegram Session</div>
                            <div className="text-[11px] text-telegram-subtext">
                                Disconnects this device from your Telegram account.
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                onClose();
                                onLogout();
                            }}
                            className="h-8 px-3 rounded-md bg-telegram-danger/10 hover:bg-telegram-danger/20 border border-telegram-danger/20 text-xs font-medium text-telegram-danger flex items-center gap-1.5 shrink-0 transition-colors"
                        >
                            <LogOut className="w-3.5 h-3.5" />
                            Sign Out
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
