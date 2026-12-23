import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Link,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import type { StudentImportResult } from '@/interfaces';
import LoadingButton from '@/components/LoadingButton';
import { studentService } from '@/services/students';
import { toApiError } from '@/services/api';
import { MAX_UPLOAD_MB, fileExtension } from '@/services/files';

const COLUMNS = [
  'firstName',
  'lastName',
  'dateOfBirth',
  'gender',
  'className',
  'sectionName',
  'studentNo',
  'parentEmail',
  'parentFirstName',
  'parentLastName',
  'relationship',
];
const SAMPLE = ['Maya', 'Lopez', '2015-04-12', 'female', 'Grade 5', 'A', '', 'r.lopez@example.com', 'Rosa', 'Lopez', 'mother'];

function downloadTemplate() {
  const csv = `${COLUMNS.join(',')}\r\n${SAMPLE.join(',')}\r\n`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'student-import-template.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Props {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

/** Two steps: a dry run that checks every row, then the real import (all rows or none). */
export default function ImportStudentsDialog({ open, onClose, onImported }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<StudentImportResult | null>(null);
  const [done, setDone] = useState<StudentImportResult | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFile(null);
      setCheck(null);
      setDone(null);
      setError(null);
      setProgress(null);
    }
  }, [open]);

  const busy = progress !== null;

  const pick = (f: File | undefined) => {
    setCheck(null);
    setError(null);
    if (!f) return;
    if (['csv', 'xlsx'].indexOf(fileExtension(f.name)) === -1) {
      setError('Choose a .csv or .xlsx file.');
      return;
    }
    if (f.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setError(`The file is larger than ${MAX_UPLOAD_MB} MB.`);
      return;
    }
    setFile(f);
  };

  const run = async (dryRun: boolean) => {
    if (!file) return;
    setError(null);
    setProgress(0);
    try {
      const res = await studentService.import(file, dryRun, setProgress);
      if (dryRun) setCheck(res);
      else {
        setDone(res);
        onImported();
      }
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      setProgress(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const canImport = Boolean(check && check.valid > 0 && check.errors.length === 0 && !done);

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="md" fullWidth aria-labelledby="import-title">
      <DialogTitle id="import-title">Import students</DialogTitle>
      <DialogContent dividers>
        {!done && (
          <>
            <Typography variant="body2" sx={{ mb: 1 }}>
              Upload a CSV or Excel file with one student per row. The first row must hold these column names:
            </Typography>
            <Box component="code" sx={{ display: 'block', p: 1, mb: 1, bgcolor: 'action.hover', borderRadius: 1, fontSize: 13, wordBreak: 'break-word' }}>
              {COLUMNS.join(', ')}
            </Box>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              First name, last name, class and section are required. The class and section must already exist in the current
              academic year. Dates use YYYY-MM-DD. Leave studentNo empty to have one assigned. A new parent email creates a parent
              account; an existing parent email links the child to that parent. Relationship is mother, father, legal_guardian,
              grandparent, sibling or other.{' '}
              <Link component="button" type="button" onClick={downloadTemplate} sx={{ verticalAlign: 'baseline' }}>
                Download a template
              </Link>
              .
            </Typography>
            <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 2 }}>
              <input
                ref={inputRef}
                id="import-file"
                type="file"
                hidden
                accept=".csv,.xlsx"
                onChange={(e) => pick(e.target.files ? e.target.files[0] : undefined)}
              />
              <Button variant="outlined" startIcon={<UploadFileOutlined />} disabled={busy} onClick={() => inputRef.current && inputRef.current.click()}>
                Choose file
              </Button>
              <Typography variant="body2" color={file ? 'text.primary' : 'text.secondary'} noWrap>
                {file ? file.name : 'No file chosen'}
              </Typography>
            </Stack>
          </>
        )}
        {busy && <LinearProgress variant={progress ? 'determinate' : 'indeterminate'} value={progress || 0} aria-label="Uploading" sx={{ mb: 2 }} />}
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}

        {check && !done && (
          <>
            {check.errors.length > 0 ? (
              <Alert severity="error" sx={{ mb: 2 }}>
                {check.errors.length} of {check.total} rows have problems. Nothing will be imported until every row is correct. Fix the
                file and check it again.
              </Alert>
            ) : (
              <Alert severity="success" sx={{ mb: 2 }}>
                All {check.total} rows are valid. Press Import to add them.
              </Alert>
            )}
            {check.errors.length > 0 && (
              <TableContainer sx={{ mb: 2, maxHeight: 240 }}>
                <Table size="small" stickyHeader aria-label="Rows with problems">
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ width: 70 }}>Row</TableCell>
                      <TableCell>Problem</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {check.errors.map((e) => (
                      <TableRow key={e.row}>
                        <TableCell>{e.row}</TableCell>
                        <TableCell>{e.message}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
            {check.preview.length > 0 && (
              <>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>
                  Valid rows{check.valid > check.preview.length ? ` (first ${check.preview.length} of ${check.valid})` : ''}
                </Typography>
                <TableContainer sx={{ maxHeight: 260 }}>
                  <Table size="small" stickyHeader aria-label="Valid rows">
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ width: 70 }}>Row</TableCell>
                        <TableCell>Student</TableCell>
                        <TableCell>Class</TableCell>
                        <TableCell>Parent email</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {check.preview.map((p) => (
                        <TableRow key={p.row}>
                          <TableCell>{p.row}</TableCell>
                          <TableCell>
                            {p.firstName} {p.lastName}
                          </TableCell>
                          <TableCell>
                            {p.className} - {p.sectionName}
                          </TableCell>
                          <TableCell>{p.parentEmail || '—'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </>
            )}
          </>
        )}

        {done && (
          <>
            <Alert severity="success" sx={{ mb: 2 }}>
              Imported {done.created} student{done.created === 1 ? '' : 's'}
              {done.parentsCreated ? ` and created ${done.parentsCreated} parent account${done.parentsCreated === 1 ? '' : 's'}` : ''}.
            </Alert>
            {done.credentials && done.credentials.length > 0 && (
              <>
                <Alert severity="warning" sx={{ mb: 2 }}>
                  These temporary passwords are shown only once. Copy them now and give each parent their own. Parents must change
                  the password at first sign-in.
                </Alert>
                <TableContainer sx={{ maxHeight: 300 }}>
                  <Table size="small" stickyHeader aria-label="New parent accounts">
                    <TableHead>
                      <TableRow>
                        <TableCell>Parent email</TableCell>
                        <TableCell>Temporary password</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {done.credentials.map((c) => (
                        <TableRow key={c.email}>
                          <TableCell>{c.email}</TableCell>
                          <TableCell sx={{ fontFamily: 'monospace' }}>{c.temporaryPassword}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </>
            )}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          {done ? 'Close' : 'Cancel'}
        </Button>
        {!done && (
          <LoadingButton variant="outlined" loading={busy && !check} disabled={!file || busy} onClick={() => run(true)}>
            {check ? 'Check again' : 'Check file'}
          </LoadingButton>
        )}
        {!done && (
          <LoadingButton variant="contained" loading={busy && Boolean(check)} disabled={!canImport || busy} onClick={() => run(false)}>
            Import {check && check.valid ? check.valid : ''} students
          </LoadingButton>
        )}
      </DialogActions>
    </Dialog>
  );
}
