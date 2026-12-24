import { useEffect, useState } from "react";
import ShillongTimesPage from "./ShillongTimesPage";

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

export default function App() {
  if (window.location.pathname === "/the-shillong-times") return <ShillongTimesPage />;
  const [newsList, setNewsList] = useState<NewsItem[]>([]);
  const [index, setIndex] = useState(0);
  const [startX, setStartX] = useState(0);
  const [direction, setDirection] = useState<"left" | "right">("left");
  const [loading, setLoading] = useState(true);
  const [selectedLanguage, setSelectedLanguage] = useState<"en" | "kha">("en");

  useEffect(() => {
    async function fetchNews() {
      try {
        const res = await fetch("/api/get-news");
        if (!res.ok) throw new Error("Failed to fetch news");
        const data = await res.json();
        setNewsList(Array.isArray(data) ? data : []);
      } catch (err) {
        console.error("Failed to fetch news", err);
      } finally {
        setLoading(false);
      }
    }

    fetchNews();
  }, []);

  const filteredNews = newsList.filter(
    (item) => item.language === selectedLanguage
  );

  const news = filteredNews[index];

  function changeLanguage(language: "en" | "kha") {
    if (language === selectedLanguage) return;
    setSelectedLanguage(language);
    setIndex(0);
    setDirection("left");
  }

  function handleTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    setStartX(e.touches[0].clientX);
  }

  function handleTouchEnd(e: React.TouchEvent<HTMLDivElement>) {
    const endX = e.changedTouches[0].clientX;
    const diff = startX - endX;

    if (diff > 60 && index < filteredNews.length - 1) {
      setDirection("left");
      setIndex((current) => current + 1);
    }

    if (diff < -60 && index > 0) {
      setDirection("right");
      setIndex((current) => current - 1);
    }
  }

  const dateLabel = news?.published_at
    ? new Date(news.published_at).toLocaleDateString(
        selectedLanguage === "en" ? "en-IN" : "en-IN",
        { day: "numeric", month: "short", year: "numeric" }
      )
    : "";

  return (
    <main className="app">
      <div className="page">
        <header className="header">
          <div className="brand">KYLLANG<span>.</span></div>

          <div className="language-switch" aria-label="Select language">
            <button
              className={selectedLanguage === "en" ? "active" : ""}
              onClick={() => changeLanguage("en")}
              aria-pressed={selectedLanguage === "en"}
            >
              EN
            </button>
            <button
              className={selectedLanguage === "kha" ? "active" : ""}
              onClick={() => changeLanguage("kha")}
              aria-pressed={selectedLanguage === "kha"}
            >
              KH
            </button>
          </div>
        </header>

        <section className="publisher-navigation">
          <div className="publisher-heading">
            <strong>Browse publishers</strong>
            <a href="/the-shillong-times">VIEW ALL →</a>
          </div>

          <div className="publisher-list">
            <span className="publisher-chip current">All news</span>
            <a className="publisher-chip" href="/the-shillong-times">
              Shillong Times
            </a>
            <span className="publisher-chip upcoming">Mawphor</span>
          </div>
        </section>

        <div className="section-label">
          {selectedLanguage === "en" ? "LATEST STORIES" : "KI KHUBOR BA THYMMA"}
        </div>

        {loading ? (
          <div className="message">Loading KYLLANG...</div>
        ) : !news ? (
          <div className="message">
            No {selectedLanguage === "en" ? "English" : "Khasi"} news available yet.
          </div>
        ) : (
          <>
            <div
              className="news-card"
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
            >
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
                  {news.category && (
                    <div className="category">{news.category}</div>
                  )}

                  <h1 className="headline">{news.title}</h1>

                  <p className="summary">{news.summary}</p>

                  <a
                    className="article-link"
                    href={news.link}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {selectedLanguage === "en"
                      ? "Read full article"
                      : "Pule ia ka khubor baroh"} 
                    <span>→</span>
                  </a>
                </div>
              </div>
            </div>

            <div className="navigation">
              <span>{index + 1} / {filteredNews.length}</span>
              <span>SWIPE TO EXPLORE</span>
            </div>
          </>
        )}

        <footer className="footer">
          KYLLANG · STORIES THAT MATTER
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
  background: white;
  color: #59636D;
  font-weight: 650;
  transition: all .2s ease;
}

.publisher-chip.current {
  background: var(--ky-rust);
  color: white;
  border-color: var(--ky-rust);
  box-shadow: 0 3px 10px rgba(185,78,50,.18);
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

      `}</style>
    </main>
  );
}
