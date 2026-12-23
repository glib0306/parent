import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import { Controller, useForm } from 'react-hook-form';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  LinearProgress,
  MenuItem,
  Paper,
  Stack,
  Step,
  StepLabel,
  Stepper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import SaveOutlined from '@mui/icons-material/SaveOutlined';
import type { ExaminationDetail, ExamResultRow, ExamSchedule, ScheduleResults } from '@/interfaces';
import { EXAM_STATUS_FLOW } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import SectionCard from '@/components/SectionCard';
import DataTable, { Column } from '@/components/DataTable';
import StatusChip from '@/components/StatusChip';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import LoadingButton from '@/components/LoadingButton';
import ConfirmDialog from '@/components/ConfirmDialog';
import { useApi } from '@/hooks/useApi';
import { useSections } from '@/hooks/useSections';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { examService } from '@/services/exams';
import { academicService } from '@/services/academics';
import { fieldState, muiField } from '@/utils/forms';
import { formatDate, formatPercent, humanize, isoDate } from '@/utils/format';
import { EXAM_MANAGER_ROLES } from '@/utils/roles';
import { canEnterMarks, nextTransition } from '@/utils/examWorkflow';

export default function ExaminationDetailPage() {
  const router = useRouter();
  const id = Number(router.query.id);
  const toast = useToast();
  const { user, hasRole } = useAuth();
  const exam = useApi<ExaminationDetail>(() => examService.get(id), [id], Boolean(id));
  const [scheduleId, setScheduleId] = useState<number | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const sid = Number(router.query.scheduleId);
    if (sid) setScheduleId(sid);
  }, [router.query.scheduleId]);

  if (!router.isReady || (exam.loading && !exam.data)) return <LoadingState label="Loading examination…" />;
  if (exam.error) return <ErrorAlert error={exam.error} onRetry={exam.reload} />;
  if (!exam.data) return null;
  const e = exam.data;
  const transition = nextTransition(e.status, user);
  const canSchedule = hasRole(...EXAM_MANAGER_ROLES) && (e.status === 'draft' || e.status === 'scheduled');
  const selected = e.schedules.find((s) => s.id === scheduleId) || null;

  const doTransition = async () => {
    if (!transition) return;
    setBusy(true);
    try {
      await examService.setStatus(e.id, transition.to);
      toast.success(`Status changed to ${humanize(transition.to)}.`);
      setConfirmOpen(false);
      exam.reload();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<ExamSchedule>[] = [
    { key: 'label', label: 'Class', sortable: true },
    { key: 'subjectName', label: 'Subject', sortable: true },
    { key: 'examDate', label: 'Date', sortable: true, render: (s) => formatDate(s.examDate) },
    { key: 'maxMarks', label: 'Max', align: 'right' },
    { key: 'passMarks', label: 'Pass', align: 'right', hideOnMobile: true, render: (s) => (s.passMarks !== null ? s.passMarks : '—') },
    {
      key: 'resultsEntered',
      label: 'Results entered',
      value: (s) => (s.studentCount ? s.resultsEntered / s.studentCount : 0),
      sortable: true,
      render: (s) => (
        <Box sx={{ minWidth: 110 }}>
          <Typography variant="caption">
            {s.resultsEntered}/{s.studentCount}
          </Typography>
          <LinearProgress variant="determinate" value={s.studentCount ? (s.resultsEntered / s.studentCount) * 100 : 0} aria-label="Results entered" />
        </Box>
      ),
    },
    {
      key: 'open',
      label: '',
      align: 'right',
      render: (s) => (
        <Button size="small" variant={s.id === scheduleId ? 'contained' : 'outlined'} onClick={() => setScheduleId(s.id)}>
          {canEnterMarks(e.status, user) ? 'Enter marks' : 'View results'}
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={e.name}
        breadcrumbs={[{ label: 'Examinations', href: '/examinations' }, { label: e.name }]}
        subtitle={
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <span>{humanize(e.examType)}</span>
            {e.termName && <span>· {e.termName}</span>}
            {e.weight !== null && <span>· weight {e.weight}</span>}
            <StatusChip status={e.status} />
          </Stack>
        }
        actions={
          <>
            {canSchedule && (
              <Button variant="outlined" startIcon={<AddOutlined />} onClick={() => setAddOpen(true)}>
                Add schedule
              </Button>
            )}
            {transition && (
              <Button variant="contained" onClick={() => setConfirmOpen(true)}>
                {transition.label}
              </Button>
            )}
          </>
        }
      />
      <Paper variant="outlined" sx={{ p: 2, mb: 3, overflowX: 'auto' }}>
        <Stepper activeStep={EXAM_STATUS_FLOW.indexOf(e.status)} alternativeLabel aria-label="Examination status">
          {EXAM_STATUS_FLOW.map((s) => (
            <Step key={s} completed={EXAM_STATUS_FLOW.indexOf(s) < EXAM_STATUS_FLOW.indexOf(e.status) || e.status === 'published'}>
              <StepLabel>{humanize(s)}</StepLabel>
            </Step>
          ))}
        </Stepper>
      </Paper>
      <DataTable
        ariaLabel="Examination schedules"
        columns={columns}
        rows={e.schedules}
        rowKey={(s) => s.id}
        searchable
        emptyTitle="No schedules yet"
        emptyDescription={canSchedule ? 'Add a schedule for each class and subject.' : undefined}
      />
      {selected && (
        <Box sx={{ mt: 3 }}>
          <MarksEntry
            examId={e.id}
            schedule={selected}
            editable={canEnterMarks(e.status, user)}
            onSaved={() => exam.reload()}
          />
        </Box>
      )}
      <ConfirmDialog
        open={confirmOpen}
        title={transition ? `${transition.label}?` : ''}
        message={transition ? transition.confirm : ''}
        confirmLabel={transition ? transition.label : 'Confirm'}
        loading={busy}
        onConfirm={doTransition}
        onClose={() => setConfirmOpen(false)}
      />
      {canSchedule && (
        <AddScheduleDialog
          examId={e.id}
          open={addOpen}
          onClose={() => setAddOpen(false)}
          onCreated={() => {
            setAddOpen(false);
            toast.success('Schedule added.');
            exam.reload();
          }}
        />
      )}
    </>
  );
}

/* ---------------------------------------------------------------- */

interface DraftRow extends ExamResultRow {
  draftMarks: string;
  draftAbsent: boolean;
  draftRemarks: string;
}

function marksError(row: DraftRow, maxMarks: number): string | null {
  if (row.draftAbsent || row.draftMarks === '') return null;
  const n = Number(row.draftMarks);
  if (isNaN(n)) return 'Not a number';
  if (n < 0) return 'Cannot be negative';
  if (n > maxMarks) return `Max ${maxMarks}`;
  return null;
}

function MarksEntry({
  examId,
  schedule,
  editable,
  onSaved,
}: {
  examId: number;
  schedule: ExamSchedule;
  editable: boolean;
  onSaved: () => void;
}) {
  const toast = useToast();
  const results = useApi<ScheduleResults>(() => examService.results(schedule.id), [schedule.id]);
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [saving, setSaving] = useState(false);

  const maxMarks = results.data ? results.data.maxMarks : schedule.maxMarks;
  const isEditable = editable && (!results.data || results.data.examStatus === 'marks_entry');

  useEffect(() => {
    setRows(
      (results.data ? results.data.rows : []).map((r) => ({
        ...r,
        draftMarks: r.marks !== null ? String(r.marks) : '',
        draftAbsent: r.isAbsent,
        draftRemarks: r.remarks || '',
      })),
    );
  }, [results.data]);

  const errors = useMemo(() => rows.map((r) => marksError(r, maxMarks)), [rows, maxMarks]);
  const hasErrors = errors.some(Boolean);
  const changed = rows.filter(
    (r) =>
      r.draftAbsent !== r.isAbsent ||
      r.draftRemarks !== (r.remarks || '') ||
      r.draftMarks !== (r.marks !== null ? String(r.marks) : ''),
  );

  const setRow = (studentId: number, patch: Partial<DraftRow>) =>
    setRows((prev) => prev.map((r) => (r.studentId === studentId ? { ...r, ...patch } : r)));

  const save = async () => {
    if (hasErrors) {
      toast.notify(`Fix the highlighted marks (0 – ${maxMarks}) before saving.`, 'warning');
      return;
    }
    const payload = changed
      .filter((r) => r.draftAbsent || r.draftMarks !== '' || r.draftRemarks)
      .map((r) => ({
        studentId: r.studentId,
        marks: r.draftAbsent || r.draftMarks === '' ? undefined : Number(r.draftMarks),
        isAbsent: r.draftAbsent || undefined,
        remarks: r.draftRemarks.trim() || undefined,
      }));
    if (!payload.length) {
      toast.notify('No changes to save.', 'info');
      return;
    }
    setSaving(true);
    try {
      await examService.saveResults(examId, { scheduleId: schedule.id, results: payload });
      toast.success(`Saved ${payload.length} result${payload.length === 1 ? '' : 's'}.`);
      results.reload();
      onSaved();
    } catch (e) {
      toast.error(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SectionCard
      title={`${schedule.subjectName} — ${schedule.label}`}
      subheader={`${formatDate(schedule.examDate)} · out of ${maxMarks}${schedule.passMarks !== null ? ` · pass ${schedule.passMarks}` : ''}`}
      action={
        isEditable ? (
          <LoadingButton variant="contained" startIcon={<SaveOutlined />} onClick={save} loading={saving} disabled={!changed.length}>
            Save marks
          </LoadingButton>
        ) : undefined
      }
    >
      {!isEditable && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Marks can only be entered while the examination is in <strong>marks entry</strong>. Percentage and grade are computed by the server.
        </Alert>
      )}
      <ErrorAlert error={results.error} onRetry={results.reload} />
      {results.loading && <LoadingState label="Loading roster…" />}
      {!results.loading && results.data && !rows.length && <EmptyState compact title="No students in this section" />}
      {rows.length > 0 && !results.loading && (
        <TableContainer>
          <Table size="small" aria-label="Marks entry">
            <TableHead>
              <TableRow>
                <TableCell>Student</TableCell>
                <TableCell sx={{ width: 140 }}>Marks / {maxMarks}</TableCell>
                <TableCell align="center">Absent</TableCell>
                <TableCell align="right">%</TableCell>
                <TableCell align="center">Grade</TableCell>
                <TableCell sx={{ minWidth: 160 }}>Remarks</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={r.studentId}>
                  <TableCell>
                    <Typography variant="body2" fontWeight={600}>
                      {r.name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {r.studentNo}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <TextField
                      type="number"
                      value={r.draftAbsent ? '' : r.draftMarks}
                      disabled={!isEditable || r.draftAbsent}
                      onChange={(e) => setRow(r.studentId, { draftMarks: e.target.value })}
                      error={Boolean(errors[i])}
                      helperText={errors[i] || undefined}
                      inputProps={{ min: 0, max: maxMarks, step: 0.5, 'aria-label': `Marks for ${r.name}` }}
                    />
                  </TableCell>
                  <TableCell align="center">
                    <Checkbox
                      checked={r.draftAbsent}
                      disabled={!isEditable}
                      onChange={(e) => setRow(r.studentId, { draftAbsent: e.target.checked })}
                      inputProps={{ 'aria-label': `${r.name} was absent` }}
                    />
                  </TableCell>
                  <TableCell align="right">{formatPercent(r.percentage)}</TableCell>
                  <TableCell align="center">{r.grade || '—'}</TableCell>
                  <TableCell>
                    <TextField
                      value={r.draftRemarks}
                      disabled={!isEditable}
                      onChange={(e) => setRow(r.studentId, { draftRemarks: e.target.value })}
                      inputProps={{ 'aria-label': `Remarks for ${r.name}`, maxLength: 255 }}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </SectionCard>
  );
}

/* ---------------------------------------------------------------- */

interface ScheduleForm {
  classSectionId: number | '';
  subjectId: number | '';
  examDate: string;
  maxMarks: string;
  passMarks: string;
}

function AddScheduleDialog({ examId, open, onClose, onCreated }: { examId: number; open: boolean; onClose: () => void; onCreated: () => void }) {
  const toast = useToast();
  const { sections } = useSections();
  const subjects = useApi(() => academicService.subjects(), [], open);
  const {
    register,
    control,
    handleSubmit,
    reset,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<ScheduleForm>({
    defaultValues: { classSectionId: '', subjectId: '', examDate: isoDate(7), maxMarks: '100', passMarks: '' },
  });

  useEffect(() => {
    if (open) reset();
  }, [open, reset]);

  const onSubmit = async (v: ScheduleForm) => {
    try {
      await examService.addSchedule(examId, {
        classSectionId: Number(v.classSectionId),
        subjectId: Number(v.subjectId),
        examDate: v.examDate,
        maxMarks: Number(v.maxMarks),
        passMarks: v.passMarks === '' ? undefined : Number(v.passMarks),
      });
      onCreated();
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="sched-title">
      <form noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="sched-title">Add schedule</DialogTitle>
        <DialogContent dividers>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6}>
              <Controller
                name="classSectionId"
                control={control}
                rules={{ required: 'Choose a class.' }}
                render={({ field }) => (
                  <TextField select label="Class / section" id="sched-class" required {...field} {...fieldState(errors.classSectionId)}>
                    {sections.map((s) => (
                      <MenuItem key={s.classSectionId} value={s.classSectionId}>
                        {s.label}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <Controller
                name="subjectId"
                control={control}
                rules={{ required: 'Choose a subject.' }}
                render={({ field }) => (
                  <TextField select label="Subject" id="sched-subject" required {...field} {...fieldState(errors.subjectId)}>
                    {(subjects.data || []).map((s) => (
                      <MenuItem key={s.id} value={s.id}>
                        {s.name}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
            <Grid item xs={12} sm={4}>
              <TextField
                label="Exam date"
                type="date"
                required
                InputLabelProps={{ shrink: true }}
                {...muiField(register, 'examDate', { required: 'Date is required.' })}
                {...fieldState(errors.examDate)}
              />
            </Grid>
            <Grid item xs={6} sm={4}>
              <TextField
                label="Max marks"
                type="number"
                required
                {...muiField(register, 'maxMarks', {
                  required: 'Required.',
                  validate: (v) => Number(v) > 0 || 'Must be greater than 0.',
                })}
                {...fieldState(errors.maxMarks)}
              />
            </Grid>
            <Grid item xs={6} sm={4}>
              <TextField
                label="Pass marks"
                type="number"
                {...muiField(register, 'passMarks', {
                  validate: (v) =>
                    v === '' || (Number(v) >= 0 && Number(v) <= Number(getValues('maxMarks'))) || 'Must be between 0 and max marks.',
                })}
                {...fieldState(errors.passMarks, 'Optional')}
              />
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <LoadingButton type="submit" variant="contained" loading={isSubmitting}>
            Add schedule
          </LoadingButton>
        </DialogActions>
      </form>
    </Dialog>
  );
}
