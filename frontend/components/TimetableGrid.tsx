import React, { useMemo } from 'react';
import {
  Box,
  IconButton,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import type { TimetableSlot } from '@/interfaces';
import EmptyState from './EmptyState';

export const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

interface Props {
  slots: TimetableSlot[];
  /** 'class' shows the teacher in each cell; 'teacher' shows the class label. */
  perspective: 'class' | 'teacher';
  onDelete?: (slot: TimetableSlot) => void;
  emptyTitle?: string;
}

const hhmm = (t: string) => (t || '').slice(0, 5);

function SlotCard({ slot, perspective, onDelete }: { slot: TimetableSlot; perspective: Props['perspective']; onDelete?: Props['onDelete'] }) {
  const secondary = perspective === 'teacher' ? slot.label : slot.teacherName;
  return (
    <Box
      sx={{
        p: 1,
        borderRadius: 1,
        bgcolor: 'action.hover',
        borderLeft: (t) => `3px solid ${t.palette.primary.main}`,
        position: 'relative',
        minWidth: 0,
      }}
    >
      <Typography variant="subtitle2" noWrap title={slot.subjectName} sx={{ pr: onDelete ? 3 : 0 }}>
        {slot.subjectName}
      </Typography>
      {secondary && (
        <Typography variant="caption" color="text.secondary" component="p" noWrap title={secondary}>
          {secondary}
        </Typography>
      )}
      {slot.room && (
        <Typography variant="caption" color="text.secondary" component="p" noWrap>
          Room {slot.room}
        </Typography>
      )}
      {onDelete && (
        <Tooltip title="Delete slot">
          <IconButton
            size="small"
            onClick={() => onDelete(slot)}
            aria-label={`Delete ${slot.subjectName} on ${DAY_NAMES[slot.dayOfWeek] || ''} at ${hhmm(slot.startTime)}`}
            sx={{ position: 'absolute', top: 2, right: 2, p: 0.25 }}
          >
            <DeleteOutline sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
      )}
    </Box>
  );
}

/** Weekly timetable: Mon–Fri columns (Sat/Sun only when used) × time-range rows; per-day list on small screens. */
export default function TimetableGrid({ slots, perspective, onDelete, emptyTitle = 'No timetable slots' }: Props) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));

  const days = useMemo(() => {
    const d = [1, 2, 3, 4, 5];
    if (slots.some((s) => s.dayOfWeek === 6)) d.push(6);
    if (slots.some((s) => s.dayOfWeek === 7)) d.push(7);
    return d;
  }, [slots]);

  const ranges = useMemo(() => {
    const keys = new Map<string, { start: string; end: string }>();
    slots.forEach((s) => keys.set(`${hhmm(s.startTime)}-${hhmm(s.endTime)}`, { start: hhmm(s.startTime), end: hhmm(s.endTime) }));
    return Array.from(keys.entries())
      .map(([key, v]) => ({ key, ...v }))
      .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  }, [slots]);

  if (!slots.length) return <EmptyState compact title={emptyTitle} />;

  if (isMobile) {
    return (
      <Stack spacing={2}>
        {days.map((d) => {
          const daySlots = slots
            .filter((s) => s.dayOfWeek === d)
            .sort((a, b) => hhmm(a.startTime).localeCompare(hhmm(b.startTime)));
          return (
            <Paper key={d} variant="outlined" sx={{ p: 1.5 }} component="section" aria-label={DAY_NAMES[d]}>
              <Typography variant="subtitle1" component="h3" sx={{ mb: 1 }}>
                {DAY_NAMES[d]}
              </Typography>
              {daySlots.length ? (
                <Stack spacing={1}>
                  {daySlots.map((s) => (
                    <Stack key={s.id} direction="row" spacing={1.5} alignItems="flex-start">
                      <Typography variant="caption" color="text.secondary" sx={{ width: 84, flexShrink: 0, pt: 1 }}>
                        {hhmm(s.startTime)}–{hhmm(s.endTime)}
                      </Typography>
                      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                        <SlotCard slot={s} perspective={perspective} onDelete={onDelete} />
                      </Box>
                    </Stack>
                  ))}
                </Stack>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  No lessons
                </Typography>
              )}
            </Paper>
          );
        })}
      </Stack>
    );
  }

  return (
    <TableContainer component={Paper} variant="outlined">
      <Table size="small" aria-label="Weekly timetable" sx={{ tableLayout: 'fixed', minWidth: 640 }}>
        <TableHead>
          <TableRow>
            <TableCell sx={{ width: 110 }}>Time</TableCell>
            {days.map((d) => (
              <TableCell key={d}>{DAY_NAMES[d]}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {ranges.map((r) => (
            <TableRow key={r.key}>
              <TableCell component="th" scope="row" sx={{ verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                <Typography variant="body2" fontWeight={600}>
                  {r.start}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  to {r.end}
                </Typography>
              </TableCell>
              {days.map((d) => {
                const cell = slots.filter(
                  (s) => s.dayOfWeek === d && hhmm(s.startTime) === r.start && hhmm(s.endTime) === r.end,
                );
                return (
                  <TableCell key={d} sx={{ verticalAlign: 'top', p: 0.75 }}>
                    <Stack spacing={0.75}>
                      {cell.map((s) => (
                        <SlotCard key={s.id} slot={s} perspective={perspective} onDelete={onDelete} />
                      ))}
                    </Stack>
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
