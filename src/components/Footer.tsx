import { Link } from "react-router-dom";
import { Logo } from "./Logo";

export function Footer({ discordUrl = "" }: { discordUrl?: string }) {
  return (
    <footer className="footer">
      <div className="shell footer-inner">
        <div className="footer-brand">
          <Logo />
          <p>Chapter 2 Season 2, rebuilt for the people who never left.</p>
          <p className="footer-fine">
            NexiumFN is an independent fan project. It is not affiliated with, endorsed by or connected to Epic Games.
          </p>
        </div>
        <div className="footer-col">
          <h4>Play</h4>
          <Link to="/download">Download launcher</Link>
          <Link to="/battle-pass">Battle Pass</Link>
          <Link to="/leaderboard">Arena ladder</Link>
          <Link to="/faq">FAQ</Link>
          <Link to="/account">My account</Link>
        </div>
        <div className="footer-col">
          <h4>Community</h4>
          {discordUrl ? (
            <a href={discordUrl} target="_blank" rel="noreferrer">
              Discord
            </a>
          ) : (
            <span className="footer-muted">Discord invite coming soon</span>
          )}
          <a href={discordUrl || "https://discord.gg/NexiumFN"} target="_blank" rel="noreferrer">
            Support
          </a>
          <Link to="/admin">Staff panel</Link>
        </div>
      </div>
      <div className="shell footer-bottom">
        <span>© {new Date().getFullYear()} NexiumFN. All rights reserved.</span>
        <span className="footer-build">12.50 · CL-13137020</span>
      </div>
    </footer>
  );
}
