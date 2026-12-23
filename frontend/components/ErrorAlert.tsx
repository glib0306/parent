import React from 'react';
import { Alert, AlertTitle, Button } from '@mui/material';
import { ApiError, toApiError } from '@/services/api';

interface Props {
  error: unknown;
  title?: string;
  onRetry?: () => void;
}

const FRIENDLY: Partial<Record<string, string>> = {
  FORBIDDEN: 'You do not have permission to view this.',
  NOT_FOUND: 'The requested record was not found.',
  NETWORK_ERROR: 'Unable to reach the server.',
  AI_UNAVAILABLE: 'The AI analytics service is currently unavailable. Verified records are unaffected.',
  RATE_LIMITED: 'Too many requests. Please wait a moment and try again.',
};

export default function ErrorAlert({ error, title, onRetry }: Props) {
  if (!error) return null;
  const err: ApiError = toApiError(error);
  return (
    <Alert
      severity={err.code === 'AI_UNAVAILABLE' ? 'warning' : 'error'}
      sx={{ my: 2 }}
      action={
        onRetry ? (
          <Button color="inherit" size="small" onClick={onRetry}>
            Retry
          </Button>
        ) : undefined
      }
    >
      <AlertTitle>{title || FRIENDLY[err.code] || 'Something went wrong'}</AlertTitle>
      {err.message}
      {err.details.length > 0 && (
        <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
          {err.details.map((d, i) => (
            <li key={`${d.path}-${i}`}>
              {d.path ? <strong>{d.path}: </strong> : null}
              {d.message}
            </li>
          ))}
        </ul>
      )}
    </Alert>
  );
}
