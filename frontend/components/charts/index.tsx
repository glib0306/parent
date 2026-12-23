import React from 'react';
import dynamic from 'next/dynamic';
import { Skeleton } from '@mui/material';
import type { TrendLineChartProps } from './TrendLineChart';
import type { SubjectBarChartProps } from './SubjectBarChart';
import type { MultiLineChartProps } from './MultiLineChart';

/**
 * Charts are client-only (ssr: false): recharts and its d3 dependencies are
 * never loaded by the Node 12 server renderer.
 */
const ChartSkeleton = () => <Skeleton variant="rounded" height={240} aria-label="Loading chart" />;

export const TrendLineChart = dynamic<TrendLineChartProps>(() => import('./TrendLineChart'), {
  ssr: false,
  loading: ChartSkeleton,
});

export const SubjectBarChart = dynamic<SubjectBarChartProps>(() => import('./SubjectBarChart'), {
  ssr: false,
  loading: ChartSkeleton,
});

export const MultiLineChart = dynamic<MultiLineChartProps>(() => import('./MultiLineChart'), {
  ssr: false,
  loading: ChartSkeleton,
});
