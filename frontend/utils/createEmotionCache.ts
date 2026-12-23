import createCache from '@emotion/cache';

const isBrowser = typeof document !== 'undefined';

/**
 * Emotion cache with `prepend: true` so MUI styles load first and can be
 * overridden. On the client, insert after the <meta name="emotion-insertion-point"> tag.
 */
export default function createEmotionCache() {
  let insertionPoint: HTMLElement | undefined;
  if (isBrowser) {
    const el = document.querySelector<HTMLMetaElement>('meta[name="emotion-insertion-point"]');
    insertionPoint = el || undefined;
  }
  return createCache({ key: 'mui-style', insertionPoint, prepend: true });
}
