import React, { useEffect, useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  MenuItem,
  TextField,
  Typography,
} from '@mui/material';
import AddBusinessOutlined from '@mui/icons-material/AddBusinessOutlined';
import type { SchoolSummary } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import DataTable, { Column } from '@/components/DataTable';
import StatusChip from '@/components/StatusChip';
import ConfirmDialog from '@/components/ConfirmDialog';
import LoadingButton from '@/components/LoadingButton';
import TempPasswordDialog from '@/components/TempPasswordDialog';
import { SCHOOL_TYPES } from '@/components/admin/SchoolStructureTabs';
import { useApi } from '@/hooks/useApi';
import { useToast } from '@/contexts/ToastContext';
import { platformService } from '@/services/school';
import { toApiError } from '@/services/api';
import { applyApiErrors, fieldState, muiField } from '@/utils/forms';
import { EMAIL_PATTERN } from '@/utils/validation';
import { humanize } from '@/utils/format';

/** Platform administration: schools (super_admin). */
export default function SchoolsPage() {
  const toast = useToast();
  const schools = useApi<SchoolSummary[]>(() => platformService.schools(), []);
  const [createOpen, setCreateOpen] = useState(false);
  const [created, setCreated] = useState<{ label: string; password: string | null } | null>(null);
  const [toggling, setToggling] = useState<SchoolSummary | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    if (!toggling) return;
    setBusy(true);
    try {
      await platformService.updateSchool(toggling.id, { isActive: !toggling.isActive });
      toast.success(`${toggling.name} ${toggling.isActive ? 'deactivated' : 'activated'}.`);
      setToggling(null);
      schools.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<SchoolSummary>[] = [
    { key: 'code', label: 'Code', sortable: true, width: 120 },
    { key: 'name', label: 'School', sortable: true },
    { key: 'schoolType', label: 'Type', sortable: true, hideOnMobile: true, render: (s) => (s.schoolType ? humanize(s.schoolType) : '—') },
    { key: 'students', label: 'Students', align: 'right', sortable: true },
    { key: 'teachers', label: 'Teachers', align: 'right', sortable: true, hideOnMobile: true },
    {
      key: 'isActive',
      label: 'Status',
      sortable: true,
      value: (s) => (s.isActive ? 1 : 0),
      render: (s) => <StatusChip status={s.isActive ? 'active' : 'inactive'} />,
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (s) => (
        <Button
          size="small"
          variant="outlined"
          color={s.isActive ? 'error' : 'success'}
          onClick={() => setToggling(s)}
          aria-label={`${s.isActive ? 'Deactivate' : 'Activate'} ${s.name}`}
        >
          {s.isActive ? 'Deactivate' : 'Activate'}
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Schools"
        subtitle="Schools on this platform and their first administrators."
        actions={
          <Button variant="contained" startIcon={<AddBusinessOutlined />} onClick={() => setCreateOpen(true)}>
            New school
          </Button>
        }
      />
      <DataTable
        ariaLabel="Schools"
        columns={columns}
        rows={schools.data || []}
        rowKey={(s) => s.id}
        loading={schools.loading}
        error={schools.error}
        onRetry={schools.reload}
        searchable
        searchPlaceholder="Search schools"
        emptyTitle="No schools yet"
        emptyDescription="Create the first school and its administrator."
      />
      <ConfirmDialog
        open={Boolean(toggling)}
        title={toggling && toggling.isActive ? 'Deactivate school?' : 'Activate school?'}
        message={
          toggling
            ? toggling.isActive
              ? `Users of ${toggling.name} will no longer be able to sign in until it is activated again.`
              : `Users of ${toggling.name} will be able to sign in again.`
            : ''
        }
        confirmLabel={toggling && toggling.isActive ? 'Deactivate' : 'Activate'}
        destructive={Boolean(toggling && toggling.isActive)}
        loading={busy}
        onConfirm={toggle}
        onClose={() => setToggling(null)}
      />
      <CreateSchoolDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(label, password) => {
          setCreateOpen(false);
          toast.success('School created.');
          setCreated({ label, password });
          schools.reload();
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

interface SchoolForm {
  code: string;
  name: string;
  schoolType: string;
  address: string;
  phone: string;
  email: string;
  adminEmail: string;
  adminFirstName: string;
  adminLastName: string;
}

const EMPTY: SchoolForm = {
  code: '',
  name: '',
  schoolType: 'primary',
  address: '',
  phone: '',
  email: '',
  adminEmail: '',
  adminFirstName: '',
  adminLastName: '',
};

function CreateSchoolDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (label: string, temporaryPassword: string | null) => void;
}) {
  const toast = useToast();
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SchoolForm>({ defaultValues: EMPTY });

  useEffect(() => {
    if (open) reset(EMPTY);
  }, [open, reset]);

  const onSubmit = async (v: SchoolForm) => {
    try {
      const res = await platformService.createSchool({
        code: v.code.trim(),
        name: v.name.trim(),
        schoolType: v.schoolType,
        address: v.address.trim() || undefined,
        phone: v.phone.trim() || undefined,
        email: v.email.trim() || undefined,
        admin: { email: v.adminEmail.trim(), firstName: v.adminFirstName.trim(), lastName: v.adminLastName.trim() },
      });
      onCreated(
        `${v.adminFirstName.trim()} ${v.adminLastName.trim()} (${v.adminEmail.trim()}), administrator of ${v.name.trim()}`,
        (res && res.temporaryPassword) || null,
      );
    } catch (e) {
      const err = toApiError(e);
      // Map nested admin.* paths onto the flat form fields.
      err.details.forEach((d) => {
        const map: Record<string, keyof SchoolForm> = {
          'admin.email': 'adminEmail',
          'admin.firstName': 'adminFirstName',
          'admin.lastName': 'adminLastName',
        };
        if (map[d.path]) setError(map[d.path], { type: 'server', message: d.message });
      });
      const matched =
        applyApiErrors<SchoolForm>(err, setError, ['code', 'name', 'schoolType', 'address', 'phone', 'email']) ||
        err.details.some((d) => d.path.indexOf('admin.') === 0);
      if (!matched) toast.error(err);
    }
  };

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="md" fullWidth aria-labelledby="school-dialog-title">
      <form noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="school-dialog-title">New school</DialogTitle>
        <DialogContent dividers>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={4}>
              <TextField label="School code" required {...muiField(register, 'code', { required: 'Code is required.' })} {...fieldState(errors.code)} />
            </Grid>
            <Grid item xs={12} sm={8}>
              <TextField label="School name" required {...muiField(register, 'name', { required: 'Name is required.' })} {...fieldState(errors.name)} />
            </Grid>
            <Grid item xs={12} sm={4}>
              <Controller
                name="schoolType"
                control={control}
                rules={{ required: 'Choose a type.' }}
                render={({ field }) => (
                  <TextField select label="School type" id="school-type" required {...field} {...fieldState(errors.schoolType)}>
                    {SCHOOL_TYPES.map((t) => (
                      <MenuItem key={t} value={t}>
                        {humanize(t)}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
            <Grid item xs={12} sm={4}>
              <TextField label="Phone" type="tel" {...muiField(register, 'phone')} {...fieldState(errors.phone)} />
            </Grid>
            <Grid item xs={12} sm={4}>
              <TextField
                label="School email"
                type="email"
                {...muiField(register, 'email', { validate: (v) => !v || EMAIL_PATTERN.test(v.trim()) || 'Enter a valid email address.' })}
                {...fieldState(errors.email)}
              />
            </Grid>
            <Grid item xs={12}>
              <TextField label="Address" multiline minRows={2} {...muiField(register, 'address')} {...fieldState(errors.address)} />
            </Grid>
            <Grid item xs={12}>
              <Divider sx={{ my: 1 }} />
              <Typography variant="subtitle2" component="h3">
                First administrator
              </Typography>
              <Typography variant="caption" color="text.secondary">
                A school administrator account is created with a temporary password, shown once after saving.
              </Typography>
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                label="First name"
                required
                {...muiField(register, 'adminFirstName', { required: 'First name is required.' })}
                {...fieldState(errors.adminFirstName)}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                label="Last name"
                required
                {...muiField(register, 'adminLastName', { required: 'Last name is required.' })}
                {...fieldState(errors.adminLastName)}
              />
            </Grid>
            <Grid item xs={12}>
              <TextField
                label="Administrator email"
                type="email"
                required
                {...muiField(register, 'adminEmail', {
                  required: 'Email is required.',
                  pattern: { value: EMAIL_PATTERN, message: 'Enter a valid email address.' },
                })}
                {...fieldState(errors.adminEmail)}
              />
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <LoadingButton type="submit" variant="contained" loading={isSubmitting}>
            Create school
          </LoadingButton>
        </DialogActions>
      </form>
    </Dialog>
  );
}
