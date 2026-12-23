import React from 'react';
import { FormControl, InputLabel, MenuItem, Select } from '@mui/material';
import type { ChildSummary } from '@/interfaces';

interface Props {
  childrenList: ChildSummary[];
  value: number | null;
  onChange: (studentId: number) => void;
  id?: string;
}

/** Parent's child picker (SRS 6.2 "Children selection"). */
export default function ChildSelector({ childrenList, value, onChange, id = 'child-selector' }: Props) {
  if (!childrenList.length) return null;
  return (
    <FormControl sx={{ minWidth: 220 }}>
      <InputLabel id={`${id}-label`}>Child</InputLabel>
      <Select
        labelId={`${id}-label`}
        id={id}
        label="Child"
        value={value || ''}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {childrenList.map((c) => (
          <MenuItem key={c.studentId} value={c.studentId}>
            {c.name}
            {c.className ? ` · ${c.className}${c.sectionName ? ` ${c.sectionName}` : ''}` : ''}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}
