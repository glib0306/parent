import React, { useEffect, useState } from 'react';
import NextLink from 'next/link';
import { Controller, useForm } from 'react-hook-form';
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Grid,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import PersonAddAlt1Outlined from '@mui/icons-material/PersonAddAlt1Outlined';
import LinkOutlined from '@mui/icons-material/LinkOutlined';
import type { CreatedAccount, Department, EmploymentStatus, Paged, ParentListItem, Student, TeacherListItem } from '@/interfaces';
import { EMPLOYMENT_STATUSES } from '@/interfaces';
import StatusChip from '@/components/StatusChip';
import { schoolService } from '@/services/school';
import PageHeader from '@/components/PageHeader';
import DataTable, { Column } from '@/components/DataTable';
import LoadingButton from '@/components/LoadingButton';
import StudentPicker from '@/components/StudentPicker';
import TempPasswordDialog from '@/components/TempPasswordDialog';
import { useApi } from '@/hooks/useApi';
import { useDebounce } from '@/hooks/useDebounce';
import { useSections } from '@/hooks/useSections';
import { useToast } from '@/contexts/ToastContext';
import { parentService, teacherService } from '@/services/people';
import { academicService } from '@/services/academics';
import { toApiError } from '@/services/api';
import { applyApiErrors, fieldState, muiField } from '@/utils/forms';
import { EMAIL_PATTERN } from '@/utils/validation';
import { fullName, humanize } from '@/utils/format';

const RELATIONSHIPS = ['mother', 'father', 'guardian', 'grandparent', 'sibling', 'other'];

export default function PeoplePage() {
  const [tab, setTab] = useState<'teachers' | 'parents'>('teachers');
  const [created, setCreated] = useState<{ label: string; account: CreatedAccount } | null>(null);

  return (
    <>
      <PageHeader title="People" subtitle="Create teacher and parent accounts and link parents to students." />
      <Paper variant="outlined" sx={{ mb: 3 }}>
        <Tabs value={tab} onChange={(_e, v) => setTab(v)} aria-label="People sections">
          <Tab value="teachers" label="Teachers" />
          <Tab value="parents" label="Parents / guardians" />
        </Tabs>
      </Paper>
      {tab === 'teachers' ? (
        <TeachersTab onCreated={(label, account) => setCreated({ label, account })} />
      ) : (
        <ParentsTab onCreated={(label, account) => setCreated({ label, account })} />
      )}
      <TempPasswordDialog
        open={Boolean(created)}
        accountLabel={created ? created.label : ''}
        temporaryPassword={created ? created.account.temporaryPassword : null}
        onClose={() => setCreated(null)}
      />
    </>
  );
}

/* ================================================================ */

function TeachersTab({ onCreated }: { onCreated: (label: string, a: CreatedAccount) => void }) {
  const [search, setSearch] = useState('');
  const q = useDebounce(search);
  const list = useApi<TeacherListItem[]>(() => teacherService.list(q || undefined), [q]);
  const [createOpen, setCreateOpen] = useState(false);
  const [assigning, setAssigning] = useState<TeacherListItem | null>(null);
  const [editing, setEditing] = useState<TeacherListItem | null>(null);

  const columns: Column<TeacherListItem>[] = [
    { key: 'employeeNo', label: 'Employee no.', render: (t) => t.employeeNo || '—' },
    { key: 'name', label: 'Name', sortable: true, value: (t) => fullName(t), render: (t) => fullName(t) },
    { key: 'email', label: 'Email', render: (t) => t.email || '—' },
    { key: 'phone', label: 'Phone', hideOnMobile: true, render: (t) => t.phone || '—' },
    { key: 'departmentName', label: 'Department', hideOnMobile: true, render: (t) => t.departmentName || '—' },
    {
      key: 'employmentStatus',
      label: 'Status',
      sortable: true,
      value: (t) => t.employmentStatus || '',
      render: (t) => (t.employmentStatus ? <StatusChip status={t.employmentStatus} label={humanize(t.employmentStatus)} /> : '—'),
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (t) => (
        <Stack direction="row" spacing={1} justifyContent="flex-end">
          <NextLink href={`/admin/teachers/${t.id}`} passHref>
            <Button size="small" component="a">
              Dashboard
            </Button>
          </NextLink>
          <Button size="small" onClick={() => setEditing(t)}>
            Edit
          </Button>
          <Button size="small" variant="outlined" onClick={() => setAssigning(t)}>
            Assign class
          </Button>
        </Stack>
      ),
    },
  ];

  return (
    <>
      <Stack direction="row" justifyContent="flex-end" sx={{ mb: 2 }}>
        <Button variant="contained" startIcon={<PersonAddAlt1Outlined />} onClick={() => setCreateOpen(true)}>
          Create teacher
        </Button>
      </Stack>
      <DataTable
        ariaLabel="Teachers"
        columns={columns}
        rows={list.data || []}
        rowKey={(t) => t.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        searchable
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search teachers"
        emptyTitle="No teachers found"
      />
      <CreateTeacherDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(label, account) => {
          setCreateOpen(false);
          list.reload();
          onCreated(label, account);
        }}
      />
      <AssignDialog teacher={assigning} onClose={() => setAssigning(null)} />
      <EditTeacherDialog
        teacher={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          list.reload();
        }}
      />
    </>
  );
}

interface EditTeacherForm {
  phone: string;
  departmentId: number | '';
  qualification: string;
  employmentStatus: EmploymentStatus;
}

const LEAVING: EmploymentStatus[] = ['resigned', 'retired', 'terminated'];

function EditTeacherDialog({ teacher, onClose, onSaved }: { teacher: TeacherListItem | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const departments = useApi<Department[]>(() => schoolService.departments(), [], Boolean(teacher));
  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<EditTeacherForm>({ defaultValues: { phone: '', departmentId: '', qualification: '', employmentStatus: 'active' } });
  const status = watch('employmentStatus');

  useEffect(() => {
    if (teacher) {
      reset({
        phone: teacher.phone || '',
        departmentId: teacher.departmentId || '',
        qualification: teacher.qualification || '',
        employmentStatus: (teacher.employmentStatus as EmploymentStatus) || 'active',
      });
    }
  }, [teacher, reset]);

  const onSubmit = async (v: EditTeacherForm) => {
    if (!teacher) return;
    try {
      await teacherService.update(teacher.id, {
        phone: v.phone.trim(),
        departmentId: v.departmentId === '' ? null : Number(v.departmentId),
        qualification: v.qualification.trim(),
        employmentStatus: v.employmentStatus,
      });
      toast.success(`${fullName(teacher)} updated.`);
      onSaved();
    } catch (e) {
      const err = toApiError(e);
      if (!applyApiErrors<EditTeacherForm>(err, setError, ['phone', 'departmentId', 'qualification', 'employmentStatus'])) toast.error(err);
    }
  };

  const leaving = LEAVING.indexOf(status) !== -1 && LEAVING.indexOf((teacher && teacher.employmentStatus) as EmploymentStatus) === -1;
  const returning = LEAVING.indexOf(status) === -1 && LEAVING.indexOf((teacher && teacher.employmentStatus) as EmploymentStatus) !== -1;

  return (
    <Dialog open={Boolean(teacher)} onClose={isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="edit-teacher-title">
      <form noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="edit-teacher-title">Edit {teacher ? fullName(teacher) : 'teacher'}</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {teacher ? `${teacher.email || ''}${teacher.employeeNo ? ` · ${teacher.employeeNo}` : ''}` : ''}
          </Typography>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6}>
              <TextField label="Phone" type="tel" inputProps={{ maxLength: 40 }} {...muiField(register, 'phone')} {...fieldState(errors.phone)} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <Controller
                name="departmentId"
                control={control}
                render={({ field }) => (
                  <TextField
                    select
                    label="Department"
                    id="edit-teacher-department"
                    {...field}
                    onChange={(e) => field.onChange(e.target.value === '' ? '' : Number(e.target.value))}
                    {...fieldState(errors.departmentId)}
                  >
                    <MenuItem value="">No department</MenuItem>
                    {(departments.data || []).map((d) => (
                      <MenuItem key={d.id} value={d.id}>
                        {d.name}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
            <Grid item xs={12}>
              <TextField label="Qualification" inputProps={{ maxLength: 191 }} {...muiField(register, 'qualification')} {...fieldState(errors.qualification)} />
            </Grid>
            <Grid item xs={12}>
              <Controller
                name="employmentStatus"
                control={control}
                render={({ field }) => (
                  <TextField select label="Employment status" id="edit-teacher-status" {...field}>
                    {EMPLOYMENT_STATUSES.map((s) => (
                      <MenuItem key={s} value={s}>
                        {humanize(s)}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
          </Grid>
          {returning && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
              The sign-in account stays inactive. Reactivate it under School admin, Users.
            </Typography>
          )}
          {leaving && (
            <Typography variant="body2" color="error" sx={{ mt: 2 }}>
              Saving this status deactivates the teacher&apos;s account and signs them out everywhere.
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <LoadingButton type="submit" variant="contained" loading={isSubmitting}>
            Save changes
          </LoadingButton>
        </DialogActions>
      </form>
    </Dialog>
  );
}

interface TeacherForm {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  employeeNo: string;
  qualification: string;
}

function CreateTeacherDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (label: string, a: CreatedAccount) => void;
}) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<TeacherForm>({ defaultValues: { firstName: '', lastName: '', email: '', phone: '', employeeNo: '', qualification: '' } });

  useEffect(() => {
    if (open) reset();
  }, [open, reset]);

  const onSubmit = async (v: TeacherForm) => {
    try {
      const account = await teacherService.create({
        firstName: v.firstName.trim(),
        lastName: v.lastName.trim(),
        email: v.email.trim(),
        phone: v.phone.trim() || undefined,
        employeeNo: v.employeeNo.trim() || undefined,
        qualification: v.qualification.trim() || undefined,
      });
      onCreated(`${v.firstName} ${v.lastName} (${v.email})`, account);
    } catch (e) {
      const err = toApiError(e);
      if (err.code === 'CONFLICT') setError('email', { type: 'server', message: err.message || 'This email is already registered.' });
      else if (!applyApiErrors<TeacherForm>(err, setError, ['firstName', 'lastName', 'email', 'phone', 'employeeNo', 'qualification'])) toast.error(err);
    }
  };

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="create-teacher-title">
      <form noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="create-teacher-title">Create teacher</DialogTitle>
        <DialogContent dividers>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6}>
              <TextField label="First name" required {...muiField(register, 'firstName', { required: 'First name is required.' })} {...fieldState(errors.firstName)} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField label="Last name" required {...muiField(register, 'lastName', { required: 'Last name is required.' })} {...fieldState(errors.lastName)} />
            </Grid>
            <Grid item xs={12}>
              <TextField
                label="Email"
                type="email"
                required
                {...muiField(register, 'email', {
                  required: 'Email is required.',
                  pattern: { value: EMAIL_PATTERN, message: 'Enter a valid email address.' },
                })}
                {...fieldState(errors.email, 'Used to sign in.')}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField label="Phone" type="tel" {...muiField(register, 'phone')} {...fieldState(errors.phone)} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField label="Employee number" {...muiField(register, 'employeeNo')} {...fieldState(errors.employeeNo, 'Optional')} />
            </Grid>
            <Grid item xs={12}>
              <TextField label="Qualification" {...muiField(register, 'qualification')} {...fieldState(errors.qualification)} />
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <LoadingButton type="submit" variant="contained" loading={isSubmitting}>
            Create teacher
          </LoadingButton>
        </DialogActions>
      </form>
    </Dialog>
  );
}

function AssignDialog({ teacher, onClose }: { teacher: TeacherListItem | null; onClose: () => void }) {
  const toast = useToast();
  const { sections } = useSections();
  const subjects = useApi(() => academicService.subjects(), [], Boolean(teacher));
  const [sectionId, setSectionId] = useState<number | ''>('');
  const [subjectId, setSubjectId] = useState<number | ''>('');
  const [isClassTeacher, setIsClassTeacher] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSectionId('');
    setSubjectId('');
    setIsClassTeacher(false);
  }, [teacher]);

  const submit = async () => {
    if (!teacher || sectionId === '') return;
    setBusy(true);
    try {
      await teacherService.assign(teacher.id, {
        classSectionId: Number(sectionId),
        subjectId: subjectId === '' ? undefined : Number(subjectId),
        isClassTeacher,
      });
      toast.success(`${fullName(teacher)} assigned.`);
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(teacher)} onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth aria-labelledby="assign-title">
      <DialogTitle id="assign-title">Assign {teacher ? fullName(teacher) : ''}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <TextField select label="Class / section" id="assign-section" required value={sectionId} onChange={(e) => setSectionId(Number(e.target.value))}>
            {sections.map((s) => (
              <MenuItem key={s.classSectionId} value={s.classSectionId}>
                {s.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField select label="Subject" id="assign-subject" value={subjectId} onChange={(e) => setSubjectId(e.target.value === '' ? '' : Number(e.target.value))}>
            <MenuItem value="">None (e.g. class teacher only)</MenuItem>
            {(subjects.data || []).map((s) => (
              <MenuItem key={s.id} value={s.id}>
                {s.name}
              </MenuItem>
            ))}
          </TextField>
          <FormControlLabel control={<Checkbox checked={isClassTeacher} onChange={(e) => setIsClassTeacher(e.target.checked)} />} label="Class teacher for this section" />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" onClick={submit} loading={busy} disabled={sectionId === ''}>
          Assign
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}

/* ================================================================ */

function ParentsTab({ onCreated }: { onCreated: (label: string, a: CreatedAccount) => void }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const q = useDebounce(search);
  useEffect(() => setPage(1), [q, pageSize]);
  const list = useApi<Paged<ParentListItem>>(() => parentService.list({ search: q || undefined, page, pageSize }), [q, page, pageSize]);
  const [createOpen, setCreateOpen] = useState(false);
  const [linking, setLinking] = useState<ParentListItem | null>(null);

  const columns: Column<ParentListItem>[] = [
    { key: 'name', label: 'Name', render: (p) => fullName(p) },
    { key: 'email', label: 'Email', render: (p) => p.email || '—' },
    { key: 'phone', label: 'Phone', hideOnMobile: true, render: (p) => p.phone || '—' },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (p) => (
        <Stack direction="row" spacing={1} justifyContent="flex-end">
          {p.children !== 0 && (
            <NextLink href={`/admin/parents/${p.id}`} passHref>
              <Button size="small" component="a">
                Dashboard
              </Button>
            </NextLink>
          )}
          <Button size="small" variant="outlined" startIcon={<LinkOutlined />} onClick={() => setLinking(p)}>
            Link child
          </Button>
        </Stack>
      ),
    },
  ];

  return (
    <>
      <Stack direction="row" justifyContent="flex-end" sx={{ mb: 2 }}>
        <Button variant="contained" startIcon={<PersonAddAlt1Outlined />} onClick={() => setCreateOpen(true)}>
          Create parent
        </Button>
      </Stack>
      <DataTable
        ariaLabel="Parents"
        columns={columns}
        rows={list.data ? list.data.data : []}
        rowKey={(p) => p.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        searchable
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search parents"
        pagination={{
          page,
          pageSize,
          total: list.data ? list.data.meta.total : 0,
          onPageChange: setPage,
          onPageSizeChange: setPageSize,
        }}
        emptyTitle="No parents found"
      />
      <CreateParentDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(label, account) => {
          setCreateOpen(false);
          list.reload();
          onCreated(label, account);
        }}
      />
      <LinkChildDialog parent={linking} onClose={() => setLinking(null)} />
    </>
  );
}

interface ParentForm {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  occupation: string;
  relationship: string;
  isPrimary: boolean;
}

function CreateParentDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (label: string, a: CreatedAccount) => void;
}) {
  const toast = useToast();
  const [student, setStudent] = useState<Student | null>(null);
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ParentForm>({
    defaultValues: { firstName: '', lastName: '', email: '', phone: '', occupation: '', relationship: 'guardian', isPrimary: true },
  });

  useEffect(() => {
    if (open) {
      reset();
      setStudent(null);
    }
  }, [open, reset]);

  const onSubmit = async (v: ParentForm) => {
    try {
      const account = await parentService.create({
        firstName: v.firstName.trim(),
        lastName: v.lastName.trim(),
        email: v.email.trim(),
        phone: v.phone.trim() || undefined,
        occupation: v.occupation.trim() || undefined,
        students: student ? [{ studentId: student.id, relationship: v.relationship, isPrimary: v.isPrimary }] : undefined,
      });
      onCreated(`${v.firstName} ${v.lastName} (${v.email})`, account);
    } catch (e) {
      const err = toApiError(e);
      if (err.code === 'CONFLICT') setError('email', { type: 'server', message: err.message || 'This email is already registered.' });
      else if (!applyApiErrors<ParentForm>(err, setError, ['firstName', 'lastName', 'email', 'phone', 'occupation'])) toast.error(err);
    }
  };

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="create-parent-title">
      <form noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="create-parent-title">Create parent / guardian</DialogTitle>
        <DialogContent dividers>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6}>
              <TextField label="First name" required {...muiField(register, 'firstName', { required: 'First name is required.' })} {...fieldState(errors.firstName)} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField label="Last name" required {...muiField(register, 'lastName', { required: 'Last name is required.' })} {...fieldState(errors.lastName)} />
            </Grid>
            <Grid item xs={12}>
              <TextField
                label="Email"
                type="email"
                required
                {...muiField(register, 'email', {
                  required: 'Email is required.',
                  pattern: { value: EMAIL_PATTERN, message: 'Enter a valid email address.' },
                })}
                {...fieldState(errors.email, 'Used to sign in.')}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField label="Phone" type="tel" {...muiField(register, 'phone')} {...fieldState(errors.phone)} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField label="Occupation" {...muiField(register, 'occupation')} {...fieldState(errors.occupation)} />
            </Grid>
            <Grid item xs={12}>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                Link to a student (optional)
              </Typography>
              <StudentPicker value={student} onChange={setStudent} id="parent-student" />
            </Grid>
            {student && (
              <>
                <Grid item xs={12} sm={6}>
                  <Controller
                    name="relationship"
                    control={control}
                    render={({ field }) => (
                      <TextField select label="Relationship" id="parent-relationship" required {...field}>
                        {RELATIONSHIPS.map((r) => (
                          <MenuItem key={r} value={r}>
                            {r.charAt(0).toUpperCase() + r.slice(1)}
                          </MenuItem>
                        ))}
                      </TextField>
                    )}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <Controller
                    name="isPrimary"
                    control={control}
                    render={({ field }) => (
                      <FormControlLabel
                        control={<Checkbox checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />}
                        label="Primary guardian"
                      />
                    )}
                  />
                </Grid>
              </>
            )}
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <LoadingButton type="submit" variant="contained" loading={isSubmitting}>
            Create parent
          </LoadingButton>
        </DialogActions>
      </form>
    </Dialog>
  );
}

function LinkChildDialog({ parent, onClose }: { parent: ParentListItem | null; onClose: () => void }) {
  const toast = useToast();
  const [student, setStudent] = useState<Student | null>(null);
  const [relationship, setRelationship] = useState('guardian');
  const [isPrimary, setIsPrimary] = useState(false);
  const [isEmergency, setIsEmergency] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setStudent(null);
    setRelationship('guardian');
    setIsPrimary(false);
    setIsEmergency(false);
  }, [parent]);

  const submit = async () => {
    if (!parent || !student) return;
    setBusy(true);
    try {
      await parentService.linkChild(parent.id, { studentId: student.id, relationship, isPrimary, isEmergencyContact: isEmergency });
      toast.success(`${fullName(student)} linked to ${fullName(parent)}.`);
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(parent)} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="link-child-title">
      <DialogTitle id="link-child-title">Link a child to {parent ? fullName(parent) : ''}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <StudentPicker value={student} onChange={setStudent} id="link-student" required />
          <TextField select label="Relationship" id="link-relationship" required value={relationship} onChange={(e) => setRelationship(e.target.value)}>
            {RELATIONSHIPS.map((r) => (
              <MenuItem key={r} value={r}>
                {r.charAt(0).toUpperCase() + r.slice(1)}
              </MenuItem>
            ))}
          </TextField>
          <Stack direction="row" spacing={2}>
            <FormControlLabel control={<Checkbox checked={isPrimary} onChange={(e) => setIsPrimary(e.target.checked)} />} label="Primary guardian" />
            <FormControlLabel control={<Checkbox checked={isEmergency} onChange={(e) => setIsEmergency(e.target.checked)} />} label="Emergency contact" />
          </Stack>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" onClick={submit} loading={busy} disabled={!student}>
          Link child
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}
