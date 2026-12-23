import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Grid,
  MenuItem,
  Stack,
  Switch,
  TextField,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import type { Branch, Department, SchoolProfile, TeacherListItem } from '@/interfaces';
import SectionCard from '@/components/SectionCard';
import DataTable, { Column } from '@/components/DataTable';
import StatusChip from '@/components/StatusChip';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import LoadingButton from '@/components/LoadingButton';
import { useApi } from '@/hooks/useApi';
import { useToast } from '@/contexts/ToastContext';
import { schoolService } from '@/services/school';
import { teacherService } from '@/services/people';
import { toApiError } from '@/services/api';
import { applyApiErrors, fieldState, muiField } from '@/utils/forms';
import { EMAIL_PATTERN } from '@/utils/validation';
import { fullName } from '@/utils/format';

export const SCHOOL_TYPES = ['primary', 'secondary', 'combined', 'other'];

/* ================================================================ */
/* School profile                                                    */
/* ================================================================ */

interface ProfileForm {
  code: string;
  name: string;
  schoolType: string;
  address: string;
  phone: string;
  email: string;
  website: string;
}

const PROFILE_FIELDS: (keyof ProfileForm)[] = ['code', 'name', 'schoolType', 'address', 'phone', 'email', 'website'];

function toForm(p: SchoolProfile | undefined): ProfileForm {
  return {
    code: (p && p.code) || '',
    name: (p && p.name) || '',
    schoolType: (p && p.schoolType) || '',
    address: (p && p.address) || '',
    phone: (p && p.phone) || '',
    email: (p && p.email) || '',
    website: (p && p.website) || '',
  };
}

export function SchoolProfileTab() {
  const toast = useToast();
  const school = useApi<SchoolProfile>(() => schoolService.get(), []);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ProfileForm>({ defaultValues: toForm(undefined) });

  useEffect(() => {
    if (school.data) reset(toForm(school.data));
  }, [school.data, reset]);

  const onSubmit = async (v: ProfileForm) => {
    try {
      const updated = await schoolService.update({
        code: v.code.trim(),
        name: v.name.trim(),
        schoolType: v.schoolType.trim() || null,
        address: v.address.trim() || null,
        phone: v.phone.trim() || null,
        email: v.email.trim() || null,
        website: v.website.trim() || null,
      });
      toast.success('School profile saved.');
      if (updated && typeof updated === 'object' && 'name' in updated) school.setData(updated);
      else school.reload();
    } catch (e) {
      const err = toApiError(e);
      if (!applyApiErrors<ProfileForm>(err, setError, PROFILE_FIELDS)) toast.error(err);
    }
  };

  if (school.loading && !school.data) return <LoadingState label="Loading school profile…" />;

  return (
    <SectionCard title="School profile" subheader="Shown on reports, report cards and messages.">
      <ErrorAlert error={school.error} onRetry={school.reload} />
      <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={4}>
            <TextField label="School code" required {...muiField(register, 'code', { required: 'Code is required.' })} {...fieldState(errors.code)} />
          </Grid>
          <Grid item xs={12} sm={8}>
            <TextField label="School name" required {...muiField(register, 'name', { required: 'Name is required.' })} {...fieldState(errors.name)} />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField label="School type" {...muiField(register, 'schoolType')} {...fieldState(errors.schoolType, 'e.g. primary, secondary, combined')} />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField label="Phone" type="tel" {...muiField(register, 'phone')} {...fieldState(errors.phone)} />
          </Grid>
          <Grid item xs={12}>
            <TextField label="Address" multiline minRows={2} {...muiField(register, 'address')} {...fieldState(errors.address)} />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="Email"
              type="email"
              {...muiField(register, 'email', {
                validate: (v) => !v || EMAIL_PATTERN.test(v) || 'Enter a valid email address.',
              })}
              {...fieldState(errors.email)}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField label="Website" type="url" {...muiField(register, 'website')} {...fieldState(errors.website)} />
          </Grid>
          <Grid item xs={12}>
            <Stack direction="row" spacing={1}>
              <LoadingButton type="submit" variant="contained" loading={isSubmitting} disabled={!isDirty}>
                Save profile
              </LoadingButton>
              <Button onClick={() => reset(toForm(school.data))} disabled={!isDirty || isSubmitting}>
                Discard changes
              </Button>
            </Stack>
          </Grid>
        </Grid>
      </Box>
    </SectionCard>
  );
}

/* ================================================================ */
/* Branches                                                          */
/* ================================================================ */

export function BranchesTab() {
  const branches = useApi<Branch[]>(() => schoolService.branches(), []);
  const [editing, setEditing] = useState<Branch | 'new' | null>(null);

  const columns: Column<Branch>[] = [
    {
      key: 'name',
      label: 'Branch',
      sortable: true,
      render: (b) => (
        <Stack direction="row" spacing={1} alignItems="center">
          <span>{b.name}</span>
          {b.isMain && <Chip size="small" color="primary" label="Main" />}
        </Stack>
      ),
    },
    { key: 'address', label: 'Address', hideOnMobile: true, render: (b) => b.address || '—' },
    { key: 'phone', label: 'Phone', render: (b) => b.phone || '—' },
    { key: 'isActive', label: 'Status', render: (b) => <StatusChip status={b.isActive ? 'active' : 'inactive'} /> },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (b) => (
        <Button size="small" startIcon={<EditOutlined />} onClick={() => setEditing(b)} aria-label={`Edit branch ${b.name}`}>
          Edit
        </Button>
      ),
    },
  ];

  return (
    <>
      <Stack direction="row" justifyContent="flex-end" sx={{ mb: 2 }}>
        <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setEditing('new')}>
          Add branch
        </Button>
      </Stack>
      <DataTable
        ariaLabel="Branches"
        columns={columns}
        rows={branches.data || []}
        rowKey={(b) => b.id}
        loading={branches.loading}
        error={branches.error}
        onRetry={branches.reload}
        emptyTitle="No branches yet"
        emptyDescription="Add the school's main campus and any other branches."
      />
      <BranchDialog
        branch={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          branches.reload();
        }}
      />
    </>
  );
}

function BranchDialog({ branch, onClose, onSaved }: { branch: Branch | 'new' | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const isNew = branch === 'new';
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [isMain, setIsMain] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!branch) return;
    const b = branch === 'new' ? null : branch;
    setName(b ? b.name : '');
    setAddress(b && b.address ? b.address : '');
    setPhone(b && b.phone ? b.phone : '');
    setIsMain(b ? b.isMain : false);
    setIsActive(b ? b.isActive : true);
    setTouched(false);
  }, [branch]);

  const save = async () => {
    setTouched(true);
    if (!name.trim() || !branch) return;
    setBusy(true);
    const body = { name: name.trim(), address: address.trim() || null, phone: phone.trim() || null, isMain, isActive };
    try {
      if (branch === 'new') await schoolService.createBranch(body);
      else await schoolService.updateBranch(branch.id, body);
      toast.success(isNew ? 'Branch added.' : 'Branch updated.');
      onSaved();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(branch)} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="branch-dialog-title">
      <DialogTitle id="branch-dialog-title">{isNew ? 'Add branch' : 'Edit branch'}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <TextField
            label="Branch name"
            id="branch-name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={touched && !name.trim()}
            helperText={touched && !name.trim() ? 'Name is required.' : undefined}
          />
          <TextField label="Address" id="branch-address" multiline minRows={2} value={address} onChange={(e) => setAddress(e.target.value)} />
          <TextField label="Phone" id="branch-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <FormControlLabel control={<Switch checked={isMain} onChange={(e) => setIsMain(e.target.checked)} />} label="Main branch" />
            <FormControlLabel control={<Switch checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />} label="Active" />
          </Stack>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" onClick={save} loading={busy}>
          {isNew ? 'Add branch' : 'Save changes'}
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}

/* ================================================================ */
/* Departments                                                       */
/* ================================================================ */

export function DepartmentsTab() {
  const toast = useToast();
  const departments = useApi<Department[]>(() => schoolService.departments(), []);
  const [open, setOpen] = useState(false);
  const teachers = useApi<TeacherListItem[]>(() => teacherService.list(), [], open);
  const [name, setName] = useState('');
  const [headId, setHeadId] = useState<number | ''>('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setHeadId('');
      setTouched(false);
    }
  }, [open]);

  const save = async () => {
    setTouched(true);
    if (!name.trim()) return;
    setBusy(true);
    try {
      await schoolService.createDepartment({ name: name.trim(), headTeacherId: headId === '' ? null : headId });
      toast.success('Department created.');
      setOpen(false);
      departments.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Department>[] = [
    { key: 'name', label: 'Department', sortable: true },
    { key: 'headTeacherName', label: 'Head teacher', sortable: true, render: (d) => d.headTeacherName || '—' },
  ];

  return (
    <>
      <Stack direction="row" justifyContent="flex-end" sx={{ mb: 2 }}>
        <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setOpen(true)}>
          Add department
        </Button>
      </Stack>
      <DataTable
        ariaLabel="Departments"
        columns={columns}
        rows={departments.data || []}
        rowKey={(d) => d.id}
        loading={departments.loading}
        error={departments.error}
        onRetry={departments.reload}
        searchable
        searchPlaceholder="Search departments"
        emptyTitle="No departments yet"
      />
      <Dialog open={open} onClose={busy ? undefined : () => setOpen(false)} maxWidth="sm" fullWidth aria-labelledby="dept-dialog-title">
        <DialogTitle id="dept-dialog-title">Add department</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <TextField
              label="Department name"
              id="dept-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={touched && !name.trim()}
              helperText={touched && !name.trim() ? 'Name is required.' : undefined}
            />
            <ErrorAlert error={teachers.error} />
            <TextField
              select
              label="Head teacher (optional)"
              id="dept-head"
              value={headId}
              onChange={(e) => setHeadId(e.target.value === '' ? '' : Number(e.target.value))}
              helperText={teachers.loading ? 'Loading teachers…' : undefined}
            >
              <MenuItem value="">None</MenuItem>
              {(teachers.data || []).map((t) => (
                <MenuItem key={t.id} value={t.id}>
                  {fullName(t)}
                  {t.employeeNo ? ` (${t.employeeNo})` : ''}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)} disabled={busy}>
            Cancel
          </Button>
          <LoadingButton variant="contained" onClick={save} loading={busy}>
            Create department
          </LoadingButton>
        </DialogActions>
      </Dialog>
    </>
  );
}

