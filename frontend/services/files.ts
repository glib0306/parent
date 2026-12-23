import type { FileCategory, FileRef } from '@/interfaces';
import { apiUpload, downloadFile } from './api';

/** Mirrors the API allow-list (FILE-00x); the server re-validates by magic bytes. */
export const ALLOWED_EXTENSIONS = [
  'pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'mp3', 'wav', 'm4a', 'mp4', 'webm', 'docx', 'xlsx', 'pptx', 'txt', 'csv',
];
export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp'];

/** Client-side size guard; the server limit is MAX_UPLOAD_MB (default 20). */
export const MAX_UPLOAD_MB = Number(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB || 20);

export function fileExtension(name: string): string {
  const i = name.lastIndexOf('.');
  return i === -1 ? '' : name.slice(i + 1).toLowerCase();
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const fileService = {
  upload(file: File, category: FileCategory, onProgress?: (percent: number) => void): Promise<FileRef> {
    const form = new FormData();
    form.append('file', file);
    form.append('category', category);
    return apiUpload<FileRef>('/files', form, onProgress);
  },
  download: (file: Pick<FileRef, 'id' | 'originalName'>) =>
    downloadFile(`/files/${file.id}/download`, file.originalName || `file-${file.id}`),
};
