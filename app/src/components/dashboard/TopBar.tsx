import { memo } from 'react';
import {
    Upload, Download, Search, X, PanelRight, FolderInput, Trash2, Menu, Keyboard
} from 'lucide-react';

interface TopBarProps {
    currentFolderName: string;
    loadedCount: number;
    isLoadingMore: boolean;
    selectedCount: number;
    onShowMoveModal: () => void;
    onBulkDownload: () => void;
    onBulkDelete: () => void;
    onClearSelection: () => void;
    onDownloadFolder: () => void;
    onUploadClick: () => void;
    searchTerm: string;
    onSearchChange: (term: string) => void;
    isGlobalSearch: boolean;
    isSearching: boolean;
    inspectorOpen: boolean;
    onToggleInspector: () => void;
    onShowShortcuts: () => void;
    onOpenMobileSidebar?: () => void;
}

export const TopBar = memo(function TopBar({
    currentFolderName,
    loadedCount,
    isLoadingMore,
    selectedCount,
    onShowMoveModal,
    onBulkDownload,
    onBulkDelete,
    onClearSelection,
    onDownloadFolder,
    onUploadClick,
    searchTerm,
    onSearchChange,
    isGlobalSearch,
    isSearching,
    inspectorOpen,
    onToggleInspector,
    onShowShortcuts,
    onOpenMobileSidebar,
}: TopBarProps) {
    return (
        <header
            className="h-12 border-b border-telegram-border flex items-center px-3.5 gap-3 justify-between bg-telegram-surface shrink-0"
            onClick={(e) => e.stopPropagation()}
        >
            {/* Left: Location Breadcrumb */}
            <div className="flex items-center gap-2 min-w-0 shrink-0">
                {onOpenMobileSidebar && (
                    <button
                        type="button"
                        onClick={onOpenMobileSidebar}
                        aria-label="Open navigation"
                        className="md:hidden w-8 h-8 flex items-center justify-center rounded-md text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                    >
                        <Menu className="w-4 h-4" />
                    </button>
                )}
                <h1 className="text-[14px] font-semibold text-telegram-text truncate max-w-[180px] sm:max-w-[240px]" title={currentFolderName}>
                    {isGlobalSearch ? 'Global Search' : currentFolderName}
                </h1>
                <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-telegram-elevated border border-telegram-border text-[11px] font-mono text-telegram-subtext">
                    {loadedCount}{isLoadingMore ? '+' : ''}
                </span>
                <span className="sr-only" role="status" aria-live="polite">
                    {selectedCount > 0
                        ? `${selectedCount} of ${loadedCount} items selected`
                        : `${loadedCount} items loaded${isLoadingMore ? ', still loading' : ''}`}
                </span>
            </div>

            {/* Center: Search */}
            <div className="flex-1 max-w-md relative flex items-center">
                <Search className="w-3.5 h-3.5 text-telegram-subtext absolute left-2.5 pointer-events-none" />
                <input
                    type="text"
                    placeholder="Search files…"
                    aria-label="Search files"
                    className="w-full h-8 bg-telegram-elevated border border-telegram-border rounded-md pl-8 pr-20 text-[13px] text-telegram-text placeholder:text-telegram-muted focus:outline-none focus:border-telegram-focus transition-colors"
                    value={searchTerm}
                    onChange={(e) => onSearchChange(e.target.value)}
                />
                {searchTerm && (
                    <div className="absolute right-1.5 flex items-center gap-1">
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-telegram-surface border border-telegram-border text-telegram-subtext">
                            {isSearching ? '…' : isGlobalSearch ? 'Global' : 'Local'}
                        </span>
                        <button
                            type="button"
                            onClick={() => onSearchChange('')}
                            aria-label="Clear search"
                            className="w-6 h-6 flex items-center justify-center rounded text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    </div>
                )}
            </div>

            {/* Right: Selection Actions + Primary Actions */}
            <div className="flex items-center gap-1.5 shrink-0">
                {selectedCount > 0 && (
                    <div className="hidden lg:flex items-center gap-1 mr-1 px-2 py-1 rounded-md bg-telegram-elevated border border-telegram-border">
                        <span className="text-[11px] font-medium text-telegram-text px-1">
                            {selectedCount} selected
                        </span>
                        <button
                            type="button"
                            onClick={onShowMoveModal}
                            title="Move selected"
                            aria-label="Move selected files"
                            className="h-6 px-2 rounded text-[11px] font-medium text-telegram-primary hover:bg-telegram-primary-soft flex items-center gap-1 transition-colors"
                        >
                            <FolderInput className="w-3 h-3" />
                            Move
                        </button>
                        <button
                            type="button"
                            onClick={onBulkDownload}
                            title="Download selected"
                            aria-label="Download selected files"
                            className="h-6 px-2 rounded text-[11px] font-medium text-telegram-text hover:bg-telegram-hover flex items-center gap-1 transition-colors"
                        >
                            <Download className="w-3 h-3" />
                            Save
                        </button>
                        <button
                            type="button"
                            onClick={onBulkDelete}
                            title="Delete selected"
                            aria-label="Delete selected files"
                            className="h-6 px-2 rounded text-[11px] font-medium text-telegram-danger hover:bg-telegram-danger/10 flex items-center gap-1 transition-colors"
                        >
                            <Trash2 className="w-3 h-3" />
                        </button>
                        <button
                            type="button"
                            onClick={onClearSelection}
                            title="Clear selection"
                            aria-label="Clear selection"
                            className="w-6 h-6 flex items-center justify-center rounded text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover"
                        >
                            <X className="w-3 h-3" />
                        </button>
                    </div>
                )}

                <button
                    type="button"
                    onClick={onUploadClick}
                    className="btn-primary h-8 px-3 rounded-md text-xs font-medium flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                </button>

                <button
                    type="button"
                    onClick={onDownloadFolder}
                    className="w-8 h-8 flex items-center justify-center rounded-md text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                    title="Download all loaded files in folder"
                    aria-label="Download all loaded files in folder"
                >
                    <Download className="w-4 h-4" />
                </button>

                <button
                    type="button"
                    onClick={onShowShortcuts}
                    title="Keyboard shortcuts (?)"
                    aria-label="Keyboard shortcuts"
                    className="w-8 h-8 flex items-center justify-center rounded-md text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus"
                >
                    <Keyboard className="w-4 h-4" />
                </button>

                <button
                    type="button"
                    onClick={onToggleInspector}
                    aria-pressed={inspectorOpen}
                    aria-label={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
                    title={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
                    className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus ${
                        inspectorOpen
                            ? 'bg-telegram-primary-soft text-telegram-primary'
                            : 'text-telegram-subtext hover:text-telegram-text hover:bg-telegram-hover'
                    }`}
                >
                    <PanelRight className="w-4 h-4" />
                </button>
            </div>
        </header>
    );
});
