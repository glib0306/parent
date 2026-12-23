import React from 'react';
import { Alert, Chip, ChipProps } from '@mui/material';
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined';

export const AI_DISCLAIMER =
  'AI-generated estimates are advisory and must be reviewed by a teacher. They are not verified records and must not be used on their own for promotion, discipline or placement decisions.';

/** Small label attached to every AI-derived value (FR-194). */
export function AiEstimateChip({ size = 'small' }: { size?: ChipProps['size'] }) {
  return (
    <Chip
      size={size}
      icon={<AutoAwesomeOutlined />}
      label="AI estimate — advisory"
      color="secondary"
      variant="outlined"
      sx={{ borderStyle: 'dashed' }}
    />
  );
}

/** Banner placed above any block of AI output to separate it from verified records. */
export function AiAdvisoryNotice({ disclaimer, modelVersion }: { disclaimer?: string; modelVersion?: string }) {
  return (
    <Alert severity="info" icon={<AutoAwesomeOutlined />} sx={{ mb: 2 }}>
      <strong>AI estimate — advisory.</strong> {disclaimer || AI_DISCLAIMER}
      {modelVersion ? ` (model ${modelVersion})` : ''}
    </Alert>
  );
}
