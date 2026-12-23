import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Grid,
  IconButton,
  MenuItem,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import type { AcademicYear, GradingScale, SchoolClass, Subject } from '@/interfaces';
import SectionCard from '@/components/SectionCard';
import DataTable, { Column } from '@/components/DataTable';
import EmptyState from '@/components/EmptyState';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import LoadingButton from '@/components/LoadingButton';
import { useApi } from '@/hooks/useApi';
import { useToast } from '@/contexts/ToastContext';
import { academicService } from '@/services/academics';

/* ================================================================ */
/* Classes & sections                                                */
/* ================================================================ */

export function ClassesTab() {
  const toast = useToast();
  const classes = useApi<SchoolClass[]>(() => academicService.classes(), []);
  const [classOpen, setClassOpen] = useState(false);
  const [sectionFor, setSectionFor] = useState<SchoolClass | null>(null);

  return (
    <>
      <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2} sx={{ mb: 2 }}>
        <Typography variant="body2" color="text.secondary">
          Classes and sections of the current academic year.
        </Typography>
        <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setClassOpen(true)} sx={{ flexShrink: 0 }}>
          New class
        </Button>
      </Stack>
      {classes.loading && !classes.data && <LoadingState label="Loading classes…" />}
      <ErrorAlert error={classes.error} onRetry={classes.reload} />
      {classes.data && !classes.data.length && (
        <EmptyState title="No classes yet" description="Create a class and its sections to start enrolling students." />
      )}
      <Grid container spacing={2.5}>
        {(classes.data || []).map((c) => (
          <Grid item xs={12} sm={6} lg={4} key={c.id}>
            <SectionCard
              title={c.name}
              subheader={typeof c.gradeLevel === 'number' ? `Grade level ${c.gradeLevel}` : undefined}
              action={
                <Button size="small" startIcon={<AddOutlined />} onClick={() => setSectionFor(c)} aria-label={`Add section to ${c.name}`}>
                  Section
                </Button>
              }
            >
              {c.sections && c.sections.length ? (
                <Table size="small" aria-label={`Sections of ${c.name}`}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Section</TableCell>
                      <TableCell align="right">Students</TableCell>
                      <TableCell>Class teacher</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {c.sections.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>{s.name}</TableCell>
                        <TableCell align="right">{s.studentCount}</TableCell>
                        <TableCell>{s.classTeacherName || '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <EmptyState compact title="No sections yet" />
              )}
            </SectionCard>
          </Grid>
        ))}
      </Grid>
      <CreateClassDialog
        open={classOpen}
        onClose={() => setClassOpen(false)}
        onCreated={() => {
          setClassOpen(false);
          toast.success('Class created.');
          classes.reload();
        }}
      />
      <AddSectionDialog
        schoolClass={sectionFor}
        onClose={() => setSectionFor(null)}
        onCreated={() => {
          setSectionFor(null);
          toast.success('Section added.');
          classes.reload();
        }}
      />
    </>
  );
}

function CreateClassDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const toast = useToast();
  const years = useApi<AcademicYear[]>(() => academicService.years(), [], open);
  const [name, setName] = useState('');
  const [yearId, setYearId] = useState<number | ''>('');
  const [sections, setSections] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setYearId('');
      setSections('');
      setTouched(false);
    }
  }, [open]);

  const save = async () => {
    setTouched(true);
    if (!name.trim()) return;
    setBusy(true);
    const list = sections
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    try {
      await academicService.createClass({
        name: name.trim(),
        academicYearId: yearId === '' ? undefined : yearId,
        sections: list.length ? list : undefined,
      });
      onCreated();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="class-dialog-title">
      <DialogTitle id="class-dialog-title">New class</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <TextField
            label="Class name"
            id="class-name"
            required
            placeholder="Grade 5"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={touched && !name.trim()}
            helperText={touched && !name.trim() ? 'Name is required.' : undefined}
          />
          <TextField
            select
            label="Academic year"
            id="class-year"
            value={yearId}
            onChange={(e) => setYearId(e.target.value === '' ? '' : Number(e.target.value))}
            helperText="Defaults to the current year."
          >
            <MenuItem value="">Current year</MenuItem>
            {(years.data || []).map((y) => (
              <MenuItem key={y.id} value={y.id}>
                {y.name}
                {y.isCurrent ? ' (current)' : ''}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="Sections (optional)"
            id="class-sections"
            placeholder="A, B, C"
            value={sections}
            onChange={(e) => setSections(e.target.value)}
            helperText="Comma-separated section names."
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" onClick={save} loading={busy}>
          Create class
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}

function AddSectionDialog({
  schoolClass,
  onClose,
  onCreated,
}: {
  schoolClass: SchoolClass | null;
  onClose: () => void;
  onCreated: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (schoolClass) {
      setName('');
      setCapacity('');
      setTouched(false);
    }
  }, [schoolClass]);

  const capNum = capacity === '' ? null : Number(capacity);
  const capError =
    capNum !== null && (!Number.isInteger(capNum) || capNum < 1 || capNum > 500) ? 'Enter a whole number between 1 and 500.' : null;

  const save = async () => {
    setTouched(true);
    if (!schoolClass || !name.trim() || capError) return;
    setBusy(true);
    try {
      await academicService.addSection(schoolClass.id, { name: name.trim(), capacity: capNum === null ? undefined : capNum });
      onCreated();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(schoolClass)} onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth aria-labelledby="section-dialog-title">
      <DialogTitle id="section-dialog-title">Add section to {schoolClass ? schoolClass.name : ''}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <TextField
            label="Section name"
            id="section-name"
            required
            placeholder="D"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={touched && !name.trim()}
            helperText={touched && !name.trim() ? 'Name is required.' : undefined}
          />
          <TextField
            label="Capacity"
            id="section-capacity"
            type="number"
            inputProps={{ min: 1, max: 500 }}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
            error={Boolean(capError)}
            helperText={capError || 'Optional'}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" onClick={save} loading={busy}>
          Add section
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}

/* ================================================================ */
/* Subjects                                                          */
/* ================================================================ */

export function SubjectsTab() {
  const toast = useToast();
  const subjects = useApi<Subject[]>(() => academicService.subjects(), []);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setCode('');
      setName('');
      setDescription('');
      setTouched(false);
    }
  }, [open]);

  const save = async () => {
    setTouched(true);
    if (!code.trim() || !name.trim()) return;
    setBusy(true);
    try {
      await academicService.createSubject({ code: code.trim(), name: name.trim(), description: description.trim() || undefined });
      toast.success('Subject created.');
      setOpen(false);
      subjects.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Subject>[] = [
    { key: 'code', label: 'Code', sortable: true, width: 160 },
    { key: 'name', label: 'Subject', sortable: true },
  ];

  return (
    <>
      <Stack direction="row" justifyContent="flex-end" sx={{ mb: 2 }}>
        <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setOpen(true)}>
          New subject
        </Button>
      </Stack>
      <DataTable
        ariaLabel="Subjects"
        columns={columns}
        rows={subjects.data || []}
        rowKey={(s) => s.id}
        loading={subjects.loading}
        error={subjects.error}
        onRetry={subjects.reload}
        searchable
        searchPlaceholder="Search subjects"
        emptyTitle="No subjects yet"
      />
      <Dialog open={open} onClose={busy ? undefined : () => setOpen(false)} maxWidth="sm" fullWidth aria-labelledby="subject-dialog-title">
        <DialogTitle id="subject-dialog-title">New subject</DialogTitle>
        <DialogContent dividers>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={4}>
              <TextField
                label="Code"
                id="subject-code"
                required
                placeholder="MATH"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                error={touched && !code.trim()}
                helperText={touched && !code.trim() ? 'Code is required.' : undefined}
                inputProps={{ maxLength: 20 }}
              />
            </Grid>
            <Grid item xs={12} sm={8}>
              <TextField
                label="Name"
                id="subject-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                error={touched && !name.trim()}
                helperText={touched && !name.trim() ? 'Name is required.' : undefined}
              />
            </Grid>
            <Grid item xs={12}>
              <TextField
                label="Description"
                id="subject-description"
                multiline
                minRows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)} disabled={busy}>
            Cancel
          </Button>
          <LoadingButton variant="contained" onClick={save} loading={busy}>
            Create subject
          </LoadingButton>
        </DialogActions>
      </Dialog>
    </>
  );
}

/* ================================================================ */
/* Grading scales                                                    */
/* ================================================================ */

interface BandRow {
  key: number;
  grade: string;
  minPercent: string;
  maxPercent: string;
  gradePoint: string;
}

let bandKey = 0;
const band = (grade = '', min = '', max = '', gp = ''): BandRow => ({
  key: ++bandKey,
  grade,
  minPercent: min,
  maxPercent: max,
  gradePoint: gp,
});

export function GradingScalesTab() {
  const toast = useToast();
  const scales = useApi<GradingScale[]>(() => academicService.gradingScales(), []);
  const [open, setOpen] = useState(false);

  return (
    <>
      <Stack direction="row" justifyContent="flex-end" sx={{ mb: 2 }}>
        <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setOpen(true)}>
          New grading scale
        </Button>
      </Stack>
      {scales.loading && !scales.data && <LoadingState label="Loading grading scales…" />}
      <ErrorAlert error={scales.error} onRetry={scales.reload} />
      {scales.data && !scales.data.length && <EmptyState title="No grading scales yet" />}
      <Grid container spacing={2.5}>
        {(scales.data || []).map((g) => (
          <Grid item xs={12} md={6} lg={4} key={g.id}>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                  <Typography variant="subtitle1" component="h3">
                    {g.name}
                  </Typography>
                  {g.isDefault && <Chip size="small" color="primary" label="Default" />}
                </Stack>
                <Table size="small" aria-label={`Grade bands of ${g.name}`}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Grade</TableCell>
                      <TableCell align="right">Min %</TableCell>
                      <TableCell align="right">Max %</TableCell>
                      <TableCell align="right">Points</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {(g.details || []).map((d) => (
                      <TableRow key={`${d.grade}-${d.minPercent}`}>
                        <TableCell>{d.grade}</TableCell>
                        <TableCell align="right">{d.minPercent}</TableCell>
                        <TableCell align="right">{d.maxPercent}</TableCell>
                        <TableCell align="right">{d.gradePoint === null || d.gradePoint === undefined ? '—' : d.gradePoint}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>
      <CreateScaleDialog
        open={open}
        onClose={() => setOpen(false)}
        onCreated={() => {
          setOpen(false);
          toast.success('Grading scale created.');
          scales.reload();
        }}
      />
    </>
  );
}

function bandError(r: BandRow): string | null {
  if (!r.grade.trim()) return 'Grade is required.';
  const min = Number(r.minPercent);
  const max = Number(r.maxPercent);
  if (r.minPercent === '' || r.maxPercent === '' || isNaN(min) || isNaN(max)) return 'Min and max percentages are required.';
  if (min < 0 || min > 100 || max < 0 || max > 100) return 'Percentages must be between 0 and 100.';
  if (min > max) return 'Min must not exceed max.';
  if (r.gradePoint !== '' && isNaN(Number(r.gradePoint))) return 'Grade point must be a number.';
  return null;
}

function CreateScaleDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [rows, setRows] = useState<BandRow[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setIsDefault(false);
      setRows([band('A', '80', '100', '4'), band('B', '65', '79.99', '3'), band('C', '50', '64.99', '2'), band('F', '0', '49.99', '0')]);
      setTouched(false);
    }
  }, [open]);

  const grades = rows.map((r) => r.grade.trim().toLowerCase());
  const dupGrade = grades.some((g, i) => g && grades.indexOf(g) !== i);
  const valid = Boolean(name.trim()) && rows.length > 0 && rows.every((r) => !bandError(r)) && !dupGrade;
  const update = (key: number, patch: Partial<BandRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = async () => {
    setTouched(true);
    if (!valid) return;
    setBusy(true);
    try {
      await academicService.createGradingScale({
        name: name.trim(),
        isDefault: isDefault || undefined,
        details: rows.map((r) => ({
          grade: r.grade.trim(),
          minPercent: Number(r.minPercent),
          maxPercent: Number(r.maxPercent),
          gradePoint: r.gradePoint === '' ? undefined : Number(r.gradePoint),
        })),
      });
      onCreated();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="md" fullWidth aria-labelledby="scale-dialog-title">
      <DialogTitle id="scale-dialog-title">New grading scale</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }}>
            <TextField
              label="Scale name"
              id="scale-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={touched && !name.trim()}
              helperText={touched && !name.trim() ? 'Name is required.' : undefined}
            />
            <FormControlLabel
              control={<Switch checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />}
              label="Default scale"
              sx={{ flexShrink: 0 }}
            />
          </Stack>
          {touched && dupGrade && <Alert severity="error">Each grade may appear only once.</Alert>}
          {rows.map((r, i) => {
            const err = touched ? bandError(r) : null;
            return (
              <Box key={r.key}>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
                  <TextField
                    label={`Grade ${i + 1}`}
                    id={`band-grade-${r.key}`}
                    value={r.grade}
                    onChange={(e) => update(r.key, { grade: e.target.value })}
                    error={Boolean(err)}
                    inputProps={{ maxLength: 5 }}
                  />
                  <TextField
                    label={`Grade ${i + 1} min %`}
                    id={`band-min-${r.key}`}
                    type="number"
                    inputProps={{ min: 0, max: 100, step: 0.01 }}
                    value={r.minPercent}
                    onChange={(e) => update(r.key, { minPercent: e.target.value })}
                    error={Boolean(err)}
                  />
                  <TextField
                    label={`Grade ${i + 1} max %`}
                    id={`band-max-${r.key}`}
                    type="number"
                    inputProps={{ min: 0, max: 100, step: 0.01 }}
                    value={r.maxPercent}
                    onChange={(e) => update(r.key, { maxPercent: e.target.value })}
                    error={Boolean(err)}
                  />
                  <TextField
                    label={`Grade ${i + 1} points`}
                    id={`band-gp-${r.key}`}
                    type="number"
                    inputProps={{ step: 0.1 }}
                    value={r.gradePoint}
                    onChange={(e) => update(r.key, { gradePoint: e.target.value })}
                    error={Boolean(err)}
                  />
                  <IconButton
                    aria-label={`Remove grade band ${i + 1}`}
                    onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                    disabled={rows.length <= 1}
                    sx={{ alignSelf: { xs: 'flex-end', sm: 'center' } }}
                  >
                    <DeleteOutline />
                  </IconButton>
                </Stack>
                {err && (
                  <Typography variant="caption" color="error" role="alert">
                    {err}
                  </Typography>
                )}
              </Box>
            );
          })}
          <Box>
            <Button size="small" startIcon={<AddOutlined />} onClick={() => setRows((rs) => [...rs, band()])}>
              Add grade band
            </Button>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" onClick={save} loading={busy}>
          Create scale
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}
