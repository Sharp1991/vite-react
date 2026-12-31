import { lazy, Suspense, useEffect, useState } from "react";
import ShillongTimesPage from "./ShillongTimesPage";
import NongsainHimaPage from "./NongsainHimaPage";
import { usePagedArticles } from "./hooks/usePagedArticles";
import { supabase } from "./lib/supabase";

const KyllangPage = lazy(() => import("./KyllangPage"));

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event: Event) => {
    event.preventDefault();
    deferredInstallPrompt = event as BeforeInstallPromptEvent;
    window.dispatchEvent(new Event("kyllang-installprompt"));
  });
}

type NewsItem = {
  id: string;
  title: string;
  summary: string;
  image: string | null;
  link: string;
  source: string;
  published_at: string;
  category?: string;
  language: "en" | "kha";
};

type AnnouncementItem = {
  id: string;
  title: string;
  image_url: string;
  category: string;
  published_at: string;
  expires_at: string | null;
  link_url: string | null;
};

export default function App() {
  if (
    window.location.pathname === "/kyllang" ||
    window.location.pathname.startsWith("/kyllang/")
  ) {
    return (
      <Suspense fallback={<div>Loading Kyllang...</div>}>
        <KyllangPage />
      </Suspense>
    );
  }

  if (window.location.pathname === "/the-shillong-times") {
    return <ShillongTimesPage />;
  }
  if (window.location.pathname === "/nongsain-hima") {
    return <NongsainHimaPage />;
  }
  return <HomeFeed />;
}

function HomeFeed() {
  const [index, setIndex] = useState(0);
  const [startX, setStartX] = useState(0);
  const [direction, setDirection] = useState<"left" | "right">("left");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState("");
  const [selectedLanguage, setSelectedLanguage] = useState<"en" | "kha">("en");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const {
    items: newsList, categories, hasMore, loading, loadingMore,
    error: feedError, loadMore, refresh: refreshFeed,
  } = usePagedArticles<NewsItem>("/api/get-news", {
    language: selectedLanguage,
    category: selectedCategory === "Announcements" ? "all" : selectedCategory,
  }, 12);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [announcementsLoading, setAnnouncementsLoading] = useState(true);
  const [announcementShuffleSeed, setAnnouncementShuffleSeed] = useState(() => Math.random());

  useEffect(() => {
    async function loadAnnouncements() {
      try {
        const { data, error } = await supabase
          .from("kyllang_announcements")
          .select("id, title, image_url, category, published_at, expires_at, link_url")
          .eq("status", "published")
          .order("published_at", { ascending: false });

        if (error) {
          console.error("Failed to load announcements:", error);
          return;
        }

        setAnnouncements(data ?? []);
      } finally {
        setAnnouncementsLoading(false);
      }
    }

    loadAnnouncements();
  }, []);

  const [isCategoryOpen, setIsCategoryOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(
    deferredInstallPrompt
  );
  const [isInstalled, setIsInstalled] = useState(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const standaloneQuery = window.matchMedia("(display-mode: standalone)");

    const updateInstalled = () => {
      const iosStandalone =
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      setIsInstalled(standaloneQuery.matches || iosStandalone);
    };

    const handleInstallPromptAvailable = () => {
      setInstallPrompt(deferredInstallPrompt);
    };

    const handleAppInstalled = () => {
      deferredInstallPrompt = null;
      setIsInstalled(true);
      setInstallPrompt(null);
      setShowInstallHelp(false);
    };

    setIsIOS(
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    );

    updateInstalled();
    if (deferredInstallPrompt) {
      setInstallPrompt(deferredInstallPrompt);
    }
    window.addEventListener("kyllang-installprompt", handleInstallPromptAvailable);
    window.addEventListener("appinstalled", handleAppInstalled);
    standaloneQuery.addEventListener("change", updateInstalled);

    return () => {
      window.removeEventListener("kyllang-installprompt", handleInstallPromptAvailable);
      window.removeEventListener("appinstalled", handleAppInstalled);
      standaloneQuery.removeEventListener("change", updateInstalled);
    };
  }, []);

  async function handleInstallClick() {
    if (!installPrompt) {
      setShowInstallHelp(true);
      return;
    }

    try {
      const promptEvent = installPrompt;
      setInstallPrompt(null);
      deferredInstallPrompt = null;
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "dismissed") {
        setInstallPrompt(null);
      }
    } catch (error) {
      console.error("KYLLANG installation prompt failed", error);
      setShowInstallHelp(true);
    }
  }

  useEffect(() => {
    if (index >= newsList.length - 4 && hasMore && !loading && !loadingMore && newsList.length > 0) {
      loadMore();
    }
  }, [index, newsList.length, hasMore, loading, loadingMore, loadMore]);



  async function refreshNews() {
    if (isRefreshing) return;
    setIsRefreshing(true);
    setRefreshMessage("");
    try {
      const previousIds = new Set(newsList.map((item) => String(item.id)));
      const freshNews = await refreshFeed();
      if (!freshNews) throw new Error("Failed to refresh news");
      const newCount = freshNews.filter((item) => !previousIds.has(String(item.id))).length;
      setIndex(0);
      setAnnouncementShuffleSeed(Math.random());
      setDirection("right");
      setRefreshMessage(newCount > 0 ? `${newCount} new` : "Up to date");
    } catch (err) {
      console.error("Failed to refresh news", err);
      setRefreshMessage("Try again");
    } finally {
      setIsRefreshing(false);
    }
  }

  const feedItems: Array<
    { type: "news"; item: NewsItem } |
    { type: "announcement"; item: AnnouncementItem }
  > = [];

  if (selectedCategory === "Announcements") {
    announcements.forEach((item) => {
      feedItems.push({ type: "announcement", item });
    });
  } else {
    const initialNews = newsList.slice(0, 12);
    const remainingNews = newsList.slice(12);

    initialNews.forEach((item) => {
      feedItems.push({ type: "news", item });
    });

    if (selectedCategory === "all" && announcements.length > 0) {
      let randomState = Math.floor(announcementShuffleSeed * 2147483647) || 1;
      const random = () => {
        randomState = (randomState * 48271) % 2147483647;
        return randomState / 2147483647;
      };

      const shuffledAnnouncements = [...announcements];

      for (let i = shuffledAnnouncements.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [shuffledAnnouncements[i], shuffledAnnouncements[j]] = [
          shuffledAnnouncements[j],
          shuffledAnnouncements[i],
        ];
      }

      shuffledAnnouncements.forEach((item) => {
        const validPositions: number[] = [];

        for (let position = 0; position <= feedItems.length; position++) {
          let before = 0;
          for (let i = position - 1; i >= 0 && feedItems[i].type === "announcement"; i--) {
            before++;
          }

          let after = 0;
          for (let i = position; i < feedItems.length && feedItems[i].type === "announcement"; i++) {
            after++;
          }

          if (before + 1 + after <= 2) {
            validPositions.push(position);
          }
        }

        if (validPositions.length > 0) {
          const position = validPositions[Math.floor(random() * validPositions.length)];
          feedItems.splice(position, 0, { type: "announcement", item });
        }
      });
    }

    remainingNews.forEach((item) => {
      feedItems.push({ type: "news", item });
    });
  }

  const currentCard = feedItems[index];
  const news = currentCard?.type === "news" ? currentCard.item : undefined;
  const announcement = currentCard?.type === "announcement" ? currentCard.item : undefined;

  function changeLanguage(language: "en" | "kha") {
    if (language === selectedLanguage) return;
    setSelectedLanguage(language);
    setSelectedCategory("all");
    setAnnouncementShuffleSeed(Math.random());
    setIndex(0);
    setDirection("left");
  }

  function handleTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    setStartX(e.touches[0].clientX);
  }

  function handleTouchEnd(e: React.TouchEvent<HTMLDivElement>) {
    const endX = e.changedTouches[0].clientX;
    const diff = startX - endX;

    if (diff > 60 && index < feedItems.length - 1) {
      setDirection("left");
      setIndex((current) => current + 1);
    }

    if (diff < -60 && index > 0) {
      setDirection("right");
      setIndex((current) => current - 1);
    }
  }

  const currentPublishedAt = news?.published_at ?? announcement?.published_at;
  const dateLabel = currentPublishedAt
    ? new Date(currentPublishedAt).toLocaleDateString(
        "en-IN",
        { day: "numeric", month: "short", year: "numeric" }
      )
    : "";

  return (
    <main className="app">
      <div className="page">
        <header className="header">
          <div className="brand">
            <img
              className="brand-wordmark"
              src="/brand/kyllang-logo-cropped.png"
              alt="KYLLANG — Meghalaya News and Stories"
            />
          </div>

          <div className="header-actions">
            {!isInstalled && (
              <button
                type="button"
                className="install-app-button"
                onClick={handleInstallClick}
                aria-label="Install App"
                title="Install App"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 3v11m0 0 4-4m-4 4-4-4M5 17v3h14v-3" />
                </svg>
                <span>Install App</span>
              </button>
            )}


          </div>
        </header>

        {showInstallHelp && (
          <div
            className="install-help-backdrop"
            onClick={() => setShowInstallHelp(false)}
          >
            <section
              className="install-help-card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="install-help-title"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                className="install-help-close"
                onClick={() => setShowInstallHelp(false)}
                aria-label="Close"
              >
                ×
              </button>
              <h2 id="install-help-title">Install KYLLANG</h2>
              <p>
                {isIOS
                  ? "Open the Share menu in Safari, then select 'Add to Home Screen'."
                  : "Open your browser menu (⋮), then look for 'Install app' or 'Add to Home screen'."}
              </p>
            </section>
          </div>
        )}

        <section className="publisher-navigation">
          <div className="publisher-heading">
            <strong>EXPLORE YOUR FAVOURITE NEWSPAPER</strong>
          </div>

          <div className="publisher-list">
            <a className="publisher-chip current" href="/the-shillong-times">
              Shillong Times
            </a>
            <a className="publisher-chip" href="/nongsain-hima">
              Nongsain Hima
            </a>
            <a className="publisher-chip kyllang-chip" href="/kyllang">
              Kyllang
            </a>
            <div className="language-switch" aria-label="Select language">
              <button
                className={selectedLanguage === "en" ? "active" : ""}
                onClick={() => changeLanguage("en")}
                aria-pressed={selectedLanguage === "en"}
              >
                English
                <span className="language-news-label">NEWS</span>
              </button>
              <button
                className={selectedLanguage === "kha" ? "active" : ""}
                onClick={() => changeLanguage("kha")}
                aria-pressed={selectedLanguage === "kha"}
              >
                Khasi
                <span className="language-news-label">NEWS</span>
              </button>
            </div>
          </div>
        </section>

        <div className="section-heading-row">
          <div className="section-label">
            {selectedLanguage === "en" ? "LATEST STORIES" : "KI KHUBOR BA MAN KA SNGI"}
          </div>

          <div className="category-dropdown">
            <button
              type="button"
              className="category-trigger"
              aria-label="Filter news by category"
              aria-expanded={isCategoryOpen}
              onClick={() => setIsCategoryOpen((open) => !open)}
            >
              {selectedCategory === "all" ? "All news" : selectedCategory}
              <span className="category-chevron">⌄</span>
            </button>

            {isCategoryOpen && (
              <div className="category-menu">
                <button
                  type="button"
                  className={selectedCategory === "all" ? "category-option active" : "category-option"}
                  onClick={() => {
                    setSelectedCategory("all");
                    setAnnouncementShuffleSeed(Math.random());
                    setIndex(0);
                    setDirection("left");
                    setIsCategoryOpen(false);
                  }}
                >
                  All news
                </button>

                {categories.map((category) => (
                  <button
                    type="button"
                    key={category}
                    className={selectedCategory === category ? "category-option active" : "category-option"}
                    onClick={() => {
                      setSelectedCategory(category);
                      setAnnouncementShuffleSeed(Math.random());
                      setIndex(0);
                      setDirection("left");
                      setIsCategoryOpen(false);
                    }}
                  >
                    {category}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {(selectedCategory === "Announcements" ? announcementsLoading : loading) ? (
          <div className="message">Loading...</div>
        ) : selectedCategory !== "Announcements" && feedError ? (
          <div className="message">Unable to load news. Please refresh and try again.</div>
        ) : !currentCard ? (
          <div className="message">
            {selectedCategory === "Announcements"
              ? "No announcements available yet."
              : `No ${selectedLanguage === "en" ? "English" : "Khasi"} news available yet.`}
          </div>
        ) : (
          <>
            <div
              className={`news-card ${announcement ? "announcement-card" : ""}`}
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
            >
              {announcement ? (
                <div
                  key={announcement.id}
                  className={`card-content ${direction === "left" ? "slide-left" : "slide-right"}`}
                >
                  <div className="announcement-image-container">
                    <img src={announcement.image_url} alt={announcement.title} />
                  </div>
                  <div className="metadata">
                    <span className="source">Announcements</span>
                    <span>{dateLabel}</span>
                  </div>
                  <div className="announcement-content">
                    <div className="category">{announcement.category}</div>
                    <h1 className="headline">{announcement.title}</h1>
                    {announcement.link_url && (
                      <a
                        className="article-link"
                        href={announcement.link_url}
                        target={announcement.link_url.startsWith("/") ? undefined : "_blank"}
                        rel={announcement.link_url.startsWith("/") ? undefined : "noopener noreferrer"}
                      >
                        {announcement.link_url.startsWith("/") ? "Learn More" : "Visit Website"}
                        <span>→</span>
                      </a>
                    )}
                  </div>
                </div>
              ) : news ? (
                <div
                  key={news.id}
                  className={`card-content ${direction === "left" ? "slide-left" : "slide-right"}`}
                >
                  <div className="image-container">
                    <img
                      src={news.image || "/news-fallback.svg"}
                      alt={news.title}
                      onError={(e) => {
                        const img = e.currentTarget;
                        if (!img.src.endsWith("/news-fallback.svg")) {
                          img.src = "/news-fallback.svg";
                        }
                      }}
                    />
                  </div>

                  <div className="metadata">
                    <span className="source">{news.source}</span>
                    <span>{dateLabel}</span>
                  </div>

                  <div className="article-content">
                    {news.category && <div className="category">{news.category}</div>}
                    <h1 className="headline">{news.title}</h1>
                    <p className="summary">{news.summary}</p>
                    <a
                      className="article-link"
                      href={news.source === "Kyllang News" ? (news.link.startsWith("/kyllang/") ? news.link : `/kyllang/news-${news.id}`) : news.link}
                      target={news.source === "Kyllang News" ? undefined : "_blank"}
                      rel={news.source === "Kyllang News" ? undefined : "noopener noreferrer"}
                    >
                      {selectedLanguage === "en" ? "Read full article" : "Pule ia ka khubor baroh"}
                      <span>→</span>
                    </a>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="navigation">
              <span>{index + 1} / {feedItems.length}</span>
              <span>SWIPE TO EXPLORE</span>
            </div>
          </>
        )}

        <footer className="footer">
          <button
            type="button"
            className="home-button"
            aria-label="Return to latest news"
            onClick={() => {
              setIndex(0);
              setDirection("right");
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" />
            </svg>
          </button>

          <button
            type="button"
            className={`refresh-control${isRefreshing ? " is-refreshing" : ""}`}
            aria-label="Refresh news"
            title="Check for new stories"
            onClick={refreshNews}
            disabled={isRefreshing}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20 11a8 8 0 0 0-14.9-4M4 4v4h4M4 13a8 8 0 0 0 14.9 4M20 20v-4h-4" />
            </svg>
            <span>{isRefreshing ? "Checking..." : refreshMessage || "Refresh"}</span>
          </button>
        </footer>
      </div>

      <style>{`
        * {
          box-sizing: border-box;
        }

        body {
          margin: 0;
          background: #101b22;
        }

        .app {
          min-height: 100vh;
          width: 100%;
          background:
            radial-gradient(ellipse at top, #263d49 0%, #172832 45%, #101b22 100%);
          color: #f5f5f4;
          padding: 0 16px 24px;
          font-family: Arial, Helvetica, sans-serif;
        }

        .page {
          width: 100%;
          max-width: 680px;
          margin: 0 auto;
        }

        .header {
          height: 72px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          border-bottom: 1px solid rgba(255,255,255,0.12);
          margin-bottom: 25px;
        }

        .brand {
          font-size: 25px;
          font-weight: 900;
          letter-spacing: 2px;
        }

        .brand span {
          color: #e5a84b;
        }

        .language-switch {
          display: flex;
          align-items: center;
          gap: 3px;
          background: rgba(0,0,0,0.35);
          padding: 4px;
          border-radius: 9px;
        }

        .language-switch button {
          border: 0;
          background: transparent;
          color: #aebbc2;
          padding: 7px 13px;
          border-radius: 6px;
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 0.5px;
          cursor: pointer;
        }

        .language-switch button.active {
          background: #f5f5f4;
          color: #172832;
        }

        .publisher-navigation {
          margin: 0 0 25px;
          padding: 0 0 19px;
          border-bottom: 1px solid rgba(255,255,255,0.12);
        }

        .publisher-heading {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 13px;
        }

        .publisher-heading strong {
          font-size: 14px;
          font-weight: 800;
        }

        .publisher-heading a {
          color: #e5a84b;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 1px;
          text-decoration: none;
        }

        .publisher-list {
          display: flex;
          gap: 8px;
          overflow-x: auto;
          scrollbar-width: none;
        }

        .publisher-list::-webkit-scrollbar { display: none; }

        .publisher-chip {
          flex: 0 0 auto;
          display: inline-block;
          padding: 9px 14px;
          border: 1px solid rgba(255,255,255,0.16);
          border-radius: 20px;
          color: #c4d0d3;
          background: rgba(255,255,255,0.04);
          font-size: 11px;
          font-weight: 700;
          text-decoration: none;
        }

        .publisher-chip.current {
          background: #e5a84b;
          border-color: #e5a84b;
          color: #172832;
        }

        .publisher-chip.upcoming {
          opacity: 0.55;
        }

        .section-label {
          color: #d6a85c;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 2px;
          margin-bottom: 14px;
        }

        .news-card {
          width: 100%;
          background: #1b2b34;
          border: 1px solid rgba(255,255,255,0.09);
          border-radius: 15px;
          overflow: hidden;
          box-shadow: 0 18px 45px rgba(0,0,0,0.3);
          touch-action: pan-y;
        }

        .card-content {
          width: 100%;
        }

        .image-container {
          width: 100%;
          aspect-ratio: 16 / 9;
          background: #263943;
          overflow: hidden;
        }

        .image-container img {
          display: block;
          width: 100%;
          height: 100%;
          object-fit: cover;
        }

        .metadata {
          min-height: 43px;
          padding: 12px 17px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          background: #14232b;
          color: #9eabb1;
          font-size: 11px;
        }

        .source {
          color: #e2b66f;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.6px;
        }

        .article-content {
          padding: 21px 20px 23px;
          display: flex;
          flex-direction: column;
        }

        .category {
          color: #d6a85c;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 1.2px;
          text-transform: uppercase;
          margin-bottom: 10px;
        }

        .headline {
          font-size: 23px;
          line-height: 1.35;
          font-weight: 800;
          margin: 0 0 14px;
          min-height: 2.7em;
          display: -webkit-box;
          -webkit-line-clamp: 3;
          -webkit-box-orient: vertical;
          overflow: hidden;
          overflow-wrap: anywhere;
        }

        .summary {
          color: #c2cdd2;
          font-size: 15px;
          line-height: 1.7;
          margin: 0;
          min-height: 8.5em;
          display: -webkit-box;
          -webkit-line-clamp: 5;
          -webkit-box-orient: vertical;
          overflow: hidden;
          overflow-wrap: anywhere;
        }

        .article-link {
          display: inline-flex;
          align-items: center;
          gap: 9px;
          align-self: flex-start;
          margin-top: 22px;
          color: #e5b76b;
          font-size: 14px;
          font-weight: 700;
          text-decoration: none;
        }

        .article-link span {
          font-size: 19px;
        }

        .navigation {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-top: 16px;
          color: #a9b6bc;
          font-size: 11px;
          letter-spacing: 0.7px;
        }

        .footer {
          text-align: center;
          margin-top: 45px;
          color: #647780;
          font-size: 10px;
          letter-spacing: 1.5px;
        }

        .message {
          min-height: 260px;
          display: flex;
          align-items: center;
          justify-content: center;
          text-align: center;
          color: #c2cdd2;
          font-size: 15px;
          padding: 25px;
          background: rgba(0,0,0,0.15);
          border-radius: 15px;
        }

        .slide-left {
          animation: slideLeft 0.3s ease;
        }

        .slide-right {
          animation: slideRight 0.3s ease;
        }

        @keyframes slideLeft {
          from { transform: translateX(35px); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }

        @keyframes slideRight {
          from { transform: translateX(-35px); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }

        @media (max-width: 480px) {
          .app {
            padding-left: 12px;
            padding-right: 12px;
          }

          .header {
            height: 64px;
            margin-bottom: 21px;
          }

          .brand {
            font-size: 22px;
          }

          .headline {
            font-size: 21px;
          }

          .article-content {
            padding: 18px 16px 20px;
          }

          .summary {
            font-size: 14px;
          }
        }

        .install-app-button {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          flex: 0 0 auto;
          padding: 7px 10px;
          border: 0;
          border-radius: 8px;
          background: #B94E32;
          color: #FFFFFF;
          font: inherit;
          font-size: 10px;
          font-weight: 800;
          white-space: nowrap;
          cursor: pointer;
        }

        .install-app-button svg {
          width: 15px;
          height: 15px;
          fill: none;
          stroke: currentColor;
          stroke-width: 2;
          stroke-linecap: round;
          stroke-linejoin: round;
        }

        .install-help-backdrop {
          position: fixed;
          inset: 0;
          z-index: 1000;
          display: grid;
          place-items: center;
          padding: 20px;
          background: rgba(25, 30, 34, .55);
        }

        .install-help-card {
          position: relative;
          width: 100%;
          max-width: 340px;
          padding: 25px 22px;
          border: 1px solid #E9E3DA;
          border-radius: 16px;
          background: #FFF9F0;
          color: #292B32;
          box-shadow: 0 15px 45px rgba(0,0,0,.2);
        }

        .install-help-card h2 {
          margin: 0 25px 12px 0;
          font-size: 19px;
        }

        .install-help-card p {
          margin: 0;
          color: #626B74;
          font-size: 14px;
          line-height: 1.6;
        }

        .install-help-close {
          position: absolute;
          top: 10px;
          right: 12px;
          border: 0;
          background: transparent;
          color: #626B74;
          font-size: 25px;
          cursor: pointer;
        }

        @media (max-width: 380px) {
          .install-app-button {
            gap: 3px;
            padding: 6px 7px;
            font-size: 9px;
          }

          .install-app-button svg {
            width: 13px;
            height: 13px;
          }
        }

        /* RUST + SKY BLUE — KYLLANG THEME */
        body { background: #FFF9F0; }

        .app {
          background: linear-gradient(180deg, #FFF9F0 0%, #F5F8FA 100%);
          color: #292B32;
        }

        .header, .publisher-navigation {
          border-color: #E9E3DA;
        }

        .brand span { color: #B94E32; }

        .language-switch {
          background: #EAF1F5;
        }

        .language-switch button { color: #65717A; }

        .language-switch button.active {
          background: #B94E32;
          color: #FFFFFF;
        }

        .publisher-heading a { color: #B94E32; }

        .publisher-chip {
          border-color: #DCE5EA;
          background: #FFFFFF;
          color: #52616B;
        }

        .publisher-chip.current {
          background: #B94E32;
          border-color: #B94E32;
          color: #FFFFFF;
        }

        .section-label, .category { color: #287FAE; }

        .news-card {
          background: #FFFFFF;
          border: 1px solid #E9E3DA;
          box-shadow: 0 12px 35px rgba(41,43,50,.09);
        }

        .image-container { background: #EAF4FA; }

        .metadata {
          background: #EAF4FA;
          color: #687681;
        }

        .source { color: #B94E32; }

        .headline { color: #292B32; }

        .summary { color: #626B74; }

        .article-link { color: #B94E32; }

        .navigation { color: #737B83; }

        .footer { color: #899198; }

        .message {
          background: #FFFFFF;
          color: #626B74;
          border: 1px solid #E9E3DA;
        }


/* KYLLANG EDITORIAL REDESIGN V1 */

:root {
  --ky-rust: #B94E32;
  --ky-rust-dark: #913A26;
  --ky-sky: #78BDE8;
  --ky-cream: #FFF9F0;
  --ky-ink: #292B32;
  --ky-muted: #737B83;
  --ky-line: #E9E3DA;
  --ky-blue-soft: #EAF4FA;
}

body {
  background: var(--ky-cream);
  color: var(--ky-ink);
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
}

.app {
  min-height: 100vh;
  background: var(--ky-cream);
  color: var(--ky-ink);
}

/* Brand and masthead */
.header {
  background: rgba(255,249,240,.96);
  border-bottom: 1px solid var(--ky-line);
  padding-top: max(14px, env(safe-area-inset-top));
  padding-bottom: 12px;
  backdrop-filter: blur(16px);
}

.brand {
  letter-spacing: -1.5px;
  font-weight: 900;
}

.brand span {
  color: var(--ky-rust);
}

.header small,
.edition,
.timestamp {
  color: var(--ky-muted);
  letter-spacing: .08em;
}

/* Language selector */
.language-switch {
  display: inline-flex;
  padding: 4px;
  gap: 3px;
  border: 1px solid var(--ky-line);
  border-radius: 12px;
  background: #F0ECE5;
}

.language-switch button {
  border-radius: 9px;
  padding: 8px 13px;
  color: var(--ky-muted);
  font-size: 12px;
  font-weight: 750;
  transition: .2s ease;
}

.language-switch button.active {
  background: var(--ky-rust);
  color: white;
  box-shadow: 0 3px 9px rgba(185,78,50,.2);
}

/* Publisher navigation */
.publisher-navigation {
  background: var(--ky-cream);
  border-bottom: 1px solid var(--ky-line);
}

.publisher-chip {
  border: 1px solid var(--ky-line);
  border-radius: 999px;
  background: #C5E3F2;
  color: #59636D;
  font-weight: 650;
  transition: all .2s ease;
}

.publisher-chip.current {
  background: #C5E3F2;
  color: #34566B;
  border-color: #B5D7E8;
  box-shadow: none;
}

.publisher-chip.kyllang-chip {
  background: #F3E8C9;
  color: #80601D;
  border-color: #C5A04A;
}

.publisher-chip:not(.current):hover {
  border-color: var(--ky-rust);
  color: var(--ky-rust);
}

/* Story presentation */
.news-card {
  background: #FFFFFF;
  color: var(--ky-ink);
  border: 1px solid var(--ky-line);
  border-radius: 22px;
  overflow: hidden;
  box-shadow: 0 10px 32px rgba(41,43,50,.07);
}

.image-container {
  background: var(--ky-blue-soft);
  overflow: hidden;
}

.image-container img {
  transition: transform .45s ease;
}

.news-card:hover .image-container img {
  transform: scale(1.025);
}

.section-label,
.category {
  color: #287FAE;
  font-size: 10px;
  font-weight: 850;
  letter-spacing: .13em;
  text-transform: uppercase;
}

.source {
  color: var(--ky-rust);
  font-weight: 750;
  letter-spacing: .04em;
}

.headline {
  color: var(--ky-ink);
  font-weight: 850;
  letter-spacing: -.045em;
  line-height: 1.12;
  text-wrap: balance;
}

.summary {
  color: #626B74;
  line-height: 1.65;
}

.metadata {
  background: var(--ky-blue-soft);
  color: #52616B;
  border-radius: 8px;
  font-size: 11px;
  font-weight: 650;
}

.article-link {
  color: var(--ky-rust);
  font-weight: 800;
}

.article-link:hover {
  color: var(--ky-rust-dark);
}

/* Navigation and controls */
.navigation {
  background: rgba(255,249,240,.97);
  border-top: 1px solid var(--ky-line);
  color: var(--ky-muted);
  backdrop-filter: blur(16px);
}

.navigation button {
  transition: all .2s ease;
}

.navigation button.active {
  color: var(--ky-rust);
  font-weight: 850;
}

.navigation button.active svg {
  stroke-width: 2.5;
}

button:focus-visible,
a:focus-visible {
  outline: 2px solid var(--ky-sky);
  outline-offset: 3px;
}

.message {
  background: white;
  color: #626B74;
  border: 1px solid var(--ky-line);
  border-radius: 16px;
}

.footer {
  color: #899198;
}

/* Mobile polish */
@media (max-width: 640px) {
  .app {
    padding-bottom: env(safe-area-inset-bottom);
  }

  .header {
    padding-left: 17px;
    padding-right: 17px;
  }

  .news-card {
    border-radius: 19px;
  }

  .headline {
    font-size: clamp(25px, 7vw, 34px);
  }

  .summary {
    font-size: 14px;
  }

  .publisher-chip {
    padding: 8px 13px;
    font-size: 12px;
  }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    transition-duration: .01ms !important;
    animation-duration: .01ms !important;
    scroll-behavior: auto !important;
  }
}



/* KYLLANG compact mobile swipe layout */
.app {
  height: 100vh;
  height: 100dvh;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  padding: env(safe-area-inset-top) 12px env(safe-area-inset-bottom);
  background: var(--ky-cream);
}

.page {
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.header {
  flex: 0 0 43px;
  height: 43px;
  min-height: 43px;
  margin: 0;
  padding: 0 3px 5px;
  border: 0;
  background: transparent;
  backdrop-filter: none;
}

.brand {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 20px;
  letter-spacing: -1.2px;
}

.brand-wordmark {
  display: block;
  width: 220px;
  height: auto;
  max-height: 50px;
  object-fit: contain;
  object-position: left center;
}

.brand-name {
  font-size: inherit;
  font-weight: 900;
  letter-spacing: inherit;
}

.language-switch {
  padding: 2px;
  gap: 1px;
  border-radius: 8px;
}

.language-switch button {
  padding: 5px 9px;
  border-radius: 6px;
  font-size: 10px;
}

.publisher-navigation {
  flex: 0 0 auto;
  margin: 0 0 10px;
  padding: 0 3px 9px;
  border-bottom: 1px solid var(--ky-line);
  background: transparent;
}

.publisher-heading {
  margin: 0 0 7px;
}

.publisher-heading strong {
  color: var(--ky-muted);
  font-size: 9px;
  font-weight: 800;
  letter-spacing: .075em;
}

.publisher-list {
  gap: 7px;
}

.publisher-chip {
  padding: 6px 11px;
  font-size: 10px;
  line-height: 1.2;
}

.publisher-chip.upcoming {
  opacity: .55;
}

.section-label {
  flex: 0 0 auto;
  margin: 0 2px 7px;
  font-size: 9px;
  letter-spacing: .1em;
}

.news-card {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-radius: 16px;
}

.card-content {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.image-container {
  flex: 0 1 38%;
  min-height: 100px;
  max-height: 270px;
  aspect-ratio: auto;
}

.metadata {
  flex: 0 0 auto;
  min-height: 34px;
  padding: 8px 12px;
  font-size: 10px;
}

.article-content {
  flex: 1 1 auto;
  min-height: 0;
  padding: 12px 14px;
  overflow: hidden;
}

.category {
  flex: 0 0 auto;
  margin-bottom: 6px;
  font-size: 9px;
}

.headline {
  flex: 0 0 auto;
  min-height: 0;
  margin: 0 0 8px;
  font-size: clamp(19px, 5.2vw, 26px);
  line-height: 1.16;
  -webkit-line-clamp: 3;
}

.summary {
  flex: 1 1 auto;
  min-height: 0;
  font-size: 13px;
  line-height: 1.45;
  -webkit-line-clamp: 4;
}

.article-link {
  flex: 0 0 auto;
  margin-top: 10px;
  font-size: 12px;
}

.navigation {
  flex: 0 0 auto;
  margin-top: 8px;
  padding: 2px 3px;
  border: 0;
  background: transparent;
  font-size: 9px;
}

.footer {
  flex: 0 0 auto;
  display: flex;
  justify-content: center;
  align-items: center;
  margin: 5px 0 0;
  padding: 2px 0 0;
}

.home-button {
  display: grid;
  place-items: center;
  width: 34px;
  height: 30px;
  padding: 5px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--ky-rust);
  cursor: pointer;
}

.home-button svg {
  width: 19px;
  height: 19px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.footer {
  gap: 12px;
}

.refresh-button {
  display: grid;
  place-items: center;
  width: 34px;
  height: 30px;
  padding: 5px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: #287FAE;
  cursor: pointer;
}

.refresh-button svg {
  width: 19px;
  height: 19px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.refresh-button:disabled {
  opacity: 0.55;
  cursor: wait;
}

.refresh-button.is-refreshing svg {
  animation: ky-refresh-spin 0.8s linear infinite;
}

@keyframes ky-refresh-spin {
  to { transform: rotate(360deg); }
}


.message {
  flex: 1 1 auto;
  min-height: 0;
}

@media (max-height: 740px) {
  .publisher-navigation {
    margin-bottom: 7px;
    padding-bottom: 7px;
  }

  .section-label {
    margin-bottom: 5px;
  }

  .image-container {
    flex-basis: 34%;
    min-height: 85px;
  }

  .article-content {
    padding: 9px 12px 10px;
  }

  .headline {
    font-size: clamp(18px, 4.8vw, 23px);
    margin-bottom: 6px;
  }

  .summary {
    font-size: 12px;
    line-height: 1.38;
    -webkit-line-clamp: 3;
  }

  .article-link {
    margin-top: 7px;
  }

  .navigation {
    margin-top: 5px;
  }

  .footer {
    margin-top: 2px;
  }
}

@media (min-width: 700px) {
  .app {
    padding-left: 18px;
    padding-right: 18px;
  }

  .image-container {
    flex-basis: 42%;
  }
}


/* Fixed navigation layout */
.app {
  height: 100vh;
  height: 100dvh;
  min-height: 0;
  overflow: hidden;
}

.page {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.header,
.publisher-navigation {
  flex: 0 0 auto;
}

.news-card,
.message {
  flex: 1 1 auto;
  min-height: 0;
}

.footer {
  flex: 0 0 auto;
  margin-top: auto;
  padding-bottom: 2px;
  background: var(--ky-cream);
}

.language-switch button {
  min-width: 58px;
  padding: 4px 10px;
  font-size: 11px;
  white-space: nowrap;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  line-height: 1.1;
}

.language-news-label {
  font-size: 7px;
  font-weight: 800;
  letter-spacing: 1px;
  line-height: 1;
}

@media (max-width: 380px) {
  .language-switch button {
    min-width: 53px;
    padding: 6px 8px;
    font-size: 10px;
  }
}


/* Prevent any vertical page scrolling */
html, body, #root {
  width: 100%;
  height: 100%;
  min-height: 0;
  margin: 0;
  overflow: hidden;
}

body {
  overscroll-behavior: none;
}

.app {
  height: 100vh;
  height: 100dvh;
  min-height: 0;
  max-height: 100dvh;
  overflow: hidden;
  padding-top: env(safe-area-inset-top);
  padding-bottom: env(safe-area-inset-bottom);
}

.page {
  height: 100%;
  max-height: 100%;
  min-height: 0;
  overflow: hidden;
  gap: 0;
}

.header {
  flex-shrink: 0;
  margin: 0;
  padding-top: 2px;
  padding-bottom: 5px;
}

.publisher-navigation {
  flex-shrink: 0;
  margin-top: 0;
  margin-bottom: 6px;
  padding-top: 0;
  padding-bottom: 6px;
}

.section-label {
  flex-shrink: 0;
  margin-top: 0;
  margin-bottom: 5px;
}

.news-card {
  flex: 1 1 0;
  min-height: 0;
  height: 0;
  overflow: hidden;
}

.card-content {
  min-height: 0;
  height: 100%;
  overflow: hidden;
}

.image-container {
  flex: 0 1 34%;
  min-height: 75px;
  max-height: 30dvh;
}

.article-content {
  min-height: 0;
  overflow: hidden;
  padding: 8px 12px;
}

.headline {
  font-size: clamp(17px, 4.5vw, 22px);
  line-height: 1.15;
  -webkit-line-clamp: 3;
}

.summary {
  font-size: 14px;
  line-height: 1.45;
  -webkit-line-clamp: 3;
}

.navigation {
  flex-shrink: 0;
  margin-top: 4px;
  padding-top: 2px;
  padding-bottom: 2px;
}

.footer {
  flex-shrink: 0;
  margin-top: 0;
  padding-top: 0;
  padding-bottom: 0;
}

.message {
  flex: 1 1 0;
  min-height: 0;
  overflow: hidden;
}

@media (max-height: 680px) {
  .header { height: 38px; min-height: 38px; }
  .publisher-navigation { margin-bottom: 4px; padding-bottom: 4px; }
  .section-label { margin-bottom: 3px; }
  .image-container { flex-basis: 29%; min-height: 65px; }
  .article-content { padding: 6px 10px; }
  .summary { -webkit-line-clamp: 2; }
  .navigation { margin-top: 2px; }
}


        .section-heading-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          flex: 0 0 auto;
          min-width: 0;
          margin-bottom: 5px;
        }

        .section-heading-row .section-label {
          margin: 0 2px;
          min-width: 0;
        }

        .category-dropdown {
          position: relative;
          flex: 0 0 auto;
          z-index: 20;
        }

        .category-trigger {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          max-width: 145px;
          border: 1px solid #E9E3DA;
          border-radius: 999px;
          background: #FFFFFF;
          color: #B94E32;
          padding: 6px 11px;
          font: inherit;
          font-size: 10px;
          font-weight: 700;
          white-space: nowrap;
          cursor: pointer;
        }

        .category-chevron {
          font-size: 13px;
          line-height: 10px;
        }

        .category-menu {
          position: absolute;
          top: calc(100% + 6px);
          right: 0;
          width: max-content;
          min-width: 125px;
          max-width: 190px;
          max-height: 230px;
          overflow-y: auto;
          padding: 5px;
          border: 1px solid #E9E3DA;
          border-radius: 12px;
          background: #FFFFFF;
          box-shadow: 0 8px 24px rgba(35, 27, 20, 0.16);
          z-index: 100;
        }

        .category-option {
          display: block;
          width: 100%;
          border: 0;
          border-radius: 7px;
          background: transparent;
          color: #39332F;
          padding: 9px 10px;
          text-align: left;
          font: inherit;
          font-size: 11px;
          cursor: pointer;
        }

        .category-option.active {
          background: #FCEDE7;
          color: #B94E32;
          font-weight: 700;
        }

        .category-option:active {
          background: #F5E5DD;
        }

        .footer {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 12px;
        }

        .refresh-control {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 3px;
          min-width: 48px;
          min-height: 38px;
          padding: 3px 5px;
          border: 0;
          border-radius: 9px;
          background: transparent;
          color: #B94E32;
          cursor: pointer;
          font: inherit;
          letter-spacing: 0;
        }

        .refresh-control svg {
          width: 18px;
          height: 18px;
          fill: none;
          stroke: currentColor;
          stroke-width: 1.8;
          stroke-linecap: round;
          stroke-linejoin: round;
        }

        .refresh-control span {
          max-width: 85px;
          font-size: 8px;
          line-height: 1;
          font-weight: 700;
          white-space: nowrap;
          letter-spacing: .2px;
        }

        .refresh-control:disabled {
          opacity: .65;
          cursor: wait;
        }

        .refresh-control.is-refreshing svg {
          animation: kyRefreshSpin .8s linear infinite;
        }

        @keyframes kyRefreshSpin {
          to { transform: rotate(360deg); }
        }


        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          height: 64px;
          min-height: 64px;
          flex-basis: 64px;
        }

        .header-actions {
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          justify-content: center;
          gap: 4px;
          flex: 0 0 auto;
        }

        .header-actions .install-app-button {
          min-height: 34px;
          padding: 8px 13px;
          gap: 7px;
          font-size: 12px;
          border-radius: 9px;
        }

        .header-actions .install-app-button svg {
          width: 17px;
          height: 17px;
        }

        .header-actions .language-switch {
          display: flex;
          align-items: center;
        }

        @media (max-height: 680px) {
          .header {
            height: 64px;
            min-height: 64px;
            flex-basis: 64px;
          }
        }


        .publisher-list {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 5px;
        }

        .publisher-list .language-switch {
          display: flex;
          flex: 0 0 auto;
          margin-left: auto;
        }


        /* Announcement poster card */
        .news-card.announcement-card .card-content {
          display: flex;
          flex-direction: column;
          height: 100%;
          min-height: 0;
        }

        .announcement-image-container {
          flex: 1 1 0;
          min-height: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;
          padding: 6px;
          background: #F5F2EC;
        }

        .announcement-image-container img {
          display: block;
          width: 100%;
          height: 100%;
          object-fit: contain;
        }

        .announcement-content {
          flex: 0 0 auto;
          max-height: 32%;
          overflow-y: auto;
          padding: 8px 12px;
        }


        /* Installed PWA layout: keep the home controls inside the visible viewport */
        @media (display-mode: standalone) {
          .app {
            height: 100dvh;
            max-height: 100dvh;
            min-height: 0;
          }

          .page {
            height: 100%;
            min-height: 0;
            overflow: hidden;
          }

          .news-card,
          .message {
            flex: 1 1 0;
            min-height: 0;
          }

          .footer {
            flex: 0 0 36px;
            min-height: 36px;
            margin: 0;
            padding: 0;
            position: relative;
            z-index: 10;
          }
        }

      `}</style>
    </main>
  );
}
