import React from 'react';
import { Chip, ChipProps } from '@mui/material';
import { humanize } from '@/utils/format';

type ChipColor = ChipProps['color'];

const COLORS: Record<string, ChipColor> = {
  improving: 'success',
  declining: 'error',
  stable: 'info',
  // attendance
  present: 'success',
  absent: 'error',
  late: 'warning',
  excused: 'info',
  sick_leave: 'secondary',
  early_departure: 'warning',
  // homework
  assigned: 'default',
  submitted: 'info',
  graded: 'success',
  // exams
  draft: 'default',
  scheduled: 'info',
  marks_entry: 'warning',
  pending_approval: 'warning',
  approved: 'secondary',
  published: 'success',
  // generic / meetings / explanations / AI
  active: 'success',
  inactive: 'default',
  pending: 'warning',
  requested: 'warning',
  pending_review: 'warning',
  accepted: 'success',
  declined: 'error',
  rejected: 'error',
  overridden: 'info',
  completed: 'success',
  cancelled: 'default',
  low: 'success',
  medium: 'warning',
  high: 'error',
};

interface Props {
  status: string | null | undefined;
  label?: string;
  size?: ChipProps['size'];
  variant?: ChipProps['variant'];
}

export default function StatusChip({ status, label, size = 'small', variant }: Props) {
  if (!status) return <Chip size={size} label={label || 'Not recorded'} variant="outlined" />;
  return (
    <Chip
      size={size}
      color={COLORS[status] || 'default'}
      variant={variant || (COLORS[status] === 'default' ? 'outlined' : 'filled')}
      label={label || humanize(status)}
    />
  );
}
