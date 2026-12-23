import { PaletteMode } from '@mui/material';
import { alpha, createTheme, Theme } from '@mui/material/styles';

export const DRAWER_WIDTH = 248;

/** Single source for typography, spacing, radii and palette (UIR-014). */
export function createAppTheme(mode: PaletteMode): Theme {
  const isDark = mode === 'dark';
  const primary = isDark ? '#7aa7ff' : '#2952cc';

  return createTheme({
    palette: {
      mode,
      primary: { main: primary },
      secondary: { main: isDark ? '#5fd3c4' : '#0f8b7d' },
      success: { main: isDark ? '#5cc98a' : '#1e8a4c' },
      warning: { main: isDark ? '#f0b44c' : '#b86e00' },
      error: { main: isDark ? '#ff7a7a' : '#c62828' },
      info: { main: isDark ? '#6cc3ff' : '#0277bd' },
      background: {
        default: isDark ? '#0f1420' : '#f4f6fb',
        paper: isDark ? '#171e2e' : '#ffffff',
      },
      divider: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)',
      text: {
        primary: isDark ? '#e7ecf5' : '#1a2233',
        secondary: isDark ? '#9aa6bd' : '#5b6578',
      },
    },
    shape: { borderRadius: 10 },
    spacing: 8,
    typography: {
      fontFamily: '"Inter", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
      h4: { fontWeight: 700, fontSize: '1.6rem', letterSpacing: '-0.01em' },
      h5: { fontWeight: 700, fontSize: '1.3rem' },
      h6: { fontWeight: 600, fontSize: '1.05rem' },
      subtitle1: { fontWeight: 600 },
      subtitle2: { fontWeight: 600, fontSize: '0.85rem' },
      button: { textTransform: 'none', fontWeight: 600 },
      overline: { fontWeight: 700, letterSpacing: '0.08em' },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: { WebkitFontSmoothing: 'antialiased' },
        },
      },
      MuiPaper: {
        defaultProps: { elevation: 0 },
        styleOverrides: {
          root: { backgroundImage: 'none' },
          outlined: { borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)' },
        },
      },
      MuiCard: {
        defaultProps: { variant: 'outlined' },
      },
      MuiButton: {
        defaultProps: { disableElevation: true },
      },
      MuiTextField: {
        defaultProps: { size: 'small', fullWidth: true },
      },
      MuiFormControl: {
        defaultProps: { size: 'small' },
      },
      MuiTableCell: {
        styleOverrides: {
          head: {
            fontWeight: 600,
            fontSize: '0.8rem',
            color: isDark ? '#9aa6bd' : '#5b6578',
            backgroundColor: isDark ? alpha('#ffffff', 0.02) : alpha('#0f172a', 0.02),
          },
        },
      },
      MuiChip: {
        styleOverrides: { root: { fontWeight: 600 } },
      },
      MuiTab: {
        styleOverrides: { root: { textTransform: 'none', fontWeight: 600, minHeight: 44 } },
      },
      MuiListItemButton: {
        styleOverrides: {
          root: {
            borderRadius: 8,
            '&.Mui-selected': {
              backgroundColor: alpha(primary, isDark ? 0.18 : 0.1),
              color: primary,
              '& .MuiListItemIcon-root': { color: primary },
            },
          },
        },
      },
      MuiDialogTitle: {
        styleOverrides: { root: { fontWeight: 700 } },
      },
    },
  });
}
