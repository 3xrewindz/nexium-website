import { useEffect, useState } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import { Footer } from "./components/Footer";
import { Nav } from "./components/Nav";
import { UpdateToast } from "./components/UpdateToast";
import { publicApi } from "./lib/api";
import { AccountPage } from "./pages/AccountPage";
import { AdminPage } from "./pages/AdminPage";
import { AuthCallbackPage } from "./pages/AuthCallbackPage";
import { BattlePassPage } from "./pages/BattlePassPage";
import { DownloadPage } from "./pages/DownloadPage";
import { FaqPage } from "./pages/FaqPage";
import { Home } from "./pages/Home";
import { LeaderboardPage } from "./pages/LeaderboardPage";
import { NewsPage } from "./pages/NewsPage";
import { NotFound } from "./pages/NotFound";

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const timer = window.setTimeout(() => {
        document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 0);
      return () => window.clearTimeout(timer);
    }
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [pathname, hash]);
  return null;
}

export default function App() {
  const [discordUrl, setDiscordUrl] = useState("https://discord.gg/NexiumFN");

  useEffect(() => {
    void publicApi
      .site()
      .then((value) => setDiscordUrl(value.site.discordUrl || "https://discord.gg/NexiumFN"))
      .catch(() => undefined);
  }, []);

  return (
    <>
      <ScrollToTop />
      <Nav />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/battle-pass" element={<BattlePassPage />} />
        <Route path="/news" element={<NewsPage />} />
        <Route path="/news/:slug" element={<NewsPage />} />
        <Route path="/leaderboard" element={<LeaderboardPage />} />
        <Route path="/download" element={<DownloadPage />} />
        <Route path="/faq" element={<FaqPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <Footer discordUrl={discordUrl} />
      <UpdateToast />
    </>
  );
}
