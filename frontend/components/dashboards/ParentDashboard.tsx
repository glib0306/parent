import React, { useEffect, useState } from 'react';
import NextLink from 'next/link';
import {
  Avatar,
  Box,
  Button,
  Chip,
  Grid,
  List,
  ListItem,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
import TrendingUpOutlined from '@mui/icons-material/TrendingUpOutlined';
import AssignmentOutlined from '@mui/icons-material/AssignmentOutlined';
import ForumOutlined from '@mui/icons-material/ForumOutlined';
import EmojiEventsOutlined from '@mui/icons-material/EmojiEventsOutlined';
import type { ParentDashboard as ParentDashboardData } from '@/interfaces';
import { dashboardService } from '@/services/dashboard';
import { parentService } from '@/services/people';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/contexts/AuthContext';
import PageHeader from '@/components/PageHeader';
import StatCard from '@/components/StatCard';
import SectionCard from '@/components/SectionCard';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import ChildSelector from '@/components/ChildSelector';
import { SubjectBarChart } from '@/components/charts';
import { AttendanceBreakdown, HomeworkList, RecommendationList, ResultsTable, ViewAllLink } from './shared';
import { formatDate, formatDateTime, formatPercent, fullName, initials, timeAgo } from '@/utils/format';

const KEY = 'slppcs.selectedChild';

/** SRS 6.2 / FR-217..230 */
/**
 * Without `parentId` this is the signed-in parent's own dashboard. With it, a
 * read-only copy of another parent's dashboard for the school administrator.
 */
export default function ParentDashboard({ parentId }: { parentId?: number } = {}) {
  const { user } = useAuth();
  const viewOnly = Boolean(parentId);
  const [studentId, setStudentId] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (viewOnly) return;
    try {
      const stored = Number(window.sessionStorage.getItem(KEY));
      if (stored) setStudentId(stored);
    } catch (e) {
      /* ignore */
    }
  }, [viewOnly]);

  const { data, loading, error, reload } = useApi<ParentDashboardData>(
    () => (parentId ? parentService.dashboard(parentId, studentId) : dashboardService.parent(studentId)),
    [parentId, studentId],
  );
  const own = (href: string) => (viewOnly ? undefined : href);
  const owner = viewOnly
    ? { name: data && data.parent ? data.parent.name : '', email: data && data.parent ? data.parent.email : '' }
    : { name: user ? fullName(user) : '', email: user ? user.email : '' };

  const selectChild = (id: number) => {
    setStudentId(id);
    if (viewOnly) return;
    try {
      window.sessionStorage.setItem(KEY, String(id));
    } catch (e) {
      /* ignore */
    }
  };

  return (
    <>
      <PageHeader
        title={viewOnly ? (owner.name ? `${owner.name}'s dashboard` : 'Parent dashboard') : `Hello, ${user ? user.firstName : ''}`}
        subtitle={viewOnly ? 'A read-only view of what this parent sees on their dashboard.' : "Follow your child's learning progress."}
        breadcrumbs={viewOnly ? [{ label: 'People', href: '/admin/people' }, { label: owner.name || 'Parent' }] : undefined}
        actions={
          data ? <ChildSelector childrenList={data.children} value={data.selectedStudentId} onChange={selectChild} /> : undefined
        }
      />
      {loading && !data && <LoadingState label="Loading your child's progress…" />}
      <ErrorAlert error={error} onRetry={reload} />
      {data && !data.children.length && (
        <EmptyState title="No children linked" description="Your account is not yet linked to a student. Please contact the school." />
      )}
      {data && data.children.length > 0 && (
        <Grid container spacing={2.5}>
          {/* Parent profile + selected child */}
          <Grid item xs={12} md={4}>
            <SectionCard title="Profile">
              <Stack direction="row" spacing={2} alignItems="center">
                <Avatar sx={{ bgcolor: 'secondary.main', width: 52, height: 52 }}>{owner.name ? initials(owner.name) : ''}</Avatar>
                <Box>
                  <Typography variant="subtitle1">{owner.name}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {owner.email}
                  </Typography>
                </Box>
              </Stack>
              <Typography variant="overline" color="text.secondary" component="p" sx={{ mt: 2 }}>
                Viewing
              </Typography>
              <Typography variant="subtitle1">{data.student.name}</Typography>
              <Typography variant="body2" color="text.secondary">
                {data.student.studentNo} · {data.student.className || '—'} {data.student.sectionName || ''}
              </Typography>
              <NextLink href={`/students/${data.student.id}`} passHref>
                <Button component="a" size="small" sx={{ mt: 1, px: 0 }}>
                  Full student record
                </Button>
              </NextLink>
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={8}>
            <Grid container spacing={2.5}>
              <Grid item xs={6} sm={3}>
                <StatCard label="Overall average" value={formatPercent(data.progress.overallAverage)} icon={<TrendingUpOutlined />} />
              </Grid>
              <Grid item xs={6} sm={3}>
                <StatCard
                  label="Homework pending"
                  value={data.homework.pending}
                  hint={data.homework.overdue ? `${data.homework.overdue} overdue` : undefined}
                  icon={<AssignmentOutlined />}
                  color={data.homework.overdue ? 'error' : 'warning'}
                  href={own('/homework')}
                />
              </Grid>
              <Grid item xs={6} sm={3}>
                <StatCard label="Unread messages" value={data.unreadMessages} icon={<ForumOutlined />} color="info" href={own('/messages')} />
              </Grid>
              <Grid item xs={6} sm={3}>
                <StatCard label="Achievements" value={data.achievements.length} icon={<EmojiEventsOutlined />} color="success" />
              </Grid>
              {/* Attendance card */}
              <Grid item xs={12}>
                <SectionCard title="Attendance" action={viewOnly ? undefined : <ViewAllLink href="/attendance" />}>
                  <AttendanceBreakdown summary={data.attendance} />
                </SectionCard>
              </Grid>
            </Grid>
          </Grid>

          {/* Subject performance chart */}
          <Grid item xs={12} md={6}>
            <SectionCard title="Subject performance" subheader="Average percentage per subject">
              {data.progress.subjects.length ? (
                <SubjectBarChart data={data.progress.subjects.map((s) => ({ name: s.subjectName, value: s.average }))} />
              ) : (
                <EmptyState compact title="No results yet" />
              )}
            </SectionCard>
          </Grid>
          {/* Homework card */}
          <Grid item xs={12} md={6}>
            <SectionCard
              title="Homework"
              subheader={`${data.homework.submitted} submitted · ${data.homework.graded} graded · ${data.homework.overdue} overdue`}
              action={viewOnly ? undefined : <ViewAllLink href="/homework" />}
            >
              <HomeworkList items={data.homework.upcoming.slice(0, 5)} emptyTitle="No upcoming homework" />
            </SectionCard>
          </Grid>

          {/* Exam results */}
          <Grid item xs={12} md={7}>
            <SectionCard title="Examination results" subheader="Published results only">
              <ResultsTable results={data.recentResults} limit={8} />
            </SectionCard>
          </Grid>
          {/* Teacher feedback */}
          <Grid item xs={12} md={5}>
            <SectionCard title="Teacher feedback">
              {data.feedback.length ? (
                <List disablePadding>
                  {data.feedback.slice(0, 5).map((f) => (
                    <ListItem key={f.id} divider sx={{ px: 0, alignItems: 'flex-start' }}>
                      <ListItemText
                        primary={f.text}
                        secondary={`${f.teacherName}${f.subjectName ? ` · ${f.subjectName}` : ''} · ${timeAgo(f.createdAt)}`}
                      />
                    </ListItem>
                  ))}
                </List>
              ) : (
                <EmptyState compact title="No feedback yet" />
              )}
            </SectionCard>
          </Grid>

          {/* AI recommendations (teacher-approved only) */}
          <Grid item xs={12} md={6}>
            <SectionCard title="Learning recommendations" subheader="Reviewed and approved by teachers">
              <RecommendationList items={data.recommendations} />
            </SectionCard>
          </Grid>
          {/* Portfolio + achievements */}
          <Grid item xs={12} md={6}>
            <SectionCard title="Learning portfolio" action={<ViewAllLink href={`/students/${data.student.id}?tab=portfolio`} />}>
              {data.portfolioUpdates.length ? (
                <List disablePadding>
                  {data.portfolioUpdates.slice(0, 4).map((p) => (
                    <ListItem key={p.id} divider sx={{ px: 0 }}>
                      <ListItemText
                        primary={p.title}
                        secondary={`${p.itemType}${p.subjectName ? ` · ${p.subjectName}` : ''} · ${formatDate(p.createdAt)}`}
                      />
                    </ListItem>
                  ))}
                </List>
              ) : (
                <EmptyState compact title="No portfolio updates" />
              )}
              {data.achievements.length > 0 && (
                <>
                  <Typography variant="overline" color="text.secondary" component="p" sx={{ mt: 2 }}>
                    Achievements
                  </Typography>
                  <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    {data.achievements.slice(0, 6).map((a) => (
                      <Chip key={a.id} icon={<EmojiEventsOutlined />} label={`${a.title} · ${formatDate(a.date)}`} variant="outlined" />
                    ))}
                  </Stack>
                </>
              )}
            </SectionCard>
          </Grid>

          {/* Notifications, messages, calendar */}
          <Grid item xs={12} md={4}>
            <SectionCard title="Notifications" action={viewOnly ? undefined : <ViewAllLink href="/notifications" />}>
              {data.notifications.length ? (
                <List disablePadding dense>
                  {data.notifications.slice(0, 5).map((n) => (
                    <ListItem key={n.id} divider sx={{ px: 0 }}>
                      <ListItemText
                        primary={n.title}
                        secondary={timeAgo(n.createdAt)}
                        primaryTypographyProps={{ fontWeight: n.readAt ? 400 : 700 }}
                      />
                    </ListItem>
                  ))}
                </List>
              ) : (
                <EmptyState compact title="You're all caught up" />
              )}
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={4}>
            <SectionCard title="Messages">
              <Typography variant="h4" component="p">
                {data.unreadMessages}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                unread message{data.unreadMessages === 1 ? '' : 's'} from teachers
              </Typography>
              {!viewOnly && (
              <Stack direction="row" spacing={1}>
                <NextLink href="/messages" passHref>
                  <Button component="a" variant="contained" size="small">
                    Open messages
                  </Button>
                </NextLink>
                <NextLink href="/meetings" passHref>
                  <Button component="a" variant="outlined" size="small">
                    Request meeting
                  </Button>
                </NextLink>
              </Stack>
              )}
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={4}>
            <SectionCard title="School calendar">
              {data.upcomingEvents.length ? (
                <List disablePadding dense>
                  {data.upcomingEvents.slice(0, 5).map((e) => (
                    <ListItem key={e.id} divider sx={{ px: 0 }}>
                      <ListItemText primary={e.title} secondary={`${formatDateTime(e.startAt)}${e.location ? ` · ${e.location}` : ''}`} />
                    </ListItem>
                  ))}
                </List>
              ) : (
                <EmptyState compact title="No upcoming events" />
              )}
            </SectionCard>
          </Grid>
        </Grid>
      )}
    </>
  );
}
