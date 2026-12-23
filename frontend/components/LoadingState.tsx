import React from 'react';
import { Box, CircularProgress, Typography } from '@mui/material';

interface Props {
  label?: string;
  minHeight?: number | string;
}

/** Centred progress indicator with an accessible label (UIR-006). */
export default function LoadingState({ label = 'Loading…', minHeight = 200 }: Props) {
  return (
    <Box
      role="status"
      aria-live="polite"
      sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, minHeight }}
    >
      <CircularProgress size={32} aria-label={label} />
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
    </Box>
  );
}
