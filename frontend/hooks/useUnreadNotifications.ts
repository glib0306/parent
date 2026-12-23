import { useCallback, useEffect, useState } from 'react';
import { notificationService } from '@/services/communication';

const POLL_MS = 60000;

/** Unread notification count from GET /notifications?unreadOnly=true, polled every 60s. */
export function useUnreadNotifications(enabled: boolean) {
  const [count, setCount] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const res = await notificationService.list({ unreadOnly: true, pageSize: 1 });
      const unread = res.meta.unread;
      setCount(typeof unread === 'number' ? unread : res.meta.total);
    } catch (e) {
      /* the bell is non-critical; keep the last known value */
    }
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    refresh();
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') refresh();
    }, POLL_MS);
    const onChanged = () => refresh();
    window.addEventListener('slppcs:notifications-changed', onChanged);
    return () => {
      clearInterval(timer);
      window.removeEventListener('slppcs:notifications-changed', onChanged);
    };
  }, [enabled, refresh]);

  return { count, refresh };
}

/** Lets pages tell the AppBar bell to re-poll after marking notifications read. */
export function announceNotificationsChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('slppcs:notifications-changed'));
}
