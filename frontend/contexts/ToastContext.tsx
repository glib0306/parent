import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Alert, AlertColor, Snackbar } from '@mui/material';
import { toApiError } from '@/services/api';

interface Toast {
  id: number;
  message: string;
  severity: AlertColor;
}

interface ToastValue {
  notify: (message: string, severity?: AlertColor) => void;
  success: (message: string) => void;
  error: (messageOrError: unknown) => void;
}

const ToastContext = createContext<ToastValue>({
  notify: () => undefined,
  success: () => undefined,
  error: () => undefined,
});

/** Global success / error messages (UIR-012). */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [queue, setQueue] = useState<Toast[]>([]);
  const current = queue[0];

  const notify = useCallback((message: string, severity: AlertColor = 'info') => {
    setQueue((q) => [...q, { id: Date.now() + Math.random(), message, severity }]);
  }, []);

  const value = useMemo<ToastValue>(
    () => ({
      notify,
      success: (m) => notify(m, 'success'),
      error: (e) => notify(typeof e === 'string' ? e : toApiError(e).message, 'error'),
    }),
    [notify],
  );

  const handleClose = (_e?: unknown, reason?: string) => {
    if (reason === 'clickaway') return;
    setQueue((q) => q.slice(1));
  };

  return (
    <ToastContext.Provider value={value}>
      {children}
      {current && (
        <Snackbar
          key={current.id}
          open
          autoHideDuration={current.severity === 'error' ? 8000 : 4000}
          onClose={handleClose}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        >
          <Alert
            onClose={handleClose}
            severity={current.severity}
            variant="filled"
            sx={{ width: '100%' }}
            role={current.severity === 'error' ? 'alert' : 'status'}
          >
            {current.message}
          </Alert>
        </Snackbar>
      )}
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
