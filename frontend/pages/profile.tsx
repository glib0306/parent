import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import VerifiedUserOutlined from '@mui/icons-material/VerifiedUserOutlined';
import type { MfaSetupResponse } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import SectionCard from '@/components/SectionCard';
import LoadingButton from '@/components/LoadingButton';
import ChangePasswordForm from '@/components/auth/ChangePasswordForm';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { authService } from '@/services/auth';
import { toApiError } from '@/services/api';
import { ROLE_LABELS } from '@/utils/roles';
import { fullName } from '@/utils/format';

export default function ProfilePage() {
  const { user } = useAuth();
  if (!user) return null;

  return (
    <>
      <PageHeader title="Profile" subtitle="Your account details, password and two-factor authentication." />
      <Grid container spacing={3}>
        <Grid item xs={12} md={5}>
          <SectionCard title="Account">
            <Stack spacing={1.5}>
              <Box>
                <Typography variant="caption" color="text.secondary">
                  Name
                </Typography>
                <Typography>{fullName(user)}</Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">
                  Email
                </Typography>
                <Typography>{user.email}</Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">
                  School
                </Typography>
                <Typography>{user.schoolName || '—'}</Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary" component="p">
                  Roles
                </Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
                  {user.roles.map((r) => (
                    <Chip key={r} size="small" label={ROLE_LABELS[r] || r} />
                  ))}
                </Stack>
              </Box>
            </Stack>
          </SectionCard>
        </Grid>
        <Grid item xs={12} md={7}>
          <Stack spacing={3}>
            <SectionCard title="Change password">
              <ChangePasswordForm />
            </SectionCard>
            <MfaSection />
          </Stack>
        </Grid>
      </Grid>
    </>
  );
}

/* ---------------------------------------------------------------- */

function MfaSection() {
  const { user, updateUser, refreshUser } = useAuth();
  const toast = useToast();
  const enabled = Boolean(user && user.mfaEnabled);
  const [setup, setSetup] = useState<MfaSetupResponse | null>(null);
  const [starting, setStarting] = useState(false);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [enabling, setEnabling] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [disableError, setDisableError] = useState<string | null>(null);
  const [disabling, setDisabling] = useState(false);

  const sync = async (mfaEnabled: boolean) => {
    try {
      await refreshUser();
    } catch (e) {
      /* keep local state */
    }
    updateUser({ mfaEnabled });
  };

  const start = async () => {
    setStarting(true);
    try {
      setSetup(await authService.mfaSetup());
      setCode('');
      setCodeError(null);
    } catch (e) {
      toast.error(e);
    } finally {
      setStarting(false);
    }
  };

  const enable = async () => {
    if (!/^\d{6}$/.test(code.trim())) {
      setCodeError('Enter the 6-digit code shown in your authenticator app.');
      return;
    }
    setEnabling(true);
    setCodeError(null);
    try {
      await authService.mfaEnable(code.trim());
      toast.success('Two-factor authentication is now on.');
      setSetup(null);
      setCode('');
      await sync(true);
    } catch (e) {
      const err = toApiError(e);
      setCodeError(err.code === 'MFA_INVALID' || err.code === 'VALIDATION_ERROR' ? err.message || 'That code is not valid.' : err.message);
    } finally {
      setEnabling(false);
    }
  };

  const disable = async () => {
    if (!password) {
      setDisableError('Enter your password.');
      return;
    }
    setDisabling(true);
    setDisableError(null);
    try {
      await authService.mfaDisable(password);
      toast.success('Two-factor authentication has been turned off.');
      setDisableOpen(false);
      setPassword('');
      await sync(false);
    } catch (e) {
      setDisableError(toApiError(e).message);
    } finally {
      setDisabling(false);
    }
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Copied to clipboard.');
    } catch (e) {
      toast.error('Copy failed; select the text and copy it manually.');
    }
  };

  return (
    <SectionCard
      title="Two-factor authentication"
      subheader="Protect your account with a 6-digit code from an authenticator app."
      action={enabled ? <Chip color="success" size="small" icon={<VerifiedUserOutlined />} label="On" /> : <Chip size="small" variant="outlined" label="Off" />}
    >
      {enabled ? (
        <Stack spacing={2} alignItems="flex-start">
          <Typography variant="body2">
            Signing in requires your password and a code from your authenticator app.
          </Typography>
          <Button variant="outlined" color="error" onClick={() => setDisableOpen(true)}>
            Turn off two-factor authentication
          </Button>
        </Stack>
      ) : !setup ? (
        <Stack spacing={2} alignItems="flex-start">
          <Typography variant="body2">
            You will need an authenticator app such as Google Authenticator, Microsoft Authenticator or a password manager with
            one-time codes.
          </Typography>
          <LoadingButton variant="contained" loading={starting} onClick={start}>
            Set up two-factor authentication
          </LoadingButton>
        </Stack>
      ) : (
        <Stack spacing={2}>
          <Typography variant="body2">
            1. In your authenticator app choose <em>Add account</em> → <em>Enter a setup key</em> (time-based), and enter this
            secret:
          </Typography>
          <TextField
            label="Secret key"
            value={setup.secret}
            InputProps={{ readOnly: true, sx: { fontFamily: 'monospace', letterSpacing: 1 } }}
          />
          <Box>
            <Button size="small" onClick={() => copy(setup.secret)}>
              Copy secret
            </Button>
          </Box>
          <Typography variant="body2">
            Or, if your app accepts a setup link, use this otpauth URL:
          </Typography>
          <TextField
            label="otpauth URL"
            value={setup.otpauthUrl}
            multiline
            InputProps={{ readOnly: true, sx: { fontFamily: 'monospace', fontSize: '0.8rem' } }}
          />
          <Box>
            <Button size="small" onClick={() => copy(setup.otpauthUrl)}>
              Copy URL
            </Button>
          </Box>
          <Typography variant="body2">
            2. Enter the 6-digit code the app shows now to confirm (codes change every 30 seconds).
          </Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'flex-start' }}>
            <TextField
              label="6-digit code"
              id="mfa-enable-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputProps={{ inputMode: 'numeric', maxLength: 6, autoComplete: 'one-time-code' }}
              error={Boolean(codeError)}
              helperText={codeError || ' '}
              sx={{ maxWidth: 200 }}
            />
            <LoadingButton variant="contained" loading={enabling} onClick={enable} sx={{ mt: { sm: 1 } }}>
              Enable
            </LoadingButton>
            <Button onClick={() => setSetup(null)} disabled={enabling} sx={{ mt: { sm: 1 } }}>
              Cancel
            </Button>
          </Stack>
          <Alert severity="info">Keep the secret private. Anyone with it can generate your sign-in codes.</Alert>
        </Stack>
      )}

      <Dialog open={disableOpen} onClose={disabling ? undefined : () => setDisableOpen(false)} maxWidth="xs" fullWidth aria-labelledby="mfa-disable-title">
        <DialogTitle id="mfa-disable-title">Turn off two-factor authentication</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2 }}>
            Confirm with your password. Your account will then be protected by the password only.
          </Typography>
          <TextField
            label="Password"
            id="mfa-disable-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={Boolean(disableError)}
            helperText={disableError || ' '}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDisableOpen(false)} disabled={disabling}>
            Cancel
          </Button>
          <LoadingButton color="error" variant="contained" loading={disabling} onClick={disable}>
            Turn off
          </LoadingButton>
        </DialogActions>
      </Dialog>
    </SectionCard>
  );
}
