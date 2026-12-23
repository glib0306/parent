import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  Grid,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import MenuBookOutlined from '@mui/icons-material/MenuBookOutlined';
import type { AcademicYear, Curriculum, CurriculumDetail, GradeLevel, LearningObjective, Subject } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import SectionCard from '@/components/SectionCard';
import DataTable, { Column } from '@/components/DataTable';
import LoadingButton from '@/components/LoadingButton';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import ConfirmDialog from '@/components/ConfirmDialog';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { curriculumService } from '@/services/curriculum';
import { academicService } from '@/services/academics';
import { ACCESS } from '@/utils/navigation';

export default function CurriculumPage() {
  const router = useRouter();
  const { user } = useAuth();
  const canManage = Boolean(user && ACCESS.curriculumManage(user));
  const [subjectId, setSubjectId] = useState<number | ''>('');
  const [createOpen, setCreateOpen] = useState(false);
  const subjects = useApi<Subject[]>(() => academicService.subjects(), []);
  const list = useApi<Curriculum[]>(() => curriculumService.list(subjectId === '' ? undefined : subjectId), [subjectId]);
  const toast = useToast();

  const selectedId = Number(router.query.id) || null;
  const select = (id: number | null) => {
    const query = { ...router.query };
    if (id) query.id = String(id);
    else delete query.id;
    router.replace({ pathname: router.pathname, query }, undefined, { shallow: true });
  };

  const columns: Column<Curriculum>[] = [
    { key: 'name', label: 'Curriculum', sortable: true },
    { key: 'subjectName', label: 'Subject', sortable: true },
    {
      key: 'gradeLevel',
      label: 'Grade level',
      hideOnMobile: true,
      value: (c) => (c.gradeLevel === null || c.gradeLevel === undefined ? '' : String(c.gradeLevel)),
      render: (c) => (c.gradeLevel === null || c.gradeLevel === undefined || c.gradeLevel === '' ? '—' : String(c.gradeLevel)),
    },
    { key: 'objectiveCount', label: 'Objectives', align: 'right', sortable: true },
  ];

  return (
    <>
      <PageHeader
        title="Curriculum"
        subtitle={canManage ? 'Curricula and learning objectives per subject and grade level.' : 'Curricula and learning objectives (read-only).'}
        actions={
          canManage ? (
            <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setCreateOpen(true)}>
              New curriculum
            </Button>
          ) : undefined
        }
      />
      <Grid container spacing={2.5}>
        <Grid item xs={12} lg={selectedId ? 5 : 12}>
          <DataTable
            ariaLabel="Curricula"
            columns={columns}
            rows={list.data || []}
            rowKey={(c) => c.id}
            loading={list.loading}
            error={list.error}
            onRetry={list.reload}
            searchable
            searchPlaceholder="Search curricula"
            onRowClick={(c) => select(c.id)}
            toolbar={
              <FormControl sx={{ minWidth: 200 }}>
                <InputLabel id="cur-subject-filter-label">Subject</InputLabel>
                <Select
                  labelId="cur-subject-filter-label"
                  label="Subject"
                  value={subjectId}
                  onChange={(e) => setSubjectId(e.target.value === '' ? '' : Number(e.target.value))}
                >
                  <MenuItem value="">All subjects</MenuItem>
                  {(subjects.data || []).map((s) => (
                    <MenuItem key={s.id} value={s.id}>
                      {s.name}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            }
            emptyTitle="No curricula yet"
            emptyDescription={canManage ? 'Create a curriculum to start adding learning objectives.' : undefined}
          />
        </Grid>
        {selectedId && (
          <Grid item xs={12} lg={7}>
            <CurriculumDetailPanel
              id={selectedId}
              canManage={canManage}
              onClose={() => select(null)}
              onChanged={() => list.reload()}
            />
          </Grid>
        )}
      </Grid>
      {canManage && (
        <CreateCurriculumDialog
          open={createOpen}
          subjects={subjects.data || []}
          onClose={() => setCreateOpen(false)}
          onCreated={(c) => {
            setCreateOpen(false);
            toast.success('Curriculum created.');
            list.reload();
            if (c && c.id) select(c.id);
          }}
        />
      )}
    </>
  );
}

/* ---------------------------------------------------------------- */

function CurriculumDetailPanel({
  id,
  canManage,
  onClose,
  onChanged,
}: {
  id: number;
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const detail = useApi<CurriculumDetail>(() => curriculumService.get(id), [id]);
  const [addOpen, setAddOpen] = useState(false);
  const [deleting, setDeleting] = useState<LearningObjective | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const d = detail.data;

  const remove = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await curriculumService.deleteObjective(deleting.id);
      toast.success('Objective deleted.');
      setDeleting(null);
      detail.reload();
      onChanged();
    } catch (e) {
      toast.error(e);
    } finally {
      setDeleteBusy(false);
    }
  };

  const objectives = useMemo(
    () =>
      d
        ? [...(d.objectives || [])].sort(
            (a, b) => (a.sequenceNo === null ? 1e9 : a.sequenceNo) - (b.sequenceNo === null ? 1e9 : b.sequenceNo),
          )
        : [],
    [d],
  );

  const columns: Column<LearningObjective>[] = [
    { key: 'sequenceNo', label: '#', width: 48, render: (o) => (o.sequenceNo === null ? '—' : o.sequenceNo) },
    { key: 'code', label: 'Code', sortable: true },
    { key: 'description', label: 'Objective', render: (o) => <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{o.description}</Typography> },
    { key: 'termName', label: 'Term', hideOnMobile: true, render: (o) => o.termName || '—' },
  ];
  if (canManage) {
    columns.push({
      key: 'actions',
      label: '',
      align: 'right',
      render: (o) => (
        <Tooltip title="Delete objective">
          <IconButton size="small" onClick={() => setDeleting(o)} aria-label={`Delete objective ${o.code}`}>
            <DeleteOutline fontSize="small" />
          </IconButton>
        </Tooltip>
      ),
    });
  }

  return (
    <SectionCard
      title={d ? d.name : 'Curriculum'}
      subheader={d ? `${d.subjectName}${d.gradeLevel !== null && d.gradeLevel !== undefined && d.gradeLevel !== '' ? ` · ${d.gradeLevel}` : ''}` : undefined}
      action={
        <Stack direction="row" spacing={1}>
          {canManage && d && (
            <Button size="small" variant="contained" startIcon={<AddOutlined />} onClick={() => setAddOpen(true)}>
              Add objective
            </Button>
          )}
          <Button size="small" onClick={onClose} aria-label="Close curriculum details">
            Close
          </Button>
        </Stack>
      }
    >
      {detail.loading && !d && <LoadingState label="Loading curriculum…" />}
      <ErrorAlert error={detail.error} onRetry={detail.reload} />
      {d && (
        <>
          {d.description && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2, whiteSpace: 'pre-wrap' }}>
              {d.description}
            </Typography>
          )}
          <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
            <Chip size="small" icon={<MenuBookOutlined />} label={`${objectives.length} learning objective(s)`} />
          </Stack>
          {objectives.length ? (
            <DataTable ariaLabel="Learning objectives" columns={columns} rows={objectives} rowKey={(o) => o.id} dense initialPageSize={25} />
          ) : (
            <EmptyState compact title="No learning objectives yet" description={canManage ? 'Add the first objective.' : undefined} />
          )}
        </>
      )}
      {canManage && (
        <AddObjectiveDialog
          open={addOpen}
          curriculumId={id}
          onClose={() => setAddOpen(false)}
          onAdded={() => {
            setAddOpen(false);
            toast.success('Objective added.');
            detail.reload();
            onChanged();
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete learning objective?"
        message={deleting ? `“${deleting.code} — ${deleting.description}” will be removed from this curriculum.` : ''}
        confirmLabel="Delete"
        destructive
        loading={deleteBusy}
        onConfirm={remove}
        onClose={() => setDeleting(null)}
      />
    </SectionCard>
  );
}

/* ---------------------------------------------------------------- */

function CreateCurriculumDialog({
  open,
  subjects,
  onClose,
  onCreated,
}: {
  open: boolean;
  subjects: Subject[];
  onClose: () => void;
  onCreated: (c: Curriculum) => void;
}) {
  const toast = useToast();
  const levels = useApi<GradeLevel[]>(() => academicService.gradeLevels(), [], open);
  const [name, setName] = useState('');
  const [subjectId, setSubjectId] = useState<number | ''>('');
  const [gradeLevelId, setGradeLevelId] = useState<number | ''>('');
  const [description, setDescription] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      setName('');
      setSubjectId('');
      setGradeLevelId('');
      setDescription('');
      setTouched(false);
      setError(null);
    }
  }, [open]);

  const submit = async () => {
    setTouched(true);
    if (!name.trim() || subjectId === '') return;
    setBusy(true);
    setError(null);
    try {
      const c = await curriculumService.create({
        name: name.trim(),
        subjectId,
        gradeLevelId: gradeLevelId === '' ? undefined : gradeLevelId,
        description: description.trim() || undefined,
      });
      onCreated(c);
    } catch (e) {
      setError(e);
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const sortedLevels = [...(levels.data || [])].sort((a, b) => a.levelOrder - b.levelOrder);

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="cur-create-title">
      <DialogTitle id="cur-create-title">New curriculum</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <ErrorAlert error={error} />
          <TextField
            label="Name"
            id="cur-name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={touched && !name.trim()}
            helperText={touched && !name.trim() ? 'Name is required.' : undefined}
            inputProps={{ maxLength: 200 }}
          />
          <TextField
            select
            label="Subject"
            id="cur-subject"
            required
            value={subjectId}
            onChange={(e) => setSubjectId(e.target.value === '' ? '' : Number(e.target.value))}
            error={touched && subjectId === ''}
            helperText={touched && subjectId === '' ? 'Choose a subject.' : undefined}
          >
            {subjects.map((s) => (
              <MenuItem key={s.id} value={s.id}>
                {s.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Grade level (optional)"
            id="cur-grade-level"
            value={gradeLevelId}
            onChange={(e) => setGradeLevelId(e.target.value === '' ? '' : Number(e.target.value))}
            helperText={levels.error ? 'Grade levels could not be loaded.' : undefined}
          >
            <MenuItem value="">Not specified</MenuItem>
            {sortedLevels.map((l) => (
              <MenuItem key={l.id} value={l.id}>
                {l.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField label="Description" id="cur-description" multiline minRows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" onClick={submit} loading={busy}>
          Create curriculum
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}

function AddObjectiveDialog({
  open,
  curriculumId,
  onClose,
  onAdded,
}: {
  open: boolean;
  curriculumId: number;
  onClose: () => void;
  onAdded: () => void;
}) {
  const toast = useToast();
  const years = useApi<AcademicYear[]>(() => academicService.years(), [], open);
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [termId, setTermId] = useState<number | ''>('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const current = (years.data || []).find((y) => y.isCurrent) || (years.data || [])[0];
  const terms = current ? current.terms || [] : [];

  useEffect(() => {
    if (open) {
      setCode('');
      setDescription('');
      setTermId('');
      setTouched(false);
      setError(null);
    }
  }, [open]);

  const submit = async () => {
    setTouched(true);
    if (!code.trim() || !description.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await curriculumService.addObjective(curriculumId, {
        code: code.trim(),
        description: description.trim(),
        academicTermId: termId === '' ? undefined : termId,
      });
      onAdded();
    } catch (e) {
      setError(e);
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="obj-add-title">
      <DialogTitle id="obj-add-title">Add learning objective</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <ErrorAlert error={error} />
          <TextField
            label="Code"
            id="obj-code"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            error={touched && !code.trim()}
            helperText={touched && !code.trim() ? 'Code is required.' : 'e.g. MATH-5.1'}
            inputProps={{ maxLength: 50 }}
          />
          <TextField
            label="Description"
            id="obj-description"
            required
            multiline
            minRows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            error={touched && !description.trim()}
            helperText={touched && !description.trim() ? 'Description is required.' : undefined}
          />
          <TextField
            select
            label="Term (optional)"
            id="obj-term"
            value={termId}
            onChange={(e) => setTermId(e.target.value === '' ? '' : Number(e.target.value))}
            helperText={current ? `Terms of ${current.name}` : years.loading ? 'Loading terms…' : 'No academic year found'}
          >
            <MenuItem value="">Any term</MenuItem>
            {terms.map((t) => (
              <MenuItem key={t.id} value={t.id}>
                {t.name}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Box sx={{ flexGrow: 1 }} />
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" onClick={submit} loading={busy}>
          Add objective
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}
