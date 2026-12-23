import React from 'react';
import { Button, ButtonProps, CircularProgress } from '@mui/material';

interface Props extends ButtonProps {
  loading?: boolean;
}

/** Button that shows a spinner and disables itself while `loading`. */
export default function LoadingButton({ loading, disabled, children, startIcon, ...rest }: Props) {
  return (
    <Button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading ? true : undefined}
      startIcon={loading ? <CircularProgress size={16} color="inherit" /> : startIcon}
    >
      {children}
    </Button>
  );
}
