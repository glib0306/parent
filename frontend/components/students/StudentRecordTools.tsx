import React, { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardActions,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  Grid,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import MoreVertOutlined from '@mui/icons-material/MoreVertOutlined';
import PictureAsPdfOutlined from '@mui/icons-material/PictureAsPdfOutlined';
import DataObjectOutlined from '@mui/icons-material/DataObjectOutlined';
import PersonOffOutlined from '@mui/icons-material/PersonOffOutlined';
import type {
  FileRef,
  PortfolioItem,
  PortfolioItemType,
  PortfolioStatus,
  Student,
  StudentDocument,
  Subject,
  TermComparison,
} from '@/interfaces';
import { PORTFOLIO_ITEM_TYPES } from '@/interfaces';
import SectionCard from '@/components/SectionCard';
import StatusChip from '@/components/StatusChip';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import LoadingButton from '@/components/LoadingButton';
import AttachmentList from '@/components/AttachmentList';
import FileAttachmentsField, { FileUploadButton } from '@/components/FileUpload';
import { useApi } from '@/hooks/useApi';
import { useSections } from '@/hooks/useSections';
import { useFileObjectUrl } from '@/hooks/useFileObjectUrl';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { portfolioService, studentService } from '@/services/students';
import { academicService } from '@/services/academics';
import { IMAGE_EXTENSIONS } from '@/services/files';
import { toApiError } from '@/services/api';
import { applyApiErrors, fieldState, muiField } from '@/utils/forms';
import { formatDate, formatDateTime, formatPercent, fullName, humanize, initials } from '@/utils/format';
import { STAFF_ROLES } from '@/utils/roles';

export const STUDENT_STATUSES = ['active', 'inactive', 'graduated', 'transferred', 'withdrawn', 'suspended'];
const GENDERS = ['male', 'female', 'other'];
const DOCUMENT_TYPES = ['birth_certificate', 'medical', 'transfer_certificate', 'id_document', 'consent_form', 'other'];

/** True once the record has been anonymised (personal data removed). */
export const isAnonymized = (s: Student) => s.studentNo.indexOf('ANON-') === 0;

/* ------------------------------------------------------------------ */
/* Photo                                                               */
/* ------------------------------------------------------------------ */

export function StudentPhoto({ student, canManage, onChanged }: { student: Student; canManage: boolean; onChanged: () => void }) {
  const url = useFileObjectUrl(student.photoFileId);
  const toast = useToast();
  const [saving, setSaving] = useState(false);

  const save = async (file: FileRef) => {
    setSaving(true);
    try {
      await studentService.setPhoto(student.id, file.id);
      toast.success('Photo updated.');
      onChanged();
    } catch (e) {
      toast.error(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack direction="row" spacing={2} alignItems="center">
      <Avatar src={url || undefined} alt={`Photo of ${fullName(student)}`} sx={{ width: 88, height: 88, fontSize: 30 }}>
        {initials(fullName(student))}
      </Avatar>
      {canManage && !isAnonymized(student) && (
        <Box>
          <FileUploadButton
            id={`student-photo-${student.id}`}
            category="student_photo"
            extensions={IMAGE_EXTENSIONS}
            label={student.photoFileId ? 'Change photo' : 'Add photo'}
            size="small"
            disabled={saving}
            onUploaded={save}
          />
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
            PNG, JPG, GIF or WebP
          </Typography>
        </Box>
      )}
    </Stack>
  );
}

/* ------------------------------------------------------------------ */
/* Edit details                                                        */
/* ------------------------------------------------------------------ */

interface EditForm {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: string;
  admissionDate: string;
  status: string;
  classSectionId: number | '';
}

const toForm = (s: Student): EditForm => ({
  firstName: s.firstName,
  lastName: s.lastName,
  dateOfBirth: s.dateOfBirth ? s.dateOfBirth.slice(0, 10) : '',
  gender: s.gender || '',
  admissionDate: s.admissionDate ? s.admissionDate.slice(0, 10) : '',
  status: s.status,
  classSectionId: s.classSectionId || '',
});

export function EditStudentDialog({
  student,
  open,
  onClose,
  onSaved,
}: {
  student: Student;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { sections } = useSections();
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<EditForm>({ defaultValues: toForm(student) });

  useEffect(() => {
    if (open) reset(toForm(student));
  }, [open, student, reset]);

  const onSubmit = async (v: EditForm) => {
    try {
      await studentService.update(student.id, {
        firstName: v.firstName.trim(),
        lastName: v.lastName.trim(),
        dateOfBirth: v.dateOfBirth || null,
        gender: v.gender || null,
        admissionDate: v.admissionDate || null,
        status: v.status,
        ...(v.classSectionId && v.classSectionId !== student.classSectionId ? { classSectionId: Number(v.classSectionId) } : {}),
      });
      toast.success('Student details saved.');
      onSaved();
    } catch (e) {
      const err = toApiError(e);
      if (!applyApiErrors<EditForm>(err, setError, ['firstName', 'lastName', 'dateOfBirth', 'gender', 'admissionDate', 'status', 'classSectionId'])) {
        toast.error(err);
      }
    }
  };

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="edit-student-title">
      <form noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="edit-student-title">Edit student details</DialogTitle>
        <DialogContent dividers>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6}>
              <TextField label="First name" required {...muiField(register, 'firstName', { required: 'First name is required.' })} {...fieldState(errors.firstName)} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField label="Last name" required {...muiField(register, 'lastName', { required: 'Last name is required.' })} {...fieldState(errors.lastName)} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField label="Date of birth" type="date" InputLabelProps={{ shrink: true }} {...muiField(register, 'dateOfBirth')} {...fieldState(errors.dateOfBirth)} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <Controller
                name="gender"
                control={control}
                render={({ field }) => (
                  <TextField select label="Gender" id="edit-gender" {...field}>
                    <MenuItem value="">Not recorded</MenuItem>
                    {GENDERS.map((g) => (
                      <MenuItem key={g} value={g}>
                        {humanize(g)}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField label="Admission date" type="date" InputLabelProps={{ shrink: true }} {...muiField(register, 'admissionDate')} {...fieldState(errors.admissionDate)} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <Controller
                name="status"
                control={control}
                render={({ field }) => (
                  <TextField select label="Status" id="edit-status" required {...field} {...fieldState(errors.status)}>
                    {STUDENT_STATUSES.map((s) => (
                      <MenuItem key={s} value={s}>
                        {humanize(s)}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
            <Grid item xs={12}>
              <Controller
                name="classSectionId"
                control={control}
                render={({ field }) => (
                  <TextField
                    select
                    label="Class / section"
                    id="edit-section"
                    {...field}
                    onChange={(e) => field.onChange(e.target.value === '' ? '' : Number(e.target.value))}
                    {...fieldState(errors.classSectionId, 'Moving a student to another section is recorded as a transfer.')}
                  >
                    {!student.classSectionId && <MenuItem value="">Not enrolled</MenuItem>}
                    {sections.map((s) => (
                      <MenuItem key={s.classSectionId} value={s.classSectionId}>
                        {s.label}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
          </Grid>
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

/* ------------------------------------------------------------------ */
/* Header actions: edit, report card, data export, anonymise          */
/* ------------------------------------------------------------------ */

export function StudentActions({ student, canManage, onChanged }: { student: Student; canManage: boolean; onChanged: () => void }) {
  const toast = useToast();
  const [editOpen, setEditOpen] = useState(false);
  const [anonOpen, setAnonOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const anonymized = isAnonymized(student);

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setAnchor(null);
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Stack direction="row" spacing={1}>
      {canManage && !anonymized && (
        <Button variant="contained" startIcon={<EditOutlined />} onClick={() => setEditOpen(true)}>
          Edit details
        </Button>
      )}
      <LoadingButton
        variant="outlined"
        loading={busy === 'card'}
        startIcon={<PictureAsPdfOutlined />}
        onClick={() => run('card', () => studentService.downloadReportCard(student.id, student.studentNo))}
      >
        Report card
      </LoadingButton>
      {canManage && (
        <>
          <Button
            variant="outlined"
            aria-label="More actions"
            aria-haspopup="menu"
            onClick={(e) => setAnchor(e.currentTarget)}
            sx={{ minWidth: 0, px: 1 }}
            disabled={busy !== null}
          >
            <MoreVertOutlined />
          </Button>
          <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
            <MenuItem onClick={() => run('export', () => studentService.downloadDataExport(student.id, student.studentNo))}>
              <ListItemIcon>
                <DataObjectOutlined fontSize="small" />
              </ListItemIcon>
              <ListItemText primary="Download all data" secondary="JSON file for a data access request" />
            </MenuItem>
            {!anonymized && <Divider />}
            {!anonymized && (
              <MenuItem
                onClick={() => {
                  setAnchor(null);
                  setAnonOpen(true);
                }}
                sx={{ color: 'error.main' }}
              >
                <ListItemIcon>
                  <PersonOffOutlined fontSize="small" color="error" />
                </ListItemIcon>
                <ListItemText primary="Anonymise record" secondary="Removes personal data permanently" />
              </MenuItem>
            )}
          </Menu>
        </>
      )}
      {canManage && (
        <EditStudentDialog
          student={student}
          open={editOpen}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false);
            onChanged();
          }}
        />
      )}
      {canManage && (
        <AnonymizeDialog
          student={student}
          open={anonOpen}
          onClose={() => setAnonOpen(false)}
          onDone={() => {
            setAnonOpen(false);
            onChanged();
          }}
        />
      )}
    </Stack>
  );
}

function AnonymizeDialog({ student, open, onClose, onDone }: { student: Student; open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setValue('');
      setErrorText(null);
    }
  }, [open]);

  const confirm = async () => {
    setBusy(true);
    setErrorText(null);
    try {
      await studentService.anonymize(student.id, value.trim());
      toast.success('The record was anonymised.');
      onDone();
    } catch (e) {
      setErrorText(toApiError(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="anon-title">
      <DialogTitle id="anon-title">Anonymise {fullName(student)}</DialogTitle>
      <DialogContent dividers>
        <Alert severity="warning" sx={{ mb: 2 }}>
          This cannot be undone. Download the student&apos;s data first if the family asked for a copy.
        </Alert>
        <DialogContentText component="div" sx={{ mb: 2 }}>
          The name, date of birth, photo, documents, guardian links, behaviour records, observations, achievements, portfolio and AI
          results are deleted. The student account is closed. Attendance and marks stay, without the name, so class and school
          statistics remain correct.
        </DialogContentText>
        <TextField
          label={`Type the student number (${student.studentNo}) to confirm`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          id="anon-confirm"
          autoComplete="off"
          error={Boolean(error)}
          helperText={error || ' '}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" color="error" loading={busy} disabled={value.trim() !== student.studentNo} onClick={confirm}>
          Anonymise permanently
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Documents (staff only)                                              */
/* ------------------------------------------------------------------ */

export function DocumentsTab({ studentId, canManage }: { studentId: number; canManage: boolean }) {
  const docs = useApi<StudentDocument[]>(() => studentService.documents(studentId), [studentId]);
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<FileRef[]>([]);
  const [title, setTitle] = useState('');
  const [docType, setDocType] = useState('other');
  const [saving, setSaving] = useState(false);

  const openDialog = () => {
    setFiles([]);
    setTitle('');
    setDocType('other');
    setOpen(true);
  };

  const save = async () => {
    if (!files[0] || !title.trim()) return;
    setSaving(true);
    try {
      await studentService.addDocument(studentId, { fileId: files[0].id, title: title.trim(), documentType: docType });
      toast.success('Document added.');
      setOpen(false);
      docs.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SectionCard
      title="Documents"
      subheader="Visible to school staff only"
      action={
        canManage ? (
          <Button variant="contained" size="small" startIcon={<AddOutlined />} onClick={openDialog}>
            Add document
          </Button>
        ) : undefined
      }
    >
      {docs.loading && !docs.data && <LoadingState />}
      <ErrorAlert error={docs.error} onRetry={docs.reload} />
      {docs.data && !docs.data.length && <EmptyState compact title="No documents on file" />}
      {docs.data && docs.data.length > 0 && (
        <TableContainer>
          <Table size="small" aria-label="Student documents">
            <TableHead>
              <TableRow>
                <TableCell>Title</TableCell>
                <TableCell>Type</TableCell>
                <TableCell>File</TableCell>
                <TableCell>Added</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {docs.data.map((d) => (
                <TableRow key={d.id}>
                  <TableCell>{d.title}</TableCell>
                  <TableCell>{humanize(d.documentType)}</TableCell>
                  <TableCell>
                    <AttachmentList files={[d.file]} />
                  </TableCell>
                  <TableCell>
                    {formatDate(d.createdAt)}
                    {d.uploadedBy ? ` by ${d.uploadedBy}` : ''}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      <Dialog open={open} onClose={saving ? undefined : () => setOpen(false)} maxWidth="sm" fullWidth aria-labelledby="doc-dialog-title">
        <DialogTitle id="doc-dialog-title">Add document</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <TextField label="Title" required value={title} onChange={(e) => setTitle(e.target.value)} id="doc-title" inputProps={{ maxLength: 191 }} />
            <TextField select label="Document type" value={docType} onChange={(e) => setDocType(e.target.value)} id="doc-type">
              {DOCUMENT_TYPES.map((t) => (
                <MenuItem key={t} value={t}>
                  {humanize(t)}
                </MenuItem>
              ))}
            </TextField>
            <FileAttachmentsField id="doc-file" category="student_document" files={files} onChange={setFiles} max={1} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)} disabled={saving}>
            Cancel
          </Button>
          <LoadingButton variant="contained" loading={saving} disabled={!files.length || !title.trim()} onClick={save}>
            Save document
          </LoadingButton>
        </DialogActions>
      </Dialog>
    </SectionCard>
  );
}

/* ------------------------------------------------------------------ */
/* Term comparison                                                     */
/* ------------------------------------------------------------------ */

export function TermComparisonCard({ studentId }: { studentId: number }) {
  const data = useApi<TermComparison[]>(() => studentService.termComparison(studentId), [studentId]);
  const terms = data.data || [];
  const subjects: { id: number; name: string }[] = [];
  terms.forEach((t) =>
    t.subjects.forEach((s) => {
      if (!subjects.some((x) => x.id === s.subjectId)) subjects.push({ id: s.subjectId, name: s.subjectName });
    }),
  );
  subjects.sort((a, b) => a.name.localeCompare(b.name));

  const cell = (t: TermComparison, subjectId: number) => {
    const s = t.subjects.find((x) => x.subjectId === subjectId);
    return s ? formatPercent(s.average) : '—';
  };
  const change = (subjectId: number) => {
    if (terms.length < 2) return null;
    const last = terms[terms.length - 1].subjects.find((x) => x.subjectId === subjectId);
    const prev = terms[terms.length - 2].subjects.find((x) => x.subjectId === subjectId);
    if (!last || !prev) return null;
    const d = Math.round((last.average - prev.average) * 10) / 10;
    return <Chip size="small" color={d > 0 ? 'success' : d < 0 ? 'error' : 'default'} label={`${d > 0 ? '+' : ''}${d}`} />;
  };

  return (
    <SectionCard title="Term comparison" subheader="Average exam percentage per subject in each term">
      {data.loading && !data.data && <LoadingState />}
      <ErrorAlert error={data.error} onRetry={data.reload} />
      {data.data && !terms.length && <EmptyState compact title="No term results yet" />}
      {terms.length > 0 && (
        <TableContainer>
          <Table size="small" aria-label="Term comparison">
            <TableHead>
              <TableRow>
                <TableCell>Subject</TableCell>
                {terms.map((t) => (
                  <TableCell key={t.termId} align="right">
                    {t.termName}
                  </TableCell>
                ))}
                {terms.length > 1 && <TableCell align="right">Change</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {subjects.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>{s.name}</TableCell>
                  {terms.map((t) => (
                    <TableCell key={t.termId} align="right">
                      {cell(t, s.id)}
                    </TableCell>
                  ))}
                  {terms.length > 1 && <TableCell align="right">{change(s.id)}</TableCell>}
                </TableRow>
              ))}
              <TableRow>
                <TableCell sx={{ fontWeight: 600 }}>Overall</TableCell>
                {terms.map((t) => (
                  <TableCell key={t.termId} align="right" sx={{ fontWeight: 600 }}>
                    {formatPercent(t.overall)}
                  </TableCell>
                ))}
                {terms.length > 1 && <TableCell />}
              </TableRow>
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </SectionCard>
  );
}

/* ------------------------------------------------------------------ */
/* Portfolio                                                           */
/* ------------------------------------------------------------------ */

const PORTFOLIO_STATUSES: PortfolioStatus[] = ['draft', 'reviewed', 'published'];
const FILE_OPTIONAL: PortfolioItemType[] = ['text', 'project'];

export function PortfolioTab({ studentId }: { studentId: number }) {
  const { user, hasRole, hasPermission } = useAuth();
  const isSelf = Boolean(user && user.profile && user.profile.studentId === studentId);
  const isStaff = hasRole(...STAFF_ROLES);
  const canReview = isStaff;
  const canAdd = isSelf || (isStaff && Boolean((user && user.profile && user.profile.teacherId) || hasPermission('students.manage')));
  const items = useApi<PortfolioItem[]>(() => studentService.portfolio(studentId), [studentId]);
  const [addOpen, setAddOpen] = useState(false);

  if (items.loading && !items.data) return <LoadingState />;
  return (
    <>
      {canAdd && (
        <Box sx={{ mb: 2, display: 'flex', justifyContent: 'flex-end' }}>
          <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setAddOpen(true)}>
            Add portfolio item
          </Button>
        </Box>
      )}
      {isSelf && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Items you add start as drafts. Your class teacher reviews them before your parents can see them.
        </Alert>
      )}
      <ErrorAlert error={items.error} onRetry={items.reload} />
      {items.data && !items.data.length && <EmptyState title="No portfolio items yet" />}
      <Grid container spacing={2.5}>
        {(items.data || []).map((p) => (
          <Grid item xs={12} sm={6} lg={4} key={p.id}>
            <PortfolioCard item={p} canReview={canReview} onChanged={items.reload} />
          </Grid>
        ))}
      </Grid>
      {canAdd && (
        <AddPortfolioDialog
          studentId={studentId}
          open={addOpen}
          onClose={() => setAddOpen(false)}
          onSaved={() => {
            setAddOpen(false);
            items.reload();
          }}
        />
      )}
    </>
  );
}

function PortfolioCard({ item, canReview, onChanged }: { item: PortfolioItem; canReview: boolean; onChanged: () => void }) {
  const toast = useToast();
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);

  const setStatus = async (status: PortfolioStatus) => {
    if (status === item.status) return;
    setStatusBusy(true);
    try {
      await portfolioService.setStatus(item.id, status);
      toast.success(status === 'published' ? 'Published. Parents and the student can now see it.' : `Marked as ${status}.`);
      onChanged();
    } catch (e) {
      toast.error(e);
    } finally {
      setStatusBusy(false);
    }
  };

  const send = async () => {
    if (!comment.trim()) return;
    setSending(true);
    try {
      await portfolioService.comment(item.id, comment.trim());
      setComment('');
      onChanged();
    } catch (e) {
      toast.error(e);
    } finally {
      setSending(false);
    }
  };

  return (
    <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <CardContent sx={{ flexGrow: 1 }}>
        <Stack direction="row" spacing={1} sx={{ mb: 1 }} flexWrap="wrap" useFlexGap>
          <Chip size="small" label={humanize(item.itemType)} />
          <StatusChip status={item.status} />
          {item.subjectName && <Chip size="small" variant="outlined" label={item.subjectName} />}
        </Stack>
        <Typography variant="subtitle1">{item.title}</Typography>
        <Typography variant="caption" color="text.secondary">
          {formatDate(item.createdAt)}
          {item.submittedBy ? ` · added by ${item.submittedBy}` : ''}
        </Typography>
        {item.description && (
          <Typography variant="body2" sx={{ mt: 1, whiteSpace: 'pre-line' }}>
            {item.description}
          </Typography>
        )}
        {item.file && (
          <Box sx={{ mt: 1.5 }}>
            <AttachmentList files={[item.file]} />
          </Box>
        )}
        {item.comments.length > 0 && (
          <Box sx={{ mt: 2 }}>
            <Typography variant="overline" color="text.secondary">
              Comments
            </Typography>
            {item.comments.map((c) => (
              <Typography key={c.id} variant="body2" sx={{ mt: 0.5 }}>
                <strong>{c.author}:</strong> {c.comment}
                {c.createdAt && (
                  <Typography component="span" variant="caption" color="text.secondary">
                    {' '}
                    {formatDateTime(c.createdAt)}
                  </Typography>
                )}
              </Typography>
            ))}
          </Box>
        )}
      </CardContent>
      <CardActions sx={{ flexDirection: 'column', alignItems: 'stretch', gap: 1, px: 2, pb: 2 }}>
        {canReview && (
          <TextField
            select
            size="small"
            label="Review status"
            value={item.status}
            onChange={(e) => setStatus(e.target.value as PortfolioStatus)}
            disabled={statusBusy}
            id={`portfolio-status-${item.id}`}
          >
            {PORTFOLIO_STATUSES.map((s) => (
              <MenuItem key={s} value={s}>
                {s === 'published' ? 'Published (family can see it)' : humanize(s)}
              </MenuItem>
            ))}
          </TextField>
        )}
        <Stack direction="row" spacing={1} sx={{ m: '0 !important' }}>
          <TextField
            size="small"
            placeholder="Add a comment"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            inputProps={{ maxLength: 2000, 'aria-label': `Comment on ${item.title}` }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                send();
              }
            }}
          />
          <LoadingButton variant="outlined" size="small" loading={sending} disabled={!comment.trim()} onClick={send}>
            Post
          </LoadingButton>
        </Stack>
      </CardActions>
    </Card>
  );
}

interface PortfolioForm {
  title: string;
  itemType: PortfolioItemType;
  subjectId: number | '';
  description: string;
}

function AddPortfolioDialog({ studentId, open, onClose, onSaved }: { studentId: number; open: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const subjects = useApi<Subject[]>(() => academicService.subjects(), [], open);
  const [files, setFiles] = useState<FileRef[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PortfolioForm>({ defaultValues: { title: '', itemType: 'image', subjectId: '', description: '' } });
  const itemType = watch('itemType');
  const fileRequired = FILE_OPTIONAL.indexOf(itemType) === -1;

  useEffect(() => {
    if (open) {
      reset({ title: '', itemType: 'image', subjectId: '', description: '' });
      setFiles([]);
      setFileError(null);
    }
  }, [open, reset]);

  const onSubmit = async (v: PortfolioForm) => {
    setFileError(null);
    if (fileRequired && !files.length) {
      setFileError('Attach a file for this kind of item.');
      return;
    }
    if (!files.length && !v.description.trim()) {
      setError('description', { type: 'required', message: 'Add a description or a file.' });
      return;
    }
    try {
      await studentService.addPortfolioItem(studentId, {
        title: v.title.trim(),
        itemType: v.itemType,
        description: v.description.trim() || undefined,
        subjectId: v.subjectId ? Number(v.subjectId) : undefined,
        fileId: files.length ? files[0].id : undefined,
      });
      toast.success('Portfolio item added.');
      onSaved();
    } catch (e) {
      const err = toApiError(e);
      if (err.details.some((d) => d.path === 'fileId')) setFileError(err.message);
      else if (!applyApiErrors<PortfolioForm>(err, setError, ['title', 'itemType', 'subjectId', 'description'])) toast.error(err);
    }
  };

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="portfolio-dialog-title">
      <form noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="portfolio-dialog-title">Add portfolio item</DialogTitle>
        <DialogContent dividers>
          <Grid container spacing={2}>
            <Grid item xs={12}>
              <TextField label="Title" required {...muiField(register, 'title', { required: 'Title is required.' })} {...fieldState(errors.title)} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <Controller
                name="itemType"
                control={control}
                render={({ field }) => (
                  <TextField select label="Kind of work" id="portfolio-type" required {...field}>
                    {PORTFOLIO_ITEM_TYPES.map((t) => (
                      <MenuItem key={t} value={t}>
                        {t === 'pdf' ? 'PDF document' : humanize(t)}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <Controller
                name="subjectId"
                control={control}
                render={({ field }) => (
                  <TextField
                    select
                    label="Subject"
                    id="portfolio-subject"
                    {...field}
                    onChange={(e) => field.onChange(e.target.value === '' ? '' : Number(e.target.value))}
                  >
                    <MenuItem value="">No subject</MenuItem>
                    {(subjects.data || []).map((s) => (
                      <MenuItem key={s.id} value={s.id}>
                        {s.name}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
            <Grid item xs={12}>
              <TextField
                label="Description"
                multiline
                minRows={3}
                inputProps={{ maxLength: 5000 }}
                {...muiField(register, 'description')}
                {...fieldState(errors.description, fileRequired ? undefined : 'Required when no file is attached')}
              />
            </Grid>
            <Grid item xs={12}>
              <Typography variant="body2" sx={{ mb: 1 }}>
                File {fileRequired ? '(required)' : '(optional)'}
              </Typography>
              <FileAttachmentsField
                id="portfolio-file"
                category={itemType === 'certificate' ? 'certificate' : 'portfolio'}
                files={files}
                onChange={(f) => {
                  setFiles(f);
                  setFileError(null);
                }}
                max={1}
              />
              {fileError && (
                <Alert severity="error" sx={{ mt: 1 }}>
                  {fileError}
                </Alert>
              )}
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <LoadingButton type="submit" variant="contained" loading={isSubmitting}>
            Add item
          </LoadingButton>
        </DialogActions>
      </form>
    </Dialog>
  );
}
