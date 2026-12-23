import React, { useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Grid,
  MenuItem,
  TextField,
  Typography,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import type { SchoolEvent, SchoolEventType } from '@/interfaces';
import { SCHOOL_EVENT_TYPES } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import DataTable, { Column } from '@/components/DataTable';
import StatusChip from '@/components/StatusChip';
import LoadingButton from '@/components/LoadingButton';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { eventService } from '@/services/events';
import { toApiError } from '@/services/api';
import { applyApiErrors, fieldState, muiField } from '@/utils/forms';
import { formatDateTime, humanize, isoDate, localDateTimeToIso } from '@/utils/format';

const TYPE_LABELS: Record<SchoolEventType, string> = {
  general: 'General',
  exam: 'Exam',
  holiday: 'Holiday',
  parent_meeting: 'Parent meeting',
  activity: 'Activity',
};

const typeLabel = (t: string) => TYPE_LABELS[t as SchoolEventType] || humanize(t);

/** Same calendar day: show "date time – time" instead of two full date-times. */
function formatRange(e: SchoolEvent): string {
  const start = formatDateTime(e.startAt);
  if (!e.endAt) return start;
  const a = new Date(e.startAt);
  const b = new Date(e.endAt);
  if (a.toDateString() === b.toDateString()) {
    return `${start} – ${b.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
  }
  return `${start} – ${formatDateTime(e.endAt)}`;
}

export default function EventsPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('events.manage');
  const [from, setFrom] = useState(isoDate());
  const [to, setTo] = useState(isoDate(120));
  const [type, setType] = useState('');
  const [open, setOpen] = useState(false);

  const list = useApi<SchoolEvent[]>(() => eventService.list(from || undefined, to || undefined), [from, to]);
  const rows = useMemo(() => (list.data || []).filter((e) => !type || e.eventType === type), [list.data, type]);

  const columns: Column<SchoolEvent>[] = [
    { key: 'startAt', label: 'When', sortable: true, value: (e) => e.startAt, render: (e) => formatRange(e) },
    {
      key: 'title',
      label: 'Event',
      sortable: true,
      render: (e) => (
        <>
          <Typography variant="body2" fontWeight={600}>
            {e.title}
          </Typography>
          {e.description && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', maxWidth: 480 }}>
              {e.description}
            </Typography>
          )}
        </>
      ),
    },
    { key: 'eventType', label: 'Type', sortable: true, render: (e) => <StatusChip status={e.eventType} label={typeLabel(e.eventType)} /> },
    { key: 'location', label: 'Location', hideOnMobile: true, render: (e) => e.location || '—' },
  ];

  return (
    <>
      <PageHeader
        title="Events"
        subtitle="School calendar: holidays, exams, parent meetings and activities."
        actions={
          canManage ? (
            <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setOpen(true)}>
              Add event
            </Button>
          ) : undefined
        }
      />
      <DataTable
        ariaLabel="School events"
        columns={columns}
        rows={rows}
        rowKey={(e) => e.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        emptyTitle="No events in this period"
        toolbar={
          <>
            <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} InputLabelProps={{ shrink: true }} sx={{ width: 170 }} />
            <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} InputLabelProps={{ shrink: true }} sx={{ width: 170 }} />
            <TextField select fullWidth={false} label="Type" value={type} onChange={(e) => setType(e.target.value)} sx={{ minWidth: 170 }} id="event-type-filter">
              <MenuItem value="">All types</MenuItem>
              {SCHOOL_EVENT_TYPES.map((t) => (
                <MenuItem key={t} value={t}>
                  {TYPE_LABELS[t]}
                </MenuItem>
              ))}
            </TextField>
          </>
        }
      />
      {canManage && (
        <CreateEventDialog
          open={open}
          onClose={() => setOpen(false)}
          onCreated={() => {
            setOpen(false);
            list.reload();
          }}
        />
      )}
    </>
  );
}

interface EventForm {
  title: string;
  eventType: SchoolEventType;
  startAt: string;
  endAt: string;
  location: string;
  description: string;
  notify: boolean;
}

const emptyForm = (): EventForm => ({
  title: '',
  eventType: 'general',
  startAt: `${isoDate(1)}T09:00`,
  endAt: '',
  location: '',
  description: '',
  notify: false,
});

function CreateEventDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const toast = useToast();
  const {
    register,
    control,
    handleSubmit,
    reset,
    getValues,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<EventForm>({ defaultValues: emptyForm() });

  useEffect(() => {
    if (open) reset(emptyForm());
  }, [open, reset]);

  const onSubmit = async (v: EventForm) => {
    try {
      await eventService.create({
        title: v.title.trim(),
        eventType: v.eventType,
        startAt: localDateTimeToIso(v.startAt),
        endAt: v.endAt ? localDateTimeToIso(v.endAt) : undefined,
        location: v.location.trim() || undefined,
        description: v.description.trim() || undefined,
        notify: v.notify,
      });
      toast.success(v.notify ? 'Event added and everyone in the school was notified.' : 'Event added.');
      onCreated();
    } catch (e) {
      const err = toApiError(e);
      if (!applyApiErrors<EventForm>(err, setError, ['title', 'eventType', 'startAt', 'endAt', 'location', 'description'])) toast.error(err);
    }
  };

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="event-dialog-title">
      <form noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="event-dialog-title">Add event</DialogTitle>
        <DialogContent dividers>
          <Grid container spacing={2}>
            <Grid item xs={12}>
              <TextField
                label="Title"
                required
                inputProps={{ maxLength: 191 }}
                {...muiField(register, 'title', { required: 'Title is required.' })}
                {...fieldState(errors.title)}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <Controller
                name="eventType"
                control={control}
                render={({ field }) => (
                  <TextField select label="Type" id="event-type" required {...field}>
                    {SCHOOL_EVENT_TYPES.map((t) => (
                      <MenuItem key={t} value={t}>
                        {TYPE_LABELS[t]}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField label="Location" inputProps={{ maxLength: 191 }} {...muiField(register, 'location')} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                label="Starts"
                type="datetime-local"
                required
                InputLabelProps={{ shrink: true }}
                {...muiField(register, 'startAt', { required: 'Start is required.' })}
                {...fieldState(errors.startAt)}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                label="Ends"
                type="datetime-local"
                InputLabelProps={{ shrink: true }}
                {...muiField(register, 'endAt', {
                  validate: (v) => !v || new Date(String(v)) >= new Date(getValues('startAt')) || 'The end must be after the start.',
                })}
                {...fieldState(errors.endAt, 'Optional')}
              />
            </Grid>
            <Grid item xs={12}>
              <TextField label="Description" multiline minRows={3} inputProps={{ maxLength: 5000 }} {...muiField(register, 'description')} />
            </Grid>
            <Grid item xs={12}>
              <Controller
                name="notify"
                control={control}
                render={({ field }) => (
                  <FormControlLabel
                    control={<Checkbox checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />}
                    label="Notify everyone in the school"
                  />
                )}
              />
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <LoadingButton type="submit" variant="contained" loading={isSubmitting}>
            Add event
          </LoadingButton>
        </DialogActions>
      </form>
    </Dialog>
  );
}
