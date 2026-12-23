import React, { useState } from 'react';
import NextLink from 'next/link';
import { useForm } from 'react-hook-form';
import { Alert, Box, Link, Stack, TextField, Typography } from '@mui/material';
import AuthLayout from '@/layouts/AuthLayout';
import LoadingButton from '@/components/LoadingButton';
import { authService } from '@/services/auth';
import { toApiError } from '@/services/api';
import { fieldState, muiField } from '@/utils/forms';
import { EMAIL_PATTERN } from '@/utils/validation';

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<{ email: string }>({ defaultValues: { email: '' } });

  const onSubmit = async ({ email }: { email: string }) => {
    setError(null);
    try {
      await authService.forgotPassword(email.trim());
      setSent(true);
    } catch (e) {
      setError(toApiError(e).message);
    }
  };

  return (
    <AuthLayout>
      <Typography variant="h5" component="h1" gutterBottom>
        Reset your password
      </Typography>
      {sent ? (
        <Alert severity="success" role="status">
          If an account exists for that email, a password reset link has been sent. Check your inbox.
        </Alert>
      ) : (
        <>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            Enter your account email and we will send you a reset link.
          </Typography>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
          <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
            <Stack spacing={2}>
              <TextField
                label="Email"
                type="email"
                autoComplete="email"
                required
                {...muiField(register, 'email', {
                  required: 'Email is required.',
                  pattern: { value: EMAIL_PATTERN, message: 'Enter a valid email address.' },
                })}
                {...fieldState(errors.email)}
              />
              <LoadingButton type="submit" variant="contained" size="large" loading={isSubmitting} fullWidth>
                Send reset link
              </LoadingButton>
            </Stack>
          </Box>
        </>
      )}
      <Box sx={{ textAlign: 'center', mt: 3 }}>
        <NextLink href="/login" passHref>
          <Link variant="body2">Back to sign in</Link>
        </NextLink>
      </Box>
    </AuthLayout>
  );
}
