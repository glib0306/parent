import { camelize, slopePer30Days } from '../../src/utils/case';
import { passwordPolicyError, temporaryPassword } from '../../src/utils/security';
import { isoFromSql } from '../../src/utils/dates';
import { permissionsForRoles } from '../../src/models/rbac';

describe('utilities', () => {
  it('camelizes nested AI payloads', () => {
    expect(camelize({ model_version: 'x', risk: { factors: [{ slope_per_30d: 1 }] } })).toEqual({ modelVersion: 'x', risk: { factors: [{ slopePer30d: 1 }] } });
  });

  it('computes trend slope per 30 days', () => {
    expect(slopePer30Days([{ date: '2026-01-01', value: 50 }])).toBeNull();
    expect(slopePer30Days([{ date: '2026-01-01', value: 50 }, { date: '2026-01-31', value: 60 }, { date: '2026-03-02', value: 70 }])).toBeCloseTo(10, 1);
  });

  it('enforces the password policy (FR-014)', () => {
    expect(passwordPolicyError('short1')).toMatch(/at least/);
    expect(passwordPolicyError('onlyletterslong')).toMatch(/letters and digits/);
    expect(passwordPolicyError('Demo@12345')).toBeNull();
    for (let i = 0; i < 20; i += 1) expect(passwordPolicyError(temporaryPassword())).toBeNull();
  });

  it('formats SQL datetimes as UTC ISO strings', () => {
    expect(isoFromSql('2026-12-01 08:30:00')).toBe('2026-12-01T08:30:00Z');
    expect(isoFromSql('2026-12-01')).toBe('2026-12-01');
    expect(isoFromSql(null)).toBeNull();
  });

  it('gives super admins every permission and parents none of the staff ones', () => {
    expect(permissionsForRoles(['super_admin'])).toContain('platform.manage');
    expect(permissionsForRoles(['parent'])).toEqual([]);
    expect(permissionsForRoles(['teacher'])).toContain('attendance.record');
    expect(permissionsForRoles(['teacher'])).not.toContain('exams.publish');
  });
});
