import React, { useState } from 'react';
import NextLink from 'next/link';
import { useRouter } from 'next/router';
import {
  AppBar,
  Avatar,
  Badge,
  Box,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  Menu,
  MenuItem,
  Stack,
  Toolbar,
  Tooltip,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import MenuIcon from '@mui/icons-material/Menu';
import NotificationsOutlined from '@mui/icons-material/NotificationsOutlined';
import DarkModeOutlined from '@mui/icons-material/DarkModeOutlined';
import LightModeOutlined from '@mui/icons-material/LightModeOutlined';
import SchoolOutlined from '@mui/icons-material/SchoolOutlined';
import DashboardOutlined from '@mui/icons-material/DashboardOutlined';
import PeopleAltOutlined from '@mui/icons-material/PeopleAltOutlined';
import EventAvailableOutlined from '@mui/icons-material/EventAvailableOutlined';
import AssignmentOutlined from '@mui/icons-material/AssignmentOutlined';
import QuizOutlined from '@mui/icons-material/QuizOutlined';
import ForumOutlined from '@mui/icons-material/ForumOutlined';
import CampaignOutlined from '@mui/icons-material/CampaignOutlined';
import NotificationsNoneOutlined from '@mui/icons-material/NotificationsNoneOutlined';
import HandshakeOutlined from '@mui/icons-material/HandshakeOutlined';
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined';
import ManageAccountsOutlined from '@mui/icons-material/ManageAccountsOutlined';
import AccountCircleOutlined from '@mui/icons-material/AccountCircleOutlined';
import Logout from '@mui/icons-material/Logout';
import AssessmentOutlined from '@mui/icons-material/AssessmentOutlined';
import ApartmentOutlined from '@mui/icons-material/ApartmentOutlined';
import DomainOutlined from '@mui/icons-material/DomainOutlined';
import MenuBookOutlined from '@mui/icons-material/MenuBookOutlined';
import CalendarViewWeekOutlined from '@mui/icons-material/CalendarViewWeekOutlined';
import GavelOutlined from '@mui/icons-material/GavelOutlined';
import CollectionsBookmarkOutlined from '@mui/icons-material/CollectionsBookmarkOutlined';
import EventOutlined from '@mui/icons-material/EventOutlined';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeModeContext';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { DRAWER_WIDTH } from '@/themes/theme';
import { NAV_ITEMS, NavIcon, NavItem, navHref, navLabel } from '@/utils/navigation';
import { hasAnyRole, primaryRoleLabel } from '@/utils/roles';
import { fullName, initials } from '@/utils/format';

const ICONS: Record<NavIcon, React.ReactElement> = {
  dashboard: <DashboardOutlined />,
  students: <PeopleAltOutlined />,
  attendance: <EventAvailableOutlined />,
  homework: <AssignmentOutlined />,
  exams: <QuizOutlined />,
  messages: <ForumOutlined />,
  announcements: <CampaignOutlined />,
  notifications: <NotificationsNoneOutlined />,
  meetings: <HandshakeOutlined />,
  ai: <AutoAwesomeOutlined />,
  people: <ManageAccountsOutlined />,
  profile: <AccountCircleOutlined />,
  reports: <AssessmentOutlined />,
  school: <ApartmentOutlined />,
  schools: <DomainOutlined />,
  curriculum: <MenuBookOutlined />,
  timetable: <CalendarViewWeekOutlined />,
  moderation: <GavelOutlined />,
  portfolio: <CollectionsBookmarkOutlined />,
  events: <EventOutlined />,
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'), { noSsr: false });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const router = useRouter();
  const { user, logout } = useAuth();
  const { mode, toggleMode } = useThemeMode();
  // Skip the poll while a password change is pending: the API answers 403 until then.
  const { count: unread } = useUnreadNotifications(Boolean(user && !user.mustChangePassword));

  const items = user ? NAV_ITEMS.filter((n) => hasAnyRole(user, n.roles) && (!n.visible || n.visible(user))) : [];
  const name = user ? fullName(user) : '';

  const isActive = (item: NavItem) => {
    if (item.hrefFor && user) return router.asPath === navHref(item, user);
    const href = item.href;
    return router.pathname === href || router.pathname.indexOf(`${href}/`) === 0;
  };

  const drawerContent = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Toolbar sx={{ gap: 1.5 }}>
        <SchoolOutlined color="primary" aria-hidden />
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="subtitle1" component="p" lineHeight={1.1}>
            SLPPCS
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap component="p">
            {(user && user.schoolName) || 'School portal'}
          </Typography>
        </Box>
      </Toolbar>
      <Divider />
      <Box component="nav" aria-label="Main navigation" sx={{ flexGrow: 1, overflowY: 'auto' }}>
        <List
          dense
          sx={{ px: 1.5, py: 1 }}
          subheader={
            <ListSubheader component="div" sx={{ bgcolor: 'transparent', lineHeight: '32px' }}>
              {user ? primaryRoleLabel(user) : ''}
            </ListSubheader>
          }
        >
          {items.map((item) => (
            <NextLink key={item.href} href={user ? navHref(item, user) : item.href} passHref>
              <ListItemButton
                component="a"
                selected={isActive(item)}
                aria-current={isActive(item) ? 'page' : undefined}
                onClick={() => setMobileOpen(false)}
                sx={{ mb: 0.25, py: 1 }}
              >
                <ListItemIcon sx={{ minWidth: 38 }}>
                  {item.icon === 'notifications' && unread > 0 ? (
                    <Badge color="error" badgeContent={unread} max={99}>
                      {ICONS[item.icon]}
                    </Badge>
                  ) : (
                    ICONS[item.icon]
                  )}
                </ListItemIcon>
                <ListItemText primary={user ? navLabel(item, user.roles) : item.label} primaryTypographyProps={{ fontWeight: 500 }} />
              </ListItemButton>
            </NextLink>
          ))}
        </List>
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      <AppBar
        position="fixed"
        color="inherit"
        elevation={0}
        sx={{
          width: { md: `calc(100% - ${DRAWER_WIDTH}px)` },
          ml: { md: `${DRAWER_WIDTH}px` },
          borderBottom: `1px solid ${theme.palette.divider}`,
          bgcolor: 'background.paper',
        }}
      >
        <Toolbar sx={{ gap: 1 }}>
          <IconButton
            edge="start"
            onClick={() => setMobileOpen(true)}
            sx={{ display: { md: 'none' } }}
            aria-label="Open navigation menu"
          >
            <MenuIcon />
          </IconButton>
          <Typography variant="subtitle1" component="p" noWrap sx={{ flexGrow: 1, color: 'text.secondary' }}>
            {user && user.schoolName ? user.schoolName : ''}
          </Typography>
          <Tooltip title={mode === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
            <IconButton onClick={toggleMode} aria-label="Toggle light or dark theme">
              {mode === 'dark' ? <LightModeOutlined /> : <DarkModeOutlined />}
            </IconButton>
          </Tooltip>
          <NextLink href="/notifications" passHref>
            <IconButton component="a" aria-label={`Notifications, ${unread} unread`}>
              <Badge color="error" badgeContent={unread} max={99}>
                <NotificationsOutlined />
              </Badge>
            </IconButton>
          </NextLink>
          <Tooltip title="Account">
            <IconButton
              onClick={(e) => setMenuAnchor(e.currentTarget)}
              aria-label="Open user menu"
              aria-haspopup="true"
              aria-controls={menuAnchor ? 'user-menu' : undefined}
              sx={{ ml: 0.5 }}
            >
              <Avatar sx={{ width: 34, height: 34, bgcolor: 'primary.main', fontSize: '0.9rem' }}>{initials(name)}</Avatar>
            </IconButton>
          </Tooltip>
          <Menu
            id="user-menu"
            anchorEl={menuAnchor}
            open={Boolean(menuAnchor)}
            onClose={() => setMenuAnchor(null)}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          >
            <Box sx={{ px: 2, py: 1, minWidth: 220 }}>
              <Typography variant="subtitle2">{name}</Typography>
              <Typography variant="caption" color="text.secondary">
                {user ? user.email : ''}
              </Typography>
            </Box>
            <Divider />
            <MenuItem
              onClick={() => {
                setMenuAnchor(null);
                router.push('/profile');
              }}
            >
              <ListItemIcon>
                <AccountCircleOutlined fontSize="small" />
              </ListItemIcon>
              Profile &amp; password
            </MenuItem>
            <MenuItem
              onClick={() => {
                setMenuAnchor(null);
                logout();
              }}
            >
              <ListItemIcon>
                <Logout fontSize="small" />
              </ListItemIcon>
              Sign out
            </MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>

      <Box component="div" sx={{ width: { md: DRAWER_WIDTH }, flexShrink: { md: 0 } }}>
        {isDesktop ? (
          <Drawer
            variant="permanent"
            open
            sx={{ '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box' } }}
          >
            {drawerContent}
          </Drawer>
        ) : (
          <Drawer
            variant="temporary"
            open={mobileOpen}
            onClose={() => setMobileOpen(false)}
            ModalProps={{ keepMounted: true }}
            sx={{ '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box' } }}
          >
            {drawerContent}
          </Drawer>
        )}
      </Box>

      <Box
        component="main"
        id="main-content"
        sx={{ flexGrow: 1, minWidth: 0, width: { md: `calc(100% - ${DRAWER_WIDTH}px)` } }}
      >
        <Toolbar />
        <Stack sx={{ p: { xs: 2, sm: 3 }, maxWidth: 1440, mx: 'auto' }}>{children}</Stack>
      </Box>
    </Box>
  );
}
