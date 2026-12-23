import React, { useState } from 'react';
import { useRouter } from 'next/router';
import { Controller, useForm } from 'react-hook-form';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  LinearProgress,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import type {
  AiStudentAnalysis,
  Guardian,
  PortfolioItem,
  Recommendation,
  Student,
  StudentAttendance,
  StudentDevelopment,
  StudentGrade,
  StudentHomework,
  StudentProgress,
} from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import SectionCard from '@/components/SectionCard';
import StatCard from '@/components/StatCard';
import StatusChip from '@/components/StatusChip';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import DataTable, { Column } from '@/components/DataTable';
import LoadingButton from '@/components/LoadingButton';
import { AiAdvisoryNotice, AiEstimateChip } from '@/components/AiAdvisory';
import { MultiLineChart, SubjectBarChart } from '@/components/charts';
import { AttendanceBreakdown, HomeworkList, RecommendationList, ResultsTable } from '@/components/dashboards/shared';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { studentService } from '@/services/students';
import { aiService } from '@/services/ai';
import { fieldState, muiField } from '@/utils/forms';
import { formatDate, formatNumber, formatPercent, formatShortDate, fullName, humanize, isoDate } from '@/utils/format';
import { STAFF_ROLES } from '@/utils/roles';

type TabKey = 'overview' | 'attendance' | 'grades' | 'homework' | 'development' | 'portfolio' | 'ai';

export default function StudentDetailPage() {
  const router = useRouter();
  const id = Number(router.query.id);
  const { hasRole } = useAuth();
  const isStaff = hasRole(...STAFF_ROLES);

  const tabs: { key: TabKey; label: string }[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'attendance', label: 'Attendance' },
    { key: 'grades', label: 'Grades' },
    { key: 'homework', label: 'Homework' },
    { key: 'development', label: 'Development' },
    { key: 'portfolio', label: 'Portfolio' },
    ...(isStaff ? [{ key: 'ai' as TabKey, label: 'AI insights' }] : []),
  ];
  const queryTab = typeof router.query.tab === 'string' ? (router.query.tab as TabKey) : 'overview';
  const tab: TabKey = tabs.some((t) => t.key === queryTab) ? queryTab : 'overview';

  const student = useApi<Student>(() => studentService.get(id), [id], Boolean(id));

  const setTab = (t: TabKey) => router.replace({ pathname: router.pathname, query: { ...router.query, tab: t } }, undefined, { shallow: true });

  if (!router.isReady || (student.loading && !student.data)) return <LoadingState label="Loading student…" />;
  if (student.error) return <ErrorAlert error={student.error} onRetry={student.reload} />;
  if (!student.data) return null;
  const s = student.data;

  return (
    <>
      <PageHeader
        title={fullName(s)}
        breadcrumbs={isStaff ? [{ label: 'Students', href: '/students' }, { label: fullName(s) }] : undefined}
        subtitle={
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <span>{s.studentNo}</span>
            <span>·</span>
            <span>{s.className ? `${s.className}${s.sectionName ? ` - ${s.sectionName}` : ''}` : 'Not enrolled'}</span>
            <StatusChip status={s.status} />
          </Stack>
        }
      />
      <Paper variant="outlined" sx={{ mb: 3 }}>
        <Tabs
          value={tab}
          onChange={(_e, v: TabKey) => setTab(v)}
          variant="scrollable"
          scrollButtons="auto"
          aria-label="Student record sections"
        >
          {tabs.map((t) => (
            <Tab key={t.key} value={t.key} label={t.label} id={`tab-${t.key}`} aria-controls={`tabpanel-${t.key}`} />
          ))}
        </Tabs>
      </Paper>
      <Box role="tabpanel" id={`tabpanel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'overview' && <OverviewTab student={s} isStaff={isStaff} />}
        {tab === 'attendance' && <AttendanceTab studentId={s.id} />}
        {tab === 'grades' && <GradesTab studentId={s.id} />}
        {tab === 'homework' && <HomeworkTab studentId={s.id} />}
        {tab === 'development' && <DevelopmentTab studentId={s.id} isStaff={isStaff} />}
        {tab === 'portfolio' && <PortfolioTab studentId={s.id} />}
        {tab === 'ai' && isStaff && <AiTab studentId={s.id} />}
      </Box>
    </>
  );
}

/* ---------------------------------------------------------------- */

function OverviewTab({ student, isStaff }: { student: Student; isStaff: boolean }) {
  const progress = useApi<StudentProgress>(() => studentService.progress(student.id), [student.id]);
  const guardians = useApi<Guardian[]>(() => studentService.guardians(student.id), [student.id], isStaff);

  return (
    <Grid container spacing={2.5}>
      <Grid item xs={12} md={4}>
        <Stack spacing={2.5}>
          <StatCard label="Overall average" value={progress.data ? formatPercent(progress.data.overallAverage) : '—'} loading={progress.loading} />
          <SectionCard title="Details">
            <Stack spacing={1}>
              <Detail label="Date of birth" value={formatDate(student.dateOfBirth)} />
              <Detail label="Gender" value={student.gender ? humanize(student.gender) : '—'} />
              <Detail label="Admission date" value={formatDate(student.admissionDate)} />
              <Detail label="Class" value={student.className ? `${student.className} ${student.sectionName || ''}` : '—'} />
            </Stack>
          </SectionCard>
          {isStaff && (
            <SectionCard title="Parents / guardians">
              {guardians.loading && <LinearProgress aria-label="Loading guardians" />}
              <ErrorAlert error={guardians.error} />
              {guardians.data && guardians.data.length === 0 && <EmptyState compact title="No guardians linked" />}
              <List disablePadding dense>
                {(guardians.data || []).map((g) => (
                  <ListItem key={g.parentId} divider sx={{ px: 0 }}>
                    <ListItemText
                      primary={
                        <>
                          {g.name} {g.isPrimary && <Chip size="small" label="Primary" color="primary" sx={{ ml: 1 }} />}
                        </>
                      }
                      secondary={`${humanize(g.relationship)} · ${g.email}${g.phone ? ` · ${g.phone}` : ''}`}
                    />
                  </ListItem>
                ))}
              </List>
            </SectionCard>
          )}
        </Stack>
      </Grid>
      <Grid item xs={12} md={8}>
        <Stack spacing={2.5}>
          <SectionCard title="Progress over time" subheader="Verified assessment results (%) per subject">
            {progress.loading && <LoadingState />}
            <ErrorAlert error={progress.error} onRetry={progress.reload} />
            {progress.data &&
              (progress.data.subjects.some((x) => x.results.length) ? (
                <MultiLineChart
                  formatX={formatShortDate}
                  series={progress.data.subjects.map((x) => ({
                    name: x.subjectName,
                    points: x.results.map((r) => ({ date: r.date, value: r.percentage })),
                  }))}
                />
              ) : (
                <EmptyState compact title="No results recorded yet" />
              ))}
          </SectionCard>
          {progress.data && progress.data.subjects.length > 0 && (
            <SectionCard title="Subject averages">
              <SubjectBarChart data={progress.data.subjects.map((x) => ({ name: x.subjectName, value: x.average }))} />
            </SectionCard>
          )}
        </Stack>
      </Grid>
    </Grid>
  );
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <Stack direction="row" justifyContent="space-between" spacing={2}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2" textAlign="right">
        {value}
      </Typography>
    </Stack>
  );
}

/* ---------------------------------------------------------------- */

function AttendanceTab({ studentId }: { studentId: number }) {
  const [from, setFrom] = useState(isoDate(-60));
  const [to, setTo] = useState(isoDate());
  const data = useApi<StudentAttendance>(() => studentService.attendance(studentId, from, to), [studentId, from, to]);

  const columns: Column<StudentAttendance['records'][number]>[] = [
    { key: 'date', label: 'Date', sortable: true, render: (r) => formatDate(r.date) },
    { key: 'status', label: 'Status', sortable: true, render: (r) => <StatusChip status={r.status} /> },
    { key: 'subjectName', label: 'Subject / session', render: (r) => r.subjectName || 'Daily' },
    { key: 'remarks', label: 'Remarks', render: (r) => r.remarks || '—' },
  ];

  return (
    <Grid container spacing={2.5}>
      <Grid item xs={12} md={4}>
        <SectionCard title="Summary">
          {data.data ? <AttendanceBreakdown summary={data.data.summary} /> : <LoadingState />}
        </SectionCard>
      </Grid>
      <Grid item xs={12} md={8}>
        <DataTable
          ariaLabel="Attendance records"
          columns={columns}
          rows={data.data ? data.data.records : []}
          rowKey={(r) => r.id}
          loading={data.loading}
          error={data.error}
          onRetry={data.reload}
          toolbar={
            <>
              <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} InputLabelProps={{ shrink: true }} sx={{ width: 170 }} />
              <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} InputLabelProps={{ shrink: true }} sx={{ width: 170 }} />
            </>
          }
          emptyTitle="No attendance records in this range"
        />
      </Grid>
    </Grid>
  );
}

function GradesTab({ studentId }: { studentId: number }) {
  const grades = useApi<StudentGrade[]>(() => studentService.grades(studentId), [studentId]);
  if (grades.loading && !grades.data) return <LoadingState />;
  return (
    <SectionCard title="Examination results" subheader="Parents and students see published results only">
      <ErrorAlert error={grades.error} onRetry={grades.reload} />
      {grades.data && <ResultsTable results={grades.data} />}
    </SectionCard>
  );
}

function HomeworkTab({ studentId }: { studentId: number }) {
  const hw = useApi<StudentHomework[]>(() => studentService.homework(studentId), [studentId]);
  if (hw.loading && !hw.data) return <LoadingState />;
  return (
    <SectionCard title="Homework">
      <ErrorAlert error={hw.error} onRetry={hw.reload} />
      {hw.data && (
        <HomeworkList
          items={hw.data}
          emptyTitle="No homework assigned"
          action={(h) =>
            h.feedback ? (
              <Typography variant="caption" color="text.secondary" sx={{ maxWidth: 160, display: 'block' }} noWrap title={h.feedback}>
                “{h.feedback}”
              </Typography>
            ) : null
          }
        />
      )}
    </SectionCard>
  );
}

/* ---------------------------------------------------------------- */

interface DevForm {
  category: string;
  title: string;
  description: string;
  points: string;
  recordDate: string;
  visibility: string;
}

/** Category / visibility values are not enumerated in API.md. */
const DEV_CATEGORIES = ['behavior', 'achievement', 'observation', 'counseling'];
const DEV_VISIBILITY = ['staff', 'parent', 'student', 'all'];

function DevelopmentTab({ studentId, isStaff }: { studentId: number; isStaff: boolean }) {
  const dev = useApi<StudentDevelopment>(() => studentService.development(studentId), [studentId]);
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<DevForm>({
    defaultValues: { category: 'behavior', title: '', description: '', points: '', recordDate: isoDate(), visibility: 'staff' },
  });

  const onSubmit = async (v: DevForm) => {
    try {
      await studentService.addDevelopment(studentId, {
        category: v.category,
        title: v.title.trim(),
        description: v.description.trim() || undefined,
        points: v.points === '' ? undefined : Number(v.points),
        recordDate: v.recordDate,
        visibility: v.visibility,
      });
      toast.success('Development record added.');
      setOpen(false);
      reset();
      dev.reload();
    } catch (e) {
      toast.error(e);
    }
  };

  if (dev.loading && !dev.data) return <LoadingState />;
  const d = dev.data;

  return (
    <>
      {isStaff && (
        <Box sx={{ mb: 2, display: 'flex', justifyContent: 'flex-end' }}>
          <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setOpen(true)}>
            Add record
          </Button>
        </Box>
      )}
      <ErrorAlert error={dev.error} onRetry={dev.reload} />
      {d && (
        <Grid container spacing={2.5}>
          <Grid item xs={12} md={4}>
            <SectionCard title="Behaviour">
              {d.behavior.length ? (
                <List disablePadding dense>
                  {d.behavior.map((b) => (
                    <ListItem key={b.id} divider sx={{ px: 0, alignItems: 'flex-start' }}>
                      <ListItemText
                        primary={
                          <>
                            {b.title}
                            {typeof b.points === 'number' && (
                              <Chip size="small" sx={{ ml: 1 }} color={b.points >= 0 ? 'success' : 'error'} label={`${b.points > 0 ? '+' : ''}${b.points}`} />
                            )}
                          </>
                        }
                        secondary={`${humanize(b.category)} · ${formatDate(b.recordDate)}${b.description ? ` — ${b.description}` : ''}`}
                      />
                    </ListItem>
                  ))}
                </List>
              ) : (
                <EmptyState compact title="No behaviour records" />
              )}
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={4}>
            <SectionCard title="Achievements">
              {d.achievements.length ? (
                <List disablePadding dense>
                  {d.achievements.map((a) => (
                    <ListItem key={a.id} divider sx={{ px: 0 }}>
                      <ListItemText primary={a.title} secondary={`${a.category ? `${humanize(a.category)} · ` : ''}${formatDate(a.date)}`} />
                    </ListItem>
                  ))}
                </List>
              ) : (
                <EmptyState compact title="No achievements recorded" />
              )}
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={4}>
            <SectionCard title="Observations">
              {d.observations.length ? (
                <List disablePadding dense>
                  {d.observations.map((o) => (
                    <ListItem key={o.id} divider sx={{ px: 0 }}>
                      <ListItemText
                        primary={o.title || o.text || o.description || 'Observation'}
                        secondary={`${o.recordedBy ? `${o.recordedBy} · ` : ''}${formatDate(o.recordDate || o.createdAt)}${
                          o.title && (o.description || o.text) ? ` — ${o.description || o.text}` : ''
                        }`}
                      />
                    </ListItem>
                  ))}
                </List>
              ) : (
                <EmptyState compact title="No observations" />
              )}
            </SectionCard>
          </Grid>
        </Grid>
      )}
      <Dialog open={open} onClose={isSubmitting ? undefined : () => setOpen(false)} maxWidth="sm" fullWidth aria-labelledby="dev-dialog-title">
        <form noValidate onSubmit={handleSubmit(onSubmit)}>
          <DialogTitle id="dev-dialog-title">Add development record</DialogTitle>
          <DialogContent dividers>
            <Grid container spacing={2}>
              <Grid item xs={12} sm={6}>
                <Controller
                  name="category"
                  control={control}
                  render={({ field }) => (
                    <TextField select label="Category" id="dev-category" required {...field}>
                      {DEV_CATEGORIES.map((c) => (
                        <MenuItem key={c} value={c}>
                          {humanize(c)}
                        </MenuItem>
                      ))}
                    </TextField>
                  )}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <Controller
                  name="visibility"
                  control={control}
                  render={({ field }) => (
                    <TextField select label="Visible to" id="dev-visibility" required {...field}>
                      {DEV_VISIBILITY.map((c) => (
                        <MenuItem key={c} value={c}>
                          {c === 'staff' ? 'Staff only' : c === 'all' ? 'Staff, parents and student' : `Staff and ${c}s`}
                        </MenuItem>
                      ))}
                    </TextField>
                  )}
                />
              </Grid>
              <Grid item xs={12}>
                <TextField label="Title" required {...muiField(register, 'title', { required: 'Title is required.' })} {...fieldState(errors.title)} />
              </Grid>
              <Grid item xs={12}>
                <TextField label="Description" multiline minRows={3} {...muiField(register, 'description')} />
              </Grid>
              <Grid item xs={6}>
                <TextField
                  label="Points"
                  type="number"
                  {...muiField(register, 'points', {
                    validate: (v) => v === '' || !isNaN(Number(v)) || 'Enter a number.',
                  })}
                  {...fieldState(errors.points, 'Optional; negative for concerns')}
                />
              </Grid>
              <Grid item xs={6}>
                <TextField
                  label="Date"
                  type="date"
                  required
                  InputLabelProps={{ shrink: true }}
                  {...muiField(register, 'recordDate', { required: 'Date is required.' })}
                  {...fieldState(errors.recordDate)}
                />
              </Grid>
            </Grid>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOpen(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <LoadingButton type="submit" variant="contained" loading={isSubmitting}>
              Save record
            </LoadingButton>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}

/* ---------------------------------------------------------------- */

function PortfolioTab({ studentId }: { studentId: number }) {
  const items = useApi<PortfolioItem[]>(() => studentService.portfolio(studentId), [studentId]);
  if (items.loading && !items.data) return <LoadingState />;
  return (
    <>
      <ErrorAlert error={items.error} onRetry={items.reload} />
      {items.data && !items.data.length && <EmptyState title="No portfolio items yet" />}
      <Grid container spacing={2.5}>
        {(items.data || []).map((p) => (
          <Grid item xs={12} sm={6} lg={4} key={p.id}>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Stack direction="row" spacing={1} sx={{ mb: 1 }} flexWrap="wrap" useFlexGap>
                  <Chip size="small" label={humanize(p.itemType)} />
                  <StatusChip status={p.status} />
                  {p.subjectName && <Chip size="small" variant="outlined" label={p.subjectName} />}
                </Stack>
                <Typography variant="subtitle1">{p.title}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {formatDate(p.createdAt)}
                </Typography>
                {p.description && (
                  <Typography variant="body2" sx={{ mt: 1 }}>
                    {p.description}
                  </Typography>
                )}
                {p.comments.length > 0 && (
                  <Box sx={{ mt: 2 }}>
                    <Typography variant="overline" color="text.secondary">
                      Comments
                    </Typography>
                    {p.comments.map((c) => (
                      <Typography key={c.id} variant="body2" sx={{ mt: 0.5 }}>
                        <strong>{c.author}:</strong> {c.comment}
                      </Typography>
                    ))}
                  </Box>
                )}
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>
    </>
  );
}

/* ---------------------------------------------------------------- */

function AiTab({ studentId }: { studentId: number }) {
  const analysis = useApi<AiStudentAnalysis>(() => aiService.studentAnalysis(studentId), [studentId]);
  const recs = useApi<Recommendation[]>(() => aiService.recommendations(studentId), [studentId]);
  const a = analysis.data;
  const risk = a && a.risk;
  const toast = useToast();
  const router = useRouter();

  return (
    <>
      <AiAdvisoryNotice disclaimer={a ? a.disclaimer : undefined} modelVersion={a ? a.modelVersion : undefined} />
      {analysis.loading && <LoadingState label="Running AI analysis…" />}
      <ErrorAlert error={analysis.error} onRetry={analysis.reload} />
      {a && (
        <Grid container spacing={2.5}>
          <Grid item xs={12} md={4}>
            <SectionCard title="Learning risk" action={<AiEstimateChip />}>
              {risk ? (
                <Stack spacing={1}>
                  <StatusChip status={risk.level} label={`${humanize(risk.level)} risk`} size="medium" />
                  <Typography variant="body2">Estimated probability: {formatPercent(risk.probability * 100, 0)}</Typography>
                  <Typography variant="body2">Model confidence: {formatPercent(risk.confidence * 100, 0)}</Typography>
                  {risk.factors && risk.factors.length > 0 && (
                    <List dense disablePadding>
                      {risk.factors.map((f) => (
                        <ListItem key={f.feature} sx={{ px: 0 }}>
                          <ListItemText primary={f.description} secondary={`Contribution ${formatNumber(f.contribution, 2)}`} />
                        </ListItem>
                      ))}
                    </List>
                  )}
                </Stack>
              ) : (
                <EmptyState compact title="No risk estimate" />
              )}
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={8}>
            <SectionCard title="Trend & predicted next result" action={<AiEstimateChip />}>
              {a.overall ? (
                <Typography variant="body1" sx={{ mb: 2 }}>
                  Overall trend: <strong>{humanize(a.overall.trend)}</strong>
                  {a.overall.predictedNext
                    ? ` · predicted next ≈ ${formatPercent(a.overall.predictedNext.value)} (range ${formatPercent(a.overall.predictedNext.lower, 0)}–${formatPercent(
                        a.overall.predictedNext.upper,
                        0,
                      )})`
                    : ''}
                </Typography>
              ) : null}
              <List dense disablePadding>
                {(a.subjects || []).map((sub) => (
                  <ListItem key={sub.subjectId} divider sx={{ px: 0 }}>
                    <ListItemText
                      primary={`${sub.subjectName}: ${humanize(sub.trend)}`}
                      secondary={`Average ${formatPercent(sub.average)}${
                        sub.predictedNext ? ` · predicted next ≈ ${formatPercent(sub.predictedNext.value)} (${formatPercent(sub.predictedNext.lower, 0)}–${formatPercent(sub.predictedNext.upper, 0)})` : ''
                      }`}
                    />
                  </ListItem>
                ))}
              </List>
              {(a.anomalies || []).length > 0 && (
                <>
                  <Typography variant="overline" color="text.secondary" component="p" sx={{ mt: 2 }}>
                    Anomalies
                  </Typography>
                  {(a.anomalies || []).map((an, i) => (
                    <Typography key={i} variant="body2">
                      {formatDate(an.date)} — {an.description} ({formatPercent(an.percentage)})
                    </Typography>
                  ))}
                </>
              )}
            </SectionCard>
          </Grid>
        </Grid>
      )}
      <Box sx={{ mt: 2.5 }}>
        <SectionCard
          title="Recommendations"
          action={
            <Button size="small" onClick={() => router.push(`/ai?studentId=${studentId}`).catch(() => toast.error('Navigation failed'))}>
              Review in AI queue
            </Button>
          }
        >
          <ErrorAlert error={recs.error} onRetry={recs.reload} />
          {recs.data && <RecommendationList items={recs.data} />}
        </SectionCard>
      </Box>
    </>
  );
}
