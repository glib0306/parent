export const ATTENDANCE_STATUSES = ['present', 'absent', 'late', 'excused', 'sick_leave', 'early_departure'] as const;
export type AttendanceStatus = typeof ATTENDANCE_STATUSES[number];

export interface AttendanceSummary {
  total: number;
  present: number;
  absent: number;
  late: number;
  excused: number;
  sickLeave: number;
  earlyDeparture: number;
  rate: number | null;
}

/**
 * FR-080. A student counts as attending when present, late or leaving early.
 * Excused and sick leave count as not attending but are reported separately.
 */
export function summarize(statuses: { status: string; count: number }[]): AttendanceSummary {
  const s: AttendanceSummary = { total: 0, present: 0, absent: 0, late: 0, excused: 0, sickLeave: 0, earlyDeparture: 0, rate: null };
  for (const { status, count } of statuses) {
    s.total += count;
    if (status === 'present') s.present += count;
    else if (status === 'absent') s.absent += count;
    else if (status === 'late') s.late += count;
    else if (status === 'excused') s.excused += count;
    else if (status === 'sick_leave') s.sickLeave += count;
    else if (status === 'early_departure') s.earlyDeparture += count;
  }
  s.rate = s.total ? Math.round(((s.present + s.late + s.earlyDeparture) / s.total) * 10000) / 100 : null;
  return s;
}

/** FR-081: longest run of consecutive 'absent' records, given records sorted by date ascending. */
export function longestAbsenceStreak(statusesByDate: string[]): number {
  let best = 0;
  let run = 0;
  for (const st of statusesByDate) {
    if (st === 'absent') {
      run += 1;
      best = Math.max(best, run);
    } else {
      run = 0;
    }
  }
  return best;
}

/** Current streak counting back from the most recent record. */
export function currentAbsenceStreak(statusesByDate: string[]): number {
  let run = 0;
  for (let i = statusesByDate.length - 1; i >= 0; i -= 1) {
    if (statusesByDate[i] === 'absent') run += 1;
    else break;
  }
  return run;
}

export const REPEATED_ABSENCE_THRESHOLD = 3;
