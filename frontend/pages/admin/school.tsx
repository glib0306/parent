import React from 'react';
import { useRouter } from 'next/router';
import { Box, Paper, Tab, Tabs } from '@mui/material';
import PageHeader from '@/components/PageHeader';
import LoadingState from '@/components/LoadingState';
import { BranchesTab, DepartmentsTab, SchoolProfileTab } from '@/components/admin/SchoolStructureTabs';
import AcademicYearsTab from '@/components/admin/AcademicYearsTab';
import { ClassesTab, GradingScalesTab, SubjectsTab } from '@/components/admin/AcademicStructureTabs';
import { AuditLogTab, SettingsTab, UsersTab } from '@/components/admin/SystemTabs';
import { useAuth } from '@/contexts/AuthContext';

type TabKey = 'profile' | 'branches' | 'departments' | 'years' | 'classes' | 'subjects' | 'grading' | 'settings' | 'users' | 'audit';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'profile', label: 'School profile' },
  { key: 'branches', label: 'Branches' },
  { key: 'departments', label: 'Departments' },
  { key: 'years', label: 'Academic years' },
  { key: 'classes', label: 'Classes & sections' },
  { key: 'subjects', label: 'Subjects' },
  { key: 'grading', label: 'Grading scales' },
  { key: 'settings', label: 'Settings' },
  { key: 'users', label: 'Users' },
  { key: 'audit', label: 'Audit log' },
];

/** School administration (school_admin, super_admin). */
export default function SchoolAdminPage() {
  const router = useRouter();
  const { user } = useAuth();
  const queryTab = typeof router.query.tab === 'string' ? (router.query.tab as TabKey) : 'profile';
  const tab: TabKey = TABS.some((t) => t.key === queryTab) ? queryTab : 'profile';

  const setTab = (t: TabKey) =>
    router.replace({ pathname: router.pathname, query: { ...router.query, tab: t } }, undefined, { shallow: true });

  if (!router.isReady) return <LoadingState />;

  return (
    <>
      <PageHeader
        title="School administration"
        subtitle={user && user.schoolName ? `Configuration of ${user.schoolName}.` : 'School configuration, structure and accounts.'}
      />
      <Paper variant="outlined" sx={{ mb: 3 }}>
        <Tabs value={tab} onChange={(_e, v: TabKey) => setTab(v)} variant="scrollable" scrollButtons="auto" aria-label="School administration sections">
          {TABS.map((t) => (
            <Tab key={t.key} value={t.key} label={t.label} id={`tab-${t.key}`} aria-controls={`tabpanel-${t.key}`} />
          ))}
        </Tabs>
      </Paper>
      <Box role="tabpanel" id={`tabpanel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'profile' && <SchoolProfileTab />}
        {tab === 'branches' && <BranchesTab />}
        {tab === 'departments' && <DepartmentsTab />}
        {tab === 'years' && <AcademicYearsTab />}
        {tab === 'classes' && <ClassesTab />}
        {tab === 'subjects' && <SubjectsTab />}
        {tab === 'grading' && <GradingScalesTab />}
        {tab === 'settings' && <SettingsTab />}
        {tab === 'users' && <UsersTab />}
        {tab === 'audit' && <AuditLogTab />}
      </Box>
    </>
  );
}
