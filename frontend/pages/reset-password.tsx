import React, { useState } from 'react';
import NextLink from 'next/link';
import { useRouter } from 'next/router';
import { useForm } from 'react-hook-form';
import { Alert, Box, Button, Link, Stack, TextField, Typography } from '@mui/material';
import AuthLayout from '@/layouts/AuthLayout';
import LoadingButton from '@/components/LoadingButton';
import { authService } from '@/services/auth';
import { toApiError } from '@/services/api';
import { fieldState, muiField } from '@/utils/forms';
import { PASSWORD_RULE_TEXT, validatePassword } from '@/utils/validation';

interface FormValues {
  password: string;
  confirm: string;
}

export default function ResetPasswordPage() {
  const router = useRouter();
  const token = typeof router.query.token === 'string' ? router.query.token : '';
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ defaultValues: { password: '', confirm: '' } });

  const onSubmit = async (values: FormValues) => {
    setError(null);
    try {
      await authService.resetPassword(token, values.password);
      setDone(true);
    } catch (e) {
      setError(toApiError(e).message);
    }
  };

  return (
    <AuthLayout>
      <Typography variant="h5" component="h1" gutterBottom>
        Choose a new password
      </Typography>
      {router.isReady && !token && (
        <Alert severity="error" sx={{ mb: 2 }}>
          This reset link is missing its token. Request a new link from the{' '}
          <NextLink href="/forgot-password" passHref>
            <Link>forgot password</Link>
          </NextLink>{' '}
          page.
        </Alert>
      )}
      {done ? (
        <>
          <Alert severity="success" sx={{ mb: 2 }}>
            Your password has been reset. You can now sign in.
          </Alert>
          <NextLink href="/login" passHref>
            <Button component="a" variant="contained" fullWidth>
              Go to sign in
            </Button>
          </NextLink>
        </>
      ) : (
        <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
          <Stack spacing={2}>
            <TextField
              label="New password"
              type="password"
              autoComplete="new-password"
              required
              {...muiField(register, 'password', { validate: validatePassword })}
              {...fieldState(errors.password, PASSWORD_RULE_TEXT)}
            />
            <TextField
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              required
              {...muiField(register, 'confirm', {
                validate: (v) => v === getValues('password') || 'Passwords do not match.',
              })}
              {...fieldState(errors.confirm)}
            />
            <LoadingButton type="submit" variant="contained" size="large" loading={isSubmitting} disabled={!token} fullWidth>
              Reset password
            </LoadingButton>
          </Stack>
        </Box>
      )}
    </AuthLayout>
  );
}
