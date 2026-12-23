import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import type { FlaggedMessage } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import DataTable, { Column } from '@/components/DataTable';
import StatusChip from '@/components/StatusChip';
import LoadingButton from '@/components/LoadingButton';
import { useApi } from '@/hooks/useApi';
import { useToast } from '@/contexts/ToastContext';
import { moderationService } from '@/services/communication';
import { formatDateTime } from '@/utils/format';

type StatusFilter = 'flagged' | 'cleared' | 'hidden';
type Action = 'clear' | 'hide';

function excerpt(text: string, n = 120): string {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
}

/** FR-159: review reported messages (messages.moderate). */
export default function ModerationPage() {
  const toast = useToast();
  const [status, setStatus] = useState<StatusFilter>('flagged');
  const list = useApi<FlaggedMessage[]>(() => moderationService.list(status), [status]);
  const [acting, setActing] = useState<{ item: FlaggedMessage; action: Action } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const close = () => {
    setActing(null);
    setNote('');
  };

  const submit = async () => {
    if (!acting) return;
    setBusy(true);
    try {
      await moderationService.act(acting.item.id, { action: acting.action, note: note.trim() || undefined });
      toast.success(acting.action === 'hide' ? 'Message hidden from the conversation.' : 'Report cleared; the message stays visible.');
      close();
      list.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<FlaggedMessage>[] = [
    { key: 'subject', label: 'Conversation', sortable: true },
    { key: 'senderName', label: 'Sender', sortable: true },
    {
      key: 'body',
      label: 'Message',
      render: (m) => (
        <Typography variant="body2" title={m.body} sx={{ maxWidth: 380, wordBreak: 'break-word' }}>
          {excerpt(m.body)}
        </Typography>
      ),
    },
    { key: 'flaggedBy', label: 'Reported by', hideOnMobile: true, render: (m) => m.flaggedBy || '—' },
    { key: 'createdAt', label: 'Sent', sortable: true, hideOnMobile: true, render: (m) => formatDateTime(m.createdAt) },
    {
      key: 'actions',
      label: status === 'flagged' ? 'Decision' : 'Status',
      align: 'right',
      render: (m) =>
        m.status === 'flagged' || status === 'flagged' ? (
          <Stack direction="row" spacing={1} justifyContent="flex-end">
            <Button size="small" variant="outlined" onClick={() => setActing({ item: m, action: 'clear' })} aria-label={`Clear report on message from ${m.senderName}`}>
              Clear
            </Button>
            <Button size="small" variant="contained" color="error" onClick={() => setActing({ item: m, action: 'hide' })} aria-label={`Hide message from ${m.senderName}`}>
              Hide
            </Button>
          </Stack>
        ) : (
          <StatusChip status={m.status} />
        ),
    },
  ];

  return (
    <>
      <PageHeader title="Moderation" subtitle="Messages reported by users. Clear a report or hide the message from the conversation." />
      <DataTable
        ariaLabel="Reported messages"
        columns={columns}
        rows={list.data || []}
        rowKey={(m) => m.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        searchable
        searchPlaceholder="Search reported messages"
        toolbar={
          <FormControl sx={{ minWidth: 160 }}>
            <InputLabel id="mod-status-label">Status</InputLabel>
            <Select labelId="mod-status-label" label="Status" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
              <MenuItem value="flagged">Flagged</MenuItem>
              <MenuItem value="cleared">Cleared</MenuItem>
              <MenuItem value="hidden">Hidden</MenuItem>
            </Select>
          </FormControl>
        }
        emptyTitle={status === 'flagged' ? 'No messages waiting for review' : 'No messages'}
      />
      <Dialog open={Boolean(acting)} onClose={busy ? undefined : close} maxWidth="sm" fullWidth aria-labelledby="mod-dialog-title">
        <DialogTitle id="mod-dialog-title">{acting && acting.action === 'hide' ? 'Hide message' : 'Clear report'}</DialogTitle>
        <DialogContent>
          {acting && (
            <>
              <Typography variant="caption" color="text.secondary" component="p">
                {acting.item.senderName} · {formatDateTime(acting.item.createdAt)} · {acting.item.subject}
              </Typography>
              <Box sx={{ p: 2, my: 1.5, bgcolor: 'action.hover', borderRadius: 1, whiteSpace: 'pre-wrap', maxHeight: 220, overflowY: 'auto' }}>
                {acting.item.body}
              </Box>
              {acting.action === 'hide' ? (
                <Alert severity="warning" sx={{ mb: 2 }}>
                  Participants will see “[Removed by a moderator]” instead of this message.
                </Alert>
              ) : (
                <Alert severity="info" sx={{ mb: 2 }}>
                  The message stays visible and the report is closed.
                </Alert>
              )}
              <TextField
                label="Moderator note (optional)"
                id="mod-note"
                multiline
                minRows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                inputProps={{ maxLength: 1000 }}
              />
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={close} disabled={busy}>
            Cancel
          </Button>
          <LoadingButton variant="contained" color={acting && acting.action === 'hide' ? 'error' : 'primary'} loading={busy} onClick={submit}>
            {acting && acting.action === 'hide' ? 'Hide message' : 'Clear report'}
          </LoadingButton>
        </DialogActions>
      </Dialog>
    </>
  );
}
