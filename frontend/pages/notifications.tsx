import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import {
  Box,
  Button,
  Chip,
  FormControlLabel,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Paper,
  Stack,
  Switch,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TablePagination,
  Tabs,
  Tooltip,
} from '@mui/material';
import DoneAllOutlined from '@mui/icons-material/DoneAllOutlined';
import MarkEmailReadOutlined from '@mui/icons-material/MarkEmailReadOutlined';
import type { Notification, NotificationPreference, Paged } from '@/interfaces';
import PageHeader from '@/components/PageHeader';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import LoadingButton from '@/components/LoadingButton';
import { useApi } from '@/hooks/useApi';
import { announceNotificationsChanged } from '@/hooks/useUnreadNotifications';
import { useToast } from '@/contexts/ToastContext';
import { notificationService } from '@/services/communication';
import { formatDateTime, humanize, timeAgo } from '@/utils/format';

export default function NotificationsPage() {
  const [tab, setTab] = useState<'inbox' | 'preferences'>('inbox');
  return (
    <>
      <PageHeader title="Notifications" subtitle="Alerts about attendance, homework, results, messages and events." />
      <Paper variant="outlined" sx={{ mb: 3 }}>
        <Tabs value={tab} onChange={(_e, v) => setTab(v)} aria-label="Notification sections">
          <Tab value="inbox" label="Inbox" />
          <Tab value="preferences" label="Preferences" />
        </Tabs>
      </Paper>
      {tab === 'inbox' ? <Inbox /> : <Preferences />}
    </>
  );
}

function Inbox() {
  const router = useRouter();
  const toast = useToast();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [busyAll, setBusyAll] = useState(false);
  const list = useApi<Paged<Notification>>(() => notificationService.list({ unreadOnly, page, pageSize }), [unreadOnly, page, pageSize]);

  useEffect(() => setPage(1), [unreadOnly, pageSize]);

  const markRead = async (n: Notification) => {
    if (n.readAt) return;
    try {
      await notificationService.markRead(n.id);
      list.setData((prev) =>
        prev ? { ...prev, data: prev.data.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)) } : (prev as unknown as Paged<Notification>),
      );
      announceNotificationsChanged();
    } catch (e) {
      toast.error(e);
    }
  };

  const markAll = async () => {
    setBusyAll(true);
    try {
      await notificationService.markAllRead();
      toast.success('All notifications marked as read.');
      announceNotificationsChanged();
      list.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusyAll(false);
    }
  };

  const open = async (n: Notification) => {
    await markRead(n);
    if (n.link && n.link.charAt(0) === '/') router.push(n.link);
  };

  const items = list.data ? list.data.data : [];
  const unread = list.data && typeof list.data.meta.unread === 'number' ? list.data.meta.unread : items.filter((n) => !n.readAt).length;

  return (
    <Paper variant="outlined">
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} justifyContent="space-between" alignItems={{ sm: 'center' }} sx={{ p: 2 }}>
        <FormControlLabel control={<Switch checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />} label={`Unread only (${unread})`} />
        <LoadingButton variant="outlined" startIcon={<DoneAllOutlined />} onClick={markAll} loading={busyAll} disabled={!unread}>
          Mark all as read
        </LoadingButton>
      </Stack>
      {list.loading && !list.data && <LoadingState />}
      <Box sx={{ px: 2 }}>
        <ErrorAlert error={list.error} onRetry={list.reload} />
      </Box>
      {list.data && !items.length && <EmptyState title={unreadOnly ? 'No unread notifications' : 'No notifications'} />}
      <List disablePadding>
        {items.map((n) => (
          <ListItem
            key={n.id}
            disablePadding
            divider
            secondaryAction={
              !n.readAt ? (
                <Tooltip title="Mark as read">
                  <IconButton edge="end" onClick={() => markRead(n)} aria-label={`Mark "${n.title}" as read`}>
                    <MarkEmailReadOutlined />
                  </IconButton>
                </Tooltip>
              ) : undefined
            }
          >
            <ListItemButton onClick={() => open(n)} sx={{ py: 1.5, bgcolor: n.readAt ? undefined : 'action.hover' }}>
              <ListItemText
                primary={
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                    {!n.readAt && <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'primary.main' }} aria-label="Unread" />}
                    <Box component="span" sx={{ fontWeight: n.readAt ? 500 : 700 }}>
                      {n.title}
                    </Box>
                    <Chip size="small" label={humanize(n.category)} variant="outlined" />
                  </Stack>
                }
                secondary={`${n.body ? `${n.body} · ` : ''}${timeAgo(n.createdAt)}`}
                title={formatDateTime(n.createdAt)}
              />
            </ListItemButton>
          </ListItem>
        ))}
      </List>
      {list.data && (
        <TablePagination
          component="div"
          count={list.data.meta.total}
          page={Math.max(0, page - 1)}
          rowsPerPage={pageSize}
          rowsPerPageOptions={[10, 20, 50]}
          onPageChange={(_e, p) => setPage(p + 1)}
          onRowsPerPageChange={(e) => setPageSize(Number(e.target.value))}
        />
      )}
    </Paper>
  );
}

function Preferences() {
  const toast = useToast();
  const prefs = useApi<NotificationPreference[]>(() => notificationService.preferences(), []);
  const [draft, setDraft] = useState<NotificationPreference[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => setDraft(prefs.data || []), [prefs.data]);

  const toggle = (category: string, channel: 'inApp' | 'email' | 'sms') =>
    setDraft((prev) => prev.map((p) => (p.category === category ? { ...p, [channel]: !p[channel] } : p)));

  const save = async () => {
    setSaving(true);
    try {
      await notificationService.savePreferences(draft);
      toast.success('Notification preferences saved.');
      prefs.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setSaving(false);
    }
  };

  if (prefs.loading && !prefs.data) return <LoadingState />;
  return (
    <Paper variant="outlined">
      <ErrorAlert error={prefs.error} onRetry={prefs.reload} />
      {prefs.data && !draft.length && <EmptyState title="No notification categories" />}
      {draft.length > 0 && (
        <Box sx={{ overflowX: 'auto' }}>
          <Table aria-label="Notification preferences">
            <TableHead>
              <TableRow>
                <TableCell>Category</TableCell>
                <TableCell align="center">In-app</TableCell>
                <TableCell align="center">Email</TableCell>
                <TableCell align="center">SMS</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {draft.map((p) => (
                <TableRow key={p.category}>
                  <TableCell>{humanize(p.category)}</TableCell>
                  {(['inApp', 'email', 'sms'] as const).map((ch) => (
                    <TableCell key={ch} align="center">
                      <Switch
                        checked={p[ch]}
                        onChange={() => toggle(p.category, ch)}
                        inputProps={{ 'aria-label': `${humanize(p.category)} via ${ch === 'inApp' ? 'in-app' : ch}` }}
                      />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}
      <Stack direction="row" justifyContent="flex-end" spacing={1} sx={{ p: 2 }}>
        <Button onClick={() => setDraft(prefs.data || [])} disabled={saving}>
          Reset
        </Button>
        <LoadingButton variant="contained" onClick={save} loading={saving} disabled={!draft.length}>
          Save preferences
        </LoadingButton>
      </Stack>
    </Paper>
  );
}
