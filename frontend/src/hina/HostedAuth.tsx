import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Button } from '../components/ui/Button';
import { api } from '../lib/api/client';
import type { AuthUser } from '../lib/api/types';
import { AuthContext } from '../lib/auth-context';
import { setOfflineUser } from '../lib/offline/idb';

// Signing out here is Bunko's own: Hina stays signed in, and Bunko stays closed until asked to open again.
const SIGNED_OUT_KEY = 'bunko:signed-out-in-hina';

function readSignedOut(): boolean {
  try {
    return localStorage.getItem(SIGNED_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSignedOut(value: boolean): void {
  try {
    if (value) localStorage.setItem(SIGNED_OUT_KEY, '1');
    else localStorage.removeItem(SIGNED_OUT_KEY);
  } catch {
    // Private mode: the choice lasts until the page is closed.
  }
}

/** The same sign-in context the screens use standalone, answered by Hina's session. */
export function HostedAuth({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [signedOut, setSignedOut] = useState(readSignedOut);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (signedOut) return undefined;
    let cancelled = false;
    setFailed(false);
    api.get<AuthUser>('/users/me').then(
      (profile) => {
        if (cancelled) return;
        setOfflineUser(profile.id);
        setUser(profile);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [signedOut, attempt]);

  const logout = useCallback(async () => {
    writeSignedOut(true);
    setSignedOut(true);
    setUser(null);
    setOfflineUser(null);
    queryClient.clear();
  }, [queryClient]);

  // Signing in and registering happen in Hina; these exist only to complete the context.
  const unavailable = useCallback(async () => {
    throw new Error('Sign in through Hina.');
  }, []);

  if (signedOut || failed) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="font-display text-2xl text-paper-900">Bunko</h1>
        <p className="text-sm text-paper-600">
          {signedOut ? 'You are signed out of Bunko. Hina is still signed in.' : 'Bunko could not open your library.'}
        </p>
        <Button
          onClick={() => {
            writeSignedOut(false);
            setSignedOut(false);
            setAttempt((n) => n + 1);
          }}
        >
          {signedOut ? 'Sign in with Hina' : 'Try again'}
        </Button>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ user, isLoading: !user, login: unavailable, register: unavailable, logout, updateUser: setUser }}>
      {children}
    </AuthContext.Provider>
  );
}
