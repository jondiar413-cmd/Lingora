import { create } from 'zustand';
import {
  tokenStore,
  type AuthSession,
  type AuthUser,
} from '../lib/api';

export type AuthStatus = 'unknown' | 'signedIn' | 'signedOut';

interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  /** Restore the persisted session (SecureStore) on app start. */
  hydrate: () => Promise<void>;
  /** Persist + adopt a session returned by login/register/OTP verify. */
  setSession: (session: AuthSession) => Promise<void>;
  /** Local sign-out: clears SecureStore tokens/user. No server call is
   *  made because the API contract has no logout endpoint yet. */
  signOut: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()((set) => ({
  status: 'unknown',
  user: null,
  hydrate: async () => {
    const [accessToken, user] = await Promise.all([
      tokenStore.getAccessToken(),
      tokenStore.getUser(),
    ]);
    set(
      accessToken
        ? { status: 'signedIn', user }
        : { status: 'signedOut', user: null },
    );
  },
  setSession: async (session) => {
    await tokenStore.setSession(session);
    set({ status: 'signedIn', user: session.user ?? null });
  },
  signOut: async () => {
    await tokenStore.clear();
    set({ status: 'signedOut', user: null });
  },
}));
