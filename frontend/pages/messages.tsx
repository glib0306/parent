import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Autocomplete,
  Avatar,
  Badge,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  IconButton,
  List,
  ListItemAvatar,
  ListItemButton,
  ListItemText,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import AddOutlined from '@mui/icons-material/AddOutlined';
import SendOutlined from '@mui/icons-material/SendOutlined';
import FlagOutlined from '@mui/icons-material/FlagOutlined';
import ArrowBack from '@mui/icons-material/ArrowBack';
import RefreshOutlined from '@mui/icons-material/RefreshOutlined';
import type { Contact, Conversation, FileRef, Message } from '@/interfaces';
import AttachmentList from '@/components/AttachmentList';
import FileAttachmentsField, { FileUploadButton } from '@/components/FileUpload';
import PageHeader from '@/components/PageHeader';
import LoadingState from '@/components/LoadingState';
import ErrorAlert from '@/components/ErrorAlert';
import EmptyState from '@/components/EmptyState';
import LoadingButton from '@/components/LoadingButton';
import ConfirmDialog from '@/components/ConfirmDialog';
import { useApi } from '@/hooks/useApi';
import { useMyChildren } from '@/hooks/useMyChildren';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { messageService } from '@/services/communication';
import { formatDateTime, humanize, initials, timeAgo } from '@/utils/format';

const THREAD_POLL_MS = 30000;
const MAX_FILES = 5;

export default function MessagesPage() {
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'));
  const { user } = useAuth();
  const toast = useToast();
  const conversations = useApi<Conversation[]>(() => messageService.conversations(), []);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [filter, setFilter] = useState('');

  const list = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (conversations.data || [])
      .filter(
        (c) =>
          !q ||
          c.subject.toLowerCase().indexOf(q) !== -1 ||
          (c.studentName || '').toLowerCase().indexOf(q) !== -1 ||
          c.participants.some((p) => p.name.toLowerCase().indexOf(q) !== -1),
      )
      .sort((a, b) => String(b.lastMessageAt || '').localeCompare(String(a.lastMessageAt || '')));
  }, [conversations.data, filter]);

  const active = (conversations.data || []).find((c) => c.id === activeId) || null;

  const otherNames = (c: Conversation) =>
    c.participants
      .filter((p) => !user || p.userId !== user.id)
      .map((p) => p.name)
      .join(', ') || 'Conversation';

  const markReadLocally = (id: number) =>
    conversations.setData((prev) => (prev || []).map((c) => (c.id === id ? { ...c, unreadCount: 0 } : c)));

  const listPane = (
    <Paper variant="outlined" sx={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <Stack direction="row" spacing={1} sx={{ p: 1.5 }} alignItems="center">
        <TextField placeholder="Search conversations" value={filter} onChange={(e) => setFilter(e.target.value)} inputProps={{ 'aria-label': 'Search conversations' }} />
        <Tooltip title="Refresh">
          <IconButton onClick={() => conversations.reload()} aria-label="Refresh conversations">
            <RefreshOutlined />
          </IconButton>
        </Tooltip>
      </Stack>
      <Divider />
      <Box sx={{ flexGrow: 1, overflowY: 'auto' }}>
        {conversations.loading && !conversations.data && <LoadingState />}
        <ErrorAlert error={conversations.error} onRetry={conversations.reload} />
        {conversations.data && !list.length && <EmptyState compact title="No conversations" description="Start a new conversation." />}
        <List disablePadding aria-label="Conversations">
          {list.map((c) => (
            <ListItemButton key={c.id} selected={c.id === activeId} onClick={() => setActiveId(c.id)} divider alignItems="flex-start">
              <ListItemAvatar>
                <Badge color="error" badgeContent={c.unreadCount} max={99} overlap="circular">
                  <Avatar>{initials(otherNames(c))}</Avatar>
                </Badge>
              </ListItemAvatar>
              <ListItemText
                primary={
                  <Stack direction="row" justifyContent="space-between" spacing={1}>
                    <Typography variant="subtitle2" noWrap fontWeight={c.unreadCount ? 800 : 600}>
                      {c.subject}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>
                      {timeAgo(c.lastMessageAt)}
                    </Typography>
                  </Stack>
                }
                secondary={
                  <>
                    <Typography variant="caption" component="span" display="block" noWrap>
                      {otherNames(c)}
                      {c.studentName ? ` · re: ${c.studentName}` : ''}
                    </Typography>
                    <Typography variant="body2" component="span" display="block" noWrap color="text.secondary">
                      {c.lastMessage || ''}
                    </Typography>
                  </>
                }
                secondaryTypographyProps={{ component: 'div' }}
              />
            </ListItemButton>
          ))}
        </List>
      </Box>
    </Paper>
  );

  const threadPane = active ? (
    <Thread
      conversation={active}
      title={otherNames(active)}
      onBack={isDesktop ? undefined : () => setActiveId(null)}
      onRead={() => markReadLocally(active.id)}
      onSent={() => conversations.reload()}
    />
  ) : (
    <Paper variant="outlined" sx={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <EmptyState title="Select a conversation" description="Choose a conversation from the list or start a new one." />
    </Paper>
  );

  return (
    <>
      <PageHeader
        title="Messages"
        subtitle="Private conversations between parents and teachers."
        actions={
          <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setNewOpen(true)}>
            New conversation
          </Button>
        }
      />
      <Box sx={{ height: { xs: 'calc(100vh - 220px)', md: 'calc(100vh - 210px)' }, minHeight: 420 }}>
        {isDesktop ? (
          <Grid container spacing={2} sx={{ height: '100%' }}>
            <Grid item md={4} sx={{ height: '100%' }}>
              {listPane}
            </Grid>
            <Grid item md={8} sx={{ height: '100%' }}>
              {threadPane}
            </Grid>
          </Grid>
        ) : active ? (
          threadPane
        ) : (
          listPane
        )}
      </Box>
      <NewConversationDialog
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onCreated={(c) => {
          setNewOpen(false);
          toast.success('Message sent.');
          conversations.reload().then(() => setActiveId(c.id));
        }}
      />
    </>
  );
}

function Thread({
  conversation,
  title,
  onBack,
  onRead,
  onSent,
}: {
  conversation: Conversation;
  title: string;
  onBack?: () => void;
  onRead: () => void;
  onSent: () => void;
}) {
  const toast = useToast();
  const messages = useApi<Message[]>(() => messageService.messages(conversation.id), [conversation.id]);
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<FileRef[]>([]);
  const [sending, setSending] = useState(false);
  const [flagging, setFlagging] = useState<Message | null>(null);
  const [flagBusy, setFlagBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const { reload } = messages;

  // GET /messages marks the conversation read on the server.
  useEffect(() => {
    if (messages.data) onRead();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.data]);

  useEffect(() => {
    if (endRef.current && typeof endRef.current.scrollIntoView === 'function') endRef.current.scrollIntoView({ block: 'end' });
  }, [messages.data]);

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== 'hidden') reload();
    }, THREAD_POLL_MS);
    return () => clearInterval(t);
  }, [reload]);

  useEffect(() => {
    setBody('');
    setFiles([]);
  }, [conversation.id]);

  const send = async () => {
    const text = body.trim();
    if (!text && !files.length) return;
    setSending(true);
    try {
      const msg = await messageService.send(conversation.id, text, files.map((f) => f.id));
      const sentFiles = files;
      setBody('');
      setFiles([]);
      messages.setData((prev) => [
        ...(prev || []),
        msg && msg.id
          ? { ...msg, mine: true, attachments: msg.attachments || sentFiles }
          : { id: Date.now(), senderId: 0, senderName: 'You', body: text, createdAt: new Date().toISOString(), mine: true, attachments: sentFiles },
      ]);
      onSent();
    } catch (e) {
      toast.error(e);
    } finally {
      setSending(false);
    }
  };

  const flag = async () => {
    if (!flagging) return;
    setFlagBusy(true);
    try {
      await messageService.flag(flagging.id);
      toast.success('Message reported to the school for review.');
      setFlagging(null);
    } catch (e) {
      toast.error(e);
    } finally {
      setFlagBusy(false);
    }
  };

  return (
    <Paper variant="outlined" sx={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ p: 1.5 }}>
        {onBack && (
          <IconButton onClick={onBack} aria-label="Back to conversations">
            <ArrowBack />
          </IconButton>
        )}
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="subtitle1" noWrap>
            {conversation.subject}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap component="p">
            {title}
            {conversation.studentName ? ` · re: ${conversation.studentName}` : ''}
          </Typography>
        </Box>
      </Stack>
      <Divider />
      <Box sx={{ flexGrow: 1, overflowY: 'auto', p: 2, bgcolor: 'background.default' }} aria-live="polite">
        {messages.loading && !messages.data && <LoadingState />}
        <ErrorAlert error={messages.error} onRetry={messages.reload} />
        <Stack spacing={1.5}>
          {(messages.data || []).map((m) => (
            <Box key={m.id} sx={{ display: 'flex', justifyContent: m.mine ? 'flex-end' : 'flex-start' }}>
              <Box
                aria-label={m.hidden ? 'Message removed by a moderator' : undefined}
                sx={{
                  maxWidth: '78%',
                  px: 1.75,
                  py: 1,
                  borderRadius: 2,
                  bgcolor: m.hidden ? 'action.hover' : m.mine ? 'primary.main' : 'background.paper',
                  color: m.hidden ? 'text.disabled' : m.mine ? 'primary.contrastText' : 'text.primary',
                  fontStyle: m.hidden ? 'italic' : undefined,
                  border: m.mine && !m.hidden ? 'none' : (t) => `1px ${m.hidden ? 'dashed' : 'solid'} ${t.palette.divider}`,
                  position: 'relative',
                  '&:hover .flag-btn': { opacity: 1 },
                }}
              >
                {!m.mine && (
                  <Typography variant="caption" fontWeight={700} component="p">
                    {m.senderName}
                  </Typography>
                )}
                <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                  {m.hidden ? m.body || '[Removed by a moderator]' : m.body}
                </Typography>
                {!m.hidden && m.attachments && m.attachments.length > 0 && (
                  <Box sx={{ mt: 0.75 }}>
                    <AttachmentList files={m.attachments} inverted={m.mine} />
                  </Box>
                )}
                <Stack direction="row" alignItems="center" justifyContent="flex-end" spacing={0.5}>
                  <Typography variant="caption" sx={{ opacity: 0.75 }}>
                    {formatDateTime(m.createdAt)}
                  </Typography>
                  {!m.mine && !m.hidden && (
                    <Tooltip title="Report message">
                      <IconButton
                        className="flag-btn"
                        size="small"
                        onClick={() => setFlagging(m)}
                        aria-label={`Report message from ${m.senderName}`}
                        sx={{ opacity: { xs: 1, md: 0.3 }, p: 0.25 }}
                      >
                        <FlagOutlined sx={{ fontSize: 16 }} />
                      </IconButton>
                    </Tooltip>
                  )}
                </Stack>
              </Box>
            </Box>
          ))}
        </Stack>
        <div ref={endRef} />
      </Box>
      <Divider />
      <Box
        component="form"
        onSubmit={(e: React.FormEvent) => {
          e.preventDefault();
          send();
        }}
        sx={{ p: 1.5 }}
      >
        {files.length > 0 && (
          <Box sx={{ mb: 1 }}>
            <AttachmentList files={files} onRemove={(f) => setFiles(files.filter((x) => x.id !== f.id))} />
          </Box>
        )}
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-end' }}>
          <TextField
            placeholder="Write a message…"
            multiline
            maxRows={5}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            inputProps={{ 'aria-label': 'Message text', maxLength: 5000 }}
          />
          <LoadingButton type="submit" variant="contained" loading={sending} disabled={!body.trim() && !files.length} endIcon={<SendOutlined />}>
            Send
          </LoadingButton>
        </Box>
        {files.length < MAX_FILES && (
          <Box sx={{ mt: 1 }}>
            <FileUploadButton
              id={`msg-attach-${conversation.id}`}
              category="message"
              size="small"
              variant="text"
              label="Attach file"
              disabled={sending}
              onUploaded={(f) => setFiles((prev) => [...prev, f].slice(0, MAX_FILES))}
            />
          </Box>
        )}
      </Box>
      <ConfirmDialog
        open={Boolean(flagging)}
        title="Report this message?"
        message="The message will be sent to school administrators for moderation."
        confirmLabel="Report"
        destructive
        loading={flagBusy}
        onConfirm={flag}
        onClose={() => setFlagging(null)}
      />
    </Paper>
  );
}

function NewConversationDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (c: Conversation) => void }) {
  const toast = useToast();
  const { hasRole } = useAuth();
  const isParent = hasRole('parent');
  const contacts = useApi<Contact[]>(() => messageService.contacts(), [], open);
  const { children } = useMyChildren();
  const [to, setTo] = useState<Contact[]>([]);
  const [subject, setSubject] = useState('');
  const [studentId, setStudentId] = useState<number | ''>('');
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState<FileRef[]>([]);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (open) {
      setTo([]);
      setSubject('');
      setMessage('');
      setStudentId('');
      setFiles([]);
      setTouched(false);
    }
  }, [open]);

  const valid = to.length > 0 && subject.trim() && message.trim();

  const submit = async () => {
    setTouched(true);
    if (!valid) return;
    setBusy(true);
    try {
      const c = await messageService.createConversation({
        subject: subject.trim(),
        participantUserIds: to.map((x) => x.userId),
        studentId: studentId === '' ? undefined : Number(studentId),
        message: message.trim(),
        fileIds: files.length ? files.map((f) => f.id) : undefined,
      });
      onCreated(c);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="new-conv-title">
      <DialogTitle id="new-conv-title">New conversation</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <ErrorAlert error={contacts.error} />
          <Autocomplete
            multiple
            id="conv-to"
            options={contacts.data || []}
            loading={contacts.loading}
            value={to}
            onChange={(_e, v) => setTo(v)}
            isOptionEqualToValue={(a, b) => a.userId === b.userId}
            getOptionLabel={(c) => c.name}
            groupBy={(c) => humanize(String(c.role))}
            renderOption={(props, c) => (
              <li {...props} key={c.userId}>
                <Box>
                  <Typography variant="body2">{c.name}</Typography>
                  {c.context && (
                    <Typography variant="caption" color="text.secondary">
                      {c.context}
                    </Typography>
                  )}
                </Box>
              </li>
            )}
            renderInput={(params) => (
              <TextField {...params} label="To" required error={touched && !to.length} helperText={touched && !to.length ? 'Choose at least one recipient.' : undefined} />
            )}
          />
          {isParent && children.length > 0 && (
            <TextField select label="About child (optional)" id="conv-student" value={studentId} onChange={(e) => setStudentId(e.target.value === '' ? '' : Number(e.target.value))}>
              <MenuItem value="">General</MenuItem>
              {children.map((c) => (
                <MenuItem key={c.studentId} value={c.studentId}>
                  {c.name}
                </MenuItem>
              ))}
            </TextField>
          )}
          <TextField
            label="Subject"
            id="conv-subject"
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            error={touched && !subject.trim()}
            helperText={touched && !subject.trim() ? 'Subject is required.' : undefined}
            inputProps={{ maxLength: 200 }}
          />
          <TextField
            label="Message"
            id="conv-message"
            required
            multiline
            minRows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            error={touched && !message.trim()}
            helperText={touched && !message.trim() ? 'Message is required.' : undefined}
            inputProps={{ maxLength: 5000 }}
          />
          <FileAttachmentsField id="conv-files" category="message" files={files} onChange={setFiles} max={MAX_FILES} disabled={busy} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <LoadingButton variant="contained" onClick={submit} loading={busy}>
          Send
        </LoadingButton>
      </DialogActions>
    </Dialog>
  );
}
