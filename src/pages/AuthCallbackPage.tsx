import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Logo } from "../components/Logo";
import { completeDiscordLogin } from "../lib/discord";
import { ApiError, authApi } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { User } from "../lib/types";

export function AuthCallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { acceptSession } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [launcherUser, setLauncherUser] = useState<User | null>(null);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    const discordError = params.get("error_description") || params.get("error");
    const code = params.get("code");
    const state = params.get("state");

    // Discord includes the state on denial too. Mark the launcher request so
    // it fails immediately instead of polling until timeout.
    if (discordError) {
      if (state) {
        void authApi.launcherCancel(state, discordError).catch(() => undefined);
      }
      setError(discordError);
      return;
    }

    if (!code || !state) {
      setError("Discord did not return an authorization code. Start the sign-in again.");
      return;
    }

    // Remove the single-use code from the visible URL and browser history as
    // soon as it has been read. The API exchange still receives it directly.
    window.history.replaceState({}, "", "/auth/callback");

    void (async () => {
      try {
        const launcher = await authApi.launcherComplete(code, state);
        if (launcher?.launcher) {
          setLauncherUser(launcher.user);
          return;
        }
      } catch (reason) {
        // A normal website sign-in has no launcher request. Any other error is
        // a genuine launcher failure (expired, cancelled, banned, etc.).
        if (!(reason instanceof ApiError && reason.code === "not_launcher")) {
          setError((reason as Error).message);
          return;
        }
      }

      try {
        const result = await completeDiscordLogin(code, state);
        acceptSession(result);
        const returnTo = sessionStorage.getItem("nexium.returnTo") || "/account";
        sessionStorage.removeItem("nexium.returnTo");
        navigate(returnTo, { replace: true });
      } catch (reason) {
        setError((reason as Error).message);
      }
    })();
  }, [acceptSession, navigate, params]);

  return (
    <main className="page auth-callback">
      <div className="auth-callback-card">
        <Logo />
        {error ? (
          <>
            <span className="callback-icon error">!</span>
            <h1>Sign-in did not finish</h1>
            <p>{error}</p>
            <div className="callback-actions">
              <Link className="btn btn-primary" to="/account">
                Try again
              </Link>
              <Link className="btn btn-ghost" to="/">
                Back home
              </Link>
            </div>
          </>
        ) : launcherUser ? (
          <>
            <span className="callback-icon success">✓</span>
            <h1>Signed in to Nexium</h1>
            <p>
              {launcherUser.displayName || launcherUser.username}, your launcher is finishing sign-in.
              You can close this tab and return to Nexium.
            </p>
            <div className="callback-actions">
              <Link className="btn btn-ghost" to="/">
                Open the website
              </Link>
            </div>
          </>
        ) : (
          <>
            <span className="callback-icon">
              <span className="spinner" />
            </span>
            <h1>Linking your Discord</h1>
            <p>Verifying the sign-in and bringing you back to NexiumFN…</p>
          </>
        )}
      </div>
    </main>
  );
}
