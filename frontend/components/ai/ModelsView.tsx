import React from 'react';
import {
  Alert,
  Chip,
  Grid,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import type { AiModelCatalogue, AiModelInfo } from '@/interfaces';
import SectionCard from '@/components/SectionCard';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import { useApi } from '@/hooks/useApi';
import { aiService } from '@/services/ai';
import { formatDateTime, humanize } from '@/utils/format';

/** Plain-language names for the evaluation figures the AI service reports. */
const METRIC_LABELS: Record<string, string> = {
  accuracy: 'Accuracy',
  rocAuc: 'ROC AUC',
  precision: 'Precision',
  recall: 'Recall',
  f1: 'F1 score',
  brierScore: 'Brier score (lower is better)',
  n: 'Test cases',
  positiveRate: 'Share at risk in the test data',
  decisionThreshold: 'Decision threshold',
  nSeries: 'Test series',
  labelAccuracy: 'Trend label accuracy',
  slopeMaePer30d: 'Slope error per 30 days (points)',
  slopeThresholdPer30d: 'Change needed to call a trend (points per 30 days)',
  predictionInterval: 'Prediction interval',
  isolationForestMinPoints: 'Results needed before outlier model is used',
  robustZThreshold: 'Outlier threshold (robust z)',
  minStudents: 'Students needed to form groups',
  kSelection: 'How the number of groups is chosen',
  fitted: 'Fitted',
};

const RATE_KEYS = ['accuracy', 'rocAuc', 'precision', 'recall', 'f1', 'positiveRate', 'labelAccuracy', 'predictionInterval'];

function show(key: string, v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'number') {
    if (RATE_KEYS.indexOf(key) !== -1 && v <= 1) return `${(v * 100).toFixed(1)}%`;
    return Number.isInteger(v) ? String(v) : v.toFixed(3);
  }
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function MetricTable({ metrics, ariaLabel }: { metrics: Record<string, unknown>; ariaLabel: string }) {
  const rows = Object.keys(metrics).filter((k) => typeof metrics[k] !== 'object' || metrics[k] === null);
  if (!rows.length) return null;
  return (
    <TableContainer>
      <Table size="small" aria-label={ariaLabel}>
        <TableBody>
          {rows.map((k) => (
            <TableRow key={k}>
              <TableCell sx={{ color: 'text.secondary', width: '60%' }}>{METRIC_LABELS[k] || humanize(k)}</TableCell>
              <TableCell align="right">{show(k, metrics[k])}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function BiasTable({ bias }: { bias: Record<string, any> }) {
  const groups = Object.keys(bias.perGroup || {});
  const cols = ['accuracy', 'rocAuc', 'selectionRate', 'truePositiveRate', 'falsePositiveRate'];
  const labels: Record<string, string> = {
    accuracy: 'Accuracy',
    rocAuc: 'ROC AUC',
    selectionRate: 'Flagged',
    truePositiveRate: 'True positives',
    falsePositiveRate: 'False positives',
  };
  const pct = (v: unknown) => (typeof v === 'number' ? `${(v * 100).toFixed(1)}%` : '—');
  const ok = bias.status === 'within_threshold';
  return (
    <>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 2, mb: 1 }} flexWrap="wrap" useFlexGap>
        <Typography variant="subtitle2">Fairness check</Typography>
        <Chip size="small" color={ok ? 'success' : 'warning'} label={ok ? 'Gaps within limit' : 'Gap above limit'} />
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        Compares the model on two groups of the test data ({bias.attribute}). A gap larger than{' '}
        {pct(bias.gapWarningThreshold)} between groups is flagged.
      </Typography>
      <TableContainer>
        <Table size="small" aria-label="Fairness by group">
          <TableHead>
            <TableRow>
              <TableCell>Group</TableCell>
              {cols.map((c) => (
                <TableCell key={c} align="right">
                  {labels[c]}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {groups.map((g) => (
              <TableRow key={g}>
                <TableCell>
                  {g} (n={bias.perGroup[g].n})
                </TableCell>
                {cols.map((c) => (
                  <TableCell key={c} align="right">
                    {pct(bias.perGroup[g][c])}
                  </TableCell>
                ))}
              </TableRow>
            ))}
            <TableRow>
              <TableCell sx={{ fontWeight: 600 }}>Gap</TableCell>
              {cols.map((c) => (
                <TableCell key={c} align="right" sx={{ fontWeight: 600 }}>
                  {pct((bias.gaps || {})[c])}
                </TableCell>
              ))}
            </TableRow>
          </TableBody>
        </Table>
      </TableContainer>
      {(bias.flags || []).length > 0 && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          {(bias.flags as string[]).join(' ')}
        </Alert>
      )}
    </>
  );
}

function ModelCard({ model }: { model: AiModelInfo }) {
  const m = model.metrics || {};
  const training = m.trainingData;
  return (
    <SectionCard
      title={model.name}
      subheader={`${humanize(model.algorithm.replace(/\+/g, ' + '))} · ${model.version}`}
      action={model.trainedAt ? <Chip size="small" label={`Trained ${formatDateTime(model.trainedAt)}`} /> : <Chip size="small" variant="outlined" label="No training step" />}
    >
      {m.test ? (
        <>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            Results on held-out test data
          </Typography>
          <MetricTable metrics={m.test} ariaLabel={`${model.name} test results`} />
        </>
      ) : (
        <MetricTable metrics={m} ariaLabel={`${model.name} settings`} />
      )}
      {m.bias && <BiasTable bias={m.bias} />}
      {training && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
          Trained on {training.nTrain} of {training.nStudents} students from {training.source}; {training.nTest} were kept back for testing.
        </Typography>
      )}
    </SectionCard>
  );
}

/** GET /ai/models: what each model does and how well it tested. */
export default function ModelsView() {
  const data = useApi<AiModelCatalogue>(() => aiService.models(), []);
  if (data.loading && !data.data) return <LoadingState label="Asking the AI service…" />;
  return (
    <>
      <ErrorAlert error={data.error} onRetry={data.reload} />
      {data.data && (
        <>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            The models behind the estimates on this page and in student records. Model version {data.data.modelVersion || '—'}. Use these
            figures to judge how much weight an estimate deserves; they describe test data, not your school.
          </Typography>
          {!data.data.models.length && <EmptyState title="The AI service reported no models" />}
          <Grid container spacing={2.5}>
            {data.data.models.map((m) => (
              <Grid item xs={12} lg={m.metrics && m.metrics.test ? 12 : 6} key={m.code}>
                <ModelCard model={m} />
              </Grid>
            ))}
          </Grid>
        </>
      )}
    </>
  );
}
