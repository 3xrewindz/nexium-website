import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { Avatar } from "./Avatar";
import { Logo } from "./Logo";

function DiscordGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="discord-glyph">
      <path
        fill="currentColor"
        d="M19.6 5.4A16.3 16.3 0 0 0 15.6 4l-.5 1a13 13 0 0 0-6.2 0L8.4 4a16.3 16.3 0 0 0-4 1.4C1.9 9.2 1.2 12.9 1.5 16.5a16.5 16.5 0 0 0 5 2.5l1-1.6a10.7 10.7 0 0 1-1.7-.8l.4-.3a11.7 11.7 0 0 0 11.6 0l.4.3c-.5.3-1.1.6-1.7.8l1 1.6a16.5 16.5 0 0 0 5-2.5c.4-4.2-.7-7.9-2.9-11.1ZM8.5 14.3c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Zm7 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Z"
      />
    </svg>
  );
}

function WindowsGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M0 3.45 9.75 2.1v9.45H0zm10.95-1.5L24 0v11.4H10.95zM0 12.6h9.75v9.45L0 20.7zm10.95 0H24V24l-13.05-1.8z"
      />
    </svg>
  );
}

const LINKS = [
  { key: "home", to: "/", label: "Home", end: true },
  { key: "news", to: "/news", label: "News" },
  { key: "battle-pass", to: "/battle-pass", label: "Battle Pass" },
  { key: "launcher", to: "/download", label: "Launcher" },
  { key: "arena", to: "/leaderboard", label: "Arena" },
  { key: "faq", to: "/faq", label: "FAQ" },
] as const;

export function Nav() {
  const { user, isAdmin, login, logout } = useAuth();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navLinks = useRef<HTMLElement | null>(null);
  const linkRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [indicator, setIndicator] = useState({ left: 0, width: 0, visible: false });

  const activeKey =
    location.pathname === "/"
      ? "home"
      : location.pathname.startsWith("/battle-pass")
        ? "battle-pass"
        : location.pathname.startsWith("/news")
          ? "news"
        : location.pathname.startsWith("/download")
          ? "launcher"
          : location.pathname.startsWith("/leaderboard")
            ? "arena"
            : location.pathname.startsWith("/faq")
              ? "faq"
              : location.pathname.startsWith("/admin")
                ? "admin"
                : "";

  const moveIndicator = useCallback(() => {
    const container = navLinks.current;
    const target = linkRefs.current[activeKey];
    if (!container || !target) {
      setIndicator((value) => (value.visible ? { ...value, visible: false } : value));
      return;
    }
    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    setIndicator({
      left: targetRect.left - containerRect.left + container.scrollLeft,
      width: targetRect.width,
      visible: targetRect.width > 0,
    });
  }, [activeKey]);

  useEffect(() => {
    setOpen(false);
    setError(null);
    const frame = window.requestAnimationFrame(moveIndicator);
    return () => window.cancelAnimationFrame(frame);
  }, [location.pathname, location.hash, moveIndicator]);

  useEffect(() => {
    window.addEventListener("resize", moveIndicator);
    const container = navLinks.current;
    const observer = container ? new ResizeObserver(moveIndicator) : null;
    if (container) observer?.observe(container);
    document.fonts?.ready.then(moveIndicator).catch(() => undefined);
    return () => {
      window.removeEventListener("resize", moveIndicator);
      observer?.disconnect();
    };
  }, [moveIndicator]);

  const signIn = async () => {
    setError(null);
    setOpen(false);
    try {
      await login();
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  return (
    <header className="nav echo-nav">
      <div className="nav-inner">
        <Link className="nav-brand" to="/" onClick={() => setOpen(false)}>
          <Logo />
        </Link>

        <nav
          ref={navLinks}
          className={`nav-links ${open ? "is-open" : ""}`.trim()}
          aria-label="Main"
        >
          {LINKS.map((item) => (
            <NavLink
              key={item.key}
              to={item.to}
              end={"end" in item ? item.end : undefined}
              ref={(node) => {
                linkRefs.current[item.key] = node;
              }}
              onClick={() => setOpen(false)}
            >
              {item.label}
            </NavLink>
          ))}
          {isAdmin && (
            <NavLink
              to="/admin"
              ref={(node) => {
                linkRefs.current.admin = node;
              }}
              onClick={() => setOpen(false)}
            >
              Admin
            </NavLink>
          )}
          <span
            className={`nav-indicator ${indicator.visible ? "is-visible" : ""}`.trim()}
            style={{ transform: `translateX(${indicator.left}px)`, width: `${indicator.width}px` }}
            aria-hidden="true"
          />
          {!user && (
            <button className="nav-mobile-signin" type="button" onClick={() => void signIn()}>
              <DiscordGlyph /> Sign in with Discord
            </button>
          )}
        </nav>

        <div className="nav-actions">
          {user ? (
            <div className="nav-account">
              <Link to="/account" className="nav-user" onClick={() => setOpen(false)}>
                <Avatar name={user.displayName || user.username} src={user.avatarUrl} size={30} />
                <span>{user.displayName || user.username}</span>
              </Link>
              <button className="nav-signout" type="button" onClick={() => void logout()}>
                Sign out
              </button>
            </div>
          ) : (
            <button className="nav-signin" type="button" onClick={() => void signIn()}>
              Sign in
            </button>
          )}
          <Link className="btn nav-download" to="/download" onClick={() => setOpen(false)}>
            <WindowsGlyph /> Download
          </Link>
          <button
            className="nav-burger"
            type="button"
            aria-label="Toggle menu"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            <span />
            <span />
          </button>
        </div>
      </div>
      {error && (
        <div className="nav-error" role="alert">
          {error}
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
    </header>
  );
}
