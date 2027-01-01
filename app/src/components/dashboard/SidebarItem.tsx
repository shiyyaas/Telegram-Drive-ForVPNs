import { useState, memo } from 'react';
import { Trash2 } from 'lucide-react';

interface SidebarItemProps {
    icon: React.ElementType;
    label: string;
    active: boolean;
    onClick: (folderId: number | null) => void;
    onDrop: (e: React.DragEvent, folderId: number | null) => void;
    onDelete?: (id: number, name: string) => void;
    folderId: number | null;
    collapsed?: boolean;
}

export const SidebarItem = memo(function SidebarItem({
    icon: Icon,
    label,
    active = false,
    onClick,
    onDrop,
    onDelete,
    folderId,
    collapsed = false,
}: SidebarItemProps) {
    const [isOver, setIsOver] = useState(false);

    return (
        <div className="relative group">
            <button
                type="button"
                onClick={() => onClick(folderId)}
                title={label}
                aria-current={active ? 'page' : undefined}
                onDragEnter={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsOver(true);
                }}
                onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = 'move';
                }}
                onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (
                        e.clientX < rect.left ||
                        e.clientX > rect.right ||
                        e.clientY < rect.top ||
                        e.clientY > rect.bottom
                    ) {
                        setIsOver(false);
                    }
                }}
                onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsOver(false);
                    onDrop(e, folderId);
                }}
                onContextMenu={(e) => {
                    if (onDelete && folderId !== null) {
                        e.preventDefault();
                        onDelete(folderId, label);
                    }
                }}
                className={`w-full h-8 flex items-center rounded-md text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-focus ${
                    collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'
                } ${
                    active
                        ? 'bg-telegram-primary-soft text-telegram-primary'
                        : isOver
                            ? 'bg-telegram-primary-soft text-telegram-text ring-1 ring-telegram-primary'
                            : 'text-telegram-subtext hover:bg-telegram-hover hover:text-telegram-text'
                } ${!collapsed && onDelete ? 'pr-7' : ''}`}
            >
                <Icon className={`w-4 h-4 shrink-0 ${active || isOver ? 'text-telegram-primary' : ''}`} />
                {!collapsed && <span className="flex-1 text-left truncate">{label}</span>}
            </button>

            {!collapsed && onDelete && folderId !== null && (
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onDelete(folderId, label);
                    }}
                    aria-label={`Delete folder ${label}`}
                    title={`Delete folder ${label}`}
                    className="absolute right-1 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 w-6 h-6 flex items-center justify-center rounded text-telegram-muted hover:text-telegram-danger hover:bg-telegram-danger/10 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-telegram-danger"
                >
                    <Trash2 className="w-3 h-3" />
                </button>
            )}
        </div>
    );
});
