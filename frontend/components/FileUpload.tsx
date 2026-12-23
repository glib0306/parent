import React, { useRef, useState } from 'react';
import { Alert, Box, Button, ButtonProps, LinearProgress, Stack, Typography } from '@mui/material';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import type { FileCategory, FileRef } from '@/interfaces';
import { ALLOWED_EXTENSIONS, MAX_UPLOAD_MB, fileExtension, fileService } from '@/services/files';
import { toApiError } from '@/services/api';
import AttachmentList from './AttachmentList';

interface UploadButtonProps {
  category: FileCategory;
  onUploaded: (file: FileRef) => void;
  label?: string;
  /** Allowed extensions (lower case, no dot). Defaults to the API allow-list. */
  extensions?: string[];
  disabled?: boolean;
  size?: ButtonProps['size'];
  variant?: ButtonProps['variant'];
  id?: string;
}

/**
 * Picks one file, uploads it to POST /files with the given category and
 * reports the resulting FileRef. Shows progress and validation / server errors.
 */
export function FileUploadButton({
  category,
  onUploaded,
  label = 'Upload file',
  extensions = ALLOWED_EXTENSIONS,
  disabled,
  size = 'medium',
  variant = 'outlined',
  id,
}: UploadButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadingName, setUploadingName] = useState('');
  const inputId = id || `upload-${category}`;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const ext = fileExtension(file.name);
    if (extensions.indexOf(ext) === -1) {
      setError(`“${file.name}” is not an allowed file type. Allowed: ${extensions.join(', ')}.`);
      return;
    }
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setError(`“${file.name}” is larger than ${MAX_UPLOAD_MB} MB.`);
      return;
    }
    setUploadingName(file.name);
    setProgress(0);
    try {
      const ref = await fileService.upload(file, category, setProgress);
      onUploaded(ref);
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      setProgress(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const busy = progress !== null;

  return (
    <Box>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        hidden
        accept={extensions.map((e) => `.${e}`).join(',')}
        onChange={(e) => pick(e.target.files ? e.target.files[0] : undefined)}
        aria-label={label}
      />
      <Button
        size={size}
        variant={variant}
        startIcon={<UploadFileOutlined />}
        disabled={disabled || busy}
        onClick={() => inputRef.current && inputRef.current.click()}
        aria-controls={inputId}
      >
        {busy ? 'Uploading…' : label}
      </Button>
      {busy && (
        <Box sx={{ mt: 1 }} role="status" aria-live="polite">
          <Typography variant="caption" color="text.secondary" noWrap component="p">
            Uploading {uploadingName} — {progress}%
          </Typography>
          <LinearProgress variant="determinate" value={progress || 0} aria-label={`Upload progress for ${uploadingName}`} />
        </Box>
      )}
      {error && (
        <Alert severity="error" sx={{ mt: 1 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
    </Box>
  );
}

interface FieldProps {
  category: FileCategory;
  files: FileRef[];
  onChange: (files: FileRef[]) => void;
  /** Maximum number of files (API: 5 for submissions and messages). */
  max?: number;
  label?: string;
  helperText?: string;
  extensions?: string[];
  disabled?: boolean;
  id?: string;
}

/** Upload button + removable list of already uploaded files. */
export default function FileAttachmentsField({
  category,
  files,
  onChange,
  max = 1,
  label,
  helperText,
  extensions,
  disabled,
  id,
}: FieldProps) {
  const full = files.length >= max;
  return (
    <Stack spacing={1}>
      {files.length > 0 && (
        <AttachmentList files={files} onRemove={disabled ? undefined : (f) => onChange(files.filter((x) => x.id !== f.id))} />
      )}
      {!full && (
        <FileUploadButton
          id={id}
          category={category}
          extensions={extensions}
          disabled={disabled}
          label={label || (max > 1 ? 'Attach file' : 'Choose file')}
          size="small"
          onUploaded={(f) => onChange([...files, f].slice(0, max))}
        />
      )}
      <Typography variant="caption" color="text.secondary">
        {helperText || (max > 1 ? `Up to ${max} files, max ${MAX_UPLOAD_MB} MB each.` : `Max ${MAX_UPLOAD_MB} MB.`)}
      </Typography>
    </Stack>
  );
}
