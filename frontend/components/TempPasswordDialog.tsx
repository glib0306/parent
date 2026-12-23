import React, { useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  TextField,
  Tooltip,
} from '@mui/material';
import ContentCopy from '@mui/icons-material/ContentCopy';

interface Props {
  open: boolean;
  accountLabel: string;
  temporaryPassword: string | null;
  onClose: () => void;
}

/** Shows a returned temporary password exactly once; it is discarded on close. */
export default function TempPasswordDialog({ open, accountLabel, temporaryPassword, onClose }: Props) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!temporaryPassword) return;
    try {
      await navigator.clipboard.writeText(temporaryPassword);
      setCopied(true);
    } catch (e) {
      setCopied(false);
    }
  };
  return (
    <Dialog open={open} maxWidth="sm" fullWidth aria-labelledby="temp-pw-title">
      <DialogTitle id="temp-pw-title">Account created</DialogTitle>
      <DialogContent>
        <Alert severity="warning" sx={{ mb: 2 }}>
          This temporary password for <strong>{accountLabel}</strong> is shown only once. Share it securely; the user
          should change it after first sign-in.
        </Alert>
        {temporaryPassword ? (
          <TextField
            label="Temporary password"
            value={temporaryPassword}
            InputProps={{
              readOnly: true,
              sx: { fontFamily: 'monospace' },
              endAdornment: (
                <InputAdornment position="end">
                  <Tooltip title={copied ? 'Copied' : 'Copy'}>
                    <IconButton aria-label="Copy temporary password" onClick={copy} edge="end">
                      <ContentCopy fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </InputAdornment>
              ),
            }}
          />
        ) : (
          <Alert severity="info">No temporary password was returned (a password may have been set explicitly).</Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button
          variant="contained"
          onClick={() => {
            setCopied(false);
            onClose();
          }}
        >
          I have saved it
        </Button>
      </DialogActions>
    </Dialog>
  );
}
