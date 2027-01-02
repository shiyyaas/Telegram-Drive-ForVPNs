import { useCallback } from 'react';
import { api } from '../services/api';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useConfirm } from '../context/ConfirmContext';
import { TelegramFile, TelegramFolder, getFileKey, resolveFileFolderId, isVerifiedDriveSource } from '../types';
import { formatBytes } from '../utils';

interface FileOperationOptions {
    /** Adds a download to the transfer queue instead of blocking on it. */
    enqueueDownload?: (file: TelegramFile, folderId: number | null) => void;
    /** Removes deleted or moved files from the loaded list without a full reload. */
    onRemoveLocal?: (keys: string[]) => void;
}

export function useFileOperations(
    activeFolderId: number | null,
    selectedKeys: string[],
    setSelectedKeys: (keys: string[]) => void,
    displayedFiles: TelegramFile[],
    onRefresh?: () => void,
    folders: TelegramFolder[] = [],
    options: FileOperationOptions = {},
) {
    const queryClient = useQueryClient();
    const { confirm } = useConfirm();
    const { enqueueDownload, onRemoveLocal } = options;

    const getSelectedFiles = useCallback(() => {
        const keySet = new Set(selectedKeys);
        return displayedFiles.filter((f) => keySet.has(getFileKey(f)));
    }, [selectedKeys, displayedFiles]);

    /** Refresh the gallery, preferring a local removal over a full folder reload. */
    const afterMutation = useCallback((removedKeys: string[]) => {
        if (removedKeys.length > 0 && onRemoveLocal) {
            onRemoveLocal(removedKeys);
            return;
        }
        if (onRefresh) onRefresh();
        else queryClient.invalidateQueries({ queryKey: ['files', activeFolderId] });
    }, [onRemoveLocal, onRefresh, queryClient, activeFolderId]);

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
            afterMutation([getFileKey(file)]);
            toast.success(`Deleted "${file.name}"`);
        } catch (e) {
            toast.error(`Delete failed: ${e}`);
        }
    }, [activeFolderId, confirm, afterMutation, folders]);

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
        const removed: string[] = [];
        for (const file of targetFiles) {
            const targetFolderId = resolveFileFolderId(file, activeFolderId);
            try {
                await api.deleteFile(file.id, targetFolderId);
                removed.push(getFileKey(file));
                success++;
            } catch {
                fail++;
            }
        }
        setSelectedKeys([]);
        afterMutation(removed);
        if (success > 0) toast.success(`Deleted ${success} file(s).`);
        if (fail > 0) toast.error(`Failed to delete ${fail} file(s).`);
    }, [getSelectedFiles, confirm, activeFolderId, setSelectedKeys, afterMutation, folders]);

    const handleDownload = useCallback(async (file: TelegramFile) => {
        const targetFolderId = resolveFileFolderId(file, activeFolderId);
        if (enqueueDownload) {
            enqueueDownload(file, targetFolderId);
            return;
        }
        try {
            toast.info(`Download started: ${file.name}`);
            await api.downloadFile(file.id, file.name, targetFolderId);
            toast.success(`Download complete: ${file.name}`);
        } catch (e) {
            toast.error(`Download failed: ${e}`);
        }
    }, [activeFolderId, enqueueDownload]);

    const handleBulkDownload = useCallback(async (files?: TelegramFile[]) => {
        const targetFiles = files ?? getSelectedFiles();
        if (targetFiles.length === 0) return;

        if (enqueueDownload) {
            for (const file of targetFiles) {
                enqueueDownload(file, resolveFileFolderId(file, activeFolderId));
            }
            toast.info(`Queued ${targetFiles.length} file(s) for download.`);
            setSelectedKeys([]);
            return;
        }

        let successCount = 0;
        toast.info(`Starting download of ${targetFiles.length} file(s)...`);
        for (const file of targetFiles) {
            const targetFolderId = resolveFileFolderId(file, activeFolderId);
            try {
                await api.downloadFile(file.id, file.name, targetFolderId);
                successCount++;
            } catch {
                // individual failure counted by omission
            }
        }
        if (successCount > 0) {
            toast.success(`Downloaded ${successCount} of ${targetFiles.length} file(s).`);
        } else {
            toast.error('Failed to download selected file(s).');
        }
        setSelectedKeys([]);
    }, [getSelectedFiles, activeFolderId, enqueueDownload, setSelectedKeys]);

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

        let movedCount = 0;
        let failedGroups = 0;
        const confirmedKeys: string[] = [];
        const failedKeys: string[] = [];
        for (const [sourceFolderId, ids] of grouped.entries()) {
            try {
                await api.moveFiles(ids, sourceFolderId, targetFolderId);
            } catch {
                failedGroups += 1;
                const failedIds = new Set(ids);
                for (const file of targetFiles) {
                    if (resolveFileFolderId(file, activeFolderId) === sourceFolderId && failedIds.has(file.id)) {
                        failedKeys.push(getFileKey(file));
                    }
                }
                continue;
            }
            movedCount += ids.length;
            const movedIds = new Set(ids);
            for (const file of targetFiles) {
                if (resolveFileFolderId(file, activeFolderId) === sourceFolderId && movedIds.has(file.id)) {
                    confirmedKeys.push(getFileKey(file));
                }
            }
        }

        if (movedCount > 0) {
            toast.success(`Moved ${movedCount} file(s).`);
        }
        if (failedGroups > 0) {
            toast.error(`Failed to move ${failedKeys.length} file(s). They stay selected.`);
        }
        // Groups that already succeeded must leave the gallery even when a later
        // group failed, otherwise the list shows files that no longer exist here.
        if (confirmedKeys.length > 0) {
            afterMutation(confirmedKeys);
        }
        setSelectedKeys(failedKeys);
        if (failedGroups === 0 && onSuccess) onSuccess();
    }, [getSelectedFiles, activeFolderId, afterMutation, setSelectedKeys, folders]);

    const handleDownloadFolder = useCallback(async () => {
        if (displayedFiles.length === 0) {
            toast.info("Folder is empty.");
            return;
        }
        await handleBulkDownload(displayedFiles);
    }, [displayedFiles, handleBulkDownload]);

    const handleGlobalSearch = useCallback(async (query: string, signal?: AbortSignal): Promise<TelegramFile[]> => {
        const results = await api.searchGlobal(query, signal);
        return results.map(f => ({
            ...f,
            folder_id: f.folder_id,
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
