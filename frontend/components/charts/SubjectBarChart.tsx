import React from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useTheme } from '@mui/material/styles';

export interface SubjectBarChartProps {
  data: { name: string; value: number }[];
  height?: number;
  valueLabel?: string;
}

/** Horizontal bars, one per subject, coloured by performance band. */
export default function SubjectBarChart({ data, height, valueLabel = 'Average' }: SubjectBarChartProps) {
  const theme = useTheme();
  const axis = { fontSize: 12, fill: theme.palette.text.secondary };
  const h = height || Math.max(160, data.length * 36 + 40);
  const colorFor = (v: number) =>
    v >= 75 ? theme.palette.success.main : v >= 50 ? theme.palette.primary.main : theme.palette.warning.main;
  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 8 }}>
        <CartesianGrid stroke={theme.palette.divider} horizontal={false} />
        <XAxis type="number" domain={[0, 100]} tick={axis} unit="%" stroke={theme.palette.divider} />
        <YAxis type="category" dataKey="name" tick={axis} width={110} stroke={theme.palette.divider} />
        <Tooltip
          cursor={{ fill: theme.palette.action.hover }}
          contentStyle={{ background: theme.palette.background.paper, border: `1px solid ${theme.palette.divider}`, borderRadius: 8 }}
          formatter={(v: number) => [`${Number(v).toFixed(1)}%`, valueLabel]}
        />
        <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={18}>
          {data.map((d) => (
            <Cell key={d.name} fill={colorFor(d.value)} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
