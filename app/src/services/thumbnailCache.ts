import { api } from '../services/api';
import { createThumbnailCache } from './thumbnailStore';

export const thumbnailCache = createThumbnailCache((messageId, folderId, signal) =>
    api.getThumbnail(messageId, folderId, signal)
);
