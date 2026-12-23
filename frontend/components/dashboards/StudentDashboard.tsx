import React from 'react';
import NextLink from 'next/link';
import {
  Avatar,
  Box,
  Button,
  Chip,
  Grid,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import TrendingUpOutlined from '@mui/icons-material/TrendingUpOutlined';
import AssignmentOutlined from '@mui/icons-material/AssignmentOutlined';
import EventAvailableOutlined from '@mui/icons-material/EventAvailableOutlined';
import EmojiEventsOutlined from '@mui/icons-material/EmojiEventsOutlined';
import type { StudentDashboard as StudentDashboardData } from '@/interfaces';
import { dashboardService } from '@/services/dashboard';
import { useApi } from '@/hooks/useApi';
import PageHeader from '@/components/PageHeader';
import StatCard from '@/components/StatCard';
import SectionCard from '@/components/SectionCard';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import { SubjectBarChart } from '@/components/charts';
import { AttendanceBreakdown, HomeworkList, RecommendationList, ResultsTable, ViewAllLink } from './shared';
import { formatDate, formatPercent, initials } from '@/utils/format';

/** FR-241..250 */
export default function StudentDashboard() {
  const { data, loading, error, reload } = useApi<StudentDashboardData>(() => dashboardService.student(), []);
  const overdue = data ? data.homework.filter((h) => h.isOverdue).length : 0;

  return (
    <>
      <PageHeader title={data ? `Hi, ${data.student.name.split(' ')[0]}` : 'My dashboard'} subtitle="Your learning at a glance." />
      {loading && !data && <LoadingState label="Loading your dashboard…" />}
      <ErrorAlert error={error} onRetry={reload} />
      {data && (
        <Grid container spacing={2.5}>
          <Grid item xs={12} md={4}>
            <SectionCard title="My profile">
              <Stack direction="row" spacing={2} alignItems="center">
                <Avatar sx={{ bgcolor: 'primary.main', width: 52, height: 52 }}>{initials(data.student.name)}</Avatar>
                <Box>
                  <Typography variant="subtitle1">{data.student.name}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {data.student.studentNo}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {data.student.className || '—'} {data.student.sectionName || ''}
                  </Typography>
                </Box>
              </Stack>
              <NextLink href={`/students/${data.student.id}`} passHref>
                <Button component="a" size="small" sx={{ mt: 2, px: 0 }}>
                  My full record &amp; portfolio
                </Button>
              </NextLink>
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={8}>
            <Grid container spacing={2.5}>
              <Grid item xs={6} sm={3}>
                <StatCard label="Average" value={formatPercent(data.progress.overallAverage)} icon={<TrendingUpOutlined />} />
              </Grid>
              <Grid item xs={6} sm={3}>
                <StatCard label="Attendance" value={formatPercent(data.attendance.rate)} icon={<EventAvailableOutlined />} color="success" href="/attendance" />
              </Grid>
              <Grid item xs={6} sm={3}>
                <StatCard
                  label="Open homework"
                  value={data.homework.length}
                  hint={overdue ? `${overdue} overdue` : undefined}
                  icon={<AssignmentOutlined />}
                  color={overdue ? 'error' : 'warning'}
                  href="/homework"
                />
              </Grid>
              <Grid item xs={6} sm={3}>
                <StatCard label="Achievements" value={data.achievements.length} icon={<EmojiEventsOutlined />} color="secondary" />
              </Grid>
              <Grid item xs={12}>
                <SectionCard
                  title="Timetable"
                  subheader="Your subjects and teachers"
                  action={
                    <NextLink href="/timetable" passHref>
                      <Button component="a" size="small">
                        View weekly timetable
                      </Button>
                    </NextLink>
                  }
                >
                  {data.timetable.length ? (
                    <Table size="small" aria-label="Timetable">
                      <TableHead>
                        <TableRow>
                          <TableCell>Subject</TableCell>
                          <TableCell>Teacher</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {data.timetable.map((t) => (
                          <TableRow key={`${t.subjectName}-${t.teacherName}`}>
                            <TableCell>{t.subjectName}</TableCell>
                            <TableCell>{t.teacherName}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : (
                    <EmptyState compact title="No timetable available" />
                  )}
                </SectionCard>
              </Grid>
            </Grid>
          </Grid>

          <Grid item xs={12} md={6}>
            <SectionCard title="Homework & deadlines" action={<ViewAllLink href="/homework" />}>
              <HomeworkList items={data.homework.slice(0, 6)} emptyTitle="No open homework — nice work!" />
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={6}>
            <SectionCard title="Subject performance">
              {data.progress.subjects.length ? (
                <SubjectBarChart data={data.progress.subjects.map((s) => ({ name: s.subjectName, value: s.average }))} />
              ) : (
                <EmptyState compact title="No results yet" />
              )}
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={7}>
            <SectionCard title="Examination results">
              <ResultsTable results={data.recentResults} limit={8} />
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={5}>
            <SectionCard title="Attendance" action={<ViewAllLink href="/attendance" />}>
              <AttendanceBreakdown summary={data.attendance} />
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={6}>
            <SectionCard title="Recommendations for you" subheader="Shared by your teachers">
              <RecommendationList items={data.recommendations} />
            </SectionCard>
          </Grid>
          <Grid item xs={12} md={6}>
            <SectionCard title="Achievements">
              {data.achievements.length ? (
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  {data.achievements.map((a) => (
                    <Chip key={a.id} icon={<EmojiEventsOutlined />} label={`${a.title} · ${formatDate(a.date)}`} variant="outlined" />
                  ))}
                </Stack>
              ) : (
                <EmptyState compact title="No achievements recorded yet" />
              )}
            </SectionCard>
          </Grid>
        </Grid>
      )}
    </>
  );
}
