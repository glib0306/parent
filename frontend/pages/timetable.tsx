import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  Grid,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import type { Subject, TeacherListItem, TimetableSlot } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import LoadingButton from '@/components/LoadingButton';
import ConfirmDialog from '@/components/ConfirmDialog';
import ChildSelector from '@/components/ChildSelector';
import TimetableGrid, { DAY_NAMES } from '@/components/TimetableGrid';
import { useApi } from '@/hooks/useApi';
import { useSections } from '@/hooks/useSections';
import { useMyChildren } from '@/hooks/useMyChildren';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { timetableService } from '@/services/curriculum';
import { academicService } from '@/services/academics';
import { teacherService } from '@/services/people';
import { toApiError } from '@/services/api';
import { fullName } from '@/utils/format';
import { STAFF_ROLES } from '@/utils/roles';

export default function TimetablePage() {
  const { hasRole } = useAuth();
  if (hasRole(...STAFF_ROLES)) return <StaffTimetable />;
  if (hasRole('parent')) return <ParentTimetable />;
  return <StudentTimetable />;
}

/* ================================================================ */

function StaffTimetable() {
  const { user, hasPermission } = useAuth();
  const toast = useToast();
  const teacherId = user && user.profile ? user.profile.teacherId : null;
  const canManage = hasPermission('academic.manage', 'school.manage');
  const { sections, loading: sectionsLoading } = useSections();
  const [mode, setMode] = useState<'mine' | 'section'>(teacherId && !canManage ? 'mine' : 'section');
  const [sectionId, setSectionId] = useState<number | ''>('');
  const [addOpen, setAddOpen] = useState(false);
  const [deleting, setDeleting] = useState<TimetableSlot | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    if (sectionId === '' && sections.length) setSectionId(sections[0].classSectionId);
  }, [sections, sectionId]);

  const showMine = mode === 'mine' && Boolean(teacherId);
  const enabled = showMine || sectionId !== '';
  const slots = useApi<TimetableSlot[]>(
    () => (showMine ? timetableService.list({ teacherId: teacherId as number }) : timetableService.list({ classSectionId: Number(sectionId) })),
    [showMine, sectionId, teacherId],
    enabled,
  );

  const remove = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await timetableService.remove(deleting.id);
      toast.success('Timetable slot deleted.');
      setDeleting(null);
      slots.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setDeleteBusy(false);
    }
  };

  const sectionLabel = sections.find((s) => s.classSectionId === sectionId);

  return (
    <>
      <PageHeader
        title="Timetable"
        subtitle={showMine ? 'Your weekly teaching schedule.' : 'Weekly lessons for a class section.'}
        actions={
          canManage ? (
            <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setAddOpen(true)}>
              Add slot
            </Button>
          ) : undefined
        }
      />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2.5 }} alignItems={{ sm: 'center' }}>
        {teacherId && (
          <ToggleButtonGroup
            exclusive
            size="small"
            value={mode}
            onChange={(_e, v: 'mine' | 'section' | null) => v && setMode(v)}
            aria-label="Timetable view"
          >
            <ToggleButton value="mine">My schedule</ToggleButton>
            <ToggleButton value="section">Class section</ToggleButton>
          </ToggleButtonGroup>
        )}
        {!showMine && (
          <FormControl sx={{ minWidth: 220 }}>
            <InputLabel id="tt-section-label">Class section</InputLabel>
            <Select
              labelId="tt-section-label"
              label="Class section"
              value={sectionId}
              onChange={(e) => setSectionId(e.target.value === '' ? '' : Number(e.target.value))}
            >
              {sections.map((s) => (
                <MenuItem key={s.classSectionId} value={s.classSectionId}>
                  {s.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}
      </Stack>
      {!showMine && !sectionsLoading && !sections.length ? (
        <EmptyState title="No class sections" description="There are no class sections available to you." />
      ) : (
        <>
          {slots.loading && !slots.data && <LoadingState label="Loading timetable…" />}
          <ErrorAlert error={slots.error} onRetry={slots.reload} />
          {slots.data && (
            <TimetableGrid
              slots={slots.data}
              perspective={showMine ? 'teacher' : 'class'}
              onDelete={canManage ? setDeleting : undefined}
              emptyTitle={showMine ? 'No lessons scheduled for you' : `No lessons scheduled${sectionLabel ? ` for ${sectionLabel.label}` : ''}`}
            />
          )}
        </>
      )}
      {canManage && (
        <AddSlotDialog
          open={addOpen}
          defaultSectionId={sectionId}
          sections={sections.map((s) => ({ id: s.classSectionId, label: s.label }))}
          onClose={() => setAddOpen(false)}
          onCreated={() => {
            setAddOpen(false);
            toast.success('Timetable slot added.');
            slots.reload();
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete timetable slot?"
        message={
          deleting
            ? `${deleting.subjectName} · ${deleting.label} · ${DAY_NAMES[deleting.dayOfWeek] || ''} ${deleting.startTime.slice(0, 5)}–${deleting.endTime.slice(0, 5)}`
            : ''
        }
        confirmLabel="Delete"
        destructive
        loading={deleteBusy}
        onConfirm={remove}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}

function ParentTimetable() {
  const { children, loading, error, selectedStudentId, setSelectedStudentId } = useMyChildren();
  const slots = useApi<TimetableSlot[]>(
    () => timetableService.list({ studentId: selectedStudentId as number }),
    [selectedStudentId],
    Boolean(selectedStudentId),
  );
  return (
    <>
      <PageHeader
        title="Timetable"
        subtitle="Your child's weekly lessons."
        actions={<ChildSelector childrenList={children} value={selectedStudentId} onChange={setSelectedStudentId} id="tt-child" />}
      />
      {loading && <LoadingState />}
      <ErrorAlert error={error} />
      {!loading && !children.length && !error && <EmptyState title="No children linked" description="Ask the school to link your child to your account." />}
      {slots.loading && !slots.data && selectedStudentId && <LoadingState label="Loading timetable…" />}
      <ErrorAlert error={slots.error} onRetry={slots.reload} />
      {slots.data && <TimetableGrid slots={slots.data} perspective="class" emptyTitle="No lessons scheduled yet" />}
    </>
  );
}

function StudentTimetable() {
  const slots = useApi<TimetableSlot[]>(() => timetableService.list({}), []);
  return (
    <>
      <PageHeader title="My timetable" subtitle="Your weekly lessons." />
      {slots.loading && !slots.data && <LoadingState label="Loading timetable…" />}
      <ErrorAlert error={slots.error} onRetry={slots.reload} />
      {slots.data && <TimetableGrid slots={slots.data} perspective="class" emptyTitle="No lessons scheduled yet" />}
    </>
  );
}

/* ================================================================ */

function AddSlotDialog({
  open,
  defaultSectionId,
  sections,
  onClose,
  onCreated,
}: {
  open: boolean;
  defaultSectionId: number | '';
  sections: { id: number; label: string }[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const subjects = useApi<Subject[]>(() => academicService.subjects(), [], open);
  const teachers = useApi<TeacherListItem[]>(() => teacherService.list(), [], open);
  const [sectionId, setSectionId] = useState<number | ''>('');
  const [subjectId, setSubjectId] = useState<number | ''>('');
  const [teacherId, setTeacherId] = useState<number | ''>('');
  const [day, setDay] = useState(1);
  const [start, setStart] = useState('08:00');
  const [end, setEnd] = useState('08:45');
  const [room, setRoom] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ conflict: boolean; message: string; raw: unknown } | null>(null);

  useEffect(() => {
    if (open) {
      setSectionId(defaultSectionId);
      setSubjectId('');
      setTeacherId('');
      setDay(1);
      setStart('08:00');
      setEnd('08:45');
      setRoom('');
      setTouched(false);
      setError(null);
    }
  }, [open, defaultSectionId]);

  const timeInvalid = Boolean(start) && Boolean(end) && end <= start;
  const valid = sectionId !== '' && subjectId !== '' && Boolean(start) && Boolean(end) && !timeInvalid;

  const submit = async () => {
    setTouched(true);
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      await timetableService.create({
        classSectionId: Number(sectionId),
        subjectId: Number(subjectId),
        teacherId: teacherId === '' ? undefined : teacherId,
        dayOfWeek: day,
        startTime: start,
        endTime: end,
        room: room.trim() || undefined,
      });
      onCreated();
    } catch (e) {
      const err = toApiError(e);
      setError({ conflict: err.code === 'CONFLICT' || err.status === 409, message: err.message, raw: err });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="tt-add-title">
      <DialogTitle id="tt-add-title">Add timetable slot</DialogTitle>
      <DialogContent dividers>
        {error &&
          (error.conflict ? (
            <Alert severity="error" sx={{ mb: 2 }} role="alert">
              <strong>Scheduling conflict.</strong> {error.message || 'The section or teacher is already booked at an overlapping time.'}
            </Alert>
          ) : (
            <ErrorAlert error={error.raw} />
          ))}
        <Grid container spacing={2}>
          <Grid item xs={12} sm={6}>
            <TextField
              select
              label="Class section"
              id="tt-add-section"
              required
              value={sectionId}
              onChange={(e) => setSectionId(e.target.value === '' ? '' : Number(e.target.value))}
              error={touched && sectionId === ''}
              helperText={touched && sectionId === '' ? 'Choose a section.' : undefined}
            >
              {sections.map((s) => (
                <MenuItem key={s.id} value={s.id}>
                  {s.label}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              select
              label="Subject"
              id="tt-add-subject"
              required
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value === '' ? '' : Number(e.target.value))}
              error={touched && subjectId === ''}
              helperText={touched && subjectId === '' ? 'Choose a subject.' : undefined}
            >
              {(subjects.data || []).map((s) => (
                <MenuItem key={s.id} value={s.id}>
                  {s.name}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              select
              label="Teacher (optional)"
              id="tt-add-teacher"
              value={teacherId}
              onChange={(e) => setTeacherId(e.target.value === '' ? '' : Number(e.target.value))}
            >
              <MenuItem value="">Not assigned</MenuItem>
              {(teachers.data || []).map((t) => (
                <MenuItem key={t.id} value={t.id}>
                  {fullName(t)}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField select label="Day" id="tt-add-day" required value={day} onChange={(e) => setDay(Number(e.target.value))}>
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <MenuItem key={d} value={d}>
                  {DAY_NAMES[d]}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={6} sm={4}>
            <TextField
              label="Start"
              id="tt-add-start"
              type="time"
              required
              value={start}
              onChange={(e) => setStart(e.target.value)}
              InputLabelProps={{ shrink: true }}
              error={touched && !start}
            />
          </Grid>
          <Grid item xs={6} sm={4}>
            <TextField
              label="End"
              id="tt-add-end"
              type="time"
              required
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              InputLabelProps={{ shrink: true }}
              error={(touched && !end) || timeInvalid}
              helperText={timeInvalid ? 'Must be after the start time.' : undefined}
            />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField label="Room (optional)" id="tt-add-room" value={room} onChange={(e) => setRoom(e.target.value)} inputProps={{ maxLength: 50 }} />
          </Grid>
        </Grid>
        <Box sx={{ height: 4 }} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" onClick={submit} loading={busy}>
          Add slot
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}
