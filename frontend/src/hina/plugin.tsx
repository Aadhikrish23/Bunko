// Bunko's screens for Hina's shell (Hina module contract C31): `nav`, `routes` and `createApiClient`. The same
// screens as the standalone app, in their own window, on Hina's sign-in and Bunko's routes under /m/bunko.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AppRoutes } from '../App';
import { NetworkError } from '../lib/api/client';
import { host } from '../lib/host';
import { paint, readTheme, subscribeTheme } from '../lib/theme';
import '../index.css';
import './shell-reset.css';
import { HostedAuth } from './HostedAuth';

interface ModuleApi {
  baseUrl: string;
  fetch: (path: string, init?: RequestInit) => Promise<Response>;
}

export const nav = [
  { label: 'Shelves', path: '/shelves' },
  { label: 'Journal', path: '/journal' },
  { label: 'Statistics', path: '/statistics' },
  { label: 'Settings', path: '/settings' },
];

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      networkMode: 'always',
      staleTime: 20_000,
      retry: (failureCount, error) => !(error instanceof NetworkError) && failureCount < 3,
    },
    mutations: { networkMode: 'always' },
  },
});

function Bunko({ api }: { api: ModuleApi }) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);

  // Set before any screen renders: they appear only once the root element exists.
  if (root) {
    host.hosted = true;
    host.apiBaseUrl = `${window.location.origin}${api.baseUrl}/api/v1`;
    host.fetch = api.fetch;
    host.root = root;
  }

  useEffect(() => {
    if (!root) return undefined;
    paint(readTheme());
    return subscribeTheme(() => undefined);
  }, [root]);

  return (
    // Everything the plugin ships is scoped to this id (see vite.hina.config.ts), so Bunko's styles stay inside it.
    <div id="bunko-root" ref={setRoot} className="min-h-screen bg-paper-50 text-paper-900 antialiased">
      {root && (
        <QueryClientProvider client={queryClient}>
          <HostedAuth>
            <AppRoutes />
          </HostedAuth>
        </QueryClientProvider>
      )}
    </div>
  );
}

// One splat route: Bunko's own routes are matched below it.
export const routes = [{ path: '/*', Component: Bunko }];

export function createApiClient(baseUrl: string, fetcher: ModuleApi['fetch']): ModuleApi {
  return { baseUrl, fetch: fetcher };
}
