import React, { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import {
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  InputAdornment,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import SearchIcon from '@mui/icons-material/Search';
import type { Announcement } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import LoadingButton from '@/components/LoadingButton';
import { useApi } from '@/hooks/useApi';
import { useSections } from '@/hooks/useSections';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { announcementService } from '@/services/communication';
import { fieldState, muiField } from '@/utils/forms';
import { formatDateTime } from '@/utils/format';
import { ADMIN_ROLES } from '@/utils/roles';

export default function AnnouncementsPage() {
  const { hasRole } = useAuth();
  const toast = useToast();
  const isAdmin = hasRole(...ADMIN_ROLES);
  const canPost = isAdmin || hasRole('teacher');
  const list = useApi<Announcement[]>(() => announcementService.list(), []);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  const items = (list.data || []).filter(
    (a) => !q.trim() || `${a.title} ${a.body} ${a.authorName}`.toLowerCase().indexOf(q.trim().toLowerCase()) !== -1,
  );

  return (
    <>
      <PageHeader
        title="Announcements"
        subtitle="School-wide and class announcements."
        actions={
          canPost ? (
            <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setOpen(true)}>
              New announcement
            </Button>
          ) : undefined
        }
      />
      <TextField
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search announcements"
        inputProps={{ 'aria-label': 'Search announcements' }}
        sx={{ mb: 2, maxWidth: 360 }}
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon fontSize="small" />
            </InputAdornment>
          ),
        }}
      />
      {list.loading && !list.data && <LoadingState />}
      <ErrorAlert error={list.error} onRetry={list.reload} />
      {list.data && !items.length && <EmptyState title="No announcements" />}
      <Grid container spacing={2}>
        {items.map((a) => (
          <Grid item xs={12} key={a.id}>
            <Card>
              <CardContent>
                <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={1} sx={{ mb: 1 }}>
                  <Typography variant="h6" component="h2">
                    {a.title}
                  </Typography>
                  <Chip size="small" label={a.audience === 'class' ? a.label || 'Class' : 'Whole school'} color={a.audience === 'class' ? 'secondary' : 'primary'} variant="outlined" />
                </Stack>
                <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', mb: 1.5 }}>
                  {a.body}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {a.authorName} · {formatDateTime(a.publishedAt)}
                </Typography>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>
      {canPost && (
        <CreateAnnouncementDialog
          open={open}
          allowSchool={isAdmin}
          onClose={() => setOpen(false)}
          onCreated={() => {
            setOpen(false);
            toast.success('Announcement published.');
            list.reload();
          }}
        />
      )}
    </>
  );
}

interface Form {
  title: string;
  body: string;
  audience: 'school' | 'class';
  classSectionId: number | '';
}

function CreateAnnouncementDialog({
  open,
  allowSchool,
  onClose,
  onCreated,
}: {
  open: boolean;
  allowSchool: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const toast = useToast();
  const { sections } = useSections();
  const {
    register,
    control,
    handleSubmit,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Form>({ defaultValues: { title: '', body: '', audience: allowSchool ? 'school' : 'class', classSectionId: '' } });
  const audience = watch('audience');

  useEffect(() => {
    if (open) reset({ title: '', body: '', audience: allowSchool ? 'school' : 'class', classSectionId: '' });
  }, [open, reset, allowSchool]);

  const onSubmit = async (v: Form) => {
    try {
      await announcementService.create({
        title: v.title.trim(),
        body: v.body.trim(),
        audience: v.audience,
        classSectionId: v.audience === 'class' && v.classSectionId !== '' ? Number(v.classSectionId) : undefined,
      });
      onCreated();
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="ann-title">
      <form noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="ann-title">New announcement</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <TextField label="Title" required {...muiField(register, 'title', { required: 'Title is required.' })} {...fieldState(errors.title)} />
            <TextField
              label="Message"
              required
              multiline
              minRows={5}
              {...muiField(register, 'body', { required: 'Message is required.' })}
              {...fieldState(errors.body)}
            />
            <Controller
              name="audience"
              control={control}
              render={({ field }) => (
                <TextField select label="Audience" id="ann-audience" {...field}>
                  {allowSchool && <MenuItem value="school">Whole school</MenuItem>}
                  <MenuItem value="class">A class / section</MenuItem>
                </TextField>
              )}
            />
            {audience === 'class' && (
              <Controller
                name="classSectionId"
                control={control}
                rules={{ validate: (v) => v !== '' || 'Choose a class.' }}
                render={({ field }) => (
                  <TextField select label="Class / section" id="ann-section" required {...field} {...fieldState(errors.classSectionId)}>
                    {sections.map((s) => (
                      <MenuItem key={s.classSectionId} value={s.classSectionId}>
                        {s.label}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <LoadingButton type="submit" variant="contained" loading={isSubmitting}>
            Publish
          </LoadingButton>
        </DialogActions>
      </form>
    </Dialog>
  );
}
