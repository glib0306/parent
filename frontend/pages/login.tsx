import React, { useEffect, useRef, useState } from 'react';
import NextLink from 'next/link';
import { useRouter } from 'next/router';
import { useForm } from 'react-hook-form';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  IconButton,
  InputAdornment,
  Link,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import AuthLayout from '@/layouts/AuthLayout';
import LoadingButton from '@/components/LoadingButton';
import { useAuth } from '@/contexts/AuthContext';
import { toApiError } from '@/services/api';
import { fieldState, muiField } from '@/utils/forms';
import { EMAIL_PATTERN } from '@/utils/validation';
import { DEMO_ACCOUNTS, DEMO_PASSWORD, SHOW_DEMO_ACCOUNTS } from '@/utils/demoAccounts';

interface FormValues {
  email: string;
  password: string;
  mfaCode: string;
}

function safeNext(next: unknown): string {
  return typeof next === 'string' && next.charAt(0) === '/' && next.charAt(1) !== '/' ? next : '/dashboard';
}

export default function LoginPage() {
  const { login, status, user } = useAuth();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [showPw, setShowPw] = useState(false);
  /** Set once the API answered MFA_REQUIRED / MFA_INVALID for these credentials. */
  const [mfaStep, setMfaStep] = useState(false);
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ defaultValues: { email: '', password: '', mfaCode: '' } });

  // The single place that leaves the login page once signed in (also covers a
  // visit while already signed in). Redirecting from onSubmit as well made two
  // navigations race, and Next aborted one with a console error.
  const redirected = useRef(false);
  useEffect(() => {
    if (status !== 'authenticated' || redirected.current) return;
    redirected.current = true;
    const next = safeNext(router.query.next);
    router.replace(user && user.mustChangePassword ? `/change-password?next=${encodeURIComponent(next)}` : next);
  }, [status, router, user]);

  const onSubmit = async (values: FormValues) => {
    setError(null);
    try {
      await login(values.email.trim(), values.password, mfaStep ? values.mfaCode.trim() : undefined);
      // The effect above redirects once the auth status turns 'authenticated'.
    } catch (e) {
      const err = toApiError(e);
      if (err.code === 'MFA_REQUIRED') {
        setMfaStep(true);
        setValue('mfaCode', '');
        return;
      }
      if (err.code === 'MFA_INVALID') {
        setMfaStep(true);
        setValue('mfaCode', '');
        setError('That code is not valid or has expired. Enter the current 6-digit code from your authenticator app.');
        return;
      }
      setError(
        err.code === 'UNAUTHENTICATED' || err.code === 'VALIDATION_ERROR'
          ? err.message || 'Invalid email or password.'
          : err.message,
      );
    }
  };

  return (
    <AuthLayout>
      <Typography variant="h5" component="h1" gutterBottom>
        Sign in
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        Use the account provided by your school.
      </Typography>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }} role="alert">
          {error}
        </Alert>
      )}
      <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
        <Stack spacing={2}>
          <TextField
            label="Email"
            type="email"
            autoComplete="email"
            autoFocus={!mfaStep}
            required
            InputProps={{ readOnly: mfaStep }}
            {...muiField(register, 'email', {
              required: 'Email is required.',
              pattern: { value: EMAIL_PATTERN, message: 'Enter a valid email address.' },
            })}
            {...fieldState(errors.email)}
          />
          <TextField
            label="Password"
            type={showPw ? 'text' : 'password'}
            autoComplete="current-password"
            required
            {...muiField(register, 'password', { required: 'Password is required.' })}
            {...fieldState(errors.password)}
            InputProps={{
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPw(!showPw)}
                    edge="end"
                  >
                    {showPw ? <VisibilityOff /> : <Visibility />}
                  </IconButton>
                </InputAdornment>
              ),
            }}
          />
          {mfaStep && (
            <>
              <Alert severity="info">
                Two-factor authentication is on for this account. Enter the 6-digit code from your authenticator app.
              </Alert>
              <TextField
                label="Authentication code"
                autoComplete="one-time-code"
                autoFocus
                required
                inputProps={{ inputMode: 'numeric', maxLength: 6, pattern: '[0-9]*' }}
                {...muiField(register, 'mfaCode', {
                  validate: (v) => !mfaStep || /^\d{6}$/.test(v.trim()) || 'Enter the 6-digit code.',
                })}
                {...fieldState(errors.mfaCode)}
              />
            </>
          )}
          <LoadingButton type="submit" variant="contained" size="large" loading={isSubmitting} fullWidth>
            {mfaStep ? 'Verify and sign in' : 'Sign in'}
          </LoadingButton>
          {mfaStep && (
            <Box sx={{ textAlign: 'center' }}>
              <Link
                component="button"
                type="button"
                variant="body2"
                onClick={() => {
                  setMfaStep(false);
                  setError(null);
                  setValue('mfaCode', '');
                }}
              >
                Use a different account
              </Link>
            </Box>
          )}
          <Box sx={{ textAlign: 'center' }}>
            <NextLink href="/forgot-password" passHref>
              <Link variant="body2">Forgot your password?</Link>
            </NextLink>
          </Box>
        </Stack>
      </Box>

      {SHOW_DEMO_ACCOUNTS && (
        <Accordion disableGutters variant="outlined" sx={{ mt: 3 }}>
          <AccordionSummary expandIcon={<ExpandMore />} aria-controls="demo-accounts" id="demo-accounts-header">
            <Typography variant="subtitle2">Demo accounts</Typography>
          </AccordionSummary>
          <AccordionDetails id="demo-accounts" sx={{ pt: 0 }}>
            <Typography variant="caption" color="text.secondary">
              All demo accounts use the password <code>{DEMO_PASSWORD}</code>. Click one to fill the form.
            </Typography>
            <List dense>
              {DEMO_ACCOUNTS.map((a) => (
                <ListItemButton
                  key={a.email}
                  onClick={() => {
                    setValue('email', a.email, { shouldValidate: true });
                    setValue('password', DEMO_PASSWORD, { shouldValidate: true });
                  }}
                >
                  <ListItemText primary={a.email} secondary={a.role} />
                </ListItemButton>
              ))}
            </List>
          </AccordionDetails>
        </Accordion>
      )}
    </AuthLayout>
  );
}
