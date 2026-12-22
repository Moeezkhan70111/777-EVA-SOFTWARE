import { useCallback, useEffect, useRef, useState } from "react";
import { routeBeforeReload } from "../navigation/resumeRoute";
import { ACCESS_STATUS } from "@erp/domain";
import type { AppRoute } from "../../app/routes";
import { copy } from "../../config/copy";
import type { NoticeKind } from "../../state/NotificationsContext";
import type { AuthUser, DesktopApi } from "../../types/desktopApi";
import type { AuthForm, AuthView } from "./AuthScreen";
import type { RequestStatus } from "./RookieScreen";
import {
  canOpenRoute,
  clearActiveSession,
  forgetProfile,
  HOME_ROUTE,
  landingRoute,
  loadPersistedSession,
  normalizeAuthUser,
  persistActiveProfile,
  sameAuthUser,
  type SavedProfile,
} from "./session";

/** How often the shell re-reads the session so role/permission changes reach the user. */
const SESSION_REFRESH_MS = 3000;

interface UseAuthSessionArgs {
  api: DesktopApi;
  push: (kind: NoticeKind, title: string, message?: string) => void;
  route: AppRoute;
  setRoute: (route: AppRoute) => void;
}

export interface AuthSessionState {
  session: AuthUser | null;
  sessionToken: string | null;
  savedProfiles: SavedProfile[];
  isAddingAccount: boolean;
  authView: AuthView;
  setAuthView: (view: AuthView) => void;
  authError: string | null;
  authSuccess: string | null;
  requestStatus: RequestStatus;
  /** True once boot confirms no ADMIN exists yet; routes to BootstrapAdminScreen instead of AuthScreen. */
  needsBootstrap: boolean;
  handleBootstrapSubmit: (username: string, password: string, confirmPassword: string) => Promise<void>;
  handleAuthSubmit: (form: AuthForm) => Promise<void>;
  /** Whether this computer's accounts are its own or the cloud's (docs/41). LOCAL until boot says otherwise. */
  accountsMode: "LOCAL" | "CLOUD";
  /** An old username signed in under cloud accounts: the screen now asks for an email to move it up. */
  needsEmail: boolean;
  /** The session the switch to cloud accounts leaves the admin with (it may be a new one). */
  adoptSession: (user: AuthUser, token: string) => Promise<void>;
  handleSwitchProfile: (token: string) => Promise<void>;
  handleAddAccount: () => void;
  cancelAddAccount: () => void;
  handleLogout: () => Promise<void>;
  handleRequestAccess: () => Promise<void>;
  handleChangePassword: (currentPassword: string, newPassword: string, confirmPassword: string) => Promise<void>;
  setAuthError: (message: string | null) => void;
}

const profileOf = (user: AuthUser, token: string): SavedProfile => ({
  id: user.id,
  username: user.username,
  token,
  role: user.role,
  lastUsedAt: new Date().toISOString(),
});

export const useAuthSession = ({ api, push, route, setRoute }: UseAuthSessionArgs): AuthSessionState => {
  const [session, setSession] = useState<AuthUser | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [savedProfiles, setSavedProfiles] = useState<SavedProfile[]>([]);
  const [isAddingAccount, setIsAddingAccount] = useState(false);
  const [authView, setAuthView] = useState<AuthView>("login");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);
  const [requestStatus, setRequestStatus] = useState<RequestStatus>(null);
  // Starts false (the existing sign-in flow, unchanged) so the common case — an admin already
  // exists — renders exactly as it always has, with no new async gate before AuthScreen. Only
  // flips to true if the boot check below finds no ADMIN at all, which is the fresh-install case.
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [accountsMode, setAccountsMode] = useState<"LOCAL" | "CLOUD">("LOCAL");
  const [needsEmail, setNeedsEmail] = useState(false);

  /**
   * Lands the user on their starting screen (landingRoute: the Store page for a store operator,
   * the Dashboard for everyone else) unless they are resuming on a screen their role still allows.
   */
  const landOn = useCallback(
    (user: AuthUser, keepCurrentRoute: boolean) => {
      if (!keepCurrentRoute || !canOpenRoute(user, route)) {
        setRoute(landingRoute(user));
      }
    },
    [route, setRoute]
  );

  const refreshAccessRequest = useCallback(
    async (user: AuthUser, token: string) => {
      if (user.accessStatus !== ACCESS_STATUS.APPROVED && typeof api.getMyAccessRequest === "function") {
        const request = await api.getMyAccessRequest(token);
        setRequestStatus(request.request?.status ?? null);
      }
    },
    [api]
  );

  /** Activates a proven session in memory and persists it through the main process. */
  const activate = useCallback(
    async (user: AuthUser, token: string) => {
      setSessionToken(token);
      setSession(user);
      const persisted = await persistActiveProfile(api, profileOf(user, token));
      setSavedProfiles(persisted.profiles);
      if (user.roleNotification) push("success", copy.auth.roleUpdatedTitle, user.roleNotification);
      await refreshAccessRequest(user, token);
    },
    [api, push, refreshAccessRequest]
  );

  // Boot: no session can be valid until an administrator exists, so that check comes first.
  useEffect(() => {
    void (async () => {
      // Which accounts this computer uses decides what the sign-in screen asks for. Not knowing is
      // LOCAL: the screen as it has always been, and the main process still applies the real rule.
      try {
        const status = await api.getAccountsStatus?.();
        if (status) setAccountsMode(status.mode);
      } catch {
        setAccountsMode("LOCAL");
      }
      const { hasAdmin } = await api.hasAnyAdmin();
      setNeedsBootstrap(!hasAdmin);
      if (!hasAdmin) return;

      const persisted = await loadPersistedSession(api);
      setSavedProfiles(persisted.profiles);
      if (!persisted.activeToken) return;
      const result = await api.getSession(persisted.activeToken);
      if (!result) {
        await forgetProfile(api, persisted.activeToken);
        return;
      }
      const user = normalizeAuthUser(result);
      await activate(user, persisted.activeToken);
      // Opening the app is a fresh start: the user lands on their starting screen. A RELOAD of the
      // window comes back to the screen it showed, if the user may still open it (resumeRoute.ts).
      landOn(user, routeBeforeReload() !== null);
    })();
    // Boot only once; `activate`/`landOn` are stable for the initial render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  // Keep the session fresh so permission/role changes reach the operator without re-login.
  // The timer runs steadily while someone is signed in: it is not restarted by its own answers
  // (the session is read through a ref), and an answer that changes nothing keeps the same object,
  // so nothing downstream is drawn again.
  const sessionRef = useRef<AuthUser | null>(session);
  sessionRef.current = session;
  const signedIn = session !== null;
  useEffect(() => {
    if (!sessionToken || !signedIn) return;
    const refresh = () => {
      void api.getSession(sessionToken).then((updated: AuthUser | null) => {
        if (updated) {
          const refreshedUser = normalizeAuthUser(updated);
          const previous = sessionRef.current;
          if (previous === null || !sameAuthUser(previous, refreshedUser)) setSession(refreshedUser);
          if (refreshedUser.roleNotification) push("success", copy.auth.roleUpdatedTitle, refreshedUser.roleNotification);
          if (updated.accessStatus === ACCESS_STATUS.APPROVED) setRequestStatus(ACCESS_STATUS.APPROVED);
          // Approved while waiting: now they land where their role starts (the Store page for a
          // store operator), which landingRoute withheld while they waited.
          if (previous !== null && previous.accessStatus !== ACCESS_STATUS.APPROVED && refreshedUser.accessStatus === ACCESS_STATUS.APPROVED) {
            setRoute(landingRoute(refreshedUser));
          }
        } else {
          void clearActiveSession(api);
          setSession(null);
          setSessionToken(null);
          setRoute(HOME_ROUTE);
        }
      });
    };
    const timer = window.setInterval(refresh, SESSION_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [api, push, signedIn, sessionToken, setRoute]);

  const handleBootstrapSubmit = useCallback(
    async (username: string, password: string, confirmPassword: string) => {
      setAuthError(null);
      setAuthSuccess(null);
      const result = await api.bootstrapAdmin(username, password, confirmPassword);

      if (!result.accepted) {
        setAuthError(result.reason ?? copy.auth.authFailed);
        return;
      }
      if (!result.user) return;

      const activeToken = result.token ?? `session-${result.user.id}-${Date.now()}`;
      const adminUser = normalizeAuthUser(result.user);
      setNeedsBootstrap(false);
      await activate(adminUser, activeToken);
      setAuthError(null);
      setAuthSuccess(null);
      landOn(adminUser, false);
    },
    [activate, api, landOn]
  );

  const handleAuthSubmit = useCallback(
    async (form: AuthForm) => {
      setAuthError(null);
      setAuthSuccess(null);
      const result =
        authView === "login"
          ? await api.signIn(form.username, form.password, needsEmail ? form.email : undefined)
          : await api.signUp(form.username, form.password, form.confirmPassword, form.displayName || undefined);

      if (!result.accepted) {
        // An old username under cloud accounts: the reason asks for an email, and the screen shows the field.
        if ("needsEmail" in result && result.needsEmail) setNeedsEmail(true);
        setAuthError(result.reason ?? copy.auth.authFailed);
        return;
      }
      if (!result.user) return;

      const activeToken = result.token ?? `session-${result.user.id}-${Date.now()}`;
      const signedInUser = normalizeAuthUser(result.user);
      setNeedsEmail(false);
      setRequestStatus(null);
      await activate(signedInUser, activeToken);
      setIsAddingAccount(false);
      setAuthError(null);
      setAuthSuccess(null);
      landOn(signedInUser, false);
    },
    [activate, api, authView, landOn, needsEmail]
  );

  const adoptSession = useCallback(
    async (user: AuthUser, token: string) => {
      setAccountsMode("CLOUD");
      await activate(normalizeAuthUser(user), token);
    },
    [activate]
  );

  const changeAuthView = useCallback((view: AuthView) => {
    setNeedsEmail(false);
    setAuthView(view);
  }, []);

  const handleSwitchProfile = useCallback(
    async (targetToken: string) => {
      try {
        const result = await api.getSession(targetToken);
        if (result) {
          const hydrated = normalizeAuthUser(result);
          await activate(hydrated, targetToken);
          setIsAddingAccount(false);
          push("success", copy.auth.switchedProfileTitle, copy.auth.switchedProfileBody(hydrated.username));
          landOn(hydrated, false);
        } else {
          push("error", copy.auth.sessionExpiredTitle, copy.auth.sessionExpiredProfile);
          const persisted = await forgetProfile(api, targetToken);
          setSavedProfiles(persisted.profiles);
        }
      } catch (error) {
        push("error", copy.auth.switchFailedTitle, error instanceof Error ? error.message : copy.auth.switchFailedBody);
      }
    },
    [activate, api, landOn, push]
  );

  const handleAddAccount = useCallback(() => {
    setIsAddingAccount(true);
    setAuthView("login");
    setAuthError(null);
    setAuthSuccess(null);
  }, []);

  const cancelAddAccount = useCallback(() => setIsAddingAccount(false), []);

  const handleLogout = useCallback(async () => {
    if (sessionToken) {
      await api.logout(sessionToken);
      const persisted = await forgetProfile(api, sessionToken);
      setSavedProfiles(persisted.profiles);
    }
    setSession(null);
    setSessionToken(null);
    setRequestStatus(null);
    setRoute(HOME_ROUTE);
    setAuthError(null);
    setAuthSuccess(null);
    setAuthView("login");
    setNeedsEmail(false);
    setIsAddingAccount(false);
  }, [api, sessionToken, setRoute]);

  const handleRequestAccess = useCallback(async () => {
    if (!sessionToken) return;
    try {
      const result = await api.requestAccess(sessionToken);
      if (result.accepted && result.status) {
        setRequestStatus(result.status);
        setAuthError(null);
      } else {
        setAuthError(result.reason ?? copy.auth.requestFailed);
      }
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : copy.auth.requestFailed);
    }
  }, [api, sessionToken]);

  const handleChangePassword = useCallback(
    async (currentPassword: string, newPassword: string, confirmPassword: string) => {
      if (!sessionToken) {
        setAuthError(copy.auth.sessionExpired);
        return;
      }
      const result = await api.changePassword(currentPassword, newPassword, confirmPassword, sessionToken);
      if (!result.accepted) {
        setAuthError(result.reason ?? copy.auth.passwordChangeFailed);
        setAuthSuccess(null);
        return;
      }
      setAuthError(null);
      setAuthSuccess(copy.auth.passwordChanged);
    },
    [api, sessionToken]
  );

  return {
    session,
    sessionToken,
    savedProfiles,
    isAddingAccount,
    authView,
    setAuthView: changeAuthView,
    authError,
    authSuccess,
    requestStatus,
    needsBootstrap,
    handleBootstrapSubmit,
    handleAuthSubmit,
    accountsMode,
    needsEmail,
    adoptSession,
    handleSwitchProfile,
    handleAddAccount,
    cancelAddAccount,
    handleLogout,
    handleRequestAccess,
    handleChangePassword,
    setAuthError,
  };
};
