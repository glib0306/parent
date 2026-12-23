import React, { useEffect, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import type { FileRef } from '@/interfaces';
import LoadingButton from './LoadingButton';
import FileAttachmentsField from './FileUpload';
import { useToast } from '@/contexts/ToastContext';
import { homeworkService } from '@/services/homework';

const MAX_FILES = 5;

/** Student homework submission (POST /homework/:id/submit with optional fileIds, max 5). */
export default function SubmitHomeworkDialog({
  homework,
  onClose,
  onSubmitted,
}: {
  homework: { homeworkId: number; title: string; dueAt: string } | null;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const toast = useToast();
  const [content, setContent] = useState('');
  const [files, setFiles] = useState<FileRef[]>([]);
  const [busy, setBusy] = useState(false);
  const late = homework ? new Date(homework.dueAt).getTime() < Date.now() : false;

  useEffect(() => {
    setContent('');
    setFiles([]);
  }, [homework]);

  const canSubmit = Boolean(content.trim()) || files.length > 0;

  const submit = async () => {
    if (!homework || !canSubmit) return;
    setBusy(true);
    try {
      await homeworkService.submit(
        homework.homeworkId,
        content.trim(),
        files.map((f) => f.id),
      );
      onSubmitted();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(homework)} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="hw-submit-title">
      <DialogTitle id="hw-submit-title">Submit: {homework ? homework.title : ''}</DialogTitle>
      <DialogContent>
        {late && (
          <Typography color="warning.main" variant="body2" sx={{ mb: 1 }}>
            The deadline has passed; this submission will be marked late.
          </Typography>
        )}
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField
            label="Your answer"
            id="hw-content"
            multiline
            minRows={6}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            helperText="Type or paste your work, attach files, or both."
          />
          <FileAttachmentsField
            id="hw-submission-files"
            category="submission"
            files={files}
            onChange={setFiles}
            max={MAX_FILES}
            label="Attach file"
            disabled={busy}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" onClick={submit} loading={busy} disabled={!canSubmit}>
          Submit
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}
