import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Toast, type ToastMessage } from "../components/Toast";
import { authApi } from "../lib/api";
import { useAuth } from "../lib/auth";
import { asset } from "../lib/assets";
import { formatNumber } from "../lib/format";
import type { BattlePassState } from "../lib/types";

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

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

type Filter = "all" | "claimable" | "free" | "paid" | "claimed";

export function BattlePassPage() {
  const { user, login } = useAuth();
  const [state, setState] = useState<BattlePassState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const load = useCallback(async () => {
    if (!user) {
      setState(null);
      return;
    }
    setLoading(true);
    try {
      setState(await authApi.battlePass());
      setError(null);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const claim = async (rewardId: string, name: string) => {
    setClaiming(rewardId);
    try {
      const result = await authApi.claimBattlePassReward(rewardId);
      setToast({
        tone: "success",
        text: result.duplicate ? `${name} was already claimed.` : `${name} claimed.`,
      });
      await load();
    } catch (reason) {
      setToast({ tone: "error", text: (reason as Error).message });
    } finally {
      setClaiming(null);
    }
  };

  const rewards = useMemo(() => {
    if (!state) return [];
    return state.rewards.filter((reward) => {
      if (filter === "claimable") return reward.claimable;
      if (filter === "claimed") return reward.claimed;
      if (filter === "free") return reward.track === "free";
      if (filter === "paid") return reward.track === "paid";
      return true;
    });
  }, [state, filter]);

  const progressPct = state
    ? state.level >= 100
      ? 100
      : Math.min(100, (state.xpIntoLevel / state.xpPerTier) * 100)
    : 0;

  return (
    <main className="page">
      <section className="page-hero">
        <div
          className="page-hero-bg"
          style={{ backgroundImage: `url(${asset("/assets/battlepass-screen.webp")})` }}
          aria-hidden="true"
        />
        <div className="shell">
          <p className="eyebrow">Chapter 2 · Season 2 · Free for everyone</p>
          <h1>
            Battle <span className="grad-text">Pass</span>
          </h1>
          <p className="lede">
            Every NexiumFN account owns the full Chapter 2 Season 2 Battle Pass. Play matches to earn XP,
            reach a tier, then claim that tier yourself. Claimed rewards stay claimed forever.
          </p>
          <div className="page-hero-stats">
            <span>
              <b>100</b> tiers
            </span>
            <span>
              <b>106</b> rewards
            </span>
            <span>
              <b>$0</b> forever
            </span>
          </div>
        </div>
      </section>

      <section className="section bp-section" id="rewards">
        <div className="shell">
          <div className="bp-head">
            <div>
              <p className="eyebrow">Your progress</p>
              <h2>
                {user ? "Claim your rewards" : "Sign in to claim"}
              </h2>
              <p className="muted">
                Rewards are granted by the server, one time each. Updating your account or reopening the
                game never resets or re-awards a claim.
              </p>
            </div>
            {!user && (
              <button className="btn btn-primary" type="button" onClick={() => void login("/battle-pass")}>
                Sign in to claim
              </button>
            )}
          </div>

          {user && (
            <div className="bp-status">
              <div className="bp-stat">
                <span>Tier</span>
                <strong>{state ? state.level : "—"}</strong>
                <small>of 100</small>
              </div>
              <div className="bp-stat">
                <span>Battle Pass XP</span>
                <strong>{state ? formatNumber(state.xpIntoLevel) : "—"}</strong>
                <small>of {state ? formatNumber(state.xpPerTier) : "2,500"} this tier</small>
              </div>
              <div className="bp-stat">
                <span>V-Bucks</span>
                <strong>{state ? formatNumber(state.balance) : "—"}</strong>
                <small>same balance as in game</small>
              </div>
              <div className="bp-stat">
                <span>Claimed</span>
                <strong>{state ? `${state.claimedCount}/${state.rewards.length}` : "—"}</strong>
                <small>{state?.claimableCount ? `${state.claimableCount} ready now` : "Play to unlock more"}</small>
              </div>
            </div>
          )}

          {user && state && (
            <div className="bp-progress-card">
              <div className="bp-progress-label">
                <span>Tier {state.level}</span>
                <span>{state.level >= 100 ? "Maximum tier" : `Tier ${state.level + 1}`}</span>
              </div>
              <div className="bp-progress-track">
                <div className="bp-progress-bar" style={{ width: `${progressPct}%` }} />
              </div>
              <p className="fine">
                XP is awarded from confirmed server match reports: 500 per match, 50 per elimination, 500
                per Victory Royale. Every 2,500 XP advances one tier.
              </p>
            </div>
          )}

          {loading && !state && <div className="admin-loading-row">Loading your Battle Pass…</div>}
          {error && (
            <div className="notice notice-error">
              <b>Your Battle Pass could not be loaded.</b>
              <p>{error}</p>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => void load()}>
                Try again
              </button>
            </div>
          )}

          {user && state && (
            <>
              <div className="bp-filters" role="tablist" aria-label="Battle Pass reward filters">
                {(
                  [
                    ["all", `All (${state.rewards.length})`],
                    ["claimable", `Ready (${state.claimableCount})`],
                    ["free", "Free track"],
                    ["paid", "Premium track"],
                    ["claimed", `Claimed (${state.claimedCount})`],
                  ] as Array<[Filter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={filter === key}
                    className={`bp-filter ${filter === key ? "active" : ""}`.trim()}
                    onClick={() => setFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="bp-grid">
                {rewards.map((reward) => {
                  const locked = !reward.claimed && !reward.claimable;
                  return (
                    <article
                      key={reward.id}
                      className={`bp-reward ${reward.claimed ? "is-claimed" : ""} ${
                        locked ? "is-locked" : ""
                      } ${reward.claimable ? "is-ready" : ""}`.trim()}
                    >
                      <div className="bp-reward-art">
                        {reward.icon ? (
                          <img src={reward.icon} alt="" loading="lazy" />
                        ) : (
                          <span className="bp-reward-fallback">{initials(reward.name)}</span>
                        )}
                        <span className="bp-reward-tier">Tier {reward.tier}</span>
                      </div>
                      <div className="bp-reward-body">
                        <span className={`bp-track-chip ${reward.track}`}>
                          {reward.track === "free" ? "Free" : "Premium"}
                        </span>
                        <strong>{reward.name}</strong>
                        {reward.quantity > 1 && <small>×{formatNumber(reward.quantity)}</small>}
                      </div>
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          reward.claimed ? "btn-ghost" : reward.claimable ? "btn-primary" : "btn-ghost"
                        }`}
                        disabled={!reward.claimable || claiming === reward.id}
                        onClick={() => void claim(reward.id, reward.name)}
                      >
                        {reward.claimed
                          ? "Claimed"
                          : claiming === reward.id
                            ? "Claiming…"
                            : reward.claimable
                              ? "Claim"
                              : `Tier ${reward.tier}`}
                      </button>
                    </article>
                  );
                })}
              </div>
              {!rewards.length && (
                <p className="admin-loading-row">No rewards match that filter yet.</p>
              )}
            </>
          )}
        </div>
      </section>

      <section className="section section-tight">
        <div className="shell">
          <div className="split">
            <div className="split-art">
              <div className="art-frame">
                <img
                  src={asset("/assets/battlepass-lineup.webp")}
                  alt="Chapter 2 Season 2 Battle Pass outfits including Midas, Meowscles and Skye"
                  loading="lazy"
                />
              </div>
            </div>
            <div className="split-copy">
              <p className="eyebrow">The full season</p>
              <h2>
                Earn your way through <span className="grad-text">the pass</span>
              </h2>
              <p className="lede">
                Progress through the same Chapter 2 Season 2 reward track, unlock the original outfits and
                keep every item on the same account you use on the website and in the launcher.
              </p>
              <ul className="ticks">
                <li>Original Chapter 2 Season 2 map, POIs and loot pool</li>
                <li>Battle Pass outfits, back blings, pickaxes and emotes</li>
                <li>One locker shared by the website, launcher and game</li>
                <li>Every reward is free — no purchase, no premium currency</li>
              </ul>
              <div className="split-actions">
                <Link className="btn btn-primary btn-lg" to="/download">
                  <WindowsGlyph /> Download NexiumFN
                </Link>
                <Link className="btn btn-ghost btn-lg" to="/leaderboard">
                  View Arena ladder
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      <Toast message={toast} onClose={() => setToast(null)} />
    </main>
  );
}
