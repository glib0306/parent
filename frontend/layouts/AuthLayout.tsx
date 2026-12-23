import React from 'react';
import { Box, Card, CardContent, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import SchoolOutlined from '@mui/icons-material/SchoolOutlined';
import DarkModeOutlined from '@mui/icons-material/DarkModeOutlined';
import LightModeOutlined from '@mui/icons-material/LightModeOutlined';
import { useThemeMode } from '@/contexts/ThemeModeContext';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const { mode, toggleMode } = useThemeMode();
  return (
    <Box
      component="main"
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        p: 2,
        background: (t) =>
          t.palette.mode === 'dark'
            ? 'radial-gradient(circle at 20% 10%, #1d2a4a 0%, #0f1420 60%)'
            : 'radial-gradient(circle at 20% 10%, #dfe7ff 0%, #f4f6fb 60%)',
      }}
    >
      <Box sx={{ position: 'fixed', top: 12, right: 12 }}>
        <Tooltip title={mode === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
          <IconButton onClick={toggleMode} aria-label="Toggle light or dark theme">
            {mode === 'dark' ? <LightModeOutlined /> : <DarkModeOutlined />}
          </IconButton>
        </Tooltip>
      </Box>
      <Box sx={{ width: '100%', maxWidth: 440 }}>
        <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="center" sx={{ mb: 3 }}>
          <SchoolOutlined color="primary" sx={{ fontSize: 36 }} aria-hidden />
          <Box>
            <Typography variant="h5" component="p" lineHeight={1.1}>
              SLPPCS
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Student Learning Progress &amp; Parent Communication
            </Typography>
          </Box>
        </Stack>
        <Card>
          <CardContent sx={{ p: { xs: 3, sm: 4 } }}>{children}</CardContent>
        </Card>
      </Box>
    </Box>
  );
}
