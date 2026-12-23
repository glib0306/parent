import React, { useEffect } from 'react';
import { useRouter } from 'next/router';
import { Alert, Box, Button, Typography } from '@mui/material';
import AuthLayout from '@/layouts/AuthLayout';
import LoadingState from '@/components/LoadingState';
import ChangePasswordForm from '@/components/auth/ChangePasswordForm';
import { useAuth } from '@/contexts/AuthContext';
import { fullName } from '@/utils/format';

function safeNext(next: unknown): string {
  return typeof next === 'string' && next.charAt(0) === '/' && next.charAt(1) !== '/' && next.indexOf('/change-password') !== 0
    ? next
    : '/dashboard';
}

/**
 * Forced password change (AuthUser.mustChangePassword). Rendered without the
 * dashboard navigation so nothing else can be reached until it is done; the
 * API also refuses every non-auth endpoint with 403 PASSWORD_CHANGE_REQUIRED.
 */
export default function ChangePasswordPage() {
  const { status, user, refreshUser, updateUser, logout } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === 'unauthenticated') router.replace('/login');
    else if (status === 'authenticated' && user && !user.mustChangePassword) router.replace(safeNext(router.query.next));
  }, [status, user, router]);

  if (status !== 'authenticated' || !user) {
    return (
      <AuthLayout>
        <LoadingState label="Restoring your session…" />
      </AuthLayout>
    );
  }

  const done = async () => {
    try {
      await refreshUser();
    } catch (e) {
      /* fall through to the local update */
    }
    updateUser({ mustChangePassword: false });
  };

  return (
    <AuthLayout>
      <Typography variant="h5" component="h1" gutterBottom>
        Choose a new password
      </Typography>
      <Alert severity="warning" sx={{ mb: 3 }}>
        {fullName(user)}, you need to set a new password before you can continue. Use the temporary password you were given
        as the current password.
      </Alert>
      <ChangePasswordForm onChanged={done} submitLabel="Save and continue" />
      <Box sx={{ mt: 3, textAlign: 'center' }}>
        <Button onClick={() => logout()} size="small">
          Sign out instead
        </Button>
      </Box>
    </AuthLayout>
  );
}
