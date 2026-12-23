import { useMemo } from 'react';
import type { SchoolClass, TeacherClass } from '@/interfaces';
import { useAuth } from '@/contexts/AuthContext';
import { academicService } from '@/services/academics';
import { teacherService } from '@/services/people';
import { useApi } from './useApi';

export interface SectionOption {
  classSectionId: number;
  label: string;
  /** Subjects the caller teaches in this section (teachers only). */
  subjects: { subjectId: number; subjectName: string }[];
  isClassTeacher: boolean;
}

/**
 * Sections the current user works with: a teacher's assignments
 * (GET /teachers/:id/classes) or, for admins, every section in GET /classes.
 */
export function useSections() {
  const { user } = useAuth();
  const teacherId = user && user.profile ? user.profile.teacherId : null;

  const teacherClasses = useApi<TeacherClass[]>(
    () => teacherService.classes(teacherId as number),
    [teacherId],
    Boolean(teacherId),
  );
  const allClasses = useApi<SchoolClass[]>(() => academicService.classes(), [teacherId], Boolean(user) && !teacherId);

  const sections = useMemo<SectionOption[]>(() => {
    if (teacherId) {
      const map = new Map<number, SectionOption>();
      (teacherClasses.data || []).forEach((tc) => {
        const entry = map.get(tc.classSectionId) || {
          classSectionId: tc.classSectionId,
          label: tc.label || `${tc.className} - ${tc.sectionName}`,
          subjects: [],
          isClassTeacher: false,
        };
        if (tc.subjectId && tc.subjectName && !entry.subjects.some((s) => s.subjectId === tc.subjectId)) {
          entry.subjects.push({ subjectId: tc.subjectId, subjectName: tc.subjectName });
        }
        entry.isClassTeacher = entry.isClassTeacher || tc.isClassTeacher;
        map.set(tc.classSectionId, entry);
      });
      return Array.from(map.values());
    }
    const out: SectionOption[] = [];
    (allClasses.data || []).forEach((c) =>
      (c.sections || []).forEach((s) =>
        out.push({ classSectionId: s.id, label: s.label || `${c.name} - ${s.name}`, subjects: [], isClassTeacher: false }),
      ),
    );
    return out;
  }, [teacherId, teacherClasses.data, allClasses.data]);

  const state = teacherId ? teacherClasses : allClasses;
  return { sections, loading: state.loading, error: state.error, reload: state.reload, isTeacher: Boolean(teacherId) };
}
