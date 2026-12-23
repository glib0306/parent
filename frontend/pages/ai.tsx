import React, { useEffect, useState } from 'react';
import NextLink from 'next/link';
import { useRouter } from 'next/router';
import {
  Box,
  Button,
  Card,
  CardActions,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  Grid,
  InputLabel,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Paper,
  Select,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined';
import type { ClassAnalytics, LearningRisk, Recommendation, RecommendationStatus, Student } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import SectionCard from '@/components/SectionCard';
import StudentPicker from '@/components/StudentPicker';
import StatusChip from '@/components/StatusChip';
import StatCard from '@/components/StatCard';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import LoadingButton from '@/components/LoadingButton';
import { AiAdvisoryNotice, AiEstimateChip } from '@/components/AiAdvisory';
import ModelsView from '@/components/ai/ModelsView';
import { useApi } from '@/hooks/useApi';
import { useSections } from '@/hooks/useSections';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { aiService } from '@/services/ai';
import { studentService } from '@/services/students';
import { toApiError } from '@/services/api';
import { formatDateTime, formatNumber, formatPercent, fullName, humanize } from '@/utils/format';

type ReviewAction = 'approve' | 'override' | 'reject';

export default function AiPage() {
  const [tab, setTab] = useState<'review' | 'class' | 'models'>('review');
  const { hasPermission } = useAuth();
  const canSeeModels = hasPermission('ai.view');
  return (
    <>
      <PageHeader
        title="AI insights"
        subtitle="Advisory analytics for teachers. Nothing here is shown to parents or students until a teacher approves it."
      />
      <AiAdvisoryNotice />
      <Paper variant="outlined" sx={{ mb: 3 }}>
        <Tabs value={tab} onChange={(_e, v) => setTab(v)} aria-label="AI sections">
          <Tab value="review" label="Recommendation review" />
          <Tab value="class" label="Class analytics" />
          {canSeeModels && <Tab value="models" label="Models" />}
        </Tabs>
      </Paper>
      {tab === 'review' && <ReviewQueue />}
      {tab === 'class' && <ClassAnalyticsView />}
      {tab === 'models' && canSeeModels && <ModelsView />}
    </>
  );
}

/* ---------------------------------------------------------------- */

function ReviewQueue() {
  const router = useRouter();
  const toast = useToast();
  const { hasRole } = useAuth();
  const canGenerate = hasRole('teacher', 'counselor');
  const [student, setStudent] = useState<Student | null>(null);
  const [statusFilter, setStatusFilter] = useState<RecommendationStatus | 'all'>('pending_review');
  const [generating, setGenerating] = useState(false);
  const [reviewing, setReviewing] = useState<{ rec: Recommendation; action: ReviewAction } | null>(null);
  const studentId = student ? student.id : null;

  // Deep link: /ai?studentId=7 (from the student record "AI insights" tab).
  useEffect(() => {
    const sid = Number(router.query.studentId);
    if (sid && (!student || student.id !== sid)) {
      studentService
        .get(sid)
        .then(setStudent)
        .catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.query.studentId]);

  const recs = useApi<Recommendation[]>(() => aiService.recommendations(studentId as number), [studentId], Boolean(studentId));
  const risk = useApi<LearningRisk>(() => aiService.learningRisk(studentId as number), [studentId], Boolean(studentId));

  const generate = async () => {
    if (!studentId) return;
    setGenerating(true);
    try {
      const res = await aiService.generate(studentId);
      const n =
        res && typeof res.created === 'number'
          ? res.created
          : res && Array.isArray(res.recommendations)
          ? res.recommendations.length
          : 0;
      toast.success(n ? `${n} new recommendation(s) are waiting for your review.` : 'Analysis complete. No new recommendations.');
      setStatusFilter('pending_review');
      recs.reload();
      risk.reload();
    } catch (e) {
      const err = toApiError(e);
      toast.error(err.code === 'AI_UNAVAILABLE' ? 'The AI service is unavailable right now. Please try again later.' : err.message);
    } finally {
      setGenerating(false);
    }
  };

  const items = (recs.data || []).filter((r) => statusFilter === 'all' || r.status === statusFilter);

  return (
    <Grid container spacing={2.5}>
      <Grid item xs={12} md={4}>
        <Stack spacing={2.5}>
          <SectionCard title="Student">
            <StudentPicker value={student} onChange={setStudent} id="ai-student" />
            {student && (
              <Stack direction="row" spacing={1} sx={{ mt: 2 }} flexWrap="wrap" useFlexGap>
                <NextLink href={`/students/${student.id}?tab=ai`} passHref>
                  <Button component="a" size="small" variant="outlined">
                    Full analysis
                  </Button>
                </NextLink>
                {canGenerate && (
                  <LoadingButton size="small" variant="contained" startIcon={<AutoAwesomeOutlined />} loading={generating} onClick={generate}>
                    Generate recommendations
                  </LoadingButton>
                )}
              </Stack>
            )}
          </SectionCard>
          {student && (
            <SectionCard title="Learning risk" action={<AiEstimateChip />}>
              {risk.loading && <LoadingState minHeight={80} />}
              <ErrorAlert error={risk.error} onRetry={risk.reload} />
              {risk.data && (
                <Stack spacing={1}>
                  <StatusChip status={risk.data.level} label={`${humanize(risk.data.level)} risk`} size="medium" />
                  <Typography variant="body2">Estimated probability {formatPercent(risk.data.probability * 100, 0)}</Typography>
                  <Typography variant="body2">Model confidence {formatPercent(risk.data.confidence * 100, 0)}</Typography>
                  <List dense disablePadding>
                    {(risk.data.factors || []).map((f) => (
                      <ListItem key={f.feature} sx={{ px: 0 }}>
                        <ListItemText primary={f.description} secondary={`Contribution ${formatNumber(f.contribution, 2)}`} />
                      </ListItem>
                    ))}
                  </List>
                </Stack>
              )}
            </SectionCard>
          )}
        </Stack>
      </Grid>
      <Grid item xs={12} md={8}>
        {!student ? (
          <Paper variant="outlined">
            <EmptyState title="Choose a student" description="Search for a student to review their AI-generated recommendations." />
          </Paper>
        ) : (
          <>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }} flexWrap="wrap" useFlexGap>
              <Typography variant="subtitle1" sx={{ flexGrow: 1 }}>
                Recommendations for {fullName(student)}
              </Typography>
              <ToggleButtonGroup
                size="small"
                exclusive
                value={statusFilter}
                onChange={(_e, v) => v && setStatusFilter(v)}
                aria-label="Filter recommendations by status"
              >
                <ToggleButton value="pending_review">Pending</ToggleButton>
                <ToggleButton value="approved">Approved</ToggleButton>
                <ToggleButton value="overridden">Overridden</ToggleButton>
                <ToggleButton value="rejected">Rejected</ToggleButton>
                <ToggleButton value="all">All</ToggleButton>
              </ToggleButtonGroup>
            </Stack>
            {recs.loading && <LoadingState />}
            <ErrorAlert error={recs.error} onRetry={recs.reload} />
            {recs.data && !items.length && (
              <Paper variant="outlined">
                <EmptyState
                  title={statusFilter === 'pending_review' ? 'Nothing waiting for review' : 'No recommendations'}
                  description={canGenerate ? 'Use "Generate recommendations" to run a fresh analysis.' : undefined}
                />
              </Paper>
            )}
            <Stack spacing={2}>
              {items.map((r) => (
                <RecommendationCard key={r.id} rec={r} onAction={(action) => setReviewing({ rec: r, action })} />
              ))}
            </Stack>
          </>
        )}
      </Grid>
      <ReviewDialog
        target={reviewing}
        onClose={() => setReviewing(null)}
        onDone={() => {
          setReviewing(null);
          recs.reload();
        }}
      />
    </Grid>
  );
}

function RecommendationCard({ rec, onAction }: { rec: Recommendation; onAction: (a: ReviewAction) => void }) {
  const isAi = rec.source === 'ai';
  return (
    <Card
      sx={{
        borderStyle: isAi && rec.status === 'pending_review' ? 'dashed' : 'solid',
        borderColor: isAi && rec.status === 'pending_review' ? 'secondary.main' : undefined,
      }}
    >
      <CardContent>
        <Stack direction="row" spacing={1} sx={{ mb: 1.5 }} flexWrap="wrap" useFlexGap alignItems="center">
          {isAi ? <AiEstimateChip /> : <Chip size="small" label="Teacher-authored" color="primary" variant="outlined" />}
          <StatusChip status={rec.status} />
          {rec.subjectName && <Chip size="small" label={rec.subjectName} variant="outlined" />}
          <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
            {formatDateTime(rec.createdAt)}
          </Typography>
        </Stack>
        <Typography variant="body1">{rec.text}</Typography>
        {rec.rationale && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            <strong>Why (model rationale):</strong> {rec.rationale}
          </Typography>
        )}
        <Stack direction="row" spacing={1} sx={{ mt: 1.5 }} flexWrap="wrap" useFlexGap>
          <Chip size="small" variant="outlined" color={rec.visibleToParent ? 'success' : 'default'} label={rec.visibleToParent ? 'Visible to parents' : 'Hidden from parents'} />
          <Chip size="small" variant="outlined" color={rec.visibleToStudent ? 'success' : 'default'} label={rec.visibleToStudent ? 'Visible to student' : 'Hidden from student'} />
          {rec.reviewedBy && <Chip size="small" variant="outlined" label={`Reviewed by ${rec.reviewedBy}`} />}
        </Stack>
      </CardContent>
      {rec.status === 'pending_review' && (
        <CardActions sx={{ px: 2, pb: 2, gap: 1, flexWrap: 'wrap' }}>
          <Button variant="contained" color="success" onClick={() => onAction('approve')}>
            Approve
          </Button>
          <Button variant="outlined" onClick={() => onAction('override')}>
            Override with my text
          </Button>
          <Button variant="outlined" color="error" onClick={() => onAction('reject')}>
            Reject
          </Button>
        </CardActions>
      )}
      {rec.status !== 'pending_review' && rec.status !== 'rejected' && (
        <CardActions sx={{ px: 2, pb: 2 }}>
          <Button size="small" onClick={() => onAction(rec.status === 'overridden' ? 'override' : 'approve')}>
            Change visibility
          </Button>
        </CardActions>
      )}
    </Card>
  );
}

function ReviewDialog({
  target,
  onClose,
  onDone,
}: {
  target: { rec: Recommendation; action: ReviewAction } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [toParent, setToParent] = useState(false);
  const [toStudent, setToStudent] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (target) {
      setText(target.rec.text);
      setToParent(target.rec.visibleToParent);
      setToStudent(target.rec.visibleToStudent);
    }
  }, [target]);

  const action = target ? target.action : 'approve';
  const textInvalid = action === 'override' && !text.trim();

  const submit = async () => {
    if (!target || textInvalid) return;
    setBusy(true);
    try {
      await aiService.review(target.rec.id, {
        action,
        overrideText: action === 'override' ? text.trim() : undefined,
        visibleToParent: action === 'reject' ? false : toParent,
        visibleToStudent: action === 'reject' ? false : toStudent,
      });
      toast.success(action === 'reject' ? 'Recommendation rejected.' : 'Recommendation saved.');
      onDone();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const titles: Record<ReviewAction, string> = {
    approve: 'Approve recommendation',
    override: 'Override recommendation',
    reject: 'Reject recommendation',
  };

  return (
    <Dialog open={Boolean(target)} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="review-title">
      <DialogTitle id="review-title">{titles[action]}</DialogTitle>
      <DialogContent dividers>
        {target && (
          <Stack spacing={2}>
            {action === 'override' ? (
              <TextField
                label="Your recommendation"
                id="override-text"
                required
                multiline
                minRows={3}
                value={text}
                onChange={(e) => setText(e.target.value)}
                error={textInvalid}
                helperText={textInvalid ? 'Enter the text to share instead of the AI suggestion.' : 'Replaces the AI wording; your name is recorded as reviewer.'}
              />
            ) : (
              <Box sx={{ p: 2, borderRadius: 1, bgcolor: 'action.hover' }}>
                <AiEstimateChip />
                <Typography sx={{ mt: 1 }}>{target.rec.text}</Typography>
              </Box>
            )}
            {action !== 'reject' ? (
              <Box>
                <Typography variant="subtitle2" gutterBottom>
                  Who can see it once approved?
                </Typography>
                <FormControlLabel control={<Switch checked={toParent} onChange={(e) => setToParent(e.target.checked)} />} label="Parents / guardians" />
                <FormControlLabel control={<Switch checked={toStudent} onChange={(e) => setToStudent(e.target.checked)} />} label="Student" />
              </Box>
            ) : (
              <Typography variant="body2" color="text.secondary">
                Rejected recommendations are kept for audit but never shown to parents or students.
              </Typography>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" color={action === 'reject' ? 'error' : 'primary'} onClick={submit} loading={busy} disabled={textInvalid}>
          {action === 'reject' ? 'Reject' : action === 'override' ? 'Save override' : 'Approve'}
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- */

function ClassAnalyticsView() {
  const { sections, loading: sectionsLoading } = useSections();
  const [sectionId, setSectionId] = useState<number | ''>('');
  useEffect(() => {
    if (sectionId === '' && sections.length) setSectionId(sections[0].classSectionId);
  }, [sections, sectionId]);
  const data = useApi<ClassAnalytics>(() => aiService.classAnalytics(Number(sectionId)), [sectionId], sectionId !== '');
  const roster = useApi<Student[]>(() => studentService.list({ classSectionId: Number(sectionId), pageSize: 100 }).then((r) => r.data), [sectionId], sectionId !== '');
  const nameOf = (id: number) => {
    const s = (roster.data || []).find((x) => x.id === id);
    return s ? fullName(s) : `Student #${id}`;
  };

  if (sectionsLoading && !sections.length) return <LoadingState />;
  return (
    <>
      <FormControl sx={{ minWidth: 240, mb: 2.5 }}>
        <InputLabel id="ai-section-label">Class / section</InputLabel>
        <Select labelId="ai-section-label" label="Class / section" value={sectionId} onChange={(e) => setSectionId(Number(e.target.value))}>
          {sections.map((s) => (
            <MenuItem key={s.classSectionId} value={s.classSectionId}>
              {s.label}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      {data.loading && <LoadingState label="Running class analysis…" />}
      <ErrorAlert error={data.error} onRetry={data.reload} />
      {data.data && (
        <Grid container spacing={2.5}>
          <Grid item xs={6} md={3}>
            <StatCard label="Students" value={data.data.summary.students} />
          </Grid>
          <Grid item xs={6} md={3}>
            <StatCard label="Class average" value={formatPercent(data.data.summary.average)} color="secondary" />
          </Grid>
          <Grid item xs={6} md={3}>
            <StatCard label="Attendance rate" value={formatPercent(data.data.summary.attendanceRate)} color="success" />
          </Grid>
          <Grid item xs={6} md={3}>
            <StatCard label="Homework completion" value={formatPercent(data.data.summary.homeworkCompletion)} color="info" />
          </Grid>
          <Grid item xs={12} md={7}>
            <SectionCard title="Learner groups" subheader="Clusters of similar students" action={<AiEstimateChip />}>
              {data.data.clusters.length ? (
                <Stack spacing={2}>
                  {data.data.clusters.map((c) => (
                    <Box key={c.clusterId}>
                      <Typography variant="subtitle2">
                        {c.label} ({c.studentIds.length})
                      </Typography>
                      {c.centroid && (
                        <Typography variant="caption" color="text.secondary" component="p">
                          Typical: average {formatPercent(c.centroid.average)}, attendance {formatPercent(c.centroid.attendanceRate)}, homework{' '}
                          {formatPercent(c.centroid.homeworkCompletion)}
                        </Typography>
                      )}
                      <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mt: 0.75 }}>
                        {c.studentIds.map((id) => (
                          <NextLink key={id} href={`/students/${id}?tab=ai`} passHref>
                            <Chip component="a" clickable size="small" label={nameOf(id)} />
                          </NextLink>
                        ))}
                      </Stack>
                    </Box>
                  ))}
                </Stack>
              ) : (
                <EmptyState compact title="No clusters" description="Clustering needs at least 4 students with data." />
              )}
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={5}>
            <SectionCard title="Outliers" action={<AiEstimateChip />}>
              {data.data.outliers.length ? (
                <List disablePadding>
                  {data.data.outliers.map((o) => (
                    <NextLink key={o.studentId} href={`/students/${o.studentId}?tab=ai`} passHref>
                      <ListItem component="a" divider sx={{ px: 0, color: 'inherit' }}>
                        <ListItemText primary={nameOf(o.studentId)} secondary={o.reason} />
                      </ListItem>
                    </NextLink>
                  ))}
                </List>
              ) : (
                <EmptyState compact title="No outliers detected" />
              )}
            </SectionCard>
          </Grid>
        </Grid>
      )}
    </>
  );
}
