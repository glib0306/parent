import React, { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  Grid,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import PersonAddAlt1Outlined from '@mui/icons-material/PersonAddAlt1Outlined';
import type { AuditLogEntry, Paged, RoleCode, SchoolSetting, UserListItem, UserStatus } from '@/interfaces';
import SectionCard from '@/components/SectionCard';
import DataTable, { Column } from '@/components/DataTable';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import LoadingButton from '@/components/LoadingButton';
import ConfirmDialog from '@/components/ConfirmDialog';
import TempPasswordDialog from '@/components/TempPasswordDialog';
import { useApi } from '@/hooks/useApi';
import { useDebounce } from '@/hooks/useDebounce';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { schoolService, userService } from '@/services/school';
import { authService } from '@/services/auth';
import { toApiError } from '@/services/api';
import { formatDateTime, fullName, humanize } from '@/utils/format';
import { ALL_ROLES, ROLE_LABELS } from '@/utils/roles';
import { EMAIL_PATTERN } from '@/utils/validation';

/* ================================================================ */
/* Settings                                                          */
/* ================================================================ */

const KNOWN_SETTINGS: { key: string; label: string; hint: string }[] = [
  { key: 'attendance_late_cutoff', label: 'Late arrival cut-off', hint: 'Time of day (HH:MM) after which arrivals count as late.' },
  { key: 'timezone', label: 'Time zone', hint: 'IANA time zone, e.g. Africa/Lagos.' },
  { key: 'data_retention_days_logs', label: 'Log retention (days)', hint: 'How long activity and audit logs are kept.' },
  { key: 'low_attendance_threshold', label: 'Low attendance threshold (%)', hint: 'Students below this rate are flagged.' },
];

interface SettingRow {
  key: string;
  value: string;
  isNew?: boolean;
}

export function SettingsTab() {
  const toast = useToast();
  const settings = useApi<SchoolSetting[]>(() => schoolService.settings(), []);
  const [rows, setRows] = useState<SettingRow[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newKey, setNewKey] = useState('');

  useEffect(() => {
    if (!settings.data) return;
    const map = new Map<string, string>();
    settings.data.forEach((s) => map.set(s.key, s.value === null || s.value === undefined ? '' : String(s.value)));
    const out: SettingRow[] = KNOWN_SETTINGS.map((k) => ({ key: k.key, value: map.get(k.key) || '' }));
    settings.data.forEach((s) => {
      if (!KNOWN_SETTINGS.some((k) => k.key === s.key)) out.push({ key: s.key, value: map.get(s.key) || '' });
    });
    setRows(out);
    setDirty(false);
  }, [settings.data]);

  const keyError = (() => {
    const k = newKey.trim();
    if (!k) return null;
    if (!/^[a-z][a-z0-9_]*$/.test(k)) return 'Use lower-case letters, digits and underscores.';
    if (rows.some((r) => r.key === k)) return 'This key already exists.';
    return null;
  })();

  const save = async () => {
    setBusy(true);
    try {
      await schoolService.saveSettings(rows.map((r) => ({ key: r.key, value: r.value.trim() === '' ? null : r.value.trim() })));
      toast.success('Settings saved.');
      settings.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  if (settings.loading && !settings.data) return <LoadingState label="Loading settings…" />;

  return (
    <SectionCard
      title="School settings"
      subheader="Key / value configuration used by attendance, notifications and data retention."
      action={
        <LoadingButton variant="contained" onClick={save} loading={busy} disabled={!dirty}>
          Save all
        </LoadingButton>
      }
    >
      <ErrorAlert error={settings.error} onRetry={settings.reload} />
      <Box sx={{ overflowX: 'auto' }}>
        <Table size="small" aria-label="Settings">
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: '40%' }}>Setting</TableCell>
              <TableCell>Value</TableCell>
              <TableCell sx={{ width: 56 }} />
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => {
              const known = KNOWN_SETTINGS.find((k) => k.key === r.key);
              return (
                <TableRow key={r.key}>
                  <TableCell>
                    <Typography variant="body2" fontWeight={600}>
                      {known ? known.label : humanize(r.key)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" component="p" sx={{ fontFamily: 'monospace' }}>
                      {r.key}
                    </Typography>
                    {known && (
                      <Typography variant="caption" color="text.secondary" component="p">
                        {known.hint}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell>
                    <TextField
                      size="small"
                      id={`setting-${r.key}`}
                      inputProps={{ 'aria-label': `Value for ${known ? known.label : r.key}` }}
                      value={r.value}
                      onChange={(e) => {
                        const v = e.target.value;
                        setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, value: v } : x)));
                        setDirty(true);
                      }}
                    />
                  </TableCell>
                  <TableCell>
                    {r.isNew && (
                      <IconButton
                        aria-label={`Remove setting ${r.key}`}
                        onClick={() => {
                          setRows((rs) => rs.filter((x) => x.key !== r.key));
                          setDirty(true);
                        }}
                      >
                        <DeleteOutline />
                      </IconButton>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mt: 2 }} alignItems={{ sm: 'flex-start' }}>
        <TextField
          size="small"
          label="New setting key"
          id="setting-new-key"
          value={newKey}
          onChange={(e) => setNewKey(e.target.value)}
          error={Boolean(keyError)}
          helperText={keyError || 'Optional: add a custom key.'}
          sx={{ maxWidth: { sm: 320 } }}
        />
        <Button
          startIcon={<AddOutlined />}
          disabled={!newKey.trim() || Boolean(keyError)}
          onClick={() => {
            setRows((rs) => [...rs, { key: newKey.trim(), value: '', isNew: true }]);
            setNewKey('');
            setDirty(true);
          }}
        >
          Add setting
        </Button>
      </Stack>
    </SectionCard>
  );
}

/* ================================================================ */
/* Users                                                             */
/* ================================================================ */

const STAFF_ACCOUNT_ROLES: RoleCode[] = ['principal', 'academic_director', 'exam_officer', 'counselor', 'school_admin'];
const USER_STATUSES: UserStatus[] = ['active', 'inactive', 'locked'];

export function UsersTab() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const q = useDebounce(search);
  const [createOpen, setCreateOpen] = useState(false);
  const [created, setCreated] = useState<{ label: string; password: string | null } | null>(null);
  const [pending, setPending] = useState<{ user: UserListItem; status: UserStatus } | null>(null);
  const [mfaUser, setMfaUser] = useState<UserListItem | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => setPage(1), [q, role, pageSize]);

  const list = useApi<Paged<UserListItem>>(
    () => userService.list({ search: q || undefined, role: role || undefined, page, pageSize }),
    [q, role, page, pageSize],
  );

  const applyStatus = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      await userService.setStatus(pending.user.id, pending.status);
      toast.success(`${fullName(pending.user)} is now ${pending.status}.`);
      setPending(null);
      list.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const resetMfa = async () => {
    if (!mfaUser) return;
    setBusy(true);
    try {
      await userService.resetMfa(mfaUser.id);
      toast.success(`Two-step sign-in is off for ${fullName(mfaUser)}. They can turn it on again from their profile.`);
      setMfaUser(null);
      list.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<UserListItem>[] = [
    { key: 'name', label: 'Name', value: (u) => fullName(u), render: (u) => fullName(u) },
    { key: 'email', label: 'Email', hideOnMobile: true },
    {
      key: 'roles',
      label: 'Roles',
      render: (u) => (
        <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ rowGap: 0.5 }}>
          {(u.roles || []).map((r) => (
            <Chip key={r} size="small" variant="outlined" label={ROLE_LABELS[r] || humanize(r)} />
          ))}
        </Stack>
      ),
    },
    {
      key: 'mfaEnabled',
      label: 'Two-step sign-in',
      hideOnMobile: true,
      render: (u) =>
        u.mfaEnabled ? (
          <Stack direction="row" spacing={1} alignItems="center">
            <Chip size="small" color="success" variant="outlined" label="On" />
            {!(me && me.id === u.id) && (
              <Button size="small" onClick={() => setMfaUser(u)} aria-label={`Reset two-step sign-in for ${fullName(u)}`}>
                Reset
              </Button>
            )}
          </Stack>
        ) : (
          <Typography variant="body2" color="text.secondary">
            Off
          </Typography>
        ),
    },
    { key: 'lastLoginAt', label: 'Last sign-in', hideOnMobile: true, render: (u) => (u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never') },
    {
      key: 'status',
      label: 'Status',
      render: (u) => (
        <TextField
          select
          size="small"
          id={`user-status-${u.id}`}
          value={USER_STATUSES.indexOf(u.status as UserStatus) !== -1 ? u.status : ''}
          onChange={(e) => {
            const next = e.target.value as UserStatus;
            if (next !== u.status) setPending({ user: u, status: next });
          }}
          disabled={Boolean(me && me.id === u.id)}
          inputProps={{ 'aria-label': `Account status for ${fullName(u)}` }}
          sx={{ minWidth: 130 }}
        >
          {USER_STATUSES.map((s) => (
            <MenuItem key={s} value={s}>
              {humanize(s)}
            </MenuItem>
          ))}
        </TextField>
      ),
    },
  ];

  return (
    <>
      <Stack direction="row" justifyContent="flex-end" sx={{ mb: 2 }}>
        <Button variant="contained" startIcon={<PersonAddAlt1Outlined />} onClick={() => setCreateOpen(true)}>
          Create staff account
        </Button>
      </Stack>
      <DataTable
        ariaLabel="User accounts"
        columns={columns}
        rows={list.data ? list.data.data : []}
        rowKey={(u) => u.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        searchable
        searchPlaceholder="Search by name or email"
        searchValue={search}
        onSearchChange={setSearch}
        pagination={{
          page,
          pageSize,
          total: list.data ? list.data.meta.total : 0,
          onPageChange: setPage,
          onPageSizeChange: setPageSize,
        }}
        toolbar={
          <FormControl sx={{ minWidth: 200 }}>
            <InputLabel id="user-role-filter-label">Role</InputLabel>
            <Select labelId="user-role-filter-label" label="Role" value={role} onChange={(e) => setRole(String(e.target.value))}>
              <MenuItem value="">All roles</MenuItem>
              {ALL_ROLES.map((r) => (
                <MenuItem key={r} value={r}>
                  {ROLE_LABELS[r]}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        }
        emptyTitle="No users found"
      />
      <ConfirmDialog
        open={Boolean(mfaUser)}
        title="Reset two-step sign-in"
        message={
          mfaUser
            ? `This turns off two-step sign-in for ${fullName(mfaUser)} (${mfaUser.email}) and signs them out on every device. Use it when they have lost their authenticator app. Confirm who they are before you do this.`
            : ''
        }
        confirmLabel="Reset"
        destructive
        loading={busy}
        onConfirm={resetMfa}
        onClose={() => setMfaUser(null)}
      />
      <ConfirmDialog
        open={Boolean(pending)}
        title="Change account status?"
        message={
          pending ? (
            <>
              Set <strong>{fullName(pending.user)}</strong> ({pending.user.email}) to <strong>{pending.status}</strong>?
              {pending.status !== 'active' ? ' The user will no longer be able to sign in.' : ''}
            </>
          ) : (
            ''
          )
        }
        confirmLabel="Change status"
        destructive={Boolean(pending && pending.status !== 'active')}
        loading={busy}
        onConfirm={applyStatus}
        onClose={() => setPending(null)}
      />
      <CreateStaffDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(label, password) => {
          setCreateOpen(false);
          setCreated({ label, password });
          list.reload();
        }}
      />
      <TempPasswordDialog
        open={Boolean(created)}
        accountLabel={created ? created.label : ''}
        temporaryPassword={created ? created.password : null}
        onClose={() => setCreated(null)}
      />
    </>
  );
}

function CreateStaffDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (label: string, temporaryPassword: string | null) => void;
}) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<RoleCode>('principal');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (open) {
      setEmail('');
      setFirstName('');
      setLastName('');
      setPhone('');
      setRole('principal');
      setTouched(false);
      setServerErrors({});
    }
  }, [open]);

  const errors = useMemo(() => {
    const e: Record<string, string> = { ...serverErrors };
    if (!email.trim()) e.email = 'Email is required.';
    else if (!EMAIL_PATTERN.test(email.trim())) e.email = 'Enter a valid email address.';
    if (!firstName.trim()) e.firstName = 'First name is required.';
    if (!lastName.trim()) e.lastName = 'Last name is required.';
    return e;
  }, [email, firstName, lastName, serverErrors]);
  const show = (k: string) => (touched && errors[k] ? errors[k] : undefined);

  const save = async () => {
    setTouched(true);
    const blocking = ['email', 'firstName', 'lastName'].some((k) => errors[k] && !serverErrors[k]);
    if (blocking) return;
    setBusy(true);
    setServerErrors({});
    try {
      const res = await authService.register({
        email: email.trim(),
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim() || undefined,
        role,
      });
      toast.success('Staff account created.');
      onCreated(`${firstName.trim()} ${lastName.trim()} (${email.trim()})`, (res && res.temporaryPassword) || null);
    } catch (e) {
      const err = toApiError(e);
      const fieldErrs: Record<string, string> = {};
      err.details.forEach((d) => {
        if (['email', 'firstName', 'lastName', 'phone', 'role'].indexOf(d.path) !== -1) fieldErrs[d.path] = d.message;
      });
      if (Object.keys(fieldErrs).length) setServerErrors(fieldErrs);
      else toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  const clearServer = (k: string) => {
    if (serverErrors[k]) setServerErrors((s) => ({ ...s, [k]: '' }));
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="staff-dialog-title">
      <DialogTitle id="staff-dialog-title">Create staff account</DialogTitle>
      <DialogContent dividers>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={6}>
            <TextField
              label="First name"
              id="staff-first"
              required
              value={firstName}
              onChange={(e) => {
                setFirstName(e.target.value);
                clearServer('firstName');
              }}
              error={Boolean(show('firstName'))}
              helperText={show('firstName')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="Last name"
              id="staff-last"
              required
              value={lastName}
              onChange={(e) => {
                setLastName(e.target.value);
                clearServer('lastName');
              }}
              error={Boolean(show('lastName'))}
              helperText={show('lastName')}
            />
          </Grid>
          <Grid item xs={12}>
            <TextField
              label="Email"
              id="staff-email"
              type="email"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clearServer('email');
              }}
              error={Boolean(show('email'))}
              helperText={show('email')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField label="Phone" id="staff-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} helperText="Optional" />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              select
              label="Role"
              id="staff-role"
              required
              value={role}
              onChange={(e) => setRole(e.target.value as RoleCode)}
              error={Boolean(serverErrors.role)}
              helperText={serverErrors.role || undefined}
            >
              {STAFF_ACCOUNT_ROLES.map((r) => (
                <MenuItem key={r} value={r}>
                  {ROLE_LABELS[r]}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={12}>
            <Typography variant="caption" color="text.secondary">
              Teachers and parents are created under People. A temporary password is generated and shown once.
            </Typography>
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" onClick={save} loading={busy}>
          Create account
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}

/* ================================================================ */
/* Audit log                                                         */
/* ================================================================ */

function entityText(e: AuditLogEntry): string {
  if (!e.entityType) return '—';
  return e.entityId !== null && e.entityId !== undefined && e.entityId !== '' ? `${humanize(e.entityType)} #${e.entityId}` : humanize(e.entityType);
}

export function AuditLogTab() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const logs = useApi<Paged<AuditLogEntry>>(() => schoolService.auditLogs(page, pageSize), [page, pageSize]);

  const columns: Column<AuditLogEntry>[] = [
    { key: 'createdAt', label: 'When', render: (e) => formatDateTime(e.createdAt) },
    { key: 'userName', label: 'User', render: (e) => e.userName || (e.userId ? `User #${e.userId}` : 'System') },
    {
      key: 'action',
      label: 'Action',
      render: (e) => {
        const a = e.action || e.activity;
        return a ? <Box component="span" sx={{ fontFamily: e.action ? 'monospace' : undefined }}>{a}</Box> : '—';
      },
    },
    { key: 'entity', label: 'Record', hideOnMobile: true, render: entityText },
    { key: 'ipAddress', label: 'IP address', hideOnMobile: true, render: (e) => e.ipAddress || '—' },
  ];

  useEffect(() => setPage(1), [pageSize]);

  return (
    <DataTable
      ariaLabel="Audit log"
      columns={columns}
      rows={logs.data ? logs.data.data : []}
      rowKey={(e) => e.id}
      loading={logs.loading}
      error={logs.error}
      onRetry={logs.reload}
      dense
      pagination={{
        page,
        pageSize,
        total: logs.data ? logs.data.meta.total : 0,
        onPageChange: setPage,
        onPageSizeChange: setPageSize,
      }}
      emptyTitle="No audit entries"
    />
  );
}
