import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Chip,
  ChipProps,
  Grid,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import AssessmentOutlined from '@mui/icons-material/AssessmentOutlined';
import type { ReportFormat, ReportJob, ReportParamKey, ReportParams, ReportType, Student } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import SectionCard from '@/components/SectionCard';
import DataTable, { Column } from '@/components/DataTable';
import LoadingButton from '@/components/LoadingButton';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import StudentPicker from '@/components/StudentPicker';
import { useApi } from '@/hooks/useApi';
import { useSections } from '@/hooks/useSections';
import { useToast } from '@/contexts/ToastContext';
import { reportService } from '@/services/reports';
import { academicService } from '@/services/academics';
import { examService } from '@/services/exams';
import { formatDateTime, humanize, isoDate } from '@/utils/format';

const POLL_MS = 3000;

const JOB_COLORS: Record<string, ChipProps['color']> = {
  queued: 'default',
  running: 'info',
  completed: 'success',
  failed: 'error',
};

const FORMAT_LABELS: Record<ReportFormat, string> = { pdf: 'PDF', xlsx: 'Excel (XLSX)', csv: 'CSV' };

const PARAM_LABELS: Record<ReportParamKey, string> = {
  studentId: 'Student',
  classSectionId: 'Class / section',
  subjectId: 'Subject',
  examinationId: 'Examination',
  from: 'From date',
  to: 'To date',
};

function JobStatusChip({ status }: { status: string }) {
  const color = JOB_COLORS[status] || 'default';
  return <Chip size="small" color={color} variant={color === 'default' ? 'outlined' : 'filled'} label={humanize(status)} />;
}

export default function ReportsPage() {
  const toast = useToast();
  const types = useApi<ReportType[]>(() => reportService.types(), []);
  const jobs = useApi<ReportJob[]>(() => reportService.list(), []);
  const [downloading, setDownloading] = useState<number | null>(null);

  const active = (jobs.data || []).some((j) => j.status === 'queued' || j.status === 'running');
  const { reload: reloadJobs } = jobs;

  // Poll while anything is still being generated.
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => {
      reloadJobs();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [active, reloadJobs]);

  const download = async (job: ReportJob) => {
    setDownloading(job.id);
    try {
      await reportService.download(job);
    } catch (e) {
      toast.error(e);
    } finally {
      setDownloading(null);
    }
  };

  const columns: Column<ReportJob>[] = [
    { key: 'title', label: 'Report', sortable: true, render: (j) => j.title || humanize(j.type) },
    { key: 'format', label: 'Format', render: (j) => (j.format ? j.format.toUpperCase() : '—') },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      render: (j) => (
        <Stack spacing={0.5} alignItems="flex-start">
          <JobStatusChip status={j.status} />
          {j.status === 'failed' && j.error && (
            <Typography variant="caption" color="error">
              {j.error}
            </Typography>
          )}
        </Stack>
      ),
    },
    { key: 'requestedBy', label: 'Requested by', hideOnMobile: true, render: (j) => j.requestedBy || '—' },
    { key: 'createdAt', label: 'Requested', sortable: true, hideOnMobile: true, render: (j) => formatDateTime(j.createdAt) },
    { key: 'completedAt', label: 'Completed', hideOnMobile: true, render: (j) => formatDateTime(j.completedAt) },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (j) =>
        j.status === 'completed' ? (
          <LoadingButton
            size="small"
            variant="outlined"
            startIcon={<DownloadOutlined />}
            loading={downloading === j.id}
            onClick={() => download(j)}
            aria-label={`Download ${j.title || humanize(j.type)}`}
          >
            Download
          </LoadingButton>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader title="Reports" subtitle="Generate PDF, Excel and CSV reports. Large reports are prepared in the background." />
      <Grid container spacing={2.5}>
        <Grid item xs={12} lg={5}>
          <SectionCard title="New report">
            {types.loading && !types.data && <LoadingState label="Loading report types…" />}
            <ErrorAlert error={types.error} onRetry={types.reload} />
            {types.data && types.data.length === 0 && (
              <EmptyState
                compact
                icon={<AssessmentOutlined fontSize="inherit" />}
                title="No reports available"
                description="Your role cannot run any report types."
              />
            )}
            {types.data && types.data.length > 0 && (
              <ReportForm
                types={types.data}
                onQueued={() => {
                  toast.success('Report queued. It will appear in the history when ready.');
                  jobs.reload();
                }}
              />
            )}
          </SectionCard>
        </Grid>
        <Grid item xs={12} lg={7}>
          <Box>
            <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
              <Typography variant="h6" component="h2">
                History
              </Typography>
              {active && <Chip size="small" color="info" variant="outlined" label="Refreshing every 3 s" />}
            </Stack>
            <DataTable
              ariaLabel="Report history"
              columns={columns}
              rows={jobs.data || []}
              rowKey={(j) => j.id}
              loading={jobs.loading && !jobs.data}
              error={jobs.error}
              onRetry={jobs.reload}
              searchable
              searchPlaceholder="Search reports"
              emptyTitle="No reports yet"
              emptyDescription="Reports you request will be listed here."
            />
          </Box>
        </Grid>
      </Grid>
    </>
  );
}

/* ---------------------------------------------------------------- */

function ReportForm({ types, onQueued }: { types: ReportType[]; onQueued: () => void }) {
  const toast = useToast();
  const [type, setType] = useState(types[0].type);
  const def = types.find((t) => t.type === type) || types[0];
  const [format, setFormat] = useState<ReportFormat | ''>(def.formats[0] || '');
  const [student, setStudent] = useState<Student | null>(null);
  const [sectionId, setSectionId] = useState<number | ''>('');
  const [subjectId, setSubjectId] = useState<number | ''>('');
  const [examId, setExamId] = useState<number | ''>('');
  const [from, setFrom] = useState(isoDate(-30));
  const [to, setTo] = useState(isoDate());
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const needs = (k: ReportParamKey) => def.params.indexOf(k) !== -1;
  const { sections } = useSections();
  const subjects = useApi(() => academicService.subjects(), [], needs('subjectId'));
  const exams = useApi(() => examService.list(), [], needs('examinationId'));

  useEffect(() => {
    setFormat(def.formats[0] || '');
    setTouched(false);
    setError(null);
  }, [def]);

  const missing = useMemo(() => {
    const m: ReportParamKey[] = [];
    if (needs('studentId') && !student) m.push('studentId');
    if (needs('classSectionId') && sectionId === '') m.push('classSectionId');
    if (needs('subjectId') && subjectId === '') m.push('subjectId');
    if (needs('examinationId') && examId === '') m.push('examinationId');
    if (needs('from') && !from) m.push('from');
    if (needs('to') && !to) m.push('to');
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def, student, sectionId, subjectId, examId, from, to]);
  const rangeInvalid = needs('from') && needs('to') && Boolean(from) && Boolean(to) && from > to;
  const err = (k: ReportParamKey) => touched && missing.indexOf(k) !== -1;

  const submit = async () => {
    setTouched(true);
    setError(null);
    if (!format || missing.length || rangeInvalid) return;
    const params: ReportParams = {};
    if (needs('studentId') && student) params.studentId = student.id;
    if (needs('classSectionId') && sectionId !== '') params.classSectionId = sectionId;
    if (needs('subjectId') && subjectId !== '') params.subjectId = subjectId;
    if (needs('examinationId') && examId !== '') params.examinationId = examId;
    if (needs('from')) params.from = from;
    if (needs('to')) params.to = to;
    setBusy(true);
    try {
      await reportService.create({ type: def.type, format, params });
      setTouched(false);
      onQueued();
    } catch (e) {
      setError(e);
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box
      component="form"
      noValidate
      onSubmit={(e: React.FormEvent) => {
        e.preventDefault();
        submit();
      }}
    >
      <Stack spacing={2}>
        <TextField select label="Report type" id="report-type" required value={type} onChange={(e) => setType(e.target.value)}>
          {types.map((t) => (
            <MenuItem key={t.type} value={t.type}>
              {t.title || humanize(t.type)}
            </MenuItem>
          ))}
        </TextField>
        {def.description && (
          <Typography variant="body2" color="text.secondary">
            {def.description}
          </Typography>
        )}
        <TextField
          select
          label="Format"
          id="report-format"
          required
          value={format}
          onChange={(e) => setFormat(e.target.value as ReportFormat)}
        >
          {def.formats.map((f) => (
            <MenuItem key={f} value={f}>
              {FORMAT_LABELS[f] || f.toUpperCase()}
            </MenuItem>
          ))}
        </TextField>
        {needs('studentId') && (
          <StudentPicker
            id="report-student"
            value={student}
            onChange={setStudent}
            required
            error={err('studentId')}
            helperText={err('studentId') ? 'Choose a student.' : undefined}
          />
        )}
        {needs('classSectionId') && (
          <TextField
            select
            label={PARAM_LABELS.classSectionId}
            id="report-section"
            required
            value={sectionId}
            onChange={(e) => setSectionId(e.target.value === '' ? '' : Number(e.target.value))}
            error={err('classSectionId')}
            helperText={err('classSectionId') ? 'Choose a class section.' : undefined}
          >
            {sections.map((s) => (
              <MenuItem key={s.classSectionId} value={s.classSectionId}>
                {s.label}
              </MenuItem>
            ))}
          </TextField>
        )}
        {needs('subjectId') && (
          <TextField
            select
            label={PARAM_LABELS.subjectId}
            id="report-subject"
            required
            value={subjectId}
            onChange={(e) => setSubjectId(e.target.value === '' ? '' : Number(e.target.value))}
            error={err('subjectId')}
            helperText={err('subjectId') ? 'Choose a subject.' : undefined}
          >
            {(subjects.data || []).map((s) => (
              <MenuItem key={s.id} value={s.id}>
                {s.name}
              </MenuItem>
            ))}
          </TextField>
        )}
        {needs('examinationId') && (
          <TextField
            select
            label={PARAM_LABELS.examinationId}
            id="report-exam"
            required
            value={examId}
            onChange={(e) => setExamId(e.target.value === '' ? '' : Number(e.target.value))}
            error={err('examinationId')}
            helperText={err('examinationId') ? 'Choose an examination.' : undefined}
          >
            {(exams.data || []).map((x) => (
              <MenuItem key={x.id} value={x.id}>
                {x.name}
                {x.termName ? ` · ${x.termName}` : ''}
              </MenuItem>
            ))}
          </TextField>
        )}
        {(needs('from') || needs('to')) && (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            {needs('from') && (
              <TextField
                label={PARAM_LABELS.from}
                id="report-from"
                type="date"
                required
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                InputLabelProps={{ shrink: true }}
                error={err('from') || rangeInvalid}
                helperText={rangeInvalid ? 'Must be on or before the end date.' : undefined}
              />
            )}
            {needs('to') && (
              <TextField
                label={PARAM_LABELS.to}
                id="report-to"
                type="date"
                required
                value={to}
                onChange={(e) => setTo(e.target.value)}
                InputLabelProps={{ shrink: true }}
                error={err('to')}
              />
            )}
          </Stack>
        )}
        {touched && missing.length > 0 && (
          <Alert severity="warning">Please fill in: {missing.map((m) => PARAM_LABELS[m]).join(', ')}.</Alert>
        )}
        <ErrorAlert error={error} />
        <Box>
          <Tooltip title={def.formats.length ? '' : 'This report has no output formats'}>
            <span>
              <LoadingButton type="submit" variant="contained" loading={busy} disabled={!format} startIcon={<AssessmentOutlined />}>
                Generate report
              </LoadingButton>
            </span>
          </Tooltip>
        </Box>
      </Stack>
    </Box>
  );
}
