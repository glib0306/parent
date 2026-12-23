import React from 'react';
import NextLink from 'next/link';
import { Button } from '@mui/material';
import AuthLayout from '@/layouts/AuthLayout';
import EmptyState from '@/components/EmptyState';

export default function NotFound() {
  return (
    <AuthLayout>
      <EmptyState
        title="Page not found"
        description="The page you are looking for does not exist."
        action={
          <NextLink href="/" passHref>
            <Button component="a" variant="contained">
              Go home
            </Button>
          </NextLink>
        }
      />
    </AuthLayout>
  );
}
