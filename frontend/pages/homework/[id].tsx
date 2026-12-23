import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import type { HomeworkDetail, HomeworkSubmission } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import SectionCard from '@/components/SectionCard';
import StatCard from '@/components/StatCard';
import DataTable, { Column } from '@/components/DataTable';
import StatusChip from '@/components/StatusChip';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import LoadingButton from '@/components/LoadingButton';
import SubmitHomeworkDialog from '@/components/SubmitHomeworkDialog';
import AttachmentList from '@/components/AttachmentList';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { homeworkService } from '@/services/homework';
import { formatDateTime, formatNumber } from '@/utils/format';
import { STAFF_ROLES } from '@/utils/roles';

export default function HomeworkDetailPage() {
  const router = useRouter();
  const id = Number(router.query.id);
  const { hasRole } = useAuth();
  const isStaff = hasRole(...STAFF_ROLES);
  const canGrade = hasRole('teacher');
  const isStudent = hasRole('student') && !isStaff;
  const toast = useToast();
  const hw = useApi<HomeworkDetail>(() => homeworkService.get(id), [id], Boolean(id));
  const [grading, setGrading] = useState<HomeworkSubmission | null>(null);
  const [submitOpen, setSubmitOpen] = useState(false);

  if (!router.isReady || (hw.loading && !hw.data)) return <LoadingState label="Loading homework…" />;
  if (hw.error) return <ErrorAlert error={hw.error} onRetry={hw.reload} />;
  if (!hw.data) return null;
  const h = hw.data;
  const subs = h.submissions || [];
  const submitted = subs.filter((s) => s.submittedAt).length;
  const graded = subs.filter((s) => s.status === 'graded').length;
  const late = subs.filter((s) => s.isLate).length;
  const mine = isStudent ? subs[0] : undefined;

  const columns: Column<HomeworkSubmission>[] = [
    { key: 'name', label: 'Student', sortable: true },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      render: (s) => (
        <Stack direction="row" spacing={1}>
          <StatusChip status={s.status} />
          {s.isLate && <Chip size="small" color="warning" variant="outlined" label="Late" />}
        </Stack>
      ),
    },
    { key: 'submittedAt', label: 'Submitted', sortable: true, render: (s) => formatDateTime(s.submittedAt) },
    {
      key: 'marks',
      label: 'Marks',
      align: 'right',
      sortable: true,
      render: (s) => (s.marks !== null ? `${formatNumber(s.marks)}${h.maxMarks ? `/${h.maxMarks}` : ''}` : '—'),
    },
    {
      key: 'files',
      label: 'Files',
      hideOnMobile: true,
      render: (s) => (s.files && s.files.length ? <AttachmentList files={s.files} /> : '—'),
    },
    { key: 'feedback', label: 'Feedback', hideOnMobile: true, render: (s) => s.feedback || '—' },
  ];
  if (canGrade) {
    columns.push({
      key: 'grade',
      label: '',
      align: 'right',
      render: (s) => (
        <Button size="small" variant={s.status === 'graded' ? 'text' : 'outlined'} onClick={() => setGrading(s)} disabled={!s.submittedAt && s.status !== 'excused'}>
          {s.status === 'graded' ? 'Edit' : 'Grade'}
        </Button>
      ),
    });
  }

  return (
    <>
      <PageHeader
        title={h.title}
        breadcrumbs={[{ label: 'Homework', href: '/homework' }, { label: h.title }]}
        subtitle={`${h.subjectName} · ${h.label} · due ${formatDateTime(h.dueAt)}${h.maxMarks ? ` · ${h.maxMarks} marks` : ''}`}
        actions={
          isStudent && mine && mine.status === 'assigned' ? (
            <Button variant="contained" onClick={() => setSubmitOpen(true)}>
              Submit work
            </Button>
          ) : undefined
        }
      />
      <Grid container spacing={2.5}>
        <Grid item xs={12} md={isStaff ? 8 : 12}>
          <SectionCard title="Instructions">
            <Typography variant="body1" sx={{ whiteSpace: 'pre-wrap' }}>
              {h.description || 'No additional instructions.'}
            </Typography>
            {h.attachment && (
              <Box sx={{ mt: 2 }}>
                <Typography variant="overline" color="text.secondary" component="p">
                  Attachment
                </Typography>
                <AttachmentList files={[h.attachment]} size="medium" />
              </Box>
            )}
          </SectionCard>
        </Grid>
        {isStaff && (
          <Grid item xs={12} md={4}>
            <Stack spacing={2}>
              <StatCard label="Submitted" value={`${submitted}/${subs.length}`} color="info" />
              <StatCard label="Graded" value={`${graded}/${submitted}`} color="success" hint={late ? `${late} late submission(s)` : undefined} />
            </Stack>
          </Grid>
        )}
        <Grid item xs={12}>
          {isStaff ? (
            <DataTable
              ariaLabel="Submissions"
              columns={columns}
              rows={subs}
              rowKey={(s) => s.studentId}
              searchable
              emptyTitle="No students assigned"
            />
          ) : mine ? (
            <SectionCard title="Your submission">
              <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
                <StatusChip status={mine.status} />
                {mine.isLate && <Chip size="small" color="warning" label="Late" />}
              </Stack>
              {mine.content ? (
                <Typography sx={{ whiteSpace: 'pre-wrap' }}>{mine.content}</Typography>
              ) : !(mine.files && mine.files.length) ? (
                <Typography color="text.secondary">Not submitted yet.</Typography>
              ) : null}
              {mine.files && mine.files.length > 0 && (
                <Box sx={{ mt: 1.5 }}>
                  <AttachmentList files={mine.files} />
                </Box>
              )}
              {(mine.marks !== null || mine.feedback) && (
                <Alert severity="success" sx={{ mt: 2 }}>
                  {mine.marks !== null && (
                    <strong>
                      Marks: {formatNumber(mine.marks)}
                      {h.maxMarks ? `/${h.maxMarks}` : ''}.{' '}
                    </strong>
                  )}
                  {mine.feedback}
                </Alert>
              )}
            </SectionCard>
          ) : null}
        </Grid>
      </Grid>
      {canGrade && (
        <GradeDialog
          homeworkId={h.id}
          maxMarks={h.maxMarks}
          submission={grading}
          onClose={() => setGrading(null)}
          onSaved={() => {
            setGrading(null);
            toast.success('Feedback saved.');
            hw.reload();
          }}
        />
      )}
      {isStudent && (
        <SubmitHomeworkDialog
          homework={submitOpen ? { homeworkId: h.id, title: h.title, dueAt: h.dueAt } : null}
          onClose={() => setSubmitOpen(false)}
          onSubmitted={() => {
            setSubmitOpen(false);
            toast.success('Homework submitted.');
            hw.reload();
          }}
        />
      )}
    </>
  );
}

function GradeDialog({
  homeworkId,
  maxMarks,
  submission,
  onClose,
  onSaved,
}: {
  homeworkId: number;
  maxMarks: number | null;
  submission: HomeworkSubmission | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [marks, setMarks] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (submission) {
      setMarks(submission.marks !== null ? String(submission.marks) : '');
      setFeedback(submission.feedback || '');
    }
  }, [submission]);

  const markNum = marks === '' ? null : Number(marks);
  const marksError =
    markNum !== null && (isNaN(markNum) || markNum < 0 || (maxMarks !== null && markNum > maxMarks))
      ? `Marks must be between 0 and ${maxMarks !== null ? maxMarks : '∞'}.`
      : null;
  const feedbackError = !feedback.trim() ? 'Feedback is required.' : null;

  const save = async () => {
    if (!submission || marksError || feedbackError) return;
    setBusy(true);
    try {
      await homeworkService.feedback(homeworkId, {
        studentId: submission.studentId,
        marks: markNum === null ? undefined : markNum,
        feedback: feedback.trim(),
      });
      onSaved();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(submission)} onClose={busy ? undefined : onClose} maxWidth="md" fullWidth aria-labelledby="grade-title">
      <DialogTitle id="grade-title">Grade: {submission ? submission.name : ''}</DialogTitle>
      <DialogContent dividers>
        {submission && (
          <>
            <Typography variant="caption" color="text.secondary">
              Submitted {formatDateTime(submission.submittedAt)}
              {submission.isLate ? ' (late)' : ''}
            </Typography>
            <Box
              sx={{ p: 2, my: 1.5, bgcolor: 'action.hover', borderRadius: 1, whiteSpace: 'pre-wrap', maxHeight: 280, overflowY: 'auto' }}
              aria-label="Submission content"
            >
              {submission.content || (submission.files && submission.files.length ? 'No text; see attached files.' : 'No content.')}
            </Box>
            {submission.files && submission.files.length > 0 && (
              <Box sx={{ mb: 2 }}>
                <AttachmentList files={submission.files} />
              </Box>
            )}
            <Grid container spacing={2}>
              <Grid item xs={12} sm={4}>
                <TextField
                  label={maxMarks !== null ? `Marks (out of ${maxMarks})` : 'Marks'}
                  id="grade-marks"
                  type="number"
                  value={marks}
                  onChange={(e) => setMarks(e.target.value)}
                  inputProps={{ min: 0, max: maxMarks !== null ? maxMarks : undefined, step: 0.5 }}
                  error={Boolean(marksError)}
                  helperText={marksError || 'Optional'}
                />
              </Grid>
              <Grid item xs={12} sm={8}>
                <TextField
                  label="Feedback"
                  id="grade-feedback"
                  required
                  multiline
                  minRows={3}
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  error={Boolean(feedbackError) && feedback.length > 0}
                  helperText="Visible to the student and their parents."
                />
              </Grid>
            </Grid>
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" onClick={save} loading={busy} disabled={Boolean(marksError) || Boolean(feedbackError)}>
          Save feedback
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}
