import React, { useMemo } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useTheme } from '@mui/material/styles';

export interface MultiLineSeries {
  name: string;
  points: { date: string; value: number }[];
}

export interface MultiLineChartProps {
  series: MultiLineSeries[];
  height?: number;
  formatX?: (v: string) => string;
}

/** One line per subject over time (student progress). */
export default function MultiLineChart({ series, height = 300, formatX }: MultiLineChartProps) {
  const theme = useTheme();
  const palette = [
    theme.palette.primary.main,
    theme.palette.secondary.main,
    theme.palette.warning.main,
    theme.palette.error.main,
    theme.palette.info.main,
    theme.palette.success.main,
    '#8e6ad8',
    '#d86aa6',
  ];
  const data = useMemo(() => {
    const byDate = new Map<string, Record<string, string | number>>();
    series.forEach((s) =>
      s.points.forEach((p) => {
        const row = byDate.get(p.date) || { date: p.date };
        row[s.name] = p.value;
        byDate.set(p.date, row);
      }),
    );
    return Array.from(byDate.values()).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }, [series]);
  const axis = { fontSize: 12, fill: theme.palette.text.secondary };
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: -8 }}>
        <CartesianGrid stroke={theme.palette.divider} vertical={false} />
        <XAxis dataKey="date" tick={axis} tickFormatter={formatX} stroke={theme.palette.divider} />
        <YAxis domain={[0, 100]} tick={axis} unit="%" stroke={theme.palette.divider} />
        <Tooltip
          contentStyle={{ background: theme.palette.background.paper, border: `1px solid ${theme.palette.divider}`, borderRadius: 8 }}
          labelFormatter={formatX ? (l) => formatX(String(l)) : undefined}
          formatter={(v: number, n: string) => [`${Number(v).toFixed(1)}%`, n]}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {series.map((s, i) => (
          <Line
            key={s.name}
            type="monotone"
            dataKey={s.name}
            stroke={palette[i % palette.length]}
            strokeWidth={2}
            dot={{ r: 3 }}
            connectNulls
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
