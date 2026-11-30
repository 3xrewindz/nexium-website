import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Logo } from "../components/Logo";
import { completeDiscordLogin } from "../lib/discord";
import { useAuth } from "../lib/auth";

export function AuthCallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { acceptSession } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    const discordError = params.get("error_description") || params.get("error");
    if (discordError) {
      setError(discordError);
      return;
    }

    const code = params.get("code");
    const state = params.get("state");
    if (!code || !state) {
      setError("Discord did not return an authorization code. Start the sign-in again.");
      return;
    }

    void completeDiscordLogin(code, state)
      .then((result) => {
        acceptSession(result);
        const returnTo = sessionStorage.getItem("nexium.returnTo") || "/account";
        sessionStorage.removeItem("nexium.returnTo");
        navigate(returnTo, { replace: true });
      })
      .catch((reason: Error) => setError(reason.message));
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
        ) : (
          <>
            <span className="callback-icon">
              <span className="spinner" />
            </span>
            <h1>Linking your Discord</h1>
            <p>Verifying the sign-in and bringing you back to Nexium…</p>
          </>
        )}
      </div>
    </main>
  );
}
