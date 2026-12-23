export interface GradeBand {
  grade: string;
  minPercent: number;
  maxPercent: number;
  gradePoint?: number | null;
}

export const DEFAULT_SCALE: GradeBand[] = [
  { grade: 'A+', minPercent: 90, maxPercent: 100, gradePoint: 4.0 },
  { grade: 'A', minPercent: 80, maxPercent: 89.99, gradePoint: 3.7 },
  { grade: 'B', minPercent: 70, maxPercent: 79.99, gradePoint: 3.0 },
  { grade: 'C', minPercent: 60, maxPercent: 69.99, gradePoint: 2.0 },
  { grade: 'D', minPercent: 50, maxPercent: 59.99, gradePoint: 1.0 },
  { grade: 'F', minPercent: 0, maxPercent: 49.99, gradePoint: 0 },
];

/** FR-114: marks must be within 0..maxMarks. */
export function validateMarks(marks: number, maxMarks: number): string | null {
  if (!Number.isFinite(marks)) return 'Marks must be a number';
  if (marks < 0) return 'Marks cannot be negative';
  if (marks > maxMarks) return `Marks cannot exceed the maximum of ${maxMarks}`;
  return null;
}

/** FR-115: percentage rounded to 2 decimals. */
export function percentage(marks: number, maxMarks: number): number {
  if (maxMarks <= 0) throw new Error('maxMarks must be positive');
  return Math.round((marks / maxMarks) * 10000) / 100;
}

/** FR-116: map percentage onto a configured scale. Bands are matched on min_percent, highest first. */
export function gradeFor(pct: number, scale: GradeBand[] = DEFAULT_SCALE): string | null {
  const sorted = [...scale].sort((a, b) => b.minPercent - a.minPercent);
  for (const band of sorted) {
    if (pct >= band.minPercent) return band.grade;
  }
  return null;
}

/** FR-117: weighted average over components with weights (weights need not sum to 100). */
export function weightedAverage(items: { percentage: number; weight: number }[]): number | null {
  const valid = items.filter((i) => Number.isFinite(i.percentage) && i.weight > 0);
  const totalWeight = valid.reduce((s, i) => s + i.weight, 0);
  if (!totalWeight) return null;
  return Math.round((valid.reduce((s, i) => s + i.percentage * i.weight, 0) / totalWeight) * 100) / 100;
}
