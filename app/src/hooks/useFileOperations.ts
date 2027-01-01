import { useCallback } from 'react';
import { api } from '../services/api';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useConfirm } from '../context/ConfirmContext';
import { TelegramFile, TelegramFolder, getFileKey, resolveFileFolderId, isVerifiedDriveSource } from '../types';
import { formatBytes } from '../utils';

export function useFileOperations(
    activeFolderId: number | null,
    selectedKeys: string[],
    setSelectedKeys: (keys: string[]) => void,
    displayedFiles: TelegramFile[],
    onRefresh?: () => void,
    folders: TelegramFolder[] = [],
) {
    const queryClient = useQueryClient();
    const { confirm } = useConfirm();

    const getSelectedFiles = useCallback(() => {
        const keySet = new Set(selectedKeys);
        return displayedFiles.filter((f) => keySet.has(getFileKey(f)));
    }, [selectedKeys, displayedFiles]);

    const handleDelete = useCallback(async (file: TelegramFile) => {
        if (!isVerifiedDriveSource(file, folders, activeFolderId)) {
            toast.error("Cannot delete files from an unverified external Telegram source.");
            return;
        }
        const targetFolderId = resolveFileFolderId(file, activeFolderId);
        if (!await confirm({
            title: "Delete File",
            message: `Are you sure you want to permanently delete "${file.name}"?\nThis removes the message from Telegram and cannot be undone.`,
            confirmText: "Delete",
            variant: 'danger',
        })) return;

        try {
            await api.deleteFile(file.id, targetFolderId);
            if (onRefresh) onRefresh();
            else queryClient.invalidateQueries({ queryKey: ['files', targetFolderId] });
            toast.success(`Deleted "${file.name}"`);
        } catch (e) {
            toast.error(`Delete failed: ${e}`);
        }
    }, [activeFolderId, confirm, onRefresh, queryClient, folders]);

    const handleBulkDelete = useCallback(async () => {
        const targetFiles = getSelectedFiles();
        if (targetFiles.length === 0) return;
        if (targetFiles.some((f) => !isVerifiedDriveSource(f, folders, activeFolderId))) {
            toast.error("Selection includes external Telegram sources. Delete is disabled for safety.");
            return;
        }

        if (!await confirm({
            title: `Delete ${targetFiles.length} ${targetFiles.length === 1 ? 'File' : 'Files'}`,
            message: `Are you sure you want to permanently delete ${targetFiles.length} selected item(s)?\nThis removes the messages from Telegram and cannot be undone.`,
            confirmText: targetFiles.length === 1 ? "Delete" : "Delete All",
            variant: 'danger',
        })) return;

        let success = 0;
        let fail = 0;
        for (const file of targetFiles) {
            const targetFolderId = resolveFileFolderId(file, activeFolderId);
            try {
                await api.deleteFile(file.id, targetFolderId);
                success++;
            } catch {
                fail++;
            }
        }
        setSelectedKeys([]);
        if (onRefresh) onRefresh();
        else queryClient.invalidateQueries({ queryKey: ['files', activeFolderId] });
        if (success > 0) toast.success(`Deleted ${success} file(s).`);
        if (fail > 0) toast.error(`Failed to delete ${fail} file(s).`);
    }, [getSelectedFiles, confirm, activeFolderId, setSelectedKeys, onRefresh, queryClient, folders]);

    const handleDownload = useCallback(async (file: TelegramFile) => {
        const targetFolderId = resolveFileFolderId(file, activeFolderId);
        try {
            toast.info(`Download started: ${file.name}`);
            await api.downloadFile(file.id, file.name, targetFolderId);
            toast.success(`Download complete: ${file.name}`);
        } catch (e) {
            toast.error(`Download failed: ${e}`);
        }
    }, [activeFolderId]);

    const handleBulkDownload = useCallback(async () => {
        const targetFiles = getSelectedFiles();
        if (targetFiles.length === 0) return;

        try {
            let successCount = 0;
            toast.info(`Starting download of ${targetFiles.length} file(s)...`);

            for (const file of targetFiles) {
                const targetFolderId = resolveFileFolderId(file, activeFolderId);
                try {
                    await api.downloadFile(file.id, file.name, targetFolderId);
                    successCount++;
                } catch {
                    // individual failure counted via successCount
                }
            }
            if (successCount > 0) {
                toast.success(`Downloaded ${successCount} of ${targetFiles.length} file(s).`);
            } else {
                toast.error('Failed to download selected file(s).');
            }
            setSelectedKeys([]);
        } catch (e) {
            toast.error(`Bulk download failed: ${e}`);
        }
    }, [getSelectedFiles, activeFolderId, setSelectedKeys]);

    const handleBulkMove = useCallback(async (targetFolderId: number | null, onSuccess?: () => void) => {
        const targetFiles = getSelectedFiles();
        if (targetFiles.length === 0) return;
        if (targetFiles.some((f) => !isVerifiedDriveSource(f, folders, activeFolderId))) {
            toast.error("Selection includes external Telegram sources. Move is disabled for safety.");
            return;
        }

        // Group files by their actual source folder so global search selections move safely
        const grouped = new Map<number | null, number[]>();
        for (const file of targetFiles) {
            const sourceFolderId = resolveFileFolderId(file, activeFolderId);
            if (sourceFolderId === targetFolderId) continue;
            const list = grouped.get(sourceFolderId) || [];
            list.push(file.id);
            grouped.set(sourceFolderId, list);
        }

        if (grouped.size === 0) {
            toast.info('Selected files are already in the target folder.');
            if (onSuccess) onSuccess();
            return;
        }

        try {
            let movedCount = 0;
            for (const [sourceFolderId, ids] of grouped.entries()) {
                await api.moveFiles(ids, sourceFolderId, targetFolderId);
                movedCount += ids.length;
            }
            toast.success(`Moved ${movedCount} file(s).`);
            if (onRefresh) onRefresh();
            else queryClient.invalidateQueries({ queryKey: ['files', activeFolderId] });
            setSelectedKeys([]);
            if (onSuccess) onSuccess();
        } catch {
            toast.error('Failed to move files');
        }
    }, [getSelectedFiles, activeFolderId, onRefresh, queryClient, setSelectedKeys, folders]);

    const handleDownloadFolder = useCallback(async () => {
        if (displayedFiles.length === 0) {
            toast.info("Folder is empty.");
            return;
        }
        try {
            let successCount = 0;
            toast.info(`Downloading ${displayedFiles.length} loaded file(s)...`);
            for (const file of displayedFiles) {
                const targetFolderId = resolveFileFolderId(file, activeFolderId);
                try {
                    await api.downloadFile(file.id, file.name, targetFolderId);
                    successCount++;
                } catch {
                    // continue remaining files
                }
            }
            toast.success(`Download complete: ${successCount} of ${displayedFiles.length} file(s).`);
        } catch (e) {
            toast.error("Error: " + e);
        }
    }, [displayedFiles, activeFolderId]);

    const handleGlobalSearch = useCallback(async (query: string, signal?: AbortSignal): Promise<TelegramFile[]> => {
        const results = await api.searchGlobal(query, signal);
        return results.map(f => ({
            ...f,
            folder_id: f.folder_id ?? null,
            sizeStr: formatBytes(f.size),
            type: f.icon_type === 'folder' ? 'folder' : 'file',
        }));
    }, []);

    return {
        handleDelete,
        handleBulkDelete,
        handleDownload,
        handleBulkDownload,
        handleBulkMove,
        handleDownloadFolder,
        handleGlobalSearch,
    };
}
