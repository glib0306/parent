import React from 'react';
import NextLink from 'next/link';
import {
  Avatar,
  Box,
  Button,
  Chip,
  Grid,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
import ForumOutlined from '@mui/icons-material/ForumOutlined';
import HandshakeOutlined from '@mui/icons-material/HandshakeOutlined';
import RuleOutlined from '@mui/icons-material/RuleOutlined';
import ClassOutlined from '@mui/icons-material/ClassOutlined';
import type { TeacherDashboard as TeacherDashboardData } from '@/interfaces';
import { dashboardService } from '@/services/dashboard';
import { teacherService } from '@/services/people';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/contexts/AuthContext';
import PageHeader from '@/components/PageHeader';
import StatCard from '@/components/StatCard';
import SectionCard from '@/components/SectionCard';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import { SubjectBarChart } from '@/components/charts';
import { MiniProgress, ViewAllLink } from './shared';
import { formatDate, formatDateTime, formatPercent, initials } from '@/utils/format';
import { hasAnyPermission } from '@/utils/roles';

/** SRS 6.3 / FR-231..240 */
/**
 * Without `teacherId` this is the signed-in teacher's own dashboard. With it, a
 * read-only copy of another teacher's dashboard for school leaders; links that
 * only make sense for the owner (registers, messages, quick actions) are hidden.
 */
export default function TeacherDashboard({ teacherId }: { teacherId?: number } = {}) {
  const { user } = useAuth();
  const viewOnly = Boolean(teacherId);
  const { data, loading, error, reload } = useApi<TeacherDashboardData>(
    () => (teacherId ? teacherService.dashboard(teacherId) : dashboardService.teacher()),
    [teacherId],
  );
  const own = (href: string) => (viewOnly ? undefined : href);
  // Administrators reach this view from People; school leaders and counselors from the Teachers list.
  const backTo = hasAnyPermission(user, ['teachers.manage'])
    ? { label: 'People', href: '/admin/people' }
    : { label: 'Teachers', href: '/admin/teachers' };

  const subjects = data
    ? Array.from(new Set(data.classes.map((c) => c.subjectName).filter((s): s is string => Boolean(s))))
    : [];

  return (
    <>
      <PageHeader
        title={viewOnly ? (data ? `${data.teacher.name}'s dashboard` : 'Teacher dashboard') : `Good day, ${user ? user.firstName : ''}`}
        subtitle={
          viewOnly
            ? 'A read-only view of what this teacher sees on their dashboard.'
            : 'Your classes, attendance, homework and students at a glance.'
        }
        breadcrumbs={viewOnly ? [backTo, { label: data ? data.teacher.name : 'Teacher' }] : undefined}
        actions={
          viewOnly ? undefined : (
          <>
            <NextLink href="/attendance" passHref>
              <Button component="a" variant="contained">
                Take attendance
              </Button>
            </NextLink>
            <NextLink href="/homework" passHref>
              <Button component="a" variant="outlined">
                Homework
              </Button>
            </NextLink>
          </>
          )
        }
      />
      {loading && !data && <LoadingState label="Loading your dashboard…" />}
      <ErrorAlert error={error} onRetry={reload} />
      {data && (
        <Grid container spacing={2.5}>
          {/* Teacher profile */}
          <Grid item xs={12} md={4}>
            <SectionCard title="Profile">
              <Stack direction="row" spacing={2} alignItems="center">
                <Avatar sx={{ width: 56, height: 56, bgcolor: 'primary.main' }}>{initials(data.teacher.name)}</Avatar>
                <Box>
                  <Typography variant="subtitle1">{data.teacher.name}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Employee no. {data.teacher.employeeNo || '—'}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {data.classes.length} assignment{data.classes.length === 1 ? '' : 's'}
                  </Typography>
                </Box>
              </Stack>
              <Typography variant="overline" color="text.secondary" component="p" sx={{ mt: 2 }}>
                Assigned subjects
              </Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {subjects.length ? subjects.map((s) => <Chip key={s} label={s} size="small" />) : <Typography variant="body2">—</Typography>}
              </Stack>
            </SectionCard>
          </Grid>
          {/* Communication counters */}
          <Grid item xs={12} md={8}>
            <Grid container spacing={2.5}>
              <Grid item xs={12} sm={4}>
                <StatCard label="Unread parent messages" value={data.unreadMessages} icon={<ForumOutlined />} href={own('/messages')} />
              </Grid>
              <Grid item xs={12} sm={4}>
                <StatCard
                  label="Pending meeting requests"
                  value={data.pendingMeetings}
                  icon={<HandshakeOutlined />}
                  color="secondary"
                  href={own('/meetings')}
                />
              </Grid>
              <Grid item xs={12} sm={4}>
                <StatCard
                  label="Absence explanations"
                  value={data.pendingExplanations}
                  icon={<RuleOutlined />}
                  color="warning"
                  href={own('/attendance?tab=explanations')}
                />
              </Grid>
              {/* Assigned classes */}
              <Grid item xs={12}>
                <SectionCard title="Assigned classes" action={<ViewAllLink href="/students" label="Student lists" />} noPadding>
                  {data.classes.length ? (
                    <List disablePadding>
                      {data.classes.map((c) => (
                        <NextLink key={c.assignmentId} href={`/students?classSectionId=${c.classSectionId}`} passHref>
                          <ListItemButton component="a" divider>
                            <ClassOutlined sx={{ mr: 2, color: 'text.secondary' }} aria-hidden />
                            <ListItemText
                              primary={c.label}
                              secondary={`${c.subjectName || 'All subjects'} · ${c.studentCount} students`}
                            />
                            {c.isClassTeacher && <Chip size="small" color="primary" label="Class teacher" />}
                          </ListItemButton>
                        </NextLink>
                      ))}
                    </List>
                  ) : (
                    <EmptyState compact title="No class assignments yet" />
                  )}
                </SectionCard>
              </Grid>
            </Grid>
          </Grid>

          {/* Daily attendance */}
          <Grid item xs={12} md={6}>
            <SectionCard title="Today's attendance" action={viewOnly ? undefined : <ViewAllLink href="/attendance" label="Record" />}>
              {data.attendanceToday.length ? (
                <List disablePadding>
                  {data.attendanceToday.map((a) => (
                    <ListItem
                      key={a.classSectionId}
                      divider
                      sx={{ px: 0 }}
                      secondaryAction={
                        a.recorded ? (
                          <Chip size="small" color="success" label="Recorded" />
                        ) : viewOnly ? (
                          <Chip size="small" color="warning" variant="outlined" label="Not recorded" />
                        ) : (
                          <NextLink href={`/attendance?classSectionId=${a.classSectionId}`} passHref>
                            <Button component="a" size="small" variant="outlined">
                              Take now
                            </Button>
                          </NextLink>
                        )
                      }
                    >
                      <ListItemText
                        primary={a.label}
                        secondary={a.recorded ? `${a.present} present · ${a.absent} absent · ${a.total} students` : `${a.total} students · not yet recorded`}
                      />
                    </ListItem>
                  ))}
                </List>
              ) : (
                <EmptyState compact title="No sections assigned" />
              )}
            </SectionCard>
          </Grid>

          {/* Homework completion */}
          <Grid item xs={12} md={6}>
            <SectionCard title="Homework completion" action={<ViewAllLink href="/homework" />}>
              {data.homeworkStats.length ? (
                <Stack spacing={2}>
                  {data.homeworkStats.slice(0, 5).map((h) => (
                    <Box key={h.homeworkId}>
                      <NextLink href={`/homework/${h.homeworkId}`} passHref>
                        <Typography component="a" variant="subtitle2" sx={{ textDecoration: 'none', color: 'text.primary' }}>
                          {h.title}
                        </Typography>
                      </NextLink>
                      <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 0.5 }}>
                        {h.label} · due {formatDateTime(h.dueAt)}
                      </Typography>
                      <MiniProgress label="Submitted" value={h.submitted} total={h.assigned} />
                      <Box sx={{ mt: 0.5 }}>
                        <MiniProgress label="Graded" value={h.graded} total={h.assigned} />
                      </Box>
                    </Box>
                  ))}
                </Stack>
              ) : (
                <EmptyState compact title="No homework assigned recently" />
              )}
            </SectionCard>
          </Grid>

          {/* Exams */}
          <Grid item xs={12} md={5}>
            <SectionCard title="Upcoming examinations" action={<ViewAllLink href="/examinations" />}>
              {data.upcomingExams.length ? (
                <List disablePadding>
                  {data.upcomingExams.map((e) => (
                    <ListItem key={e.scheduleId} divider sx={{ px: 0 }}>
                      <ListItemText primary={`${e.examinationName} — ${e.subjectName}`} secondary={`${e.label} · ${formatDate(e.examDate)}`} />
                    </ListItem>
                  ))}
                </List>
              ) : (
                <EmptyState compact title="No upcoming examinations" />
              )}
            </SectionCard>
          </Grid>

          {/* Students needing support / academic analytics */}
          <Grid item xs={12} md={7}>
            <SectionCard
              title="Students who may need support"
              subheader="Based on verified grades and attendance"
              action={<ViewAllLink href="/ai" label="AI review" />}
            >
              {data.studentsNeedingSupport.length ? (
                <>
                  <SubjectBarChart
                    data={data.studentsNeedingSupport
                      .filter((s) => s.average !== null)
                      .slice(0, 8)
                      .map((s) => ({ name: s.name, value: s.average as number }))}
                    valueLabel="Average"
                  />
                  <List disablePadding>
                    {data.studentsNeedingSupport.map((s) => (
                      <NextLink key={s.studentId} href={`/students/${s.studentId}`} passHref>
                        <ListItemButton component="a" divider sx={{ px: 1 }}>
                          <ListItemText
                            primary={`${s.name} · ${s.label}`}
                            secondary={supportSummary(s)}
                          />
                        </ListItemButton>
                      </NextLink>
                    ))}
                  </List>
                </>
              ) : (
                <EmptyState compact title="No students flagged" description="Great — nobody currently meets the support criteria." />
              )}
            </SectionCard>
          </Grid>

          {/* Quick links: student management, communication, development records, notifications */}
          {!viewOnly && (
          <Grid item xs={12}>
            <SectionCard title="Quick actions">
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} flexWrap="wrap" useFlexGap>
                <NextLink href="/students" passHref>
                  <Button component="a" variant="outlined">
                    Student management &amp; development records
                  </Button>
                </NextLink>
                <NextLink href="/examinations" passHref>
                  <Button component="a" variant="outlined">
                    Enter exam marks
                  </Button>
                </NextLink>
                <NextLink href="/messages" passHref>
                  <Button component="a" variant="outlined">
                    Message parents
                  </Button>
                </NextLink>
                <NextLink href="/notifications" passHref>
                  <Button component="a" variant="outlined">
                    Notifications
                  </Button>
                </NextLink>
              </Stack>
            </SectionCard>
          </Grid>
          )}
        </Grid>
      )}
    </>
  );
}

/**
 * "Avg 61.0% · Attendance 75.8%" plus any reasons that are not just a restatement
 * of those two numbers (the API's reasons often repeat them, e.g. "Attendance 75.76%").
 */
function supportSummary(s: TeacherDashboardData['studentsNeedingSupport'][number]): string {
  const parts: string[] = [];
  if (s.average !== null) parts.push(`Avg ${formatPercent(s.average)}`);
  if (s.attendanceRate !== null) parts.push(`Attendance ${formatPercent(s.attendanceRate)}`);
  const seen: string[] = [];
  const extra = (s.reasons || []).filter((r) => {
    const t = (r || '').trim();
    const key = t.toLowerCase();
    if (!t || seen.indexOf(key) !== -1) return false;
    seen.push(key);
    if (s.attendanceRate !== null && /attendance/i.test(t) && /\d/.test(t)) return false;
    if (s.average !== null && /(average|avg)/i.test(t) && /\d/.test(t)) return false;
    return true;
  });
  return [...parts, ...extra].join(' · ');
}
