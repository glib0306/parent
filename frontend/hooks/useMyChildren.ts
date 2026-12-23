import { useEffect, useState } from 'react';
import type { ChildSummary } from '@/interfaces';
import { useAuth } from '@/contexts/AuthContext';
import { parentService } from '@/services/people';
import { useApi } from './useApi';

const KEY = 'slppcs.selectedChild';

/** For parents: list of linked children (GET /parents/:id/students) plus a remembered selection. */
export function useMyChildren() {
  const { user } = useAuth();
  const parentId = user && user.profile ? user.profile.parentId : null;
  const children = useApi<ChildSummary[]>(() => parentService.children(parentId as number), [parentId], Boolean(parentId));
  const [selected, setSelectedState] = useState<number | null>(null);

  useEffect(() => {
    const list = children.data || [];
    if (!list.length) return;
    let stored: number | null = null;
    try {
      stored = Number(window.sessionStorage.getItem(KEY)) || null;
    } catch (e) {
      stored = null;
    }
    setSelectedState((prev) => {
      const candidate = prev || stored;
      return candidate && list.some((c) => c.studentId === candidate) ? candidate : list[0].studentId;
    });
  }, [children.data]);

  const setSelected = (id: number) => {
    setSelectedState(id);
    try {
      window.sessionStorage.setItem(KEY, String(id));
    } catch (e) {
      /* ignore */
    }
  };

  return {
    children: children.data || [],
    loading: children.loading,
    error: children.error,
    selectedStudentId: selected,
    setSelectedStudentId: setSelected,
  };
}
