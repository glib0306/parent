import React, { useState } from 'react';
import { Chip, CircularProgress, Stack } from '@mui/material';
import AttachFileOutlined from '@mui/icons-material/AttachFileOutlined';
import ImageOutlined from '@mui/icons-material/ImageOutlined';
import PictureAsPdfOutlined from '@mui/icons-material/PictureAsPdfOutlined';
import AudiotrackOutlined from '@mui/icons-material/AudiotrackOutlined';
import MovieOutlined from '@mui/icons-material/MovieOutlined';
import type { FileRef } from '@/interfaces';
import { useToast } from '@/contexts/ToastContext';
import { fileService, formatBytes } from '@/services/files';

function iconFor(mime: string | null | undefined) {
  const m = mime || '';
  if (m.indexOf('image/') === 0) return <ImageOutlined fontSize="small" />;
  if (m === 'application/pdf') return <PictureAsPdfOutlined fontSize="small" />;
  if (m.indexOf('audio/') === 0) return <AudiotrackOutlined fontSize="small" />;
  if (m.indexOf('video/') === 0) return <MovieOutlined fontSize="small" />;
  return <AttachFileOutlined fontSize="small" />;
}

interface ChipProps {
  file: FileRef;
  onRemove?: (file: FileRef) => void;
  size?: 'small' | 'medium';
  /** Use on coloured backgrounds (e.g. own message bubbles). */
  inverted?: boolean;
}

/** One attachment: click to download (GET /files/:id/download as a blob with the bearer header). */
export function AttachmentChip({ file, onRemove, size = 'small', inverted }: ChipProps) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await fileService.download(file);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const sizeText = formatBytes(file.sizeBytes);
  return (
    <Chip
      size={size}
      variant="outlined"
      icon={busy ? <CircularProgress size={14} /> : iconFor(file.mimeType)}
      label={`${file.originalName}${sizeText ? ` (${sizeText})` : ''}`}
      onClick={download}
      onDelete={onRemove ? () => onRemove(file) : undefined}
      aria-label={`Download ${file.originalName}`}
      sx={{
        maxWidth: '100%',
        ...(inverted ? { color: 'inherit', borderColor: 'currentColor', '& .MuiChip-icon': { color: 'inherit' } } : {}),
      }}
    />
  );
}

interface ListProps {
  files: (FileRef | null | undefined)[] | null | undefined;
  onRemove?: (file: FileRef) => void;
  size?: 'small' | 'medium';
  inverted?: boolean;
}

export default function AttachmentList({ files, onRemove, size, inverted }: ListProps) {
  const list = (files || []).filter((f): f is FileRef => Boolean(f && f.id));
  if (!list.length) return null;
  return (
    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ rowGap: 1 }} aria-label="Attachments">
      {list.map((f) => (
        <AttachmentChip key={f.id} file={f} onRemove={onRemove} size={size} inverted={inverted} />
      ))}
    </Stack>
  );
}
