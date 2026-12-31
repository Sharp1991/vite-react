import { useEffect, useState } from "react";
import { usePagedArticles } from "./hooks/usePagedArticles";

type Article = {
  id: string;
  title: string;
  summary?: string | null;
  image?: string | null;
  link: string;
  source: string;
  published_at: string;
  category?: string | null;
};

const fallbackImage = "/news-fallback.svg";

function formatDate(value: string) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default function ShillongTimesPage() {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState("");
  const [category, setCategory] = useState("All");
  const {
    items: articles, categories: serverCategories, total, hasMore,
    loading, loadingMore, error, loadMore, refresh: refreshArchive, retry,
  } = usePagedArticles<Article>("/api/get-shillong-times", { category }, 20);

  useEffect(() => {
    const archive = document.querySelector(".archive");
    if (!archive) return;
    const checkScroll = () => {
      const remaining = archive.scrollHeight - archive.scrollTop - archive.clientHeight;
      if (remaining < 700 && hasMore && !loading && !loadingMore && articles.length > 0) loadMore();
    };
    archive.addEventListener("scroll", checkScroll, { passive: true });
    return () => archive.removeEventListener("scroll", checkScroll);
  }, [articles.length, hasMore, loading, loadingMore, loadMore]);



  async function refreshArticles() {
    if (isRefreshing) return;
    setIsRefreshing(true);
    setRefreshMessage("");
    try {
      const previousIds = new Set(articles.map((article) => String(article.id)));
      const freshArticles = await refreshArchive();
      if (!freshArticles) throw new Error("Could not refresh articles");
      const newCount = freshArticles.filter((article) => !previousIds.has(String(article.id))).length;
      setRefreshMessage(newCount > 0 ? `${newCount} new` : "Up to date");
    } catch (err) {
      console.error("Failed to refresh archive", err);
      setRefreshMessage("Try again");
    } finally {
      setIsRefreshing(false);
    }
  }

  const categories = ["All", ...serverCategories];
  const filteredArticles = articles;


  return (
    <main className="newspaper">
      <header className="topbar">
        <a className="back-link" href="/" aria-label="KYLLANG home">
          <img className="publisher-brand-wordmark" src="/brand/kyllang-logo-cropped.png" alt="KYLLANG — Meghalaya News and Stories" />
        </a>
      </header>

      <section className="masthead">
        <h1>The Shillong <span>Times</span></h1>
        <p className="masthead-description" aria-hidden="true"></p>
        <div className="masthead-bottom">
          <span>{total.toLocaleString("en-IN")} ARTICLES</span>
        </div>

        <nav className="categories" aria-label="Article categories">
          {categories.map((item) => (
            <button
              key={item}
              type="button"
              className={category === item ? "selected" : ""}
              aria-pressed={category === item}
              onClick={() => setCategory(item)}
            >
              {item}
            </button>
          ))}
        </nav>
      </section>

      <section className="archive">
        <div className="archive-heading">
          <div>
            <div className="eyebrow">EXPLORE THE ARCHIVE</div>
            <h2>Latest stories</h2>
          </div>
        </div>

        {loading ? (
          <div className="status">Loading newspaper archive...</div>
        ) : error ? (
          <div className="status error">{error} <button type="button" onClick={retry}>Retry</button></div>
        ) : filteredArticles.length === 0 ? (
          <div className="status">No articles found.</div>
        ) : (
          <>
            <div className="results-line">
              Showing {filteredArticles.length.toLocaleString("en-IN")} of{" "}
              {total.toLocaleString("en-IN")} articles
            </div>

            <div className="stories-grid">
              {filteredArticles.map((article) => (
                <article className="story-card" key={article.id}>
                  <a
                    className="story-image"
                    href={article.link}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <img
                      src={article.image || fallbackImage}
                      alt=""
                      loading="lazy"
                      onError={(event) => {
                        event.currentTarget.src = fallbackImage;
                      }}
                    />
                  </a>
                  <div className="story-body">
                    <div className="article-meta">
                      <span>{article.category || "NEWS"}</span>
                      <span>{formatDate(article.published_at)}</span>
                    </div>
                    <h3>
                      <a
                        href={article.link}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {article.title}
                      </a>
                    </h3>
                    <a
                      className="card-read"
                      href={article.link}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Read story ↗
                    </a>
                  </div>
                </article>
              ))}
            </div>
            {loadingMore && <div className="status" aria-live="polite">Loading more articles...</div>}
          </>
        )}
      </section>

      <footer className="archive-footer">
        <a href="/" className="archive-home-button" aria-label="Return to home">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" />
          </svg>
        </a>
        <button
          type="button"
          className={`archive-refresh-control${isRefreshing ? " is-refreshing" : ""}`}
          aria-label="Refresh newspaper archive"
          title="Check for new articles"
          onClick={refreshArticles}
          disabled={isRefreshing}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 11a8 8 0 0 0-14.9-4M4 4v4h4M4 13a8 8 0 0 0 14.9 4M20 20v-4h-4" />
          </svg>
          <span>{isRefreshing ? "Checking..." : refreshMessage || "Refresh"}</span>
        </button>
      </footer>

      <style>{`
        * { box-sizing: border-box; }

        .newspaper {
          min-height: 100vh;
          background: #f7f6f2;
          color: #242725;
          font-family: Arial, Helvetica, sans-serif;
          padding: 0 24px;
        }

        .topbar {
          max-width: 1180px;
          height: 54px;
          margin: auto;
          display: flex;
          justify-content: space-between;
          align-items: center;
          border-bottom: 1px solid #e5e2da;
        }

        .back-link {
          color: #394b43;
          font-size: 12px;
          font-weight: 800;
          text-decoration: none;
          letter-spacing: .5px;
        }

        .edition, .masthead-kicker, .masthead-bottom,
        .eyebrow, .article-meta {
          letter-spacing: 1.2px;
          font-size: 10px;
          font-weight: 800;
        }

        .edition { color: #777b73; }

        .masthead {
          max-width: 1180px;
          margin: auto;
          padding: 48px 0 27px;
          text-align: center;
          border-bottom: 3px double #c9c5b9;
        }

        .masthead-kicker { color: #9b7950; }

        .masthead h1 {
          margin: 13px 0 8px;
          font-family: Georgia, "Times New Roman", serif;
          font-size: clamp(38px, 6vw, 68px);
          line-height: 1.05;
          font-weight: 700;
          letter-spacing: -2.5px;
        }

        .masthead h1 span { color: #9a6249; }

        .masthead > p {
          margin: 0;
          color: #77786f;
          font-family: Georgia, serif;
          font-size: 16px;
        }

        .masthead-description {
          min-height: 22px;
          margin: 8px 0 0;
        }

        .masthead-bottom {
          display: flex;
          justify-content: space-between;
          margin-top: 32px;
          color: #77786f;
          font-size: 9px;
        }

        .archive {
          max-width: 1180px;
          margin: 0 auto;
          padding: 38px 0 65px;
        }

        .archive-heading {
          display: flex;
          justify-content: space-between;
          align-items: end;
          gap: 20px;
        }

        .eyebrow { color: #9a6249; }

        .archive-heading h2 {
          margin: 7px 0 0;
          font-family: Georgia, serif;
          font-size: 32px;
          font-weight: 700;
        }

        .search-box {
          width: 270px;
          height: 42px;
          display: flex;
          align-items: center;
          gap: 9px;
          padding: 0 13px;
          background: white;
          border: 1px solid #e5e2da;
          border-radius: 5px;
          color: #777;
        }

        .search-box span { font-size: 23px; }

        .search-box input {
          width: 100%;
          border: 0;
          outline: 0;
          background: transparent;
          color: #292b28;
          font-size: 13px;
        }

        .categories {
          display: flex;
          gap: 8px;
          overflow-x: auto;
          padding: 22px 0;
          border-bottom: 1px solid #e5e2da;
          scrollbar-width: none;
        }

        .categories::-webkit-scrollbar { display: none; }

        .categories button {
          flex: 0 0 auto;
          border: 1px solid #dedbd2;
          border-radius: 30px;
          padding: 9px 16px;
          background: transparent;
          color: #555b54;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
        }

        .categories button.selected {
          background: #34483e;
          border-color: #34483e;
          color: white;
        }

        .results-line {
          padding: 17px 0;
          color: #85857c;
          font-size: 11px;
        }

        .lead-story {
          display: grid;
          grid-template-columns: 1.25fr 1fr;
          background: white;
          border: 1px solid #e8e5dc;
          margin-bottom: 30px;
        }

        .lead-image, .story-image {
          position: relative;
          display: block;
          overflow: hidden;
          background: #e8e5dc;
        }

        .lead-image { min-height: 330px; }

        .lead-image img, .story-image img {
          width: 100%;
          height: 100%;
          display: block;
          object-fit: cover;
          transition: transform .35s ease;
        }

        .lead-image:hover img, .story-image:hover img {
          transform: scale(1.035);
        }

        .image-label {
          position: absolute;
          left: 16px;
          bottom: 16px;
          padding: 7px 10px;
          background: #34483e;
          color: white;
          font-size: 9px;
          font-weight: 800;
          letter-spacing: 1px;
        }

        .lead-content {
          padding: clamp(22px, 4vw, 42px);
          display: flex;
          flex-direction: column;
          justify-content: center;
          align-items: flex-start;
        }

        .article-meta {
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
          color: #89877d;
          font-size: 9px;
        }

        .article-meta span:first-child { color: #9a6249; }

        .lead-content h3 {
          margin: 17px 0 12px;
          font-family: Georgia, serif;
          font-size: clamp(23px, 3vw, 34px);
          line-height: 1.22;
        }

        .lead-content h3 a, .story-card h3 a {
          color: inherit;
          text-decoration: none;
        }

        .lead-content h3 a:hover, .story-card h3 a:hover {
          color: #9a6249;
        }

        .lead-content p {
          margin: 0;
          color: #72736c;
          font-family: Georgia, serif;
          font-size: 14px;
          line-height: 1.7;
        }

        .read-link, .card-read {
          margin-top: 22px;
          color: #34483e;
          text-decoration: none;
          font-size: 11px;
          font-weight: 800;
        }

        .read-link span { margin-left: 5px; }

        .stories-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 22px;
        }

        .story-card {
          min-width: 0;
          background: white;
          border: 1px solid #e8e5dc;
        }

        .story-image { aspect-ratio: 16 / 9; }

        .story-body { padding: 18px; }

        .story-card h3 {
          margin: 12px 0 0;
          font-family: Georgia, serif;
          font-size: 19px;
          line-height: 1.35;
          font-weight: 700;
        }

        .card-read {
          display: inline-block;
          margin-top: 17px;
          font-size: 10px;
        }

        .status {
          padding: 70px 20px;
          text-align: center;
          color: #77786f;
          background: white;
          border: 1px solid #e8e5dc;
        }

        .status.error { color: #a34336; }

        .archive-footer {
          max-width: 1180px;
          min-height: 75px;
          margin: auto;
          border-top: 1px solid #dedbd2;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          color: #85857c;
          font-size: 11px;
        }

        .archive-footer strong {
          color: #34483e;
          letter-spacing: 1px;
        }

        .archive-footer a {
          color: #34483e;
          text-decoration: none;
          font-weight: 700;
        }

        @media (max-width: 760px) {
          .newspaper { padding: 0 15px; }
          .masthead { padding-top: 38px; }
          .masthead h1 { letter-spacing: -1.5px; }
          .archive-heading { align-items: stretch; flex-direction: column; }
          .search-box { width: 100%; }
          .lead-story { grid-template-columns: 1fr; }
          .lead-image { min-height: 0; aspect-ratio: 16 / 9; }
          .stories-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 13px; }
          .story-body { padding: 13px; }
          .story-card h3 { font-size: 16px; }
        }

        @media (max-width: 460px) {
          .edition { font-size: 8px; }
          .masthead-bottom { font-size: 8px; }
          .archive-heading h2 { font-size: 28px; }
          .stories-grid { grid-template-columns: 1fr; }
          .story-card { display: grid; grid-template-columns: 112px 1fr; }
          .story-image { aspect-ratio: 1 / 1; }
          .story-body { padding: 12px; }
          .story-card h3 { font-size: 15px; line-height: 1.3; }
          .story-card .article-meta { gap: 6px; font-size: 8px; }
          .card-read { margin-top: 11px; }
          .archive-footer { flex-wrap: wrap; padding: 18px 0; }
        }

        /* KYLLANG mobile publisher refresh */

        .newspaper {
          background: radial-gradient(ellipse at top, #263d49 0%, #172832 45%, #101b22 100%);
          color: #f5f5f4;
          padding: 0 16px 24px;
        }

        .topbar {
          max-width: 720px;
          border-color: rgba(255,255,255,.12);
        }

        .back-link { color: #e5a84b; }
        .edition { color: #aebbc2; }

        .masthead {
          max-width: 720px;
          text-align: left;
          padding: 35px 0 25px;
          border-bottom: 1px solid rgba(255,255,255,.16);
        }

        .masthead-kicker, .eyebrow { color: #e5a84b; }

        .masthead h1 {
          color: #f5f5f4;
          font-family: Arial, Helvetica, sans-serif;
          font-size: clamp(34px, 8vw, 48px);
          letter-spacing: -1.8px;
        }

        .masthead h1 span { color: #e5a84b; }
        .masthead > p { color: #b7c2c5; }

        .masthead-bottom { color: #aebbc2; }

        .archive {
          max-width: 720px;
          padding-top: 30px;
        }

        .archive-heading h2 {
          color: #f5f5f4;
          font-family: Arial, Helvetica, sans-serif;
          font-size: 27px;
          letter-spacing: -.7px;
        }

        .search-box {
          background: #1c303b;
          border-color: rgba(255,255,255,.13);
          color: #aebbc2;
        }

        .search-box input { color: #f5f5f4; }
        .search-box input::placeholder { color: #aebbc2; }

        .categories {
          border-color: rgba(255,255,255,.12);
        }

        .categories button {
          background: #1c303b;
          border-color: rgba(255,255,255,.13);
          color: #c5d0d3;
        }

        .categories button.selected {
          background: #e5a84b;
          border-color: #e5a84b;
          color: #172832;
        }

        .results-line { color: #aebbc2; }

        .lead-story, .story-card {
          background: #1c303b;
          border-color: rgba(255,255,255,.12);
          border-radius: 12px;
          overflow: hidden;
        }

        .lead-image { background: #263d49; }

        .image-label {
          background: #e5a84b;
          color: #172832;
          border-radius: 4px;
        }

        .lead-content h3, .story-card h3 {
          color: #f5f5f4;
          font-family: Arial, Helvetica, sans-serif;
          letter-spacing: -.35px;
        }

        .lead-content p { color: #c2ccce; }
        .article-meta { color: #aebbc2; }
        .article-meta span:first-child { color: #e5a84b; }

        .read-link, .card-read {
          color: #e5a84b;
        }

        .story-image { background: #263d49; }
        .story-body { padding: 16px; }

        .status {
          background: #1c303b;
          border-color: rgba(255,255,255,.12);
          color: #c2ccce;
          border-radius: 10px;
        }

        .status.error { color: #ff9a8d; }

        .archive-footer {
          max-width: 720px;
          border-color: rgba(255,255,255,.14);
          color: #aebbc2;
        }

        .archive-footer strong, .archive-footer a {
          color: #e5a84b;
        }

        @media (max-width: 760px) {
          .newspaper { padding: 0 16px 24px; }

          .stories-grid {
            grid-template-columns: 1fr;
            gap: 12px;
          }

          .story-card {
            display: grid;
            grid-template-columns: 112px minmax(0, 1fr);
            align-items: stretch;
          }

          .story-image {
            aspect-ratio: 1 / 1;
            min-height: 112px;
          }

          .story-body { padding: 12px; }

          .story-card h3 {
            margin-top: 9px;
            font-size: 15px;
            line-height: 1.35;
          }

          .story-card .article-meta {
            font-size: 8px;
            gap: 7px;
          }

          .card-read { margin-top: 10px; }
        }

        @media (max-width: 380px) {
          .newspaper { padding-left: 12px; padding-right: 12px; }
          .story-card { grid-template-columns: 96px minmax(0, 1fr); }
          .story-image { min-height: 96px; }
        }


        /* RUST + SKY BLUE — PUBLISHER PAGE THEME */
        .newspaper {
          background: #FFF9F0;
          color: #292B32;
        }

        .topbar {
          border-color: #E9E3DA;
        }

        .back-link { color: #B94E32; }
        .edition { color: #737B83; }

        .masthead {
          border-color: #D9D5CB;
        }

        .masthead-kicker, .eyebrow {
          color: #B94E32;
        }

        .masthead h1 { color: #292B32; }
        .masthead h1 span { color: #B94E32; }
        .masthead > p { color: #737B83; }
        .masthead-bottom { color: #737B83; }

        .archive-heading h2 { color: #292B32; }

        .search-box {
          background: #FFFFFF;
          border-color: #E2E7EA;
          color: #687681;
        }

        .search-box input { color: #292B32; }
        .search-box input::placeholder { color: #929AA0; }

        .categories { border-color: #E9E3DA; }

        .categories button {
          background: #FFFFFF;
          border-color: #DCE5EA;
          color: #52616B;
        }

        .categories button.selected {
          background: #B94E32;
          border-color: #B94E32;
          color: #FFFFFF;
        }

        .results-line { color: #737B83; }

        .lead-story, .story-card {
          background: #FFFFFF;
          border-color: #E9E3DA;
        }

        .lead-image, .story-image { background: #EAF4FA; }

        .image-label {
          background: #B94E32;
          color: #FFFFFF;
        }

        .lead-content h3, .story-card h3 {
          color: #292B32;
        }

        .lead-content h3 a:hover,
        .story-card h3 a:hover { color: #B94E32; }

        .lead-content p { color: #626B74; }

        .article-meta { color: #737B83; }
        .article-meta span:first-child { color: #287FAE; }

        .read-link, .card-read { color: #B94E32; }

        .status {
          background: #FFFFFF;
          border-color: #E9E3DA;
          color: #626B74;
        }

        .status.error { color: #B94E32; }

        .archive-footer {
          border-color: #E9E3DA;
          color: #737B83;
        }

        .archive-footer strong,
        .archive-footer a { color: #B94E32; }

        @media (hover: hover) {
          .read-link:hover,
          .card-read:hover { color: #287FAE; }
        }


/* KYLLANG EDITORIAL REDESIGN V1 — PUBLISHER ARCHIVE */

.newspaper {
  min-height: 100vh;
  background: #FFF9F0;
  color: #292B32;
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
}

.topbar {
  background: #FFF9F0;
  border-bottom: 1px solid #E9E3DA;
}

.back-link {
  color: #B94E32;
  font-weight: 750;
}

.masthead {
  border-bottom: 2px solid #292B32;
  padding-bottom: 22px;
}

.masthead-kicker,
.eyebrow {
  color: #B94E32;
  font-size: 10px;
  font-weight: 850;
  letter-spacing: .16em;
  text-transform: uppercase;
}

.masthead h1 {
  color: #292B32;
  font-size: clamp(36px, 8vw, 58px);
  font-weight: 900;
  letter-spacing: -.06em;
  line-height: .98;
}

.masthead h1 span {
  color: #B94E32;
}

.masthead > p {
  color: #737B83;
  line-height: 1.6;
}

.archive-heading h2 {
  color: #292B32;
  font-size: clamp(23px, 5vw, 30px);
  font-weight: 850;
  letter-spacing: -.04em;
}

.search-box {
  background: #FFFFFF;
  border: 1px solid #E2E7EA;
  border-radius: 13px;
  color: #687681;
}

.search-box:focus-within {
  border-color: #B94E32;
  box-shadow: 0 0 0 3px rgba(185,78,50,.09);
}

.search-box input {
  color: #292B32;
}

.search-box input::placeholder {
  color: #929AA0;
}

.categories {
  border-bottom: 1px solid #E9E3DA;
  gap: 8px;
  padding: 14px 0;
}

.categories button {
  background: #FFFFFF;
  border: 1px solid #E2E7EA;
  border-radius: 999px;
  color: #59636D;
  padding: 9px 15px;
  font-size: 12px;
  font-weight: 750;
  transition: all .2s ease;
}

.categories button.selected {
  background: #B94E32;
  border-color: #B94E32;
  color: #FFFFFF;
  box-shadow: 0 3px 10px rgba(185,78,50,.2);
}

.categories button:not(.selected):hover {
  background: #FFF0E9;
  border-color: #D9A18F;
  color: #B94E32;
}

.results-line {
  color: #737B83;
  font-size: 12px;
}

.lead-story,
.story-card {
  background: #FFFFFF;
  border: 1px solid #E9E3DA;
  border-radius: 18px;
  overflow: hidden;
  box-shadow: 0 8px 26px rgba(41,43,50,.055);
  transition: transform .2s ease, box-shadow .2s ease;
}

.lead-story:hover,
.story-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 13px 30px rgba(41,43,50,.09);
}

.lead-image,
.story-image {
  background: #EAF4FA;
}

.image-label {
  background: #B94E32;
  color: #FFFFFF;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: .08em;
}

.lead-content h3,
.story-card h3 {
  color: #292B32;
  font-weight: 850;
  letter-spacing: -.035em;
  line-height: 1.2;
}

.lead-content h3 a:hover,
.story-card h3 a:hover {
  color: #B94E32;
}

.lead-content p {
  color: #626B74;
  line-height: 1.65;
}

.article-meta {
  color: #737B83;
  font-size: 11px;
}

.article-meta span:first-child {
  color: #287FAE;
  font-weight: 750;
}

.read-link,
.card-read {
  color: #B94E32;
  font-size: 12px;
  font-weight: 850;
}

.status {
  background: #FFFFFF;
  border: 1px solid #E9E3DA;
  border-radius: 14px;
  color: #626B74;
}

.status.error {
  color: #B94E32;
}

.archive-footer {
  border-top: 1px solid #E9E3DA;
  color: #737B83;
}

.archive-footer strong,
.archive-footer a {
  color: #B94E32;
}

@media (max-width: 640px) {
  .masthead {
    padding-bottom: 18px;
  }

  .lead-story,
  .story-card {
    border-radius: 15px;
  }

  .categories {
    overflow-x: auto;
    scrollbar-width: none;
  }

  .categories::-webkit-scrollbar {
    display: none;
  }
}


        /* KYLLANG shared header and footer */
        .newspaper {
          height: 100vh;
          height: 100dvh;
          min-height: 0;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          padding-bottom: env(safe-area-inset-bottom);
        }

        .topbar {
          width: 100%;
          height: 60px;
          min-height: 60px;
          flex-shrink: 0;
          justify-content: flex-start;
        }

        .back-link {
          color: #B94E32;
          font-size: 23px;
          font-weight: 900;
          letter-spacing: -1.2px;
        }

        .brand-dot {
          color: #B94E32;
        }

        .masthead {
          width: 100%;
          flex-shrink: 0;
          padding-top: 25px;
        }

        .archive {
          width: 100%;
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          overscroll-behavior: contain;
          scrollbar-width: thin;
          padding-bottom: 28px;
        }

        .archive-footer {
          width: 100%;
          min-height: 58px;
          flex-shrink: 0;
          justify-content: center;
          padding: 8px 0;
        }

        .archive-home-button {
          width: 42px;
          height: 42px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 50%;
          color: #292B32;
          text-decoration: none;
        }

        .archive-home-button svg {
          width: 22px;
          height: 22px;
          fill: none;
          stroke: currentColor;
          stroke-width: 1.8;
          stroke-linecap: round;
          stroke-linejoin: round;
        }

        .archive-home-button:active {
          background: #F1EAE0;
        }

        @media (max-width: 640px) {
          .newspaper {
            padding-left: 16px;
            padding-right: 16px;
          }

          .topbar {
            height: 56px;
            min-height: 56px;
          }

          .masthead {
            padding-top: 22px;
          }

          .archive {
            padding-top: 22px;
          }
        }

        /* Always-visible category filters */
        .masthead .categories {
          display: flex;
          flex-wrap: wrap;
          justify-content: flex-start;
          gap: 8px;
          overflow: visible;
          padding: 16px 0 0;
          border: 0;
          scrollbar-width: auto;
        }

        .masthead .categories button {
          flex: 0 0 auto;
          white-space: nowrap;
        }
\n
        /* Compact publisher masthead */
        .masthead {
          padding: 24px 0 12px;
          text-align: left;
          border-bottom: 1px solid #E9E3DA;
        }

        .masthead h1 {
          margin: 0 0 8px;
          font-size: clamp(22px, 4.5vw, 26px);
          line-height: 1.1;
          letter-spacing: -1.2px;
        }

        .masthead-bottom {
          margin-top: 0;
          justify-content: flex-end;
          font-size: 9px;
        }

        .masthead .categories {
          padding-top: 10px;
        }

        .archive {
          padding-top: 16px;
        }

        .archive-heading h2 {
          margin-top: 3px;
          font-size: 23px;
        }

        @media (max-width: 640px) {
          .masthead {
            padding-top: 18px;
            padding-bottom: 10px;
          }

          .masthead h1 {
            font-size: 22px;
          }

          .archive {
            padding-top: 15px;
          }
        }


        /* Match publisher header and footer to homepage */
        .newspaper,
        .newspaper * {
          box-sizing: border-box;
        }

        .topbar {
          display: flex;
          align-items: center;
          flex: 0 0 auto !important;
          width: 100%;
          height: auto !important;
          min-height: 43px !important;
          margin: 0;
          padding: 2px 3px 5px;
          border: 0;
          background: transparent;
          backdrop-filter: none;
          overflow: visible;
        }

        .back-link {
          display: flex;
          align-items: center;
          gap: 7px;
          font-size: 20px;
          letter-spacing: -1.2px;
          font-weight: 900;
        }

        .publisher-brand-wordmark {
          display: block;
          flex-shrink: 0;
          width: 220px;
          height: auto;
          max-height: 50px;
          object-fit: contain;
          object-position: left center;
        }

        .archive-footer {
          min-height: 0;
          flex: 0 0 auto;
          display: flex;
          justify-content: center;
          align-items: center;
          margin: 5px 0 0;
          padding: 2px 0 0;
        }

        .archive-home-button {
          width: 34px;
          height: 30px;
          padding: 5px;
          border: 0;
          border-radius: 9px;
          background: transparent;
          color: #B94E32;
        }

        .archive-home-button svg {
          width: 19px;
          height: 19px;
        }

        @media (max-height: 740px) {
          .archive-footer {
            margin-top: 2px;
          }
        }


        /* Fixed newspaper header and footer; only archive content scrolls */
        .newspaper {
          height: 100vh;
          height: 100dvh;
          min-height: 0;
          overflow: hidden;
          display: flex;
          flex-direction: column;
        }

        .topbar {
          position: relative;
          z-index: 5;
          background: #FFF9F0;
        }

        .masthead {
          flex: 0 0 auto;
        }

        .archive {
          flex: 1 1 auto;
          min-height: 0;
          overflow-y: auto;
          overscroll-behavior: contain;
          padding-bottom: 24px;
          -webkit-overflow-scrolling: touch;
        }

        .archive-footer {
          flex: 0 0 48px;
          min-height: 48px;
          margin: 0 auto;
          background: #FFF9F0;
          position: relative;
          z-index: 5;
        }

        .archive-footer {
          gap: 12px;
        }

        .archive-refresh-control {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 2px;
          width: 48px;
          height: 42px;
          padding: 3px;
          border: 0;
          border-radius: 9px;
          background: transparent;
          color: #B94E32;
          cursor: pointer;
          font: inherit;
        }

        .archive-refresh-control svg {
          width: 19px;
          height: 19px;
          fill: none;
          stroke: currentColor;
          stroke-width: 1.8;
          stroke-linecap: round;
          stroke-linejoin: round;
        }

        .archive-refresh-control span {
          max-width: 85px;
          font-size: 8px;
          line-height: 1;
          font-weight: 700;
          white-space: nowrap;
        }

        .archive-refresh-control:disabled {
          opacity: .65;
          cursor: wait;
        }

        .archive-refresh-control.is-refreshing svg {
          animation: kyArchiveRefreshSpin .8s linear infinite;
        }

        @keyframes kyArchiveRefreshSpin {
          to { transform: rotate(360deg); }
        }


        /* Installed PWA only: compact archive controls without changing browser layout */
        @media (display-mode: standalone) {
          .newspaper {
            height: 100dvh;
            min-height: 0;
            overflow: hidden;
            padding-bottom: env(safe-area-inset-bottom);
          }

          .topbar {
            box-sizing: border-box;
            display: flex;
            flex: 0 0 38px !important;
            height: 38px !important;
            min-height: 38px !important;
            margin: 0;
            padding: 0 3px !important;
            overflow: hidden;
          }

          .topbar .back-link {
            display: flex;
            align-items: center;
            height: 100%;
          }

          .publisher-brand-wordmark {
            display: block;
            flex-shrink: 0;
            width: 170px;
            height: 32px;
            max-height: 32px;
            object-fit: contain;
            object-position: left center;
          }

          .masthead {
            flex: 0 0 auto;
            min-height: 0;
            margin: 0;
            padding: 8px 0 7px !important;
            text-align: left;
          }

          .masthead h1 {
            margin: 0 0 4px !important;
            font-size: 20px !important;
            line-height: 1.05 !important;
            letter-spacing: -0.7px;
          }

          .masthead-bottom {
            margin: 0;
            font-size: 8px;
            line-height: 1.1;
          }

          .masthead .categories {
            display: flex;
            flex-wrap: nowrap !important;
            justify-content: flex-start;
            gap: 5px;
            min-width: 0;
            margin: 0;
            padding: 6px 0 0 !important;
            overflow-x: auto;
            overflow-y: hidden;
            overscroll-behavior-x: contain;
            scrollbar-width: none;
            -webkit-overflow-scrolling: touch;
          }

          .masthead .categories::-webkit-scrollbar {
            display: none;
          }

          .masthead .categories button {
            flex: 0 0 auto;
            padding: 5px 8px !important;
            font-size: 9px !important;
            line-height: 1.1;
            white-space: nowrap;
          }

          .archive {
            flex: 1 1 0;
            min-height: 0;
            padding-top: 10px;
            padding-bottom: 12px;
            overflow-y: auto;
            overscroll-behavior: contain;
          }

          .archive-footer {
            box-sizing: border-box;
            display: flex;
            flex: 0 0 38px;
            height: 38px;
            min-height: 38px;
            width: 100%;
            margin: 0;
            padding: 0;
            justify-content: center;
            align-items: center;
          }

          .archive-home-button {
            width: 30px;
            height: 28px;
          }

          .archive-refresh-control {
            width: 40px;
            height: 34px;
          }
        }

      `}</style>
    </main>
  );
}
