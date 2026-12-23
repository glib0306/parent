import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  Grid,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import DoneAllOutlined from '@mui/icons-material/DoneAllOutlined';
import SaveOutlined from '@mui/icons-material/SaveOutlined';
import AttachmentList from '@/components/AttachmentList';
import FileAttachmentsField from '@/components/FileUpload';
import type {
  FileRef,
  AttendanceExplanation,
  AttendanceReportRow,
  AttendanceStatus,
  RosterRow,
  StudentAttendance,
  StudentAttendanceRecord,
} from '@/interfaces';
import { ATTENDANCE_STATUSES } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import SectionCard from '@/components/SectionCard';
import DataTable, { Column } from '@/components/DataTable';
import StatusChip from '@/components/StatusChip';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import LoadingButton from '@/components/LoadingButton';
import ChildSelector from '@/components/ChildSelector';
import { AttendanceBreakdown } from '@/components/dashboards/shared';
import { useApi } from '@/hooks/useApi';
import { useSections } from '@/hooks/useSections';
import { useMyChildren } from '@/hooks/useMyChildren';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { attendanceService } from '@/services/attendance';
import { studentService } from '@/services/students';
import { formatDate, formatDateTime, formatPercent, humanize, isoDate } from '@/utils/format';
import { STAFF_ROLES } from '@/utils/roles';

const STATUS_SHORT: Record<AttendanceStatus, string> = {
  present: 'P',
  absent: 'A',
  late: 'L',
  excused: 'E',
  sick_leave: 'S',
  early_departure: 'D',
};

const EXPLAINABLE: AttendanceStatus[] = ['absent', 'late', 'early_departure', 'sick_leave'];

export default function AttendancePage() {
  const { hasRole } = useAuth();
  if (hasRole(...STAFF_ROLES)) return <StaffAttendance />;
  if (hasRole('parent')) return <ParentAttendance />;
  return <StudentAttendanceView />;
}

/* ================================================================ */
/* Staff                                                            */
/* ================================================================ */

type StaffTab = 'record' | 'explanations' | 'reports';

function StaffAttendance() {
  const router = useRouter();
  const queryTab = router.query.tab;
  const tab: StaffTab = queryTab === 'explanations' || queryTab === 'reports' ? queryTab : 'record';
  const setTab = (t: StaffTab) => router.replace({ pathname: '/attendance', query: { ...router.query, tab: t } }, undefined, { shallow: true });

  return (
    <>
      <PageHeader title="Attendance" subtitle="Record daily attendance, review absence explanations and reports." />
      <Paper variant="outlined" sx={{ mb: 3 }}>
        <Tabs value={tab} onChange={(_e, v: StaffTab) => setTab(v)} variant="scrollable" aria-label="Attendance sections">
          <Tab value="record" label="Record attendance" />
          <Tab value="explanations" label="Absence explanations" />
          <Tab value="reports" label="Reports" />
        </Tabs>
      </Paper>
      {tab === 'record' && <RecordAttendance />}
      {tab === 'explanations' && <ExplanationsReview />}
      {tab === 'reports' && <AttendanceReports />}
    </>
  );
}

interface EditableRow extends RosterRow {
  draftStatus: AttendanceStatus | null;
  draftRemarks: string;
}

function RecordAttendance() {
  const router = useRouter();
  const toast = useToast();
  const { sections, loading: sectionsLoading, error: sectionsError, isTeacher } = useSections();
  const [sectionId, setSectionId] = useState<number | ''>('');
  const [subjectId, setSubjectId] = useState<number | ''>('');
  const [date, setDate] = useState(isoDate());
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const fromQuery = Number(router.query.classSectionId);
    if (fromQuery && sections.some((s) => s.classSectionId === fromQuery)) setSectionId(fromQuery);
    else if (sectionId === '' && sections.length) setSectionId(sections[0].classSectionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections, router.query.classSectionId]);

  const section = sections.find((s) => s.classSectionId === sectionId);

  const roster = useApi<RosterRow[]>(
    () => attendanceService.roster(Number(sectionId), date, subjectId === '' ? undefined : Number(subjectId)),
    [sectionId, date, subjectId],
    sectionId !== '' && Boolean(date),
  );

  useEffect(() => {
    setRows(
      (roster.data || []).map((r) => ({ ...r, draftStatus: r.status, draftRemarks: r.remarks || '' })),
    );
  }, [roster.data]);

  const dirty = rows.some((r) => r.draftStatus !== r.status || (r.draftRemarks || '') !== (r.remarks || ''));
  const unmarked = rows.filter((r) => !r.draftStatus).length;
  const counts = useMemo(() => {
    const c: Partial<Record<AttendanceStatus, number>> = {};
    rows.forEach((r) => {
      if (r.draftStatus) c[r.draftStatus] = (c[r.draftStatus] || 0) + 1;
    });
    return c;
  }, [rows]);

  const setRow = (studentId: number, patch: Partial<EditableRow>) =>
    setRows((prev) => prev.map((r) => (r.studentId === studentId ? { ...r, ...patch } : r)));

  const markAllPresent = () => setRows((prev) => prev.map((r) => ({ ...r, draftStatus: r.draftStatus || 'present' })));
  const markAllPresentOverwrite = () => setRows((prev) => prev.map((r) => ({ ...r, draftStatus: 'present' })));

  const save = async () => {
    if (sectionId === '') return;
    const records = rows
      .filter((r) => r.draftStatus)
      .map((r) => ({ studentId: r.studentId, status: r.draftStatus as AttendanceStatus, remarks: r.draftRemarks.trim() || undefined }));
    if (!records.length) {
      toast.notify('Mark at least one student before saving.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await attendanceService.save({
        classSectionId: Number(sectionId),
        date,
        subjectId: subjectId === '' ? undefined : Number(subjectId),
        records,
      });
      toast.success(
        `Saved ${res.saved} record${res.saved === 1 ? '' : 's'}${res.notificationsQueued ? ` · ${res.notificationsQueued} parent notification(s) queued` : ''}.`,
      );
      roster.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setSaving(false);
    }
  };

  if (sectionsLoading && !sections.length) return <LoadingState label="Loading your sections…" />;
  if (sectionsError) return <ErrorAlert error={sectionsError} />;
  if (!sections.length)
    return <EmptyState title="No sections available" description={isTeacher ? 'You have no class assignments yet.' : 'No classes are set up for the current year.'} />;

  return (
    <>
      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems={{ md: 'center' }}>
          <FormControl sx={{ minWidth: 220 }}>
            <InputLabel id="att-section-label">Class / section</InputLabel>
            <Select
              labelId="att-section-label"
              label="Class / section"
              value={sectionId}
              onChange={(e) => {
                setSectionId(Number(e.target.value));
                setSubjectId('');
              }}
            >
              {sections.map((s) => (
                <MenuItem key={s.classSectionId} value={s.classSectionId}>
                  {s.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          {section && section.subjects.length > 0 && (
            <FormControl sx={{ minWidth: 200 }}>
              <InputLabel id="att-subject-label">Session</InputLabel>
              <Select
                labelId="att-subject-label"
                label="Session"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value === '' ? '' : Number(e.target.value))}
              >
                <MenuItem value="">Daily (whole day)</MenuItem>
                {section.subjects.map((s) => (
                  <MenuItem key={s.subjectId} value={s.subjectId}>
                    {s.subjectName}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}
          <TextField
            label="Date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            InputLabelProps={{ shrink: true }}
            inputProps={{ max: isoDate() }}
            sx={{ width: { md: 180 } }}
          />
          <Box sx={{ flexGrow: 1 }} />
          <Tooltip title="Marks every unmarked student as present">
            <span>
              <Button variant="outlined" startIcon={<DoneAllOutlined />} onClick={markAllPresent} disabled={!rows.length}>
                Mark all present
              </Button>
            </span>
          </Tooltip>
          <LoadingButton variant="contained" startIcon={<SaveOutlined />} onClick={save} loading={saving} disabled={!rows.length || !dirty}>
            Save attendance
          </LoadingButton>
        </Stack>
        {rows.length > 0 && (
          <Stack direction="row" spacing={1} sx={{ mt: 2 }} flexWrap="wrap" useFlexGap>
            {ATTENDANCE_STATUSES.map((s) => (
              <StatusChip key={s} status={s} label={`${humanize(s)}: ${counts[s] || 0}`} variant="outlined" />
            ))}
            <StatusChip status={null} label={`Unmarked: ${unmarked}`} />
            {unmarked === 0 && rows.some((r) => r.draftStatus !== 'present') && (
              <Button size="small" onClick={markAllPresentOverwrite}>
                Reset all to present
              </Button>
            )}
          </Stack>
        )}
      </Paper>
      <ErrorAlert error={roster.error} onRetry={roster.reload} />
      {roster.loading && <LoadingState label="Loading roster…" />}
      {!roster.loading && roster.data && !rows.length && <EmptyState title="No students in this section" />}
      {rows.length > 0 && !roster.loading && (
        <TableContainer component={Paper} variant="outlined">
          <Table size="small" aria-label="Attendance roster">
            <TableHead>
              <TableRow>
                <TableCell>Student</TableCell>
                <TableCell>Status</TableCell>
                <TableCell sx={{ minWidth: 180 }}>Remarks</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.studentId} selected={r.draftStatus !== r.status}>
                  <TableCell>
                    <Typography variant="body2" fontWeight={600}>
                      {r.name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {r.studentNo}
                      {r.recordId ? ' · recorded' : ''}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <ToggleButtonGroup
                      size="small"
                      exclusive
                      value={r.draftStatus}
                      onChange={(_e, v: AttendanceStatus | null) => v && setRow(r.studentId, { draftStatus: v })}
                      aria-label={`Attendance status for ${r.name}`}
                    >
                      {ATTENDANCE_STATUSES.map((s) => (
                        <ToggleButton
                          key={s}
                          value={s}
                          aria-label={humanize(s)}
                          color={s === 'present' ? 'success' : s === 'absent' ? 'error' : s === 'late' || s === 'early_departure' ? 'warning' : 'info'}
                          sx={{ px: 1.25, fontWeight: 700 }}
                        >
                          <Tooltip title={humanize(s)}>
                            <span>{STATUS_SHORT[s]}</span>
                          </Tooltip>
                        </ToggleButton>
                      ))}
                    </ToggleButtonGroup>
                  </TableCell>
                  <TableCell>
                    <TextField
                      value={r.draftRemarks}
                      onChange={(e) => setRow(r.studentId, { draftRemarks: e.target.value })}
                      placeholder="Optional"
                      inputProps={{ 'aria-label': `Remarks for ${r.name}`, maxLength: 255 }}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
        P = present, A = absent, L = late, E = excused, S = sick leave, D = early departure. Saving again updates the existing records for this date.
      </Typography>
    </>
  );
}

function ExplanationsReview() {
  const toast = useToast();
  const [status, setStatus] = useState<'pending' | 'accepted' | 'rejected'>('pending');
  const list = useApi<AttendanceExplanation[]>(() => attendanceService.explanations(status), [status]);
  const [reviewing, setReviewing] = useState<{ item: AttendanceExplanation; decision: 'accepted' | 'rejected' } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!reviewing) return;
    setBusy(true);
    try {
      await attendanceService.reviewExplanation(reviewing.item.id, reviewing.decision, note.trim() || undefined);
      toast.success(reviewing.decision === 'accepted' ? 'Explanation accepted; the record is now excused.' : 'Explanation rejected.');
      setReviewing(null);
      setNote('');
      list.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<AttendanceExplanation>[] = [
    { key: 'studentName', label: 'Student', sortable: true, render: (x) => x.studentName || `Record #${x.attendanceRecordId}` },
    { key: 'date', label: 'Date', sortable: true, render: (x) => formatDate(x.date) },
    { key: 'attendanceStatus', label: 'Recorded as', render: (x) => (x.attendanceStatus ? <StatusChip status={x.attendanceStatus} /> : '—') },
    {
      key: 'explanation',
      label: 'Explanation',
      render: (x) => (
        <>
          {x.explanation}
          {x.file && (
            <Box sx={{ mt: 0.75 }}>
              <AttachmentList files={[x.file]} />
            </Box>
          )}
        </>
      ),
    },
    { key: 'submittedBy', label: 'From', hideOnMobile: true, render: (x) => `${x.submittedBy || '—'}${x.createdAt ? ` · ${formatDateTime(x.createdAt)}` : ''}` },
    {
      key: 'actions',
      label: status === 'pending' ? 'Decision' : 'Status',
      align: 'right',
      render: (x) =>
        x.status === 'pending' ? (
          <Stack direction="row" spacing={1} justifyContent="flex-end">
            <Button size="small" variant="contained" color="success" onClick={() => setReviewing({ item: x, decision: 'accepted' })}>
              Accept
            </Button>
            <Button size="small" variant="outlined" color="error" onClick={() => setReviewing({ item: x, decision: 'rejected' })}>
              Reject
            </Button>
          </Stack>
        ) : (
          <StatusChip status={x.status} />
        ),
    },
  ];

  return (
    <>
      <DataTable
        ariaLabel="Absence explanations"
        columns={columns}
        rows={list.data || []}
        rowKey={(x) => x.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        searchable
        toolbar={
          <FormControl sx={{ minWidth: 160 }}>
            <InputLabel id="exp-status-label">Status</InputLabel>
            <Select
              labelId="exp-status-label"
              label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value as 'pending' | 'accepted' | 'rejected')}
            >
              <MenuItem value="pending">Pending</MenuItem>
              <MenuItem value="accepted">Accepted</MenuItem>
              <MenuItem value="rejected">Rejected</MenuItem>
            </Select>
          </FormControl>
        }
        emptyTitle={status === 'pending' ? 'No explanations waiting for review' : 'No explanations'}
      />
      <Dialog open={Boolean(reviewing)} onClose={busy ? undefined : () => setReviewing(null)} maxWidth="sm" fullWidth aria-labelledby="review-exp-title">
        <DialogTitle id="review-exp-title">{reviewing && reviewing.decision === 'accepted' ? 'Accept explanation' : 'Reject explanation'}</DialogTitle>
        <DialogContent>
          {reviewing && (
            <>
              <Typography variant="body2" sx={{ mb: 2 }}>
                “{reviewing.item.explanation}”
              </Typography>
              {reviewing.item.file && (
                <Box sx={{ mb: 2 }}>
                  <AttachmentList files={[reviewing.item.file]} />
                </Box>
              )}
              {reviewing.decision === 'accepted' && (
                <Alert severity="info" sx={{ mb: 2 }}>
                  Accepting changes the attendance record to <strong>excused</strong>.
                </Alert>
              )}
              <TextField label="Review note (optional)" multiline minRows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setReviewing(null)} disabled={busy}>
            Cancel
          </Button>
          <LoadingButton
            variant="contained"
            color={reviewing && reviewing.decision === 'accepted' ? 'success' : 'error'}
            loading={busy}
            onClick={submit}
          >
            Confirm
          </LoadingButton>
        </DialogActions>
      </Dialog>
    </>
  );
}

function AttendanceReports() {
  const { sections, loading: sectionsLoading } = useSections();
  const [sectionId, setSectionId] = useState<number | ''>('');
  const [from, setFrom] = useState(isoDate(-30));
  const [to, setTo] = useState(isoDate());

  useEffect(() => {
    if (sectionId === '' && sections.length) setSectionId(sections[0].classSectionId);
  }, [sections, sectionId]);

  const report = useApi<AttendanceReportRow[]>(
    () => attendanceService.reports(Number(sectionId), from, to),
    [sectionId, from, to],
    sectionId !== '',
  );

  const columns: Column<AttendanceReportRow>[] = [
    { key: 'name', label: 'Student', sortable: true },
    { key: 'studentNo', label: 'No.', hideOnMobile: true },
    { key: 'rate', label: 'Rate', sortable: true, align: 'right', render: (r) => formatPercent(r.rate) },
    { key: 'present', label: 'Present', align: 'right', sortable: true },
    { key: 'absent', label: 'Absent', align: 'right', sortable: true },
    { key: 'late', label: 'Late', align: 'right', sortable: true },
    { key: 'excused', label: 'Excused', align: 'right', hideOnMobile: true },
    { key: 'consecutiveAbsences', label: 'Consecutive abs.', align: 'right', sortable: true },
    { key: 'flagged', label: 'Flag', value: (r) => (r.flagged ? 1 : 0), sortable: true, render: (r) => (r.flagged ? <StatusChip status="high" label="Flagged" /> : '') },
  ];

  if (sectionsLoading && !sections.length) return <LoadingState />;

  return (
    <DataTable
      ariaLabel="Attendance report"
      columns={columns}
      rows={report.data || []}
      rowKey={(r) => r.studentId}
      loading={report.loading}
      error={report.error}
      onRetry={report.reload}
      searchable
      toolbar={
        <>
          <FormControl sx={{ minWidth: 200 }}>
            <InputLabel id="rep-section-label">Class / section</InputLabel>
            <Select labelId="rep-section-label" label="Class / section" value={sectionId} onChange={(e) => setSectionId(Number(e.target.value))}>
              {sections.map((s) => (
                <MenuItem key={s.classSectionId} value={s.classSectionId}>
                  {s.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} InputLabelProps={{ shrink: true }} sx={{ width: 170 }} />
          <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} InputLabelProps={{ shrink: true }} sx={{ width: 170 }} />
        </>
      }
      emptyTitle="No attendance data for this range"
    />
  );
}

/* ================================================================ */
/* Parent & student                                                 */
/* ================================================================ */

function StudentRecords({ studentId, canExplain }: { studentId: number; canExplain: boolean }) {
  const toast = useToast();
  const [from, setFrom] = useState(isoDate(-60));
  const [to, setTo] = useState(isoDate());
  const data = useApi<StudentAttendance>(() => studentService.attendance(studentId, from, to), [studentId, from, to]);
  const [explaining, setExplaining] = useState<StudentAttendanceRecord | null>(null);
  const [text, setText] = useState('');
  const [note, setNote] = useState<FileRef[]>([]);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState<number[]>([]);

  const submit = async () => {
    if (!explaining || !text.trim()) return;
    setBusy(true);
    try {
      await attendanceService.explain(explaining.id, text.trim(), note.length ? note[0].id : undefined);
      toast.success('Explanation sent to the school for review.');
      setSubmitted((s) => [...s, explaining.id]);
      setExplaining(null);
      setText('');
      setNote([]);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<StudentAttendanceRecord>[] = [
    { key: 'date', label: 'Date', sortable: true, render: (r) => formatDate(r.date) },
    { key: 'status', label: 'Status', sortable: true, render: (r) => <StatusChip status={r.status} /> },
    { key: 'subjectName', label: 'Session', hideOnMobile: true, render: (r) => r.subjectName || 'Daily' },
    { key: 'remarks', label: 'Remarks', render: (r) => r.remarks || '—' },
  ];
  if (canExplain) {
    columns.push({
      key: 'explain',
      label: '',
      align: 'right',
      render: (r) =>
        EXPLAINABLE.indexOf(r.status) !== -1 ? (
          submitted.indexOf(r.id) !== -1 ? (
            <StatusChip status="pending" label="Explanation sent" />
          ) : (
            <Button
              size="small"
              variant="outlined"
              onClick={() => {
                setNote([]);
                setExplaining(r);
              }}
            >
              Explain
            </Button>
          )
        ) : null,
    });
  }

  return (
    <Grid container spacing={2.5}>
      <Grid item xs={12} md={4}>
        <SectionCard title="Summary">
          {data.data ? <AttendanceBreakdown summary={data.data.summary} /> : data.loading ? <LoadingState /> : null}
        </SectionCard>
      </Grid>
      <Grid item xs={12} md={8}>
        <DataTable
          ariaLabel="Attendance records"
          columns={columns}
          rows={data.data ? data.data.records : []}
          rowKey={(r) => r.id}
          loading={data.loading}
          error={data.error}
          onRetry={data.reload}
          toolbar={
            <>
              <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} InputLabelProps={{ shrink: true }} sx={{ width: 170 }} />
              <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} InputLabelProps={{ shrink: true }} sx={{ width: 170 }} />
            </>
          }
          emptyTitle="No attendance records in this range"
        />
      </Grid>
      <Dialog open={Boolean(explaining)} onClose={busy ? undefined : () => setExplaining(null)} maxWidth="sm" fullWidth aria-labelledby="explain-title">
        <DialogTitle id="explain-title">Explain {explaining ? humanize(explaining.status).toLowerCase() : ''} on {explaining ? formatDate(explaining.date) : ''}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Your explanation will be reviewed by the school. If accepted, the record will be marked as excused.
          </Typography>
          <TextField
            label="Explanation"
            id="explanation-text"
            required
            multiline
            minRows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            error={!text.trim() && text.length > 0}
            helperText={`${text.length}/1000`}
            inputProps={{ maxLength: 1000 }}
          />
          <Typography variant="subtitle2" component="p" sx={{ mt: 2, mb: 1 }}>
            Supporting document (optional)
          </Typography>
          <FileAttachmentsField
            id="explanation-file"
            category="explanation"
            files={note}
            onChange={setNote}
            max={1}
            label="Attach e.g. a doctor's note"
            disabled={busy}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setExplaining(null)} disabled={busy}>
            Cancel
          </Button>
          <LoadingButton variant="contained" onClick={submit} loading={busy} disabled={!text.trim()}>
            Submit explanation
          </LoadingButton>
        </DialogActions>
      </Dialog>
    </Grid>
  );
}

function ParentAttendance() {
  const { children, loading, error, selectedStudentId, setSelectedStudentId } = useMyChildren();
  return (
    <>
      <PageHeader
        title="Attendance"
        subtitle="Your child's attendance. You can explain absences and late arrivals."
        actions={<ChildSelector childrenList={children} value={selectedStudentId} onChange={setSelectedStudentId} />}
      />
      {loading && <LoadingState />}
      <ErrorAlert error={error} />
      {!loading && !children.length && !error && <EmptyState title="No children linked to your account" />}
      {selectedStudentId && <StudentRecords studentId={selectedStudentId} canExplain />}
    </>
  );
}

function StudentAttendanceView() {
  const { user } = useAuth();
  const studentId = user && user.profile ? user.profile.studentId : null;
  return (
    <>
      <PageHeader title="My attendance" />
      {studentId ? <StudentRecords studentId={studentId} canExplain={false} /> : <EmptyState title="No student profile linked to this account" />}
    </>
  );
}
