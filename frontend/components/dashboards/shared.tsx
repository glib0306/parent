import React from 'react';
import NextLink from 'next/link';
import {
  Box,
  Chip,
  LinearProgress,
  Link,
  List,
  ListItem,
  ListItemText,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import type { AttendanceSummary, Recommendation, StudentGrade, StudentHomework } from '@/interfaces';
import StatusChip from '@/components/StatusChip';
import EmptyState from '@/components/EmptyState';
import { AiEstimateChip } from '@/components/AiAdvisory';
import { formatDate, formatDateTime, formatNumber, formatPercent } from '@/utils/format';

export function AttendanceBreakdown({ summary }: { summary: AttendanceSummary }) {
  const items: { label: string; value: number; color: string }[] = [
    { label: 'Present', value: summary.present, color: 'success.main' },
    { label: 'Absent', value: summary.absent, color: 'error.main' },
    { label: 'Late', value: summary.late, color: 'warning.main' },
    { label: 'Excused', value: summary.excused, color: 'info.main' },
    { label: 'Sick leave', value: summary.sickLeave, color: 'secondary.main' },
    { label: 'Early departure', value: summary.earlyDeparture, color: 'warning.dark' },
  ];
  return (
    <Box>
      <Stack direction="row" alignItems="baseline" spacing={1} sx={{ mb: 1 }}>
        <Typography variant="h4" component="p">
          {formatPercent(summary.rate)}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          attendance rate · {summary.total} days recorded
        </Typography>
      </Stack>
      <LinearProgress
        variant="determinate"
        value={summary.rate === null ? 0 : Math.min(100, summary.rate)}
        sx={{ height: 8, borderRadius: 4, mb: 2 }}
        aria-label="Attendance rate"
      />
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1 }}>
        {items.map((i) => (
          <Box key={i.label}>
            <Typography variant="caption" color="text.secondary" component="p">
              <Box component="span" sx={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', bgcolor: i.color, mr: 0.75 }} />
              {i.label}
            </Typography>
            <Typography variant="subtitle1" component="p">
              {i.value}
            </Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

export function ResultsTable({ results, limit }: { results: StudentGrade[]; limit?: number }) {
  const rows = limit ? results.slice(0, limit) : results;
  if (!rows.length) return <EmptyState compact title="No published results yet" />;
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Table size="small" aria-label="Examination results">
        <TableHead>
          <TableRow>
            <TableCell>Exam</TableCell>
            <TableCell>Subject</TableCell>
            <TableCell align="right">Marks</TableCell>
            <TableCell align="right">%</TableCell>
            <TableCell align="center">Grade</TableCell>
            <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Date</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.resultId}>
              <TableCell>
                {r.examinationName}
                <Typography variant="caption" color="text.secondary" component="div">
                  {r.examType}
                </Typography>
              </TableCell>
              <TableCell>{r.subjectName}</TableCell>
              <TableCell align="right">
                {r.isAbsent ? <Chip size="small" label="Absent" color="error" variant="outlined" /> : `${formatNumber(r.marks)}/${r.maxMarks}`}
              </TableCell>
              <TableCell align="right">{formatPercent(r.percentage)}</TableCell>
              <TableCell align="center">{r.grade || '—'}</TableCell>
              <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>{formatDate(r.examDate)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}

export function HomeworkList({
  items,
  emptyTitle = 'No open homework',
  action,
}: {
  items: StudentHomework[];
  emptyTitle?: string;
  action?: (hw: StudentHomework) => React.ReactNode;
}) {
  if (!items.length) return <EmptyState compact title={emptyTitle} />;
  return (
    <List disablePadding>
      {items.map((h) => (
        <ListItem key={h.homeworkId} divider secondaryAction={action ? action(h) : undefined} sx={{ px: 0, pr: action ? 12 : 0 }}>
          <ListItemText
            primary={
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                <span>{h.title}</span>
                <StatusChip status={h.status} />
                {h.isOverdue && <Chip size="small" color="error" label="Overdue" />}
              </Stack>
            }
            secondary={`${h.subjectName} · due ${formatDateTime(h.dueAt)}${
              h.marks !== null && h.maxMarks ? ` · ${formatNumber(h.marks)}/${h.maxMarks}` : ''
            }`}
          />
        </ListItem>
      ))}
    </List>
  );
}

/**
 * Teacher-approved recommendations shown to parents/students. Even approved
 * items originate from AI analysis and stay labelled as advisory (FR-194).
 */
export function RecommendationList({ items }: { items: Recommendation[] }) {
  if (!items.length) return <EmptyState compact title="No recommendations yet" description="Your teachers have not shared any learning recommendations." />;
  return (
    <List disablePadding>
      {items.map((r) => (
        <ListItem key={r.id} divider sx={{ px: 0, alignItems: 'flex-start' }}>
          <ListItemText
            primary={r.text}
            secondary={
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }} component="span">
                {r.source === 'ai' ? <AiEstimateChip /> : <Chip size="small" label="Teacher" variant="outlined" />}
                {r.subjectName && <Chip size="small" label={r.subjectName} variant="outlined" />}
                <Typography variant="caption" component="span" color="text.secondary">
                  {r.reviewedBy ? `Reviewed by ${r.reviewedBy}` : ''}
                </Typography>
              </Stack>
            }
            secondaryTypographyProps={{ component: 'div' }}
          />
        </ListItem>
      ))}
    </List>
  );
}

export function ViewAllLink({ href, label = 'View all' }: { href: string; label?: string }) {
  return (
    <NextLink href={href} passHref>
      <Link variant="body2" underline="hover">
        {label}
      </Link>
    </NextLink>
  );
}

export function MiniProgress({ value, total, label }: { value: number; total: number; label: string }) {
  const pct = total > 0 ? (value / total) * 100 : 0;
  return (
    <Box>
      <Stack direction="row" justifyContent="space-between">
        <Typography variant="caption" color="text.secondary">
          {label}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {value}/{total}
        </Typography>
      </Stack>
      <LinearProgress variant="determinate" value={pct} sx={{ height: 6, borderRadius: 3 }} aria-label={label} />
    </Box>
  );
}
