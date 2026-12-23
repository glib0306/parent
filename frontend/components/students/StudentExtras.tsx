import React, { useEffect, useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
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
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined';
import type { AttendanceStatus, PerformancePrediction, StudentAttendanceRecord } from '@/interfaces';
import { ATTENDANCE_STATUSES } from '@/interfaces';
import SectionCard from '@/components/SectionCard';
import ErrorAlert from '@/components/ErrorAlert';
import LoadingButton from '@/components/LoadingButton';
import StatusChip from '@/components/StatusChip';
import { AiAdvisoryNotice, AiEstimateChip } from '@/components/AiAdvisory';
import { useToast } from '@/contexts/ToastContext';
import { attendanceService } from '@/services/attendance';
import { aiService } from '@/services/ai';
import { toApiError, ApiError } from '@/services/api';
import { formatDate, formatPercent, humanize } from '@/utils/format';

/* ------------------------------------------------------------------ */
/* Correct one saved attendance record (PUT /attendance/:id)           */
/* ------------------------------------------------------------------ */

export function EditAttendanceDialog({
  record,
  onClose,
  onSaved,
}: {
  record: StudentAttendanceRecord | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [status, setStatus] = useState<AttendanceStatus>('present');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (record) {
      setStatus(record.status);
      setRemarks(record.remarks || '');
    }
  }, [record]);

  const save = async () => {
    if (!record) return;
    setBusy(true);
    try {
      await attendanceService.update(record.id, status, remarks.trim() || undefined);
      toast.success('Attendance record corrected.');
      onSaved();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(record)} onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth aria-labelledby="att-edit-title">
      <DialogTitle id="att-edit-title">Correct attendance</DialogTitle>
      <DialogContent dividers>
        {record && (
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">
              {formatDate(record.date)} · {record.subjectName || 'Daily register'} · recorded as <StatusChip status={record.status} />
            </Typography>
            <TextField select label="Status" value={status} onChange={(e) => setStatus(e.target.value as AttendanceStatus)} id="att-edit-status">
              {ATTENDANCE_STATUSES.map((s) => (
                <MenuItem key={s} value={s}>
                  {humanize(s)}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Remarks"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              id="att-edit-remarks"
              inputProps={{ maxLength: 255 }}
              helperText="Say why the record changed, for example a note that arrived late."
            />
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" loading={busy} onClick={save}>
          Save correction
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Next-result estimate (POST /ai/predict-performance)                 */
/* ------------------------------------------------------------------ */

export function PredictionCard({ studentId }: { studentId: number }) {
  const [data, setData] = useState<PerformancePrediction | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setData(await aiService.predictPerformance(studentId));
    } catch (e) {
      setError(toApiError(e));
    } finally {
      setBusy(false);
    }
  };

  const range = (p?: { value: number; lower: number; upper: number } | null) =>
    p ? `${formatPercent(p.value)} (${formatPercent(p.lower, 0)} to ${formatPercent(p.upper, 0)})` : 'Not enough results';

  return (
    <SectionCard
      title="Estimated next results"
      subheader="What the next exam result in each subject is likely to be, from the trend so far"
      action={data ? <AiEstimateChip /> : undefined}
    >
      {!data && (
        <Stack direction="row" spacing={2} alignItems="center">
          <LoadingButton variant="outlined" startIcon={<AutoAwesomeOutlined />} loading={busy} onClick={run}>
            Estimate next results
          </LoadingButton>
          <Typography variant="body2" color="text.secondary">
            Runs the AI model on this student&apos;s verified results. Only staff see the estimate.
          </Typography>
        </Stack>
      )}
      <ErrorAlert error={error} onRetry={run} />
      {data && (
        <>
          <AiAdvisoryNotice disclaimer={data.disclaimer} modelVersion={data.modelVersion} />
          <TableContainer>
            <Table size="small" aria-label="Estimated next results">
              <TableHead>
                <TableRow>
                  <TableCell>Subject</TableCell>
                  <TableCell>Trend</TableCell>
                  <TableCell align="right">Estimated next result (likely range)</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(data.subjects || []).map((s) => (
                  <TableRow key={s.subjectId}>
                    <TableCell>{s.subjectName}</TableCell>
                    <TableCell>
                      <StatusChip status={s.trend} label={humanize(s.trend)} />
                    </TableCell>
                    <TableCell align="right">{range(s.predictedNext)}</TableCell>
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell sx={{ fontWeight: 600 }}>Overall</TableCell>
                  <TableCell />
                  <TableCell align="right" sx={{ fontWeight: 600 }}>
                    {range(data.overall ? data.overall.predictedNext : null)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </TableContainer>
          <Button size="small" sx={{ mt: 1 }} onClick={run} disabled={busy}>
            Run again
          </Button>
        </>
      )}
    </SectionCard>
  );
}
