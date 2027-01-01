import { useState, memo } from 'react';
import {
    HardDrive, Folder, Plus, RefreshCw, LogOut, Settings, Sun, Moon, PanelLeftClose, PanelLeftOpen
} from 'lucide-react';
import { SidebarItem } from './SidebarItem';
import { BandwidthWidget } from './BandwidthWidget';
import { TelegramFolder, BandwidthStats } from '../../types';
import { useTheme } from '../../context/ThemeContext';

interface SidebarProps {
    folders: TelegramFolder[];
    activeFolderId: number | null;
    setActiveFolderId: (id: number | null) => void;
    onDrop: (e: React.DragEvent, folderId: number | null) => void;
    onDelete: (id: number, name: string) => void;
    onCreate: (name: string) => Promise<void>;
    isSyncing: boolean;
    isConnected: boolean;
    onSync: () => void;
    onLogout: () => void;
    onOpenSettings: () => void;
    bandwidth: BandwidthStats | null;
    width: number;
    collapsed: boolean;
    onToggleCollapse: () => void;
}

export const Sidebar = memo(function Sidebar({
    folders,
    activeFolderId,
    setActiveFolderId,
    onDrop,
    onDelete,
    onCreate,
    isSyncing,
    isConnected,
    onSync,
    onLogout,
    onOpenSettings,
    bandwidth,
    width,
    collapsed,
    onToggleCollapse,
}: SidebarProps) {
    const [showNewFolderInput, setShowNewFolderInput] = useState(false);
    const [newFolderName, setNewFolderName] = useState('');
    const { theme, toggleTheme } = useTheme();

    const submitCreate = async () => {
        if (!newFolderName.trim()) return;
        try {
            await onCreate(newFolderName.trim());
            setNewFolderName('');
            setShowNewFolderInput(false);
        } catch {
            // handled by parent
        }
    };

    return (
        <aside
            aria-label="Workspace navigation"
            style={{ width: collapsed ? 56 : width }}
            className="h-full bg-telegram-surface border-r border-telegram-border flex flex-col shrink-0 select-none transition-[width] duration-150"
            onClick={(e) => e.stopPropagation()}
        >
            {/* Brand Header */}
            <div className={`h-12 px-3 border-b border-telegram-border flex items-center shrink-0 ${collapsed ? 'justify-center' : 'justify-between'}`}>
                {!collapsed && (
                    <div className="flex items-center gap-2 min-w-0">
                        <img src="/logo.svg" className="w-6 h-6 shrink-0" alt="Telegram Drive" />
                        <span className="font-semibold text-[14px] text-telegram-text truncate tracking-tight">
                            Telegram Drive
                        </span>
                        <span
                            title={isConnected ? 'Connected to Telegram' : 'Disconnected'}
                            aria-label={isConnected ? 'Connected to Telegram' : 'Disconnected'}
                            className={`w-2 h-2 rounded-full shrink-0 ${isConnected ? 'bg-telegram-success' : 'bg-telegram-danger'}`}
                        />
                    </div>
                )}
                <button
                    type="button"
                    onClick={onToggleCollapse}
                    aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                    title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                    className="w-8 h-8 flex items-center justify-center rounded-md text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus shrink-0"
                >
                    {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
                </button>
            </div>

            {/* Primary Navigation */}
            <div className="flex-1 flex flex-col min-h-0">
                <div className="p-2 pb-1">
                    <SidebarItem
                        icon={HardDrive}
                        label="Saved Messages"
                        active={activeFolderId === null}
                        onClick={setActiveFolderId}
                        onDrop={onDrop}
                        folderId={null}
                        collapsed={collapsed}
                    />
                </div>

                {/* Folders Section Header */}
                {!collapsed && (
                    <div className="px-3 pt-2 pb-1 flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-telegram-muted">
                            Folders
                        </span>
                        <div className="flex items-center gap-0.5">
                            <button
                                type="button"
                                onClick={onSync}
                                disabled={isSyncing}
                                title="Scan for existing folders"
                                aria-label="Sync folders"
                                className="w-7 h-7 flex items-center justify-center rounded-md text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                            >
                                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-telegram-primary' : ''}`} />
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowNewFolderInput(true)}
                                title="Create folder"
                                aria-label="Create folder"
                                className="w-7 h-7 flex items-center justify-center rounded-md text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                            >
                                <Plus className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>
                )}

                {/* Inline New Folder Input */}
                {!collapsed && showNewFolderInput && (
                    <div className="px-2 py-1">
                        <input
                            autoFocus
                            type="text"
                            className="w-full h-8 bg-telegram-elevated border border-telegram-focus rounded-md px-2.5 text-xs text-telegram-text placeholder:text-telegram-muted focus:outline-none"
                            placeholder="New folder name…"
                            value={newFolderName}
                            onChange={(e) => setNewFolderName(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') submitCreate();
                                if (e.key === 'Escape') {
                                    setNewFolderName('');
                                    setShowNewFolderInput(false);
                                }
                            }}
                            onBlur={() => {
                                if (!newFolderName.trim()) setShowNewFolderInput(false);
                            }}
                        />
                    </div>
                )}

                {/* Flat Folder List */}
                <nav className="flex-1 overflow-y-auto px-2 py-1 space-y-0.5 min-h-0" aria-label="Folders">
                    {folders.map((folder) => (
                        <SidebarItem
                            key={folder.id}
                            icon={Folder}
                            label={folder.name}
                            active={activeFolderId === folder.id}
                            onClick={setActiveFolderId}
                            onDrop={onDrop}
                            onDelete={onDelete}
                            folderId={folder.id}
                            collapsed={collapsed}
                        />
                    ))}
                    {!collapsed && folders.length === 0 && (
                        <div className="px-2.5 py-2 text-[11px] text-telegram-muted">
                            No folders yet.
                        </div>
                    )}
                </nav>
            </div>

            {/* Bottom Utility Area */}
            <div className="p-2 border-t border-telegram-border shrink-0 space-y-2">
                {!collapsed && bandwidth && <BandwidthWidget bandwidth={bandwidth} />}

                <div className={`flex items-center gap-1 ${collapsed ? 'flex-col' : 'justify-between'}`}>
                    <button
                        type="button"
                        onClick={onOpenSettings}
                        title="Settings & Proxy"
                        aria-label="Open settings"
                        className={`h-8 flex items-center gap-2 rounded-md text-xs text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus ${collapsed ? 'w-8 justify-center' : 'px-2.5 flex-1'}`}
                    >
                        <Settings className="w-4 h-4 shrink-0" />
                        {!collapsed && <span>Settings</span>}
                    </button>

                    <button
                        type="button"
                        onClick={toggleTheme}
                        title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                        aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                        className="w-8 h-8 flex items-center justify-center rounded-md text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus shrink-0"
                    >
                        {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                    </button>

                    <button
                        type="button"
                        onClick={onLogout}
                        title="Sign out"
                        aria-label="Sign out"
                        className="w-8 h-8 flex items-center justify-center rounded-md text-telegram-subtext hover:text-telegram-danger hover:bg-telegram-danger/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-danger shrink-0"
                    >
                        <LogOut className="w-4 h-4" />
                    </button>
                </div>
            </div>
        </aside>
    );
});
