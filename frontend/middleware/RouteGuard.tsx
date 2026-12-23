import React, { useEffect } from 'react';
import { useRouter } from 'next/router';
import NextLink from 'next/link';
import { Box, Button } from '@mui/material';
import LockOutlined from '@mui/icons-material/LockOutlined';
import type { AuthUser, RoleCode } from '@/interfaces';
import { useAuth } from '@/contexts/AuthContext';
import LoadingState from '@/components/LoadingState';
import EmptyState from '@/components/EmptyState';
import { hasAnyRole } from '@/utils/roles';

interface Props {
  /** Roles allowed on this route; undefined = any signed-in user. */
  roles?: RoleCode[];
  /** Extra permission check (e.g. messages.moderate). */
  allow?: (user: AuthUser) => boolean;
  children: React.ReactNode;
}

/**
 * Client-side route guard. Redirects anonymous users to /login?next=… and shows
 * an "access denied" state for signed-in users without the required role.
 * (Authorization is enforced by the API; this only shapes the UI.)
 */
export default function RouteGuard({ roles, allow, children }: Props) {
  const { status, user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === 'unauthenticated') {
      const next = router.asPath && router.asPath !== '/' ? `?next=${encodeURIComponent(router.asPath)}` : '';
      router.replace(`/login${next}`);
    }
  }, [status, router]);

  // Forced password change (API: every non-auth endpoint answers 403 until done).
  const mustChange = Boolean(user && user.mustChangePassword);
  useEffect(() => {
    if (status === 'authenticated' && mustChange) {
      router.replace(`/change-password?next=${encodeURIComponent(router.asPath || '/dashboard')}`);
    }
  }, [status, mustChange, router]);

  if (status === 'authenticated' && mustChange) {
    return <LoadingState label="Redirecting to change your password…" minHeight="60vh" />;
  }

  if (status !== 'authenticated' || !user) {
    return <LoadingState label={status === 'unauthenticated' ? 'Redirecting to sign in…' : 'Restoring your session…'} minHeight="60vh" />;
  }

  if ((roles && !hasAnyRole(user, roles)) || (allow && !allow(user))) {
    return (
      <Box sx={{ py: 8 }}>
        <EmptyState
          icon={<LockOutlined fontSize="inherit" />}
          title="Access denied"
          description="Your role does not have access to this page."
          action={
            <NextLink href="/dashboard" passHref>
              <Button component="a" variant="contained">
                Back to dashboard
              </Button>
            </NextLink>
          }
        />
      </Box>
    );
  }

  return <>{children}</>;
}
