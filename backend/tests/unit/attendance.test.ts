import { currentAbsenceStreak, longestAbsenceStreak, summarize } from '../../src/utils/attendance';

describe('attendance calculations (FR-080/FR-081)', () => {
  it('counts present, late and early departure as attending', () => {
    const s = summarize([
      { status: 'present', count: 15 }, { status: 'late', count: 2 }, { status: 'early_departure', count: 1 },
      { status: 'absent', count: 1 }, { status: 'sick_leave', count: 1 },
    ]);
    expect(s.total).toBe(20);
    expect(s.rate).toBe(90);
    expect(s.sickLeave).toBe(1);
  });

  it('returns null rate with no records', () => {
    expect(summarize([]).rate).toBeNull();
  });

  it('finds absence streaks', () => {
    const days = ['present', 'absent', 'absent', 'present', 'absent', 'absent', 'absent'];
    expect(longestAbsenceStreak(days)).toBe(3);
    expect(currentAbsenceStreak(days)).toBe(3);
    expect(currentAbsenceStreak(['absent', 'present'])).toBe(0);
  });
});
