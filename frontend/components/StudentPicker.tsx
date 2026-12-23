import React, { useEffect, useState } from 'react';
import { Autocomplete, CircularProgress, TextField } from '@mui/material';
import type { Student } from '@/interfaces';
import { studentService } from '@/services/students';
import { useDebounce } from '@/hooks/useDebounce';
import { fullName } from '@/utils/format';

interface Props {
  value: Student | null;
  onChange: (student: Student | null) => void;
  label?: string;
  id?: string;
  required?: boolean;
  error?: boolean;
  helperText?: string;
}

/** Async student search backed by GET /students?search= */
export default function StudentPicker({
  value,
  onChange,
  label = 'Student',
  id = 'student-picker',
  required,
  error,
  helperText,
}: Props) {
  const [input, setInput] = useState('');
  const [options, setOptions] = useState<Student[]>([]);
  const [loading, setLoading] = useState(false);
  const q = useDebounce(input, 300);

  useEffect(() => {
    let active = true;
    setLoading(true);
    studentService
      .list({ search: q || undefined, pageSize: 20 })
      .then((res) => {
        if (active) setOptions(res.data);
      })
      .catch(() => {
        if (active) setOptions([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [q]);

  return (
    <Autocomplete
      id={id}
      value={value}
      options={options}
      loading={loading}
      filterOptions={(x) => x}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      getOptionLabel={(s) => `${fullName(s)} (${s.studentNo})`}
      onChange={(_e, v) => onChange(v)}
      onInputChange={(_e, v) => setInput(v)}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          required={required}
          error={error}
          helperText={helperText}
          InputProps={{
            ...params.InputProps,
            endAdornment: (
              <>
                {loading ? <CircularProgress color="inherit" size={16} /> : null}
                {params.InputProps.endAdornment}
              </>
            ),
          }}
        />
      )}
    />
  );
}
