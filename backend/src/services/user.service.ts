import bcrypt from 'bcryptjs';
import { PoolConnection } from 'mysql2/promise';
import { execute, Executor, getPool, query, queryOne } from '../database/pool';
import { AuthContext } from '../middleware/auth';
import { permissionsForRoles } from '../models/rbac';
import { badRequest, conflict } from '../utils/errors';
import { passwordPolicyError, temporaryPassword } from '../utils/security';
import { toSqlDateTime } from '../utils/dates';

export const BCRYPT_ROUNDS = process.env.NODE_ENV === 'test' ? 4 : 12;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export interface NewUser {
  schoolId: number | null;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  role: string;
  password?: string;
}

/** Creates a user with one role. Returns the id and the temporary password if one was generated. */
export async function createUser(conn: PoolConnection, input: NewUser): Promise<{ id: number; temporaryPassword?: string }> {
  const email = input.email.trim().toLowerCase();
  const existing = await queryOne(`SELECT id FROM users WHERE email = ?`, [email], conn);
  if (existing) throw conflict('An account with this email already exists');
  let tempPassword: string | undefined;
  let password = input.password;
  if (password) {
    const policy = passwordPolicyError(password);
    if (policy) throw badRequest(policy, [{ path: 'password', message: policy }]);
  } else {
    tempPassword = temporaryPassword();
    password = tempPassword;
  }
  const role = await queryOne<{ id: number }>(`SELECT id FROM roles WHERE code = ?`, [input.role], conn);
  if (!role) throw badRequest(`Unknown role ${input.role}`);
  const result = await execute(
    `INSERT INTO users (school_id, email, password_hash, first_name, last_name, phone, status, password_changed_at, must_change_password)
     VALUES (?,?,?,?,?,?, 'active', ?, ?)`,
    [input.schoolId, email, await hashPassword(password), input.firstName.trim(), input.lastName.trim(), input.phone || null,
      tempPassword ? null : toSqlDateTime(), tempPassword ? 1 : 0],
    conn,
  );
  await execute(`INSERT INTO user_roles (user_id, role_id) VALUES (?,?)`, [result.insertId, role.id], conn);
  return { id: result.insertId, temporaryPassword: tempPassword };
}

export interface AuthUserDto {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  schoolId: number | null;
  schoolName: string | null;
  roles: string[];
  permissions: string[];
  /** FR-013: accounts created with a temporary password must change it first. */
  mustChangePassword: boolean;
  mfaEnabled: boolean;
  profile: { teacherId: number | null; parentId: number | null; studentId: number | null };
}

/** Loads roles, DB-configured permissions and profile ids (FR-006/FR-007/FR-011). */
export async function loadAuthUser(userId: number, ex: Executor = getPool()): Promise<AuthUserDto | null> {
  const user = await queryOne(
    `SELECT u.id, u.email, u.first_name, u.last_name, u.school_id, s.name AS school_name, u.must_change_password, u.mfa_enabled,
            t.id AS teacher_id, p.id AS parent_id, st.id AS student_id
       FROM users u
       LEFT JOIN schools s ON s.id = u.school_id
       LEFT JOIN teachers t ON t.user_id = u.id
       LEFT JOIN parents p ON p.user_id = u.id
       LEFT JOIN students st ON st.user_id = u.id
      WHERE u.id = ?`,
    [userId],
    ex,
  );
  if (!user) return null;
  const roles = (await query<{ code: string }>(
    `SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?`, [userId], ex,
  )).map((r) => r.code);
  let permissions: string[];
  if (roles.includes('super_admin')) {
    permissions = permissionsForRoles(['super_admin']);
  } else {
    permissions = (await query<{ code: string }>(
      `SELECT DISTINCT p.code FROM user_roles ur
         JOIN role_permissions rp ON rp.role_id = ur.role_id
         JOIN permissions p ON p.id = rp.permission_id
        WHERE ur.user_id = ?`,
      [userId],
      ex,
    )).map((r) => r.code);
  }
  return {
    id: user.id,
    email: user.email,
    firstName: user.first_name,
    lastName: user.last_name,
    schoolId: user.school_id,
    schoolName: user.school_name,
    roles,
    permissions,
    mustChangePassword: Boolean(user.must_change_password),
    mfaEnabled: Boolean(user.mfa_enabled),
    profile: { teacherId: user.teacher_id, parentId: user.parent_id, studentId: user.student_id },
  };
}

export function toAuthContext(user: AuthUserDto, sessionId: number): AuthContext {
  return {
    userId: user.id,
    sessionId,
    schoolId: user.schoolId,
    roles: user.roles,
    permissions: user.permissions,
    teacherId: user.profile.teacherId,
    parentId: user.profile.parentId,
    studentId: user.profile.studentId,
  };
}

export const fullName = (first: string, last: string) => `${first} ${last}`.trim();
