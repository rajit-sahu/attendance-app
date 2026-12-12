import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { setUnauthorizedHandler } from './api';
import {
  clearSession,
  getOrCreateDeviceId,
  isPrivacyAccepted,
  loadSession,
  saveSession,
  setPrivacyAccepted,
  type StoredSession,
} from './storage';

interface ReadyState {
  status: 'ready';
  privacyAccepted: boolean;
  deviceId: string;
  /** null when signed out */
  session: StoredSession | null;
}

type State = { status: 'loading' } | { status: 'error'; message: string } | ReadyState;

interface SessionContextValue {
  state: State;
  acceptPrivacy(): Promise<void>;
  signIn(session: StoredSession): Promise<void>;
  signOut(): Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [privacyAccepted, deviceId, session] = await Promise.all([
          isPrivacyAccepted(),
          getOrCreateDeviceId(),
          loadSession(),
        ]);
        if (!cancelled) setState({ status: 'ready', privacyAccepted, deviceId, session });
      } catch (e) {
        if (!cancelled) {
          setState({
            status: 'error',
            message: `Aria Time could not read its saved data on this phone. ${e instanceof Error ? e.message : ''}`.trim(),
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const acceptPrivacy = useCallback(async () => {
    await setPrivacyAccepted();
    setState((s) => (s.status === 'ready' ? { ...s, privacyAccepted: true } : s));
  }, []);

  const signIn = useCallback(async (session: StoredSession) => {
    await saveSession(session);
    setState((s) => (s.status === 'ready' ? { ...s, session } : s));
  }, []);

  const signOut = useCallback(async () => {
    // Update the UI first so a failing keychain call can't leave the employee stuck signed in.
    setState((s) => (s.status === 'ready' ? { ...s, session: null } : s));
    try {
      await clearSession();
    } catch {
      // Nothing more we can do; the in-memory session is already gone.
    }
  }, []);

  // Any 401 from an authenticated request sends the employee back to the sign-in screen.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      void signOut();
    });
    return () => setUnauthorizedHandler(null);
  }, [signOut]);

  const value = useMemo(() => ({ state, acceptPrivacy, signIn, signOut }), [state, acceptPrivacy, signIn, signOut]);
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession(): SessionContextValue {
  const ctx = use(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside <SessionProvider>');
  return ctx;
}

export interface SignedIn {
  session: StoredSession;
  deviceId: string;
  signOut(): Promise<void>;
}

/**
 * For screens that are only reachable when signed in (guarded in src/app/_layout.tsx).
 * Returns null for the brief moment between signing out and the screen being removed.
 */
export function useSignedInSession(): SignedIn | null {
  const { state, signOut } = useSession();
  if (state.status !== 'ready' || !state.session) return null;
  return { session: state.session, deviceId: state.deviceId, signOut };
}
