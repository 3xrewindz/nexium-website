import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { publicApi } from "../lib/api";
import { asset } from "../lib/assets";

const FALLBACK_DISCORD = "https://discord.gg/NexiumFN";

const QUESTIONS: Array<[string, string]> = [
  [
    "What is NexiumFN?",
    "NexiumFN is a free Chapter 2 Season 2 revival for Fortnite 12.50. It runs its own backend for accounts, profiles, cosmetics, parties and Arena.",
  ],
  [
    "Do I need a Fortnite account?",
    "No. NexiumFN accounts are created through Discord. You need a legitimate 12.50 game build to launch the client, and the launcher can detect it for you.",
  ],
  [
    "How do I sign in?",
    "Press Sign in anywhere on this site, approve NexiumFN in Discord and you are returned here. The launcher uses the same Discord account.",
  ],
  [
    "Is it free?",
    "Yes. There is no paywall, no Battle Pass purchase and no crypto. Cosmetics are part of the account.",
  ],
  [
    "Can staff give me cosmetics?",
    "Administrators can grant individual items or the full catalogue from the admin panel. They show up in your locker after the game reloads your profile.",
  ],
  [
    "Is this affiliated with Epic Games?",
    "No. NexiumFN is an independent fan project and is not endorsed by or connected to Epic Games.",
  ],
];

export function FaqPage() {
  const [discordUrl, setDiscordUrl] = useState(FALLBACK_DISCORD);

  useEffect(() => {
    void publicApi
      .site()
      .then((value) => setDiscordUrl(value.site.discordUrl || FALLBACK_DISCORD))
      .catch(() => undefined);
  }, []);

  return (
    <main className="page">
      <section className="page-hero">
        <div
          className="page-hero-bg"
          style={{ backgroundImage: `url(${asset("/assets/island.webp")})` }}
          aria-hidden="true"
        />
        <div className="shell">
          <p className="eyebrow">Answers</p>
          <h1>
            Good to <span className="grad-text">know</span>
          </h1>
          <p className="lede">
            Everything you need before you drop in. Still stuck? The team and the community are in Discord.
          </p>
        </div>
      </section>

      <section className="section section-tight">
        <div className="shell">
          <div className="faq-list">
            {QUESTIONS.map(([question, answer], index) => (
              <details className="faq-item" key={question} open={index === 0}>
                <summary>
                  {question}
                  <span aria-hidden="true">+</span>
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
          <div className="split-actions">
            <a className="btn btn-primary" href={discordUrl} target="_blank" rel="noreferrer">
              Join the Discord
            </a>
            <Link className="btn btn-ghost" to="/download">
              Download NexiumFN
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
