import React from 'react';
import NextLink from 'next/link';
import { Button, Grid, List, ListItem, ListItemText, MenuItem, Stack, TextField, Typography } from '@mui/material';
import PeopleAltOutlined from '@mui/icons-material/PeopleAltOutlined';
import SchoolOutlined from '@mui/icons-material/SchoolOutlined';
import FamilyRestroomOutlined from '@mui/icons-material/FamilyRestroomOutlined';
import ClassOutlined from '@mui/icons-material/ClassOutlined';
import EventAvailableOutlined from '@mui/icons-material/EventAvailableOutlined';
import QuizOutlined from '@mui/icons-material/QuizOutlined';
import AssessmentOutlined from '@mui/icons-material/AssessmentOutlined';
import type { AdminDashboard as AdminDashboardData, SchoolSummary } from '@/interfaces';
import { platformService } from '@/services/school';
import { dashboardService } from '@/services/dashboard';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/contexts/AuthContext';
import PageHeader from '@/components/PageHeader';
import StatCard from '@/components/StatCard';
import SectionCard from '@/components/SectionCard';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import { SubjectBarChart, TrendLineChart } from '@/components/charts';
import { MiniProgress, ViewAllLink } from './shared';
import { formatDateTime, formatPercent, formatShortDate, fullName, timeAgo } from '@/utils/format';
import { hasAnyPermission, primaryRoleLabel } from '@/utils/roles';
import { ACCESS } from '@/utils/navigation';

/** SRS 6.4 / FR-251..261 */
export default function AdminDashboard() {
  const { user } = useAuth();
  // A platform administrator has no school of their own, so they pick one to view.
  const needsSchool = !!user && !user.schoolId && user.roles.indexOf('super_admin') !== -1;
  const schoolsState = useApi<SchoolSummary[]>(() => platformService.schools(), [], needsSchool);
  const schools = schoolsState.data || [];
  const [picked, setPicked] = React.useState<number | ''>('');
  const fallback = schools.find((s) => s.isActive) || schools[0];
  const schoolId = picked !== '' ? picked : fallback ? fallback.id : '';
  const { data, loading, error, reload } = useApi<AdminDashboardData>(
    () => dashboardService.admin(needsSchool ? Number(schoolId) : undefined),
    [needsSchool, schoolId],
    !needsSchool || schoolId !== '',
  );
  const pickedSchool = schools.find((s) => s.id === schoolId);
  const schoolName = needsSchool ? (pickedSchool ? pickedSchool.name : null) : user && user.schoolName;
  // The teacher list is per school, so a platform administrator viewing another school gets no link.
  const teachersHref = needsSchool || !user
    ? undefined
    : hasAnyPermission(user, ['teachers.manage'])
      ? '/admin/people'
      : ACCESS.teacherDashboards(user)
        ? '/admin/teachers'
        : undefined;

  return (
    <>
      <PageHeader
        title={`Welcome, ${user ? user.firstName : ''}`}
        subtitle={user ? `${primaryRoleLabel(user)} · ${schoolName || 'All schools'}` : undefined}
        actions={
          <>
            <NextLink href="/students" passHref>
              <Button component="a" variant="outlined">
                Students
              </Button>
            </NextLink>
            {hasAnyPermission(user, ['announcements.create']) && (
              <NextLink href="/announcements" passHref>
                <Button component="a" variant="contained">
                  New announcement
                </Button>
              </NextLink>
            )}
          </>
        }
      />
      {needsSchool && (
        <TextField
          select
          size="small"
          label="School"
          value={schoolId}
          onChange={(e) => setPicked(Number(e.target.value))}
          sx={{ mb: 2, minWidth: 280 }}
          helperText={schoolsState.loading || schools.length ? undefined : 'No schools yet. Create one under Schools.'}
        >
          {schools.map((s) => (
            <MenuItem key={s.id} value={s.id}>
              {s.name}
              {s.isActive ? '' : ' (inactive)'}
            </MenuItem>
          ))}
        </TextField>
      )}
      {loading && !data && <LoadingState label="Loading school statistics…" />}
      <ErrorAlert error={error} onRetry={reload} />
      {data && (
        <Grid container spacing={2.5}>
          {/* School / student / teacher / parent / class statistics */}
          <Grid item xs={6} md={3}>
            <StatCard label="Students" value={data.totals.students} icon={<PeopleAltOutlined />} href="/students" />
          </Grid>
          <Grid item xs={6} md={3}>
            <StatCard label="Teachers" value={data.totals.teachers} icon={<SchoolOutlined />} color="secondary" href={teachersHref} />
          </Grid>
          <Grid item xs={6} md={3}>
            <StatCard label="Parents" value={data.totals.parents} icon={<FamilyRestroomOutlined />} color="info" />
          </Grid>
          <Grid item xs={6} md={3}>
            <StatCard
              label="Classes"
              value={data.totals.classes}
              hint={`${data.totals.sections} sections`}
              icon={<ClassOutlined />}
              color="warning"
            />
          </Grid>

          {/* Attendance analytics */}
          <Grid item xs={12} md={4}>
            <SectionCard title="Attendance today" action={<ViewAllLink href="/attendance" label="Details" />}>
              <Stack spacing={2}>
                <Stack direction="row" spacing={1.5} alignItems="center">
                  <EventAvailableOutlined color="success" aria-hidden />
                  <Typography variant="h4" component="p">
                    {formatPercent(data.attendanceToday.rate)}
                  </Typography>
                </Stack>
                <MiniProgress label="Present" value={data.attendanceToday.present} total={data.attendanceToday.recorded} />
                <MiniProgress label="Absent" value={data.attendanceToday.absent} total={data.attendanceToday.recorded} />
                <MiniProgress label="Late" value={data.attendanceToday.late} total={data.attendanceToday.recorded} />
                <Typography variant="caption" color="text.secondary">
                  {data.attendanceToday.recorded} attendance records so far today
                </Typography>
              </Stack>
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={8}>
            <SectionCard title="Attendance trend" subheader="Last 14 school days">
              {data.attendanceTrend.length ? (
                <TrendLineChart data={data.attendanceTrend} xKey="date" yKey="rate" yLabel="Attendance" formatX={formatShortDate} />
              ) : (
                <EmptyState compact title="No attendance recorded yet" />
              )}
            </SectionCard>
          </Grid>

          {/* Academic performance + exams */}
          <Grid item xs={12} md={8}>
            <SectionCard title="Academic performance by subject" subheader="Average percentage across published results">
              {data.performanceBySubject.length ? (
                <SubjectBarChart data={data.performanceBySubject.map((s) => ({ name: s.subjectName, value: s.average }))} />
              ) : (
                <EmptyState compact title="No published results yet" />
              )}
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={4}>
            <SectionCard title="Examinations" action={<ViewAllLink href="/examinations" />}>
              <Stack spacing={2}>
                <StatCard label="Total examinations" value={data.examStats.total} icon={<QuizOutlined />} />
                <StatCard label="Published" value={data.examStats.published} color="success" icon={<AssessmentOutlined />} />
                <StatCard
                  label="Pending approval"
                  value={data.examStats.pendingApproval}
                  color="warning"
                  icon={<AssessmentOutlined />}
                  href="/examinations"
                />
              </Stack>
            </SectionCard>
          </Grid>

          {/* Announcements + activity */}
          <Grid item xs={12} md={6}>
            <SectionCard title="School announcements" action={<ViewAllLink href="/announcements" />}>
              {data.announcements.length ? (
                <List disablePadding>
                  {data.announcements.slice(0, 5).map((a) => (
                    <ListItem key={a.id} divider sx={{ px: 0 }}>
                      <ListItemText
                        primary={a.title}
                        secondary={`${a.authorName} · ${a.label || a.audience} · ${formatDateTime(a.publishedAt)}`}
                      />
                    </ListItem>
                  ))}
                </List>
              ) : (
                <EmptyState compact title="No announcements" />
              )}
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={6}>
            <SectionCard title="Recent system activity">
              {data.recentActivity.length ? (
                <List disablePadding dense>
                  {data.recentActivity.slice(0, 8).map((a) => (
                    <ListItem key={a.id} divider sx={{ px: 0 }}>
                      <ListItemText primary={a.activity} secondary={`${fullName({ name: a.userName })} · ${timeAgo(a.createdAt)}`} />
                    </ListItem>
                  ))}
                </List>
              ) : (
                <EmptyState compact title="No recent activity" />
              )}
            </SectionCard>
          </Grid>

          {/* Reports (SRS 6.4 item 11) */}
          <Grid item xs={12}>
            <SectionCard title="Reports">
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                <NextLink href="/attendance?tab=reports" passHref>
                  <Button component="a" variant="outlined" startIcon={<EventAvailableOutlined />}>
                    Attendance reports
                  </Button>
                </NextLink>
                <NextLink href="/examinations" passHref>
                  <Button component="a" variant="outlined" startIcon={<QuizOutlined />}>
                    Examination results
                  </Button>
                </NextLink>
                <NextLink href="/ai" passHref>
                  <Button component="a" variant="outlined" startIcon={<AssessmentOutlined />}>
                    Class analytics (AI estimates)
                  </Button>
                </NextLink>
              </Stack>
            </SectionCard>
          </Grid>
        </Grid>
      )}
    </>
  );
}
