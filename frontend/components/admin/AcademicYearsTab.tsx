import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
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
  Step,
  StepLabel,
  Stepper,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import UpgradeOutlined from '@mui/icons-material/UpgradeOutlined';
import type { AcademicYear, SchoolClass } from '@/interfaces';
import DataTable, { Column } from '@/components/DataTable';
import EmptyState from '@/components/EmptyState';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import LoadingButton from '@/components/LoadingButton';
import { useApi } from '@/hooks/useApi';
import { useToast } from '@/contexts/ToastContext';
import { academicService } from '@/services/academics';
import { formatDate } from '@/utils/format';

/* ================================================================ */
/* Academic years list                                               */
/* ================================================================ */

export default function AcademicYearsTab() {
  const years = useApi<AcademicYear[]>(() => academicService.years(), []);
  const [createOpen, setCreateOpen] = useState(false);
  const [rolloverOpen, setRolloverOpen] = useState(false);
  const all = years.data || [];
  const current = all.find((y) => y.isCurrent) || null;

  const columns: Column<AcademicYear>[] = [
    {
      key: 'name',
      label: 'Academic year',
      sortable: true,
      render: (y) => (
        <Stack direction="row" spacing={1} alignItems="center">
          <span>{y.name}</span>
          {y.isCurrent && <Chip size="small" color="success" label="Current" />}
        </Stack>
      ),
    },
    { key: 'startDate', label: 'Starts', sortable: true, render: (y) => formatDate(y.startDate) },
    { key: 'endDate', label: 'Ends', sortable: true, render: (y) => formatDate(y.endDate) },
    {
      key: 'terms',
      label: 'Terms',
      render: (y) =>
        y.terms && y.terms.length ? (
          <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ rowGap: 0.5 }}>
            {y.terms.map((t) => (
              <Tooltip key={t.id} title={`${formatDate(t.startDate)} – ${formatDate(t.endDate)}`}>
                <Chip size="small" variant="outlined" label={t.name} />
              </Tooltip>
            ))}
          </Stack>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <>
      <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="flex-end" spacing={1} sx={{ mb: 2 }}>
        <Tooltip title={!current ? 'Mark a year as current first' : all.length < 2 ? 'Create the next academic year first' : ''}>
          <span>
            <Button
              variant="outlined"
              startIcon={<UpgradeOutlined />}
              onClick={() => setRolloverOpen(true)}
              disabled={!current || all.length < 2}
            >
              Year-end rollover
            </Button>
          </span>
        </Tooltip>
        <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setCreateOpen(true)}>
          New academic year
        </Button>
      </Stack>
      {years.data && all.length > 0 && !current && (
        <Alert severity="info" sx={{ mb: 2 }}>
          No academic year is marked as current. Rollover needs a current year.
        </Alert>
      )}
      <DataTable
        ariaLabel="Academic years"
        columns={columns}
        rows={all}
        rowKey={(y) => y.id}
        loading={years.loading}
        error={years.error}
        onRetry={years.reload}
        emptyTitle="No academic years yet"
      />
      <CreateYearDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => {
          setCreateOpen(false);
          years.reload();
        }}
      />
      {current && (
        <RolloverDialog
          open={rolloverOpen}
          current={current}
          years={all.filter((y) => y.id !== current.id)}
          onClose={() => setRolloverOpen(false)}
          onDone={() => {
            setRolloverOpen(false);
            years.reload();
          }}
        />
      )}
    </>
  );
}

/* ================================================================ */
/* Create year with terms                                            */
/* ================================================================ */

interface TermRow {
  key: number;
  name: string;
  startDate: string;
  endDate: string;
}

let termKey = 0;
const newTerm = (name = ''): TermRow => ({ key: ++termKey, name, startDate: '', endDate: '' });

function CreateYearDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [isCurrent, setIsCurrent] = useState(false);
  const [terms, setTerms] = useState<TermRow[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setStartDate('');
      setEndDate('');
      setIsCurrent(false);
      setTerms([newTerm('Term 1'), newTerm('Term 2'), newTerm('Term 3')]);
      setTouched(false);
    }
  }, [open]);

  const yearRangeError = startDate && endDate && endDate <= startDate ? 'End date must be after the start date.' : null;
  const termError = (t: TermRow): string | null => {
    if (!t.startDate && !t.endDate && !t.name.trim()) return null;
    if (!t.name.trim() || !t.startDate || !t.endDate) return 'Fill in name, start and end — or remove the row.';
    if (t.endDate <= t.startDate) return 'Term end must be after its start.';
    if ((startDate && t.startDate < startDate) || (endDate && t.endDate > endDate)) return 'The term must fall within the academic year.';
    return null;
  };
  const filledTerms = terms.filter((t) => t.startDate || t.endDate);
  const valid = Boolean(name.trim() && startDate && endDate && !yearRangeError && filledTerms.every((t) => !termError(t)));

  const updateTerm = (key: number, patch: Partial<TermRow>) =>
    setTerms((ts) => ts.map((t) => (t.key === key ? { ...t, ...patch } : t)));

  const save = async () => {
    setTouched(true);
    if (!valid) return;
    setBusy(true);
    try {
      await academicService.createYear({
        name: name.trim(),
        startDate,
        endDate,
        isCurrent: isCurrent || undefined,
        terms: filledTerms.length
          ? filledTerms.map((t) => ({ name: t.name.trim(), startDate: t.startDate, endDate: t.endDate }))
          : undefined,
      });
      toast.success('Academic year created.');
      onCreated();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="md" fullWidth aria-labelledby="year-dialog-title">
      <DialogTitle id="year-dialog-title">New academic year</DialogTitle>
      <DialogContent dividers>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={4}>
            <TextField
              label="Name"
              id="year-name"
              required
              placeholder="2027/2028"
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={touched && !name.trim()}
              helperText={touched && !name.trim() ? 'Name is required.' : undefined}
            />
          </Grid>
          <Grid item xs={6} sm={4}>
            <TextField
              label="Start date"
              id="year-start"
              type="date"
              required
              InputLabelProps={{ shrink: true }}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              error={touched && !startDate}
              helperText={touched && !startDate ? 'Required.' : undefined}
            />
          </Grid>
          <Grid item xs={6} sm={4}>
            <TextField
              label="End date"
              id="year-end"
              type="date"
              required
              InputLabelProps={{ shrink: true }}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              error={Boolean(yearRangeError) || (touched && !endDate)}
              helperText={yearRangeError || (touched && !endDate ? 'Required.' : undefined)}
            />
          </Grid>
          <Grid item xs={12}>
            <FormControlLabel
              control={<Switch checked={isCurrent} onChange={(e) => setIsCurrent(e.target.checked)} />}
              label="Make this the current academic year"
            />
          </Grid>
          <Grid item xs={12}>
            <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
              Terms
            </Typography>
            <Stack spacing={1.5}>
              {terms.map((t, i) => {
                const err = touched ? termError(t) : null;
                return (
                  <Box key={t.key}>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
                      <TextField
                        label={`Term ${i + 1} name`}
                        id={`term-name-${t.key}`}
                        value={t.name}
                        onChange={(e) => updateTerm(t.key, { name: e.target.value })}
                        error={Boolean(err)}
                      />
                      <TextField
                        label={`Term ${i + 1} start`}
                        id={`term-start-${t.key}`}
                        type="date"
                        InputLabelProps={{ shrink: true }}
                        value={t.startDate}
                        onChange={(e) => updateTerm(t.key, { startDate: e.target.value })}
                        error={Boolean(err)}
                      />
                      <TextField
                        label={`Term ${i + 1} end`}
                        id={`term-end-${t.key}`}
                        type="date"
                        InputLabelProps={{ shrink: true }}
                        value={t.endDate}
                        onChange={(e) => updateTerm(t.key, { endDate: e.target.value })}
                        error={Boolean(err)}
                      />
                      <IconButton
                        aria-label={`Remove term ${i + 1}`}
                        onClick={() => setTerms((ts) => ts.filter((x) => x.key !== t.key))}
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
                <Button size="small" startIcon={<AddOutlined />} onClick={() => setTerms((ts) => [...ts, newTerm()])}>
                  Add term
                </Button>
              </Box>
              <Typography variant="caption" color="text.secondary">
                Rows without dates are ignored.
              </Typography>
            </Stack>
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" onClick={save} loading={busy}>
          Create year
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}

/* ================================================================ */
/* Rollover wizard (FR-074)                                          */
/* ================================================================ */

interface SectionOpt {
  id: number;
  label: string;
  sectionName: string;
  gradeLevel: number | null;
  studentCount: number;
}

const GRADUATE = 'graduate';
type Target = number | typeof GRADUATE;

function RolloverDialog({
  open,
  current,
  years,
  onClose,
  onDone,
}: {
  open: boolean;
  current: AcademicYear;
  years: AcademicYear[];
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const classes = useApi<SchoolClass[]>(() => academicService.classes(), [], open);
  const [step, setStep] = useState(0);
  const [targetYearId, setTargetYearId] = useState<number | ''>('');
  const [mapping, setMapping] = useState<Record<number, Target>>({});
  const [busy, setBusy] = useState(false);

  const sections = useMemo<SectionOpt[]>(() => {
    const out: SectionOpt[] = [];
    (classes.data || []).forEach((c) =>
      (c.sections || []).forEach((s) =>
        out.push({
          id: s.id,
          label: s.label || `${c.name} - ${s.name}`,
          sectionName: s.name,
          gradeLevel: typeof c.gradeLevel === 'number' ? c.gradeLevel : null,
          studentCount: s.studentCount || 0,
        }),
      ),
    );
    return out;
  }, [classes.data]);

  // Suggestion: same section name in the next grade level; otherwise graduate.
  useEffect(() => {
    if (!open) return;
    const next: Record<number, Target> = {};
    sections.forEach((s) => {
      const level = s.gradeLevel;
      const candidates = level === null ? [] : sections.filter((t) => t.gradeLevel === level + 1);
      const match = candidates.find((t) => t.sectionName === s.sectionName) || candidates[0];
      next[s.id] = match ? match.id : GRADUATE;
    });
    setMapping(next);
  }, [open, sections]);

  useEffect(() => {
    if (open) {
      setStep(0);
      setTargetYearId(years.length === 1 ? years[0].id : '');
    }
  }, [open, years]);

  const targetOf = (id: number): Target => (mapping[id] === undefined ? GRADUATE : mapping[id]);
  const graduating = sections.filter((s) => targetOf(s.id) === GRADUATE);
  const studentsMoving = sections.reduce((n, s) => n + (targetOf(s.id) !== GRADUATE ? s.studentCount : 0), 0);
  const studentsGraduating = graduating.reduce((n, s) => n + s.studentCount, 0);
  const targetYear = years.find((y) => y.id === targetYearId);

  const run = async () => {
    if (targetYearId === '') return;
    setBusy(true);
    try {
      const res = await academicService.rollover(current.id, {
        targetAcademicYearId: targetYearId,
        promotions: sections.map((s) => {
          const t = targetOf(s.id);
          return { fromClassSectionId: s.id, toClassSectionId: t === GRADUATE ? null : t };
        }),
      });
      const promoted = res && typeof res.promoted === 'number' ? res.promoted : 0;
      const graduated = res && typeof res.graduated === 'number' ? res.graduated : 0;
      toast.success(`Rollover complete: ${promoted} student(s) promoted, ${graduated} graduated.`);
      onDone();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const steps = ['Target year', 'Map sections', 'Confirm'];

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="md" fullWidth aria-labelledby="rollover-title">
      <DialogTitle id="rollover-title">Year-end rollover from {current.name}</DialogTitle>
      <DialogContent dividers>
        <Stepper activeStep={step} alternativeLabel sx={{ mb: 3 }}>
          {steps.map((s) => (
            <Step key={s}>
              <StepLabel>{s}</StepLabel>
            </Step>
          ))}
        </Stepper>

        {step === 0 && (
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">
              Students in each section of {current.name} are moved to the section you choose, or marked as graduated.
            </Typography>
            <TextField
              select
              label="Target academic year"
              id="rollover-target"
              required
              value={targetYearId}
              onChange={(e) => setTargetYearId(e.target.value === '' ? '' : Number(e.target.value))}
            >
              {years.map((y) => (
                <MenuItem key={y.id} value={y.id}>
                  {y.name} ({formatDate(y.startDate)} – {formatDate(y.endDate)})
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        )}

        {step === 1 && (
          <>
            {classes.loading && <LoadingState label="Loading sections…" />}
            <ErrorAlert error={classes.error} onRetry={classes.reload} />
            <Alert severity="info" sx={{ mb: 2 }}>
              Sections listed here are the current year's ({current.name}) sections. The target choices use the same section
              list, because the API lists classes of the current year only; choose the section each group moves into in{' '}
              {targetYear ? targetYear.name : 'the target year'}.
            </Alert>
            {!classes.loading && !classes.error && !sections.length && (
              <EmptyState compact title="No sections in the current year" />
            )}
            {sections.length > 0 && (
              <Box sx={{ overflowX: 'auto' }}>
                <Table size="small" aria-label="Section promotions">
                  <TableHead>
                    <TableRow>
                      <TableCell>Current section</TableCell>
                      <TableCell align="right">Students</TableCell>
                      <TableCell>Moves to</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {sections.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>{s.label}</TableCell>
                        <TableCell align="right">{s.studentCount}</TableCell>
                        <TableCell sx={{ minWidth: 240 }}>
                          <TextField
                            select
                            size="small"
                            id={`rollover-map-${s.id}`}
                            label={`Target for ${s.label}`}
                            value={targetOf(s.id)}
                            onChange={(e) =>
                              setMapping((m) => ({
                                ...m,
                                [s.id]: e.target.value === GRADUATE ? GRADUATE : Number(e.target.value),
                              }))
                            }
                          >
                            <MenuItem value={GRADUATE}>
                              <em>Graduate (leaves the school)</em>
                            </MenuItem>
                            {sections.map((t) => (
                              <MenuItem key={t.id} value={t.id}>
                                {t.label}
                              </MenuItem>
                            ))}
                          </TextField>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            )}
          </>
        )}

        {step === 2 && (
          <Stack spacing={2}>
            <Alert severity="warning">
              This moves every enrolled student of {current.name} into <strong>{targetYear ? targetYear.name : '—'}</strong>.
              It cannot be undone from this screen.
            </Alert>
            <Typography variant="body2">
              {sections.length - graduating.length} section(s), about {studentsMoving} student(s), will be promoted.
            </Typography>
            <Typography variant="body2">
              {graduating.length} section(s), about {studentsGraduating} student(s), will graduate
              {graduating.length ? `: ${graduating.map((g) => g.label).join(', ')}` : ''}.
            </Typography>
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        {step > 0 && (
          <Button onClick={() => setStep(step - 1)} disabled={busy}>
            Back
          </Button>
        )}
        {step < 2 ? (
          <Button
            variant="contained"
            onClick={() => setStep(step + 1)}
            disabled={(step === 0 && targetYearId === '') || (step === 1 && !sections.length)}
          >
            Next
          </Button>
        ) : (
          <LoadingButton variant="contained" color="warning" onClick={run} loading={busy}>
            Run rollover
          </LoadingButton>
        )}
      </DialogActions>
    </Dialog>
  );
}
