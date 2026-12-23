import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import type { Contact, MeetingRequest, UpdateMeetingRequest } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import DataTable, { Column } from '@/components/DataTable';
import StatusChip from '@/components/StatusChip';
import LoadingButton from '@/components/LoadingButton';
import { useApi } from '@/hooks/useApi';
import { useMyChildren } from '@/hooks/useMyChildren';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { meetingService, messageService } from '@/services/communication';
import { formatDateTime, localDateTimeToIso } from '@/utils/format';

type Action = UpdateMeetingRequest['status'];

export default function MeetingsPage() {
  const { hasRole } = useAuth();
  const toast = useToast();
  const isParent = hasRole('parent');
  const isStaff = !isParent;
  const list = useApi<MeetingRequest[]>(() => meetingService.list(), []);
  const [requestOpen, setRequestOpen] = useState(false);
  const [responding, setResponding] = useState<{ meeting: MeetingRequest; action: Action } | null>(null);

  const columns: Column<MeetingRequest>[] = [
    { key: 'studentName', label: 'Student', sortable: true, render: (m) => m.studentName || '—' },
    {
      key: 'with',
      label: isParent ? 'Teacher' : 'Parent',
      sortable: true,
      value: (m) => (isParent ? m.teacherName : m.parentName) || '',
      render: (m) => (isParent ? m.teacherName : m.parentName) || '—',
    },
    { key: 'reason', label: 'Reason', render: (m) => m.reason },
    {
      key: 'when',
      label: 'When',
      sortable: true,
      value: (m) => m.scheduledAt || m.proposedAt || '',
      render: (m) => (m.scheduledAt ? formatDateTime(m.scheduledAt) : m.proposedAt ? `Proposed ${formatDateTime(m.proposedAt)}` : 'To be agreed'),
    },
    { key: 'status', label: 'Status', sortable: true, render: (m) => <StatusChip status={m.status} /> },
    { key: 'responseNote', label: 'Note', hideOnMobile: true, render: (m) => m.responseNote || '—' },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (m) => {
        const acts: { action: Action; label: string; color?: 'success' | 'error' | 'inherit' }[] = [];
        if (isStaff && m.status === 'requested') {
          acts.push({ action: 'accepted', label: 'Accept', color: 'success' }, { action: 'declined', label: 'Decline', color: 'error' });
        }
        if (isStaff && m.status === 'accepted') acts.push({ action: 'completed', label: 'Mark completed', color: 'success' });
        if (isParent && (m.status === 'requested' || m.status === 'accepted')) acts.push({ action: 'cancelled', label: 'Cancel', color: 'error' });
        return (
          <Stack direction="row" spacing={1} justifyContent="flex-end">
            {acts.map((a) => (
              <Button key={a.action} size="small" variant="outlined" color={a.color} onClick={() => setResponding({ meeting: m, action: a.action })}>
                {a.label}
              </Button>
            ))}
          </Stack>
        );
      },
    },
  ];

  return (
    <>
      <PageHeader
        title="Parent-teacher meetings"
        subtitle={isParent ? 'Request a meeting with one of your child’s teachers.' : 'Respond to meeting requests from parents.'}
        actions={
          isParent ? (
            <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setRequestOpen(true)}>
              Request meeting
            </Button>
          ) : undefined
        }
      />
      <DataTable
        ariaLabel="Meeting requests"
        columns={columns}
        rows={list.data || []}
        rowKey={(m) => m.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        searchable
        emptyTitle="No meeting requests"
      />
      {isParent && (
        <RequestMeetingDialog
          open={requestOpen}
          onClose={() => setRequestOpen(false)}
          onCreated={() => {
            setRequestOpen(false);
            toast.success('Meeting request sent.');
            list.reload();
          }}
        />
      )}
      <RespondDialog
        target={responding}
        onClose={() => setResponding(null)}
        onDone={() => {
          setResponding(null);
          list.reload();
        }}
      />
    </>
  );
}

function RespondDialog({
  target,
  onClose,
  onDone,
}: {
  target: { meeting: MeetingRequest; action: Action } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [scheduledAt, setScheduledAt] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (target) {
      const p = target.meeting.proposedAt;
      setScheduledAt(p ? p.slice(0, 16) : '');
      setNote('');
    }
  }, [target]);

  const needsTime = target ? target.action === 'accepted' : false;
  const invalid = needsTime && !scheduledAt;

  const submit = async () => {
    if (!target || invalid) return;
    setBusy(true);
    try {
      await meetingService.update(target.meeting.id, {
        status: target.action,
        scheduledAt: needsTime ? localDateTimeToIso(scheduledAt) : undefined,
        responseNote: note.trim() || undefined,
      });
      toast.success('Meeting updated.');
      onDone();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const titles: Record<Action, string> = {
    accepted: 'Accept meeting',
    declined: 'Decline meeting',
    completed: 'Mark meeting completed',
    cancelled: 'Cancel meeting request',
  };

  return (
    <Dialog open={Boolean(target)} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="respond-title">
      <DialogTitle id="respond-title">{target ? titles[target.action] : ''}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {target && <Alert severity="info">{target.meeting.reason}</Alert>}
          {needsTime && (
            <TextField
              label="Scheduled for"
              id="meeting-scheduled"
              type="datetime-local"
              required
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              InputLabelProps={{ shrink: true }}
              error={invalid}
              helperText={invalid ? 'Choose a date and time.' : undefined}
            />
          )}
          <TextField label="Note (optional)" id="meeting-note" multiline minRows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Close
        </Button>
        <LoadingButton variant="contained" onClick={submit} loading={busy} disabled={invalid}>
          Confirm
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}

function RequestMeetingDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const toast = useToast();
  const { children } = useMyChildren();
  const contacts = useApi<Contact[]>(() => messageService.contacts(), [], open);
  const teachers = (contacts.data || []).filter((c) => String(c.role) === 'teacher' || String(c.role) === 'counselor');
  const [studentId, setStudentId] = useState<number | ''>('');
  const [teacherUserId, setTeacherUserId] = useState<number | ''>('');
  const [reason, setReason] = useState('');
  const [proposedAt, setProposedAt] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setStudentId(children.length === 1 ? children[0].studentId : '');
      setTeacherUserId('');
      setReason('');
      setProposedAt('');
      setTouched(false);
    }
  }, [open, children]);

  const teacher = teachers.find((t) => t.userId === teacherUserId);
  // API.md gap: POST /meetings needs teacherId, but /contacts only returns userId.
  const teacherId = teacher && typeof teacher.teacherId === 'number' ? teacher.teacherId : null;
  const missingTeacherId = Boolean(teacher) && teacherId === null;

  const submit = async () => {
    setTouched(true);
    if (studentId === '' || !teacherId || !reason.trim()) return;
    setBusy(true);
    try {
      await meetingService.create({
        teacherId,
        studentId: Number(studentId),
        reason: reason.trim(),
        proposedAt: proposedAt ? localDateTimeToIso(proposedAt) : undefined,
      });
      onCreated();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="req-meeting-title">
      <DialogTitle id="req-meeting-title">Request a meeting</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <TextField
            select
            label="Child"
            id="req-child"
            required
            value={studentId}
            onChange={(e) => setStudentId(Number(e.target.value))}
            error={touched && studentId === ''}
            helperText={touched && studentId === '' ? 'Choose a child.' : undefined}
          >
            {children.map((c) => (
              <MenuItem key={c.studentId} value={c.studentId}>
                {c.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Teacher"
            id="req-teacher"
            required
            value={teacherUserId}
            onChange={(e) => setTeacherUserId(Number(e.target.value))}
            error={(touched && teacherUserId === '') || missingTeacherId}
            helperText={
              missingTeacherId
                ? 'This contact has no teacher ID, so a meeting cannot be requested yet. Please send a message instead.'
                : touched && teacherUserId === ''
                ? 'Choose a teacher.'
                : undefined
            }
          >
            {teachers.map((t) => (
              <MenuItem key={t.userId} value={t.userId}>
                {t.name}
                {t.context ? ` — ${t.context}` : ''}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="Reason"
            id="req-reason"
            required
            multiline
            minRows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            error={touched && !reason.trim()}
            helperText={touched && !reason.trim() ? 'Please describe what you would like to discuss.' : undefined}
          />
          <TextField
            label="Proposed date & time (optional)"
            id="req-proposed"
            type="datetime-local"
            value={proposedAt}
            onChange={(e) => setProposedAt(e.target.value)}
            InputLabelProps={{ shrink: true }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" onClick={submit} loading={busy} disabled={missingTeacherId}>
          Send request
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}
