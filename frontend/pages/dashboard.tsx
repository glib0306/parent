import React from 'react';
import { useAuth } from '@/contexts/AuthContext';
import AdminDashboard from '@/components/dashboards/AdminDashboard';
import TeacherDashboard from '@/components/dashboards/TeacherDashboard';
import ParentDashboard from '@/components/dashboards/ParentDashboard';
import StudentDashboard from '@/components/dashboards/StudentDashboard';
import { dashboardKind } from '@/utils/roles';

export default function DashboardPage() {
  const { user } = useAuth();
  if (!user) return null;
  switch (dashboardKind(user)) {
    case 'admin':
      return <AdminDashboard />;
    case 'teacher':
      return <TeacherDashboard />;
    case 'parent':
      return <ParentDashboard />;
    default:
      return <StudentDashboard />;
  }
}
