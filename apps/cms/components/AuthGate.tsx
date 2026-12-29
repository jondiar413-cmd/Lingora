"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  canMutate,
  login as apiLogin,
  sessionStore,
  type CmsUser,
} from "@/lib/api";

interface AuthContextValue {
  /** null while the sessionStorage check is still running. */
  user: CmsUser | null;
  signedIn: boolean;
  /** false for viewer/learner roles — mutations must be disabled. */
  canMutate: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthGate>");
  return ctx;
}

/**
 * Gates every CMS page behind login. The only public route is /login;
 * anything else without a session in sessionStorage redirects there
 * (with ?next= so login can return the user to where they were headed).
 * This is a UX gate — the API still enforces auth/RBAC on every call.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<CmsUser | null>(null);
  const [signedIn, setSignedIn] = useState(false);

  const syncFromStorage = useCallback(() => {
    const session = sessionStore.get();
    setSignedIn(Boolean(session));
    setUser(session?.user ?? null);
    setReady(true);
    return Boolean(session);
  }, []);

  useEffect(() => { syncFromStorage(); }, [syncFromStorage, pathname]);

  useEffect(() => {
    if (!ready) return;
    if (!signedIn && pathname !== "/login") {
      const next = pathname && pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : "";
      router.replace(`/login${next}`);
    }
    if (signedIn && pathname === "/login") {
      router.replace("/");
    }
  }, [ready, signedIn, pathname, router]);

  const login = useCallback(async (email: string, password: string) => {
    const session = await apiLogin(email, password);
    setUser(session.user);
    setSignedIn(true);
    setReady(true);
  }, []);

  const logout = useCallback(() => {
    sessionStore.clear();
    setUser(null);
    setSignedIn(false);
    router.replace("/login");
  }, [router]);

  const value = useMemo<AuthContextValue>(
    () => ({ user, signedIn, canMutate: canMutate(user), login, logout }),
    [user, signedIn, login, logout],
  );

  const gated = pathname !== "/login" && (!ready || !signedIn);

  return (
    <AuthContext.Provider value={value}>
      {gated ? (
        <section aria-live="polite">
          <h1 style={{ fontSize: 28, margin: "8px 0" }}>LINGORA CMS</h1>
          <p style={{ color: "#475569" }}>
            {ready ? "Redirecting to sign in…" : "Checking your session…"}
          </p>
        </section>
      ) : (
        children
      )}
    </AuthContext.Provider>
  );
}
