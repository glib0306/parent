import React from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useTheme } from '@mui/material/styles';

export interface TrendLineChartProps {
  data: Record<string, string | number | null>[];
  xKey: string;
  yKey: string;
  yLabel?: string;
  height?: number;
  yDomain?: [number, number];
  formatX?: (v: string) => string;
  unit?: string;
}

export default function TrendLineChart({
  data,
  xKey,
  yKey,
  yLabel,
  height = 260,
  yDomain = [0, 100],
  formatX,
  unit = '%',
}: TrendLineChartProps) {
  const theme = useTheme();
  const axis = { fontSize: 12, fill: theme.palette.text.secondary };
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: -8 }}>
        <CartesianGrid stroke={theme.palette.divider} vertical={false} />
        <XAxis dataKey={xKey} tick={axis} tickFormatter={formatX} stroke={theme.palette.divider} />
        <YAxis domain={yDomain} tick={axis} unit={unit} stroke={theme.palette.divider} />
        <Tooltip
          contentStyle={{ background: theme.palette.background.paper, border: `1px solid ${theme.palette.divider}`, borderRadius: 8 }}
          labelFormatter={formatX ? (l) => formatX(String(l)) : undefined}
          formatter={(v: number) => [`${Number(v).toFixed(1)}${unit}`, yLabel || yKey]}
        />
        <Line type="monotone" dataKey={yKey} stroke={theme.palette.primary.main} strokeWidth={2.5} dot={{ r: 3 }} connectNulls />
      </LineChart>
    </ResponsiveContainer>
  );
}
