import React from 'react';
import { useRouter } from 'next/router';
import LoadingState from '@/components/LoadingState';
import TeacherDashboard from '@/components/dashboards/TeacherDashboard';

/** A teacher's dashboard as the teacher sees it, read-only, for school leaders (GET /teachers/:id/dashboard). */
export default function TeacherDashboardPage() {
  const router = useRouter();
  const id = Number(router.query.id);
  if (!router.isReady) return <LoadingState />;
  return <TeacherDashboard key={id} teacherId={id} />;
}
