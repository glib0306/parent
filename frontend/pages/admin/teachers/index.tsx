import React, { useState } from 'react';
import NextLink from 'next/link';
import { Button } from '@mui/material';
import type { TeacherListItem } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import DataTable, { Column } from '@/components/DataTable';
import StatusChip from '@/components/StatusChip';
import { useApi } from '@/hooks/useApi';
import { useDebounce } from '@/hooks/useDebounce';
import { teacherService } from '@/services/people';
import { fullName, humanize } from '@/utils/format';

/** Read-only teacher list for school leaders and counselors, leading to each teacher's dashboard. */
export default function TeachersPage() {
  const [search, setSearch] = useState('');
  const q = useDebounce(search);
  const list = useApi<TeacherListItem[]>(() => teacherService.list(q || undefined), [q]);

  const columns: Column<TeacherListItem>[] = [
    { key: 'employeeNo', label: 'Employee no.', render: (t) => t.employeeNo || '—' },
    { key: 'name', label: 'Name', sortable: true, value: (t) => fullName(t), render: (t) => fullName(t) },
    { key: 'email', label: 'Email', hideOnMobile: true, render: (t) => t.email || '—' },
    { key: 'departmentName', label: 'Department', hideOnMobile: true, render: (t) => t.departmentName || '—' },
    {
      key: 'employmentStatus',
      label: 'Status',
      sortable: true,
      value: (t) => t.employmentStatus || '',
      render: (t) => (t.employmentStatus ? <StatusChip status={t.employmentStatus} label={humanize(t.employmentStatus)} /> : '—'),
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (t) => (
        <NextLink href={`/admin/teachers/${t.id}`} passHref>
          <Button size="small" component="a" aria-label={`Dashboard of ${fullName(t)}`}>
            Dashboard
          </Button>
        </NextLink>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Teachers" subtitle="Open a teacher's dashboard to see their classes and workload as they see them." />
      <DataTable
        ariaLabel="Teachers"
        columns={columns}
        rows={list.data || []}
        rowKey={(t) => t.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        searchable
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by name or employee no."
        emptyTitle="No teachers found"
      />
    </>
  );
}
