import React from 'react';
import type { AppProps } from 'next/app';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { CacheProvider, EmotionCache } from '@emotion/react';
import createEmotionCache from '@/utils/createEmotionCache';
import { ThemeModeProvider } from '@/contexts/ThemeModeContext';
import { AuthProvider } from '@/contexts/AuthContext';
import { ToastProvider } from '@/contexts/ToastContext';
import DashboardLayout from '@/layouts/DashboardLayout';
import RouteGuard from '@/middleware/RouteGuard';
import { accessCheckForRoute, isPublicRoute, isStandaloneRoute, rolesForRoute } from '@/middleware/routeAccess';
import '@/styles/globals.css';

const clientSideEmotionCache = createEmotionCache();

interface MyAppProps extends AppProps {
  emotionCache?: EmotionCache;
}

export default function MyApp({ Component, pageProps, emotionCache = clientSideEmotionCache }: MyAppProps) {
  const router = useRouter();
  const pathname = router.pathname;
  const isPublic = isPublicRoute(pathname) || isStandaloneRoute(pathname);

  return (
    <CacheProvider value={emotionCache}>
      <Head>
        <meta name="viewport" content="initial-scale=1, width=device-width" />
        <title>SLPPCS</title>
      </Head>
      <ThemeModeProvider>
        <ToastProvider>
          <AuthProvider>
            {isPublic ? (
              <Component {...pageProps} />
            ) : (
              <DashboardLayout>
                <RouteGuard roles={rolesForRoute(pathname)} allow={accessCheckForRoute(pathname)}>
                  <Component {...pageProps} />
                </RouteGuard>
              </DashboardLayout>
            )}
          </AuthProvider>
        </ToastProvider>
      </ThemeModeProvider>
    </CacheProvider>
  );
}
