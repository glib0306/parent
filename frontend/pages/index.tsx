import React, { useEffect } from 'react';
import { useRouter } from 'next/router';
import LoadingState from '@/components/LoadingState';
import { useAuth } from '@/contexts/AuthContext';

export default function Home() {
  const { status } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (status === 'authenticated') router.replace('/dashboard');
    else if (status === 'unauthenticated') router.replace('/login');
  }, [status, router]);
  return <LoadingState label="Loading SLPPCS…" minHeight="100vh" />;
}
