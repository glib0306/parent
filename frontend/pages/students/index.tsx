import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { Controller, useForm } from 'react-hook-form';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  Grid,
  InputLabel,
  Menu,
  MenuItem,
  Select,
  Stack,
  TextField,
} from '@mui/material';
import PersonAddAlt1Outlined from '@mui/icons-material/PersonAddAlt1Outlined';
import FileUploadOutlined from '@mui/icons-material/FileUploadOutlined';
import FileDownloadOutlined from '@mui/icons-material/FileDownloadOutlined';
import ImportStudentsDialog from '@/components/students/ImportStudentsDialog';
import type { CreateStudentRequest, Paged, Student } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import DataTable, { Column } from '@/components/DataTable';
import StatusChip from '@/components/StatusChip';
import LoadingButton from '@/components/LoadingButton';
import { useApi } from '@/hooks/useApi';
import { useDebounce } from '@/hooks/useDebounce';
import { useSections } from '@/hooks/useSections';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { studentService } from '@/services/students';
import { toApiError } from '@/services/api';
import { applyApiErrors, fieldState, muiField } from '@/utils/forms';
import { formatDate, fullName } from '@/utils/format';
import { PEOPLE_MANAGER_ROLES } from '@/utils/roles';

/** Student statuses are not enumerated in API.md; these are the common values. */
const STATUS_OPTIONS = ['active', 'inactive', 'graduated', 'transferred', 'withdrawn'];

export default function StudentsPage() {
  const router = useRouter();
  const { hasRole, hasPermission } = useAuth();
  const toast = useToast();
  const canCreate = hasRole(...PEOPLE_MANAGER_ROLES);
  const canManage = hasPermission('students.manage');
  const [importOpen, setImportOpen] = useState(false);
  const [exportAnchor, setExportAnchor] = useState<HTMLElement | null>(null);
  const [exporting, setExporting] = useState(false);

  const exportAs = async (format: 'csv' | 'xlsx') => {
    setExportAnchor(null);
    setExporting(true);
    try {
      await studentService.export(format);
    } catch (e) {
      toast.error(e);
    } finally {
      setExporting(false);
    }
  };
  const { sections } = useSections();

  const [search, setSearch] = useState('');
  const [sectionId, setSectionId] = useState<number | ''>('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [dialogOpen, setDialogOpen] = useState(false);
  const q = useDebounce(search);

  // Allow deep-links like /students?classSectionId=3 (from the teacher dashboard).
  useEffect(() => {
    if (!router.isReady) return;
    const sid = Number(router.query.classSectionId);
    if (sid) setSectionId(sid);
  }, [router.isReady, router.query.classSectionId]);

  useEffect(() => setPage(1), [q, sectionId, status, pageSize]);

  const list = useApi<Paged<Student>>(
    () =>
      studentService.list({
        search: q || undefined,
        classSectionId: sectionId || undefined,
        status: status || undefined,
        page,
        pageSize,
      }),
    [q, sectionId, status, page, pageSize],
    router.isReady,
  );

  const columns: Column<Student>[] = [
    { key: 'studentNo', label: 'Student no.', sortable: true },
    { key: 'name', label: 'Name', sortable: true, value: (s) => fullName(s), render: (s) => fullName(s) },
    {
      key: 'class',
      label: 'Class',
      value: (s) => `${s.className || ''} ${s.sectionName || ''}`,
      render: (s) => (s.className ? `${s.className}${s.sectionName ? ` - ${s.sectionName}` : ''}` : '—'),
    },
    { key: 'gender', label: 'Gender', hideOnMobile: true, render: (s) => s.gender || '—' },
    { key: 'admissionDate', label: 'Admitted', hideOnMobile: true, render: (s) => formatDate(s.admissionDate) },
    { key: 'status', label: 'Status', render: (s) => <StatusChip status={s.status} /> },
  ];

  return (
    <>
      <PageHeader
        title="Students"
        subtitle="Search and filter student records."
        actions={
          canCreate || canManage ? (
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              {canManage && (
                <>
                  <LoadingButton
                    variant="outlined"
                    startIcon={<FileDownloadOutlined />}
                    loading={exporting}
                    onClick={(e: React.MouseEvent<HTMLButtonElement>) => setExportAnchor(e.currentTarget)}
                    aria-haspopup="menu"
                  >
                    Export
                  </LoadingButton>
                  <Menu anchorEl={exportAnchor} open={Boolean(exportAnchor)} onClose={() => setExportAnchor(null)}>
                    <MenuItem onClick={() => exportAs('xlsx')}>Excel (.xlsx)</MenuItem>
                    <MenuItem onClick={() => exportAs('csv')}>CSV (.csv)</MenuItem>
                  </Menu>
                  <Button variant="outlined" startIcon={<FileUploadOutlined />} onClick={() => setImportOpen(true)}>
                    Import
                  </Button>
                </>
              )}
              {canCreate && (
                <Button variant="contained" startIcon={<PersonAddAlt1Outlined />} onClick={() => setDialogOpen(true)}>
                  Add student
                </Button>
              )}
            </Stack>
          ) : undefined
        }
      />
      <DataTable
        ariaLabel="Students"
        columns={columns}
        rows={list.data ? list.data.data : []}
        rowKey={(s) => s.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        searchable
        searchPlaceholder="Search by name or student no."
        searchValue={search}
        onSearchChange={setSearch}
        onRowClick={(s) => router.push(`/students/${s.id}`)}
        pagination={{
          page,
          pageSize,
          total: list.data ? list.data.meta.total : 0,
          onPageChange: setPage,
          onPageSizeChange: setPageSize,
        }}
        toolbar={
          <>
            <FormControl sx={{ minWidth: 200 }}>
              <InputLabel id="filter-section-label">Class / section</InputLabel>
              <Select
                labelId="filter-section-label"
                label="Class / section"
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value === '' ? '' : Number(e.target.value))}
              >
                <MenuItem value="">All sections</MenuItem>
                {sections.map((s) => (
                  <MenuItem key={s.classSectionId} value={s.classSectionId}>
                    {s.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl sx={{ minWidth: 160 }}>
              <InputLabel id="filter-status-label">Status</InputLabel>
              <Select labelId="filter-status-label" label="Status" value={status} onChange={(e) => setStatus(String(e.target.value))}>
                <MenuItem value="">Any status</MenuItem>
                {STATUS_OPTIONS.map((s) => (
                  <MenuItem key={s} value={s}>
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </>
        }
      />
      {canCreate && (
        <AddStudentDialog
          open={dialogOpen}
          sections={sections.map((s) => ({ id: s.classSectionId, label: s.label }))}
          onClose={() => setDialogOpen(false)}
          onCreated={(s) => {
            setDialogOpen(false);
            toast.success(`Student ${fullName(s)} created (${s.studentNo}).`);
            list.reload();
          }}
        />
      )}
      {canManage && <ImportStudentsDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={list.reload} />}
    </>
  );
}

interface AddForm {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: string;
  admissionDate: string;
  classSectionId: number | '';
  studentNo: string;
}

function AddStudentDialog({
  open,
  sections,
  onClose,
  onCreated,
}: {
  open: boolean;
  sections: { id: number; label: string }[];
  onClose: () => void;
  onCreated: (s: Student) => void;
}) {
  const toast = useToast();
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<AddForm>({
    defaultValues: { firstName: '', lastName: '', dateOfBirth: '', gender: '', admissionDate: '', classSectionId: '', studentNo: '' },
  });

  useEffect(() => {
    if (open) reset();
  }, [open, reset]);

  const onSubmit = async (v: AddForm) => {
    const body: CreateStudentRequest = {
      firstName: v.firstName.trim(),
      lastName: v.lastName.trim(),
      dateOfBirth: v.dateOfBirth || undefined,
      gender: v.gender || undefined,
      admissionDate: v.admissionDate || undefined,
      classSectionId: v.classSectionId === '' ? undefined : Number(v.classSectionId),
      studentNo: v.studentNo.trim() || undefined,
    };
    try {
      const s = await studentService.create(body);
      onCreated(s);
    } catch (e) {
      const err = toApiError(e);
      if (!applyApiErrors<AddForm>(err, setError, Object.keys(body))) toast.error(err);
    }
  };

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="add-student-title">
      <form noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="add-student-title">Add student</DialogTitle>
        <DialogContent dividers>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6}>
              <TextField
                label="First name"
                required
                {...muiField(register, 'firstName', { required: 'First name is required.' })}
                {...fieldState(errors.firstName)}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                label="Last name"
                required
                {...muiField(register, 'lastName', { required: 'Last name is required.' })}
                {...fieldState(errors.lastName)}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                label="Date of birth"
                type="date"
                InputLabelProps={{ shrink: true }}
                {...muiField(register, 'dateOfBirth')}
                {...fieldState(errors.dateOfBirth)}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <Controller
                name="gender"
                control={control}
                render={({ field }) => (
                  <TextField select label="Gender" id="field-gender" {...field}>
                    <MenuItem value="">Not specified</MenuItem>
                    <MenuItem value="male">Male</MenuItem>
                    <MenuItem value="female">Female</MenuItem>
                    <MenuItem value="other">Other</MenuItem>
                  </TextField>
                )}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                label="Admission date"
                type="date"
                InputLabelProps={{ shrink: true }}
                {...muiField(register, 'admissionDate')}
                {...fieldState(errors.admissionDate)}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <Controller
                name="classSectionId"
                control={control}
                render={({ field }) => (
                  <TextField select label="Class / section" id="field-classSectionId" {...field} {...fieldState(errors.classSectionId)}>
                    <MenuItem value="">Not enrolled yet</MenuItem>
                    {sections.map((s) => (
                      <MenuItem key={s.id} value={s.id}>
                        {s.label}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
            <Grid item xs={12}>
              <TextField
                label="Student number"
                {...muiField(register, 'studentNo')}
                {...fieldState(errors.studentNo, 'Leave blank to auto-generate.')}
              />
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <LoadingButton type="submit" variant="contained" loading={isSubmitting}>
            Create student
          </LoadingButton>
        </DialogActions>
      </form>
    </Dialog>
  );
}
