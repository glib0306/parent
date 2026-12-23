import React from 'react';
import { Box, Typography } from '@mui/material';
import InboxOutlined from '@mui/icons-material/InboxOutlined';

interface Props {
  title?: string;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  compact?: boolean;
}

export default function EmptyState({ title = 'Nothing here yet', description, icon, action, compact }: Props) {
  return (
    <Box
      sx={{
        textAlign: 'center',
        py: compact ? 3 : 6,
        px: 2,
        color: 'text.secondary',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 1,
      }}
    >
      <Box sx={{ fontSize: compact ? 32 : 44, opacity: 0.6, display: 'flex' }} aria-hidden>
        {icon || <InboxOutlined fontSize="inherit" />}
      </Box>
      <Typography variant="subtitle1" color="text.primary">
        {title}
      </Typography>
      {description && (
        <Typography variant="body2" component="div">
          {description}
        </Typography>
      )}
      {action && <Box sx={{ mt: 1 }}>{action}</Box>}
    </Box>
  );
}
