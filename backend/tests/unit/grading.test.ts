import { DEFAULT_SCALE, gradeFor, percentage, validateMarks, weightedAverage } from '../../src/utils/grading';

describe('grading (FR-114..FR-117)', () => {
  it('rejects marks outside 0..max', () => {
    expect(validateMarks(-1, 50)).toMatch(/negative/);
    expect(validateMarks(50.5, 50)).toMatch(/exceed/);
    expect(validateMarks(NaN, 50)).toMatch(/number/);
    expect(validateMarks(50, 50)).toBeNull();
    expect(validateMarks(0, 50)).toBeNull();
  });

  it('computes percentages to two decimals', () => {
    expect(percentage(17.5, 20)).toBe(87.5);
    expect(percentage(1, 3)).toBe(33.33);
    expect(() => percentage(1, 0)).toThrow();
  });

  it('maps percentages onto the scale boundaries', () => {
    expect(gradeFor(100)).toBe('A+');
    expect(gradeFor(90)).toBe('A+');
    expect(gradeFor(89.99)).toBe('A');
    expect(gradeFor(50)).toBe('D');
    expect(gradeFor(49.99)).toBe('F');
    expect(gradeFor(0)).toBe('F');
    expect(gradeFor(75, [{ grade: 'Pass', minPercent: 50, maxPercent: 100 }, { grade: 'Fail', minPercent: 0, maxPercent: 49.99 }])).toBe('Pass');
    expect(DEFAULT_SCALE).toHaveLength(6);
  });

  it('weights components', () => {
    expect(weightedAverage([{ percentage: 80, weight: 40 }, { percentage: 60, weight: 60 }])).toBe(68);
    expect(weightedAverage([{ percentage: 80, weight: 0 }])).toBeNull();
    expect(weightedAverage([])).toBeNull();
  });
});
