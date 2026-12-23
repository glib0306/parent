import { useEffect, useState } from 'react';
import { apiGetBlob } from '@/services/api';

/**
 * Loads a protected file (bearer auth) as an object URL, e.g. to show a student
 * photo in an <img>. Returns null while loading, on error, or without an id.
 */
export function useFileObjectUrl(fileId: number | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!fileId) {
      setUrl(null);
      return undefined;
    }
    let active = true;
    let created: string | null = null;
    apiGetBlob(`/files/${fileId}/download`)
      .then(({ blob }) => {
        if (!active) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      })
      .catch(() => {
        if (active) setUrl(null);
      });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [fileId]);
  return url;
}
