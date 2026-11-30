import { Logo } from "./Logo";

const rail = [
  { label: "Home", active: true, path: "M4 11 12 4l8 7v9H4Z" },
  { label: "Library", path: "M5 4h5v16H5zM14 4h5v16h-5z" },
  { label: "Cosmetics", path: "M12 3l2.5 6.5H21l-5 4 2 6.5-6-4-6 4 2-6.5-5-4h6.5Z" },
  { label: "News", path: "M5 4h14v16H5zM8 9h8M8 13h8M8 17h5" },
];

export function LauncherMockup() {
  return (
    <div className="launcher" role="img" aria-label="Preview of the NexiumFN launcher">
      <div className="launcher-bar">
        <span className="launcher-dot" />
        <span className="launcher-dot" />
        <span className="launcher-dot" />
        <span className="launcher-title">NexiumFN</span>
      </div>
      <div className="launcher-body">
        <aside className="launcher-rail">
          <Logo compact />
          {rail.map((item) => (
            <span key={item.label} className={`launcher-rail-btn ${item.active ? "active" : ""}`.trim()} title={item.label}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={item.path} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
              </svg>
            </span>
          ))}
          <span className="launcher-rail-spacer" />
          <span className="launcher-rail-avatar">R</span>
        </aside>
        <div className="launcher-main">
          <div className="launcher-topline">
            <span className="launcher-pill">CHAPTER 2 · SEASON 2</span>
            <span className="launcher-status">
              <i /> Backend online
            </span>
          </div>
          <h3>Welcome back, Rewindz</h3>
          <p className="launcher-sub">Your 12.50 build is ready. The island is waiting.</p>
          <div className="launcher-play-row">
            <span className="launcher-play">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8 5v14l11-7Z" fill="currentColor" />
              </svg>
              PLAY
            </span>
            <span className="launcher-build">
              <b>12.50</b>
              <small>CL-13137020</small>
            </span>
          </div>
          <div className="launcher-news">
            <span className="launcher-news-tag">LATEST</span>
            <div>
              <b>Arena Season 2 is live</b>
              <p>Climb from Open League to Champion. Every elimination counts.</p>
            </div>
            <span className="launcher-news-arrow">→</span>
          </div>
        </div>
      </div>
    </div>
  );
}
