import React from 'react';
import { useRouter } from 'next/router';
import LoadingState from '@/components/LoadingState';
import ParentDashboard from '@/components/dashboards/ParentDashboard';

/** A parent's dashboard as the parent sees it, read-only, for the school administrator (GET /parents/:id/dashboard). */
export default function ParentDashboardPage() {
  const router = useRouter();
  const id = Number(router.query.id);
  if (!router.isReady) return <LoadingState />;
  return <ParentDashboard key={id} parentId={id} />;
}
