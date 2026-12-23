import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { Controller, useForm } from 'react-hook-form';
import {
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
  Stepper,
  Step,
  StepLabel,
  TextField,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import type { AcademicYear, Examination, ExamStatus, ExamType, GradingScale } from '@/interfaces';
import { EXAM_STATUS_FLOW, EXAM_TYPES } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import DataTable, { Column } from '@/components/DataTable';
import StatusChip from '@/components/StatusChip';
import LoadingButton from '@/components/LoadingButton';
import ConfirmDialog from '@/components/ConfirmDialog';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { examService } from '@/services/exams';
import { academicService } from '@/services/academics';
import { fieldState, muiField } from '@/utils/forms';
import { humanize } from '@/utils/format';
import { EXAM_MANAGER_ROLES } from '@/utils/roles';
import { ExamTransition, nextTransition } from '@/utils/examWorkflow';

export default function ExaminationsPage() {
  const router = useRouter();
  const toast = useToast();
  const { user, hasRole } = useAuth();
  const canCreate = hasRole(...EXAM_MANAGER_ROLES);
  const list = useApi<Examination[]>(() => examService.list(), []);
  const [status, setStatus] = useState<ExamStatus | ''>('');
  const [type, setType] = useState<ExamType | ''>('');
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<{ exam: Examination; t: ExamTransition } | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = (list.data || []).filter((e) => (!status || e.status === status) && (!type || e.examType === type));

  const applyTransition = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      await examService.setStatus(pending.exam.id, pending.t.to);
      toast.success(`${pending.exam.name}: ${humanize(pending.t.to)}.`);
      setPending(null);
      list.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Examination>[] = [
    { key: 'name', label: 'Examination', sortable: true },
    { key: 'examType', label: 'Type', sortable: true, render: (e) => humanize(e.examType) },
    { key: 'termName', label: 'Term', hideOnMobile: true, render: (e) => e.termName || '—' },
    { key: 'weight', label: 'Weight', align: 'right', hideOnMobile: true, render: (e) => (e.weight !== null ? e.weight : '—') },
    { key: 'scheduleCount', label: 'Schedules', align: 'right', sortable: true },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      value: (e) => EXAM_STATUS_FLOW.indexOf(e.status),
      render: (e) => <StatusChip status={e.status} />,
    },
    {
      key: 'action',
      label: '',
      align: 'right',
      render: (e) => {
        const t = nextTransition(e.status, user);
        return t ? (
          <Button
            size="small"
            variant="outlined"
            onClick={(ev) => {
              ev.stopPropagation();
              setPending({ exam: e, t });
            }}
          >
            {t.label}
          </Button>
        ) : null;
      },
    },
  ];

  return (
    <>
      <PageHeader
        title="Examinations"
        subtitle="Draft → scheduled → marks entry → pending approval → approved → published."
        actions={
          canCreate ? (
            <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setOpen(true)}>
              New examination
            </Button>
          ) : undefined
        }
      />
      <DataTable
        ariaLabel="Examinations"
        columns={columns}
        rows={rows}
        rowKey={(e) => e.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        searchable
        onRowClick={(e) => router.push(`/examinations/${e.id}`)}
        toolbar={
          <>
            <FormControl sx={{ minWidth: 170 }}>
              <InputLabel id="exam-status-filter">Status</InputLabel>
              <Select labelId="exam-status-filter" label="Status" value={status} onChange={(e) => setStatus(e.target.value as ExamStatus | '')}>
                <MenuItem value="">Any status</MenuItem>
                {EXAM_STATUS_FLOW.map((s) => (
                  <MenuItem key={s} value={s}>
                    {humanize(s)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl sx={{ minWidth: 150 }}>
              <InputLabel id="exam-type-filter">Type</InputLabel>
              <Select labelId="exam-type-filter" label="Type" value={type} onChange={(e) => setType(e.target.value as ExamType | '')}>
                <MenuItem value="">Any type</MenuItem>
                {EXAM_TYPES.map((s) => (
                  <MenuItem key={s} value={s}>
                    {humanize(s)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </>
        }
        emptyTitle="No examinations"
      />
      <ConfirmDialog
        open={Boolean(pending)}
        title={pending ? `${pending.t.label}?` : ''}
        message={
          pending ? (
            <>
              <Box sx={{ mb: 2 }}>
                <Stepper activeStep={EXAM_STATUS_FLOW.indexOf(pending.t.to)} alternativeLabel>
                  {EXAM_STATUS_FLOW.map((s) => (
                    <Step key={s}>
                      <StepLabel>{humanize(s)}</StepLabel>
                    </Step>
                  ))}
                </Stepper>
              </Box>
              <strong>{pending.exam.name}</strong>: {pending.t.confirm}
            </>
          ) : (
            ''
          )
        }
        confirmLabel={pending ? pending.t.label : 'Confirm'}
        loading={busy}
        onConfirm={applyTransition}
        onClose={() => setPending(null)}
      />
      {canCreate && (
        <CreateExamDialog
          open={open}
          onClose={() => setOpen(false)}
          onCreated={(exam) => {
            setOpen(false);
            toast.success('Examination created.');
            router.push(`/examinations/${exam.id}`);
          }}
        />
      )}
    </>
  );
}

interface ExamForm {
  name: string;
  examType: ExamType;
  academicYearId: number | '';
  academicTermId: number | '';
  weight: string;
  gradingScaleId: number | '';
}

function CreateExamDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (e: Examination) => void }) {
  const toast = useToast();
  const years = useApi<AcademicYear[]>(() => academicService.years(), [], open);
  const scales = useApi<GradingScale[]>(() => academicService.gradingScales(), [], open);
  const {
    register,
    control,
    handleSubmit,
    watch,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<ExamForm>({
    defaultValues: { name: '', examType: 'midterm', academicYearId: '', academicTermId: '', weight: '', gradingScaleId: '' },
  });
  const yearId = watch('academicYearId');
  const year = (years.data || []).find((y) => y.id === yearId);

  useEffect(() => {
    if (open) reset();
  }, [open, reset]);

  useEffect(() => {
    const current = (years.data || []).find((y) => y.isCurrent);
    if (current) setValue('academicYearId', current.id);
  }, [years.data, setValue]);

  useEffect(() => {
    const def = (scales.data || []).find((s) => s.isDefault);
    if (def) setValue('gradingScaleId', def.id);
  }, [scales.data, setValue]);

  const onSubmit = async (v: ExamForm) => {
    try {
      const exam = await examService.create({
        name: v.name.trim(),
        examType: v.examType,
        academicYearId: v.academicYearId === '' ? undefined : Number(v.academicYearId),
        academicTermId: v.academicTermId === '' ? undefined : Number(v.academicTermId),
        weight: v.weight === '' ? undefined : Number(v.weight),
        gradingScaleId: v.gradingScaleId === '' ? undefined : Number(v.gradingScaleId),
      });
      onCreated(exam);
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="exam-create-title">
      <form noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="exam-create-title">New examination</DialogTitle>
        <DialogContent dividers>
          <Grid container spacing={2}>
            <Grid item xs={12}>
              <TextField label="Name" required {...muiField(register, 'name', { required: 'Name is required.' })} {...fieldState(errors.name)} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <Controller
                name="examType"
                control={control}
                render={({ field }) => (
                  <TextField select label="Type" id="exam-type" required {...field}>
                    {EXAM_TYPES.map((t) => (
                      <MenuItem key={t} value={t}>
                        {humanize(t)}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                label="Weight"
                type="number"
                inputProps={{ min: 0, max: 100, step: 'any' }}
                {...muiField(register, 'weight', {
                  validate: (v) => v === '' || (Number(v) >= 0 && Number(v) <= 100) || 'Weight must be 0–100.',
                })}
                {...fieldState(errors.weight, 'Optional, % of final grade')}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <Controller
                name="academicYearId"
                control={control}
                render={({ field }) => (
                  <TextField select label="Academic year" id="exam-year" {...field} onChange={(e) => { field.onChange(e); setValue('academicTermId', ''); }}>
                    <MenuItem value="">Current year</MenuItem>
                    {(years.data || []).map((y) => (
                      <MenuItem key={y.id} value={y.id}>
                        {y.name}
                        {y.isCurrent ? ' (current)' : ''}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <Controller
                name="academicTermId"
                control={control}
                render={({ field }) => (
                  <TextField select label="Term" id="exam-term" {...field} disabled={!year || !year.terms.length}>
                    <MenuItem value="">Not set</MenuItem>
                    {(year ? year.terms : []).map((t) => (
                      <MenuItem key={t.id} value={t.id}>
                        {t.name}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
            <Grid item xs={12}>
              <Controller
                name="gradingScaleId"
                control={control}
                render={({ field }) => (
                  <TextField select label="Grading scale" id="exam-scale" {...field}>
                    <MenuItem value="">School default</MenuItem>
                    {(scales.data || []).map((s) => (
                      <MenuItem key={s.id} value={s.id}>
                        {s.name}
                        {s.isDefault ? ' (default)' : ''}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <LoadingButton type="submit" variant="contained" loading={isSubmitting}>
            Create
          </LoadingButton>
        </DialogActions>
      </form>
    </Dialog>
  );
}
