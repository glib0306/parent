import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { Controller, useForm } from 'react-hook-form';
import {
  Autocomplete,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  Grid,
  InputLabel,
  LinearProgress,
  MenuItem,
  Select,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import type { FileRef, Student, StudentHomework, TeacherHomework } from '@/interfaces';
import FileAttachmentsField from '@/components/FileUpload';
import PageHeader from '@/components/PageHeader';
import DataTable, { Column } from '@/components/DataTable';
import StatusChip from '@/components/StatusChip';
import StatCard from '@/components/StatCard';
import LoadingButton from '@/components/LoadingButton';
import ChildSelector from '@/components/ChildSelector';
import EmptyState from '@/components/EmptyState';
import ErrorAlert from '@/components/ErrorAlert';
import SubmitHomeworkDialog from '@/components/SubmitHomeworkDialog';
import LoadingState from '@/components/LoadingState';
import { useApi } from '@/hooks/useApi';
import { useSections } from '@/hooks/useSections';
import { useMyChildren } from '@/hooks/useMyChildren';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { homeworkService } from '@/services/homework';
import { academicService } from '@/services/academics';
import { fieldState, muiField } from '@/utils/forms';
import { formatDateTime, formatNumber, fullName, localDateTimeToIso } from '@/utils/format';
import { STAFF_ROLES } from '@/utils/roles';

export default function HomeworkPage() {
  const { hasRole } = useAuth();
  if (hasRole(...STAFF_ROLES)) return <TeacherHomeworkView />;
  if (hasRole('parent')) return <ParentHomeworkView />;
  return <StudentHomeworkView />;
}

/* ================================================================ */

function TeacherHomeworkView() {
  const router = useRouter();
  const toast = useToast();
  const { hasRole } = useAuth();
  const canCreate = hasRole('teacher');
  const { sections } = useSections();
  const [sectionId, setSectionId] = useState<number | ''>('');
  const [open, setOpen] = useState(false);
  const list = useApi<TeacherHomework[]>(() => homeworkService.listForTeacher(sectionId === '' ? undefined : sectionId), [sectionId]);
  const rows = list.data || [];

  const totals = rows.reduce(
    (acc, h) => ({ assigned: acc.assigned + h.assigned, submitted: acc.submitted + h.submitted, graded: acc.graded + h.graded }),
    { assigned: 0, submitted: 0, graded: 0 },
  );
  const now = Date.now();
  const open_ = rows.filter((h) => new Date(h.dueAt).getTime() >= now).length;

  const columns: Column<TeacherHomework>[] = [
    { key: 'title', label: 'Title', sortable: true },
    { key: 'subjectName', label: 'Subject', sortable: true },
    { key: 'label', label: 'Class', sortable: true, hideOnMobile: true },
    { key: 'dueAt', label: 'Due', sortable: true, render: (h) => formatDateTime(h.dueAt) },
    {
      key: 'submitted',
      label: 'Submitted',
      sortable: true,
      value: (h) => (h.assigned ? h.submitted / h.assigned : 0),
      render: (h) => (
        <Box sx={{ minWidth: 110 }}>
          <Typography variant="caption">
            {h.submitted}/{h.assigned}
          </Typography>
          <LinearProgress variant="determinate" value={h.assigned ? (h.submitted / h.assigned) * 100 : 0} aria-label="Submission rate" />
        </Box>
      ),
    },
    {
      key: 'graded',
      label: 'Graded',
      sortable: true,
      render: (h) => (
        <Chip size="small" color={h.submitted && h.graded >= h.submitted ? 'success' : 'default'} label={`${h.graded}/${h.submitted}`} />
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Homework"
        subtitle="Assignments, submissions and grading."
        actions={
          canCreate ? (
            <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setOpen(true)}>
              New homework
            </Button>
          ) : undefined
        }
      />
      <Grid container spacing={2.5} sx={{ mb: 2.5 }}>
        <Grid item xs={6} md={3}>
          <StatCard label="Assignments" value={rows.length} loading={list.loading} />
        </Grid>
        <Grid item xs={6} md={3}>
          <StatCard label="Open (not yet due)" value={open_} color="info" loading={list.loading} />
        </Grid>
        <Grid item xs={6} md={3}>
          <StatCard
            label="Submission rate"
            value={totals.assigned ? `${Math.round((totals.submitted / totals.assigned) * 100)}%` : '—'}
            color="success"
            loading={list.loading}
          />
        </Grid>
        <Grid item xs={6} md={3}>
          <StatCard label="Awaiting grading" value={totals.submitted - totals.graded} color="warning" loading={list.loading} />
        </Grid>
      </Grid>
      <DataTable
        ariaLabel="Homework assignments"
        columns={columns}
        rows={rows}
        rowKey={(h) => h.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        searchable
        onRowClick={(h) => router.push(`/homework/${h.id}`)}
        toolbar={
          <FormControl sx={{ minWidth: 200 }}>
            <InputLabel id="hw-section-label">Class / section</InputLabel>
            <Select
              labelId="hw-section-label"
              label="Class / section"
              value={sectionId}
              onChange={(e) => setSectionId(e.target.value === '' ? '' : Number(e.target.value))}
            >
              <MenuItem value="">All</MenuItem>
              {sections.map((s) => (
                <MenuItem key={s.classSectionId} value={s.classSectionId}>
                  {s.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        }
        emptyTitle="No homework yet"
      />
      {canCreate && (
        <CreateHomeworkDialog
          open={open}
          onClose={() => setOpen(false)}
          onCreated={() => {
            setOpen(false);
            toast.success('Homework assigned. Students and parents will be notified.');
            list.reload();
          }}
        />
      )}
    </>
  );
}

interface CreateForm {
  classSectionId: number | '';
  subjectId: number | '';
  title: string;
  description: string;
  dueAt: string;
  maxMarks: string;
}

function CreateHomeworkDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const toast = useToast();
  const { sections } = useSections();
  const subjects = useApi(() => academicService.subjects(), [], open);
  const [individual, setIndividual] = useState(false);
  const [targets, setTargets] = useState<Student[]>([]);
  const [attachment, setAttachment] = useState<FileRef[]>([]);
  const {
    register,
    control,
    handleSubmit,
    watch,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CreateForm>({
    defaultValues: { classSectionId: '', subjectId: '', title: '', description: '', dueAt: '', maxMarks: '' },
  });
  const sectionId = watch('classSectionId');
  const section = sections.find((s) => s.classSectionId === sectionId);
  const subjectOptions = section && section.subjects.length ? section.subjects : (subjects.data || []).map((s) => ({ subjectId: s.id, subjectName: s.name }));

  const roster = useApi(() => academicService.sectionStudents(Number(sectionId)), [sectionId], open && individual && sectionId !== '');

  useEffect(() => {
    if (open) {
      reset();
      setIndividual(false);
      setTargets([]);
      setAttachment([]);
    }
  }, [open, reset]);

  useEffect(() => {
    setTargets([]);
    if (section && section.subjects.length === 1) setValue('subjectId', section.subjects[0].subjectId);
  }, [sectionId]); // eslint-disable-line react-hooks/exhaustive-deps

  const onSubmit = async (v: CreateForm) => {
    if (individual && !targets.length) {
      toast.notify('Choose at least one student or switch off individual assignment.', 'warning');
      return;
    }
    try {
      await homeworkService.create({
        classSectionId: Number(v.classSectionId),
        subjectId: Number(v.subjectId),
        title: v.title.trim(),
        description: v.description.trim() || undefined,
        dueAt: localDateTimeToIso(v.dueAt),
        maxMarks: v.maxMarks === '' ? undefined : Number(v.maxMarks),
        studentIds: individual ? targets.map((t) => t.id) : undefined,
        attachmentFileId: attachment.length ? attachment[0].id : undefined,
      });
      onCreated();
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="hw-create-title">
      <form noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="hw-create-title">New homework</DialogTitle>
        <DialogContent dividers>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6}>
              <Controller
                name="classSectionId"
                control={control}
                rules={{ required: 'Choose a class.' }}
                render={({ field }) => (
                  <TextField select label="Class / section" id="hw-class" required {...field} {...fieldState(errors.classSectionId)}>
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
                  <TextField select label="Subject" id="hw-subject" required {...field} {...fieldState(errors.subjectId)}>
                    {subjectOptions.map((s) => (
                      <MenuItem key={s.subjectId} value={s.subjectId}>
                        {s.subjectName}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
            <Grid item xs={12}>
              <TextField
                label="Title"
                required
                {...muiField(register, 'title', { required: 'Title is required.', maxLength: { value: 200, message: 'Max 200 characters.' } })}
                {...fieldState(errors.title)}
              />
            </Grid>
            <Grid item xs={12}>
              <TextField label="Instructions" multiline minRows={3} {...muiField(register, 'description')} />
            </Grid>
            <Grid item xs={12}>
              <Typography variant="subtitle2" component="p" sx={{ mb: 1 }}>
                Attachment (optional)
              </Typography>
              <FileAttachmentsField
                id="hw-attachment"
                category="homework"
                files={attachment}
                onChange={setAttachment}
                max={1}
                label="Attach worksheet or resource"
                disabled={isSubmitting}
              />
            </Grid>
            <Grid item xs={12} sm={7}>
              <TextField
                label="Due"
                type="datetime-local"
                required
                InputLabelProps={{ shrink: true }}
                {...muiField(register, 'dueAt', {
                  required: 'Due date is required.',
                  validate: (v) => new Date(v).getTime() > Date.now() || 'Due date must be in the future.',
                })}
                {...fieldState(errors.dueAt)}
              />
            </Grid>
            <Grid item xs={12} sm={5}>
              <TextField
                label="Max marks"
                type="number"
                inputProps={{ min: 0 }}
                {...muiField(register, 'maxMarks', {
                  validate: (v) => v === '' || (Number(v) > 0 && Number(v) <= 1000) || 'Enter a value between 1 and 1000.',
                })}
                {...fieldState(errors.maxMarks, 'Optional')}
              />
            </Grid>
            <Grid item xs={12}>
              <FormControlLabel
                control={<Switch checked={individual} onChange={(e) => setIndividual(e.target.checked)} disabled={sectionId === ''} />}
                label="Assign to specific students only"
              />
              {individual && (
                <Autocomplete
                  multiple
                  id="hw-targets"
                  options={roster.data || []}
                  loading={roster.loading}
                  value={targets}
                  onChange={(_e, v) => setTargets(v)}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  getOptionLabel={(s) => `${fullName(s)} (${s.studentNo})`}
                  renderInput={(params) => <TextField {...params} label="Students" sx={{ mt: 1 }} />}
                />
              )}
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <LoadingButton type="submit" variant="contained" loading={isSubmitting}>
            Assign homework
          </LoadingButton>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/* ================================================================ */

function homeworkColumns(action?: (h: StudentHomework) => React.ReactNode): Column<StudentHomework>[] {
  const cols: Column<StudentHomework>[] = [
    { key: 'title', label: 'Title', sortable: true },
    { key: 'subjectName', label: 'Subject', sortable: true },
    {
      key: 'dueAt',
      label: 'Due',
      sortable: true,
      render: (h) => (
        <Stack direction="row" spacing={1} alignItems="center">
          <span>{formatDateTime(h.dueAt)}</span>
          {h.isOverdue && <Chip size="small" color="error" label="Overdue" />}
        </Stack>
      ),
    },
    { key: 'status', label: 'Status', sortable: true, render: (h) => <StatusChip status={h.status} /> },
    {
      key: 'marks',
      label: 'Marks',
      align: 'right',
      render: (h) => (h.marks !== null ? `${formatNumber(h.marks)}${h.maxMarks ? `/${h.maxMarks}` : ''}` : '—'),
    },
    { key: 'feedback', label: 'Feedback', hideOnMobile: true, render: (h) => h.feedback || '—' },
  ];
  if (action) cols.push({ key: 'action', label: '', align: 'right', render: action });
  return cols;
}

function StudentHomeworkView() {
  const toast = useToast();
  const router = useRouter();
  const list = useApi<StudentHomework[]>(() => homeworkService.listForStudent(), []);
  const [submitting, setSubmitting] = useState<StudentHomework | null>(null);

  return (
    <>
      <PageHeader title="My homework" subtitle="Submit assignments before their deadlines." />
      <DataTable
        ariaLabel="My homework"
        columns={homeworkColumns((h) =>
          h.status === 'assigned' ? (
            <Button
              size="small"
              variant="contained"
              onClick={(e) => {
                e.stopPropagation();
                setSubmitting(h);
              }}
            >
              Submit
            </Button>
          ) : null,
        )}
        rows={list.data || []}
        rowKey={(h) => h.homeworkId}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        searchable
        onRowClick={(h) => router.push(`/homework/${h.homeworkId}`)}
        emptyTitle="No homework assigned"
      />
      <SubmitHomeworkDialog
        homework={submitting}
        onClose={() => setSubmitting(null)}
        onSubmitted={() => {
          setSubmitting(null);
          toast.success('Homework submitted.');
          list.reload();
        }}
      />
    </>
  );
}

function ParentHomeworkView() {
  const { children, loading, error, selectedStudentId, setSelectedStudentId } = useMyChildren();
  const list = useApi<StudentHomework[]>(
    () => homeworkService.listForStudent(selectedStudentId as number),
    [selectedStudentId],
    Boolean(selectedStudentId),
  );
  const items = list.data || [];
  return (
    <>
      <PageHeader
        title="Homework"
        subtitle="Your child's assignments and teacher feedback."
        actions={<ChildSelector childrenList={children} value={selectedStudentId} onChange={setSelectedStudentId} />}
      />
      {loading && <LoadingState />}
      <ErrorAlert error={error} />
      {!loading && !children.length && !error && <EmptyState title="No children linked to your account" />}
      {selectedStudentId && (
        <>
          <Grid container spacing={2.5} sx={{ mb: 2.5 }}>
            <Grid item xs={6} md={3}>
              <StatCard label="Pending" value={items.filter((h) => h.status === 'assigned').length} color="warning" loading={list.loading} />
            </Grid>
            <Grid item xs={6} md={3}>
              <StatCard label="Overdue" value={items.filter((h) => h.isOverdue).length} color="error" loading={list.loading} />
            </Grid>
            <Grid item xs={6} md={3}>
              <StatCard label="Submitted" value={items.filter((h) => h.status === 'submitted' || h.status === 'late').length} color="info" loading={list.loading} />
            </Grid>
            <Grid item xs={6} md={3}>
              <StatCard label="Graded" value={items.filter((h) => h.status === 'graded').length} color="success" loading={list.loading} />
            </Grid>
          </Grid>
          <DataTable
            ariaLabel="Child homework"
            columns={homeworkColumns()}
            rows={items}
            rowKey={(h) => h.homeworkId}
            loading={list.loading}
            error={list.error}
            onRetry={list.reload}
            searchable
            emptyTitle="No homework assigned"
          />
        </>
      )}
    </>
  );
}
