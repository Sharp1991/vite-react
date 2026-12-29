import { useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

const supabase =
  supabaseUrl && supabaseAnonKey
    ? (() => {
        try {
          return createClient(supabaseUrl, supabaseAnonKey);
        } catch (error) {
          console.error("Kyllang Supabase setup failed:", error);
          return null;
        }
      })()
    : null;

type KyllangPost = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  image_url: string | null;
  category: string;
  content_type: string;
  source_name: string | null;
  editorial_note: string | null;
  verification_status: string;
  published_at: string | null;
};

const SITE_NAME = "KYLLANG";
const SITE_DESCRIPTION =
  "Short news, community updates and public notices from Meghalaya.";

function setMeta(name: string, content: string, property = false) {
  const attribute = property ? "property" : "name";
  let element = document.head.querySelector<HTMLMetaElement>(
    `meta[${attribute}="${name}"]`
  );

  if (!element) {
    element = document.createElement("meta");
    element.setAttribute(attribute, name);
    document.head.appendChild(element);
  }

  element.content = content;
}

function setSeo(
  title: string,
  description: string,
  url: string,
  image?: string,
  type: "website" | "article" = "website",
  publishedAt?: string | null,
  category?: string
) {
  document.title = title;
  setMeta("description", description);
  setMeta("og:type", type, true);
  setMeta("og:site_name", SITE_NAME, true);
  setMeta("og:title", title, true);
  setMeta("og:description", description, true);
  setMeta("og:url", url, true);
  setMeta("twitter:card", "summary_large_image");
  setMeta("twitter:title", title);
  setMeta("twitter:description", description);

  setMeta("article:published_time", publishedAt ?? "", true);
  setMeta("article:section", category ?? "", true);

  if (image) {
    setMeta("og:image", image, true);
    setMeta("og:image:alt", title, true);
    setMeta("twitter:image", image);
  }

  let canonical = document.querySelector<HTMLLinkElement>(
    'link[rel="canonical"]'
  );

  if (!canonical) {
    canonical = document.createElement("link");
    canonical.rel = "canonical";
    document.head.appendChild(canonical);
  }

  canonical.href = url;
}

function formatDate(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export default function KyllangPage() {
  const pathname = window.location.pathname.replace(/\/+$/, "");
  const slug = pathname.startsWith("/kyllang/")
    ? decodeURIComponent(pathname.slice("/kyllang/".length))
    : null;

  const [posts, setPosts] = useState<KyllangPost[]>([]);
  const [post, setPost] = useState<KyllangPost | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);
  const [category, setCategory] = useState("All");

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError("");

      if (!supabase) {
        setError("Kyllang database is not configured.");
        setLoading(false);
        return;
      }

      try {
        if (slug?.startsWith("news-")) {
          const newsId = slug.slice(5);

          const { data, error: queryError } = await supabase
            .from("news")
            .select("id,title,summary,image,source,published_at,category")
            .eq("id", newsId)
            .eq("source", "Kyllang News")
            .maybeSingle();

          if (!active) return;

          if (queryError) {
            setError("Unable to load this Kyllang article. Please try again later.");
          } else if (data) {
            setPost({
              id: String(data.id),
              slug: `news-${data.id}`,
              title: data.title,
              summary: data.summary,
              image_url: data.image ?? null,
              category: data.category ?? "News",
              content_type: "news",
              source_name: data.source ?? "Kyllang News",
              editorial_note: null,
              verification_status: "not_applicable",
              published_at: data.published_at,
            });
          } else {
            setPost(null);
          }
        } else if (slug) {
          const { data, error: queryError } = await supabase
            .from("kyllang_posts")
            .select(
              "id,slug,title,summary,image_url,category,content_type,source_name,editorial_note,verification_status,published_at"
            )
            .eq("status", "published")
            .eq("slug", slug)
            .maybeSingle();

          if (!active) return;

          if (queryError) {
            setError("Unable to load Kyllang posts. Please try again later.");
          } else {
            setPost((data as KyllangPost | null) ?? null);
          }
        } else {
          const [postsResult, newsResult] = await Promise.all([
            supabase
              .from("kyllang_posts")
              .select(
                "id,slug,title,summary,image_url,category,content_type,source_name,editorial_note,verification_status,published_at"
              )
              .eq("status", "published")
              .order("published_at", { ascending: false }),
            supabase
              .from("news")
              .select("id,title,summary,image,source,published_at,category")
              .eq("source", "Kyllang News")
              .order("published_at", { ascending: false }),
          ]);

          if (!active) return;

          if (postsResult.error || newsResult.error) {
            setError("Unable to load Kyllang posts. Please try again later.");
          } else {
            const existingPosts = (postsResult.data ?? []) as KyllangPost[];

            const kyllangNews: KyllangPost[] = (newsResult.data ?? []).map((item) => ({
              id: String(item.id),
              slug: `news-${item.id}`,
              title: item.title,
              summary: item.summary,
              image_url: item.image ?? null,
              category: item.category ?? "News",
              content_type: "news",
              source_name: item.source ?? "Kyllang News",
              editorial_note: null,
              verification_status: "not_applicable",
              published_at: item.published_at,
            }));

            setPosts(
              [...existingPosts, ...kyllangNews].sort(
                (x, y) =>
                  new Date(y.published_at ?? 0).getTime() -
                  new Date(x.published_at ?? 0).getTime()
              )
            );
          }
        }
      } catch (loadError) {
        console.error("Kyllang posts request failed:", loadError);
        if (active) {
          setError("Unable to load Kyllang posts. Please try again later.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [slug]);

  useEffect(() => {
    const baseUrl = window.location.origin;

    if (slug && post) {
      const url = `${baseUrl}/kyllang/${encodeURIComponent(post.slug)}`;
      setSeo(
        `${post.title} | KYLLANG`,
        post.summary,
        url,
        post.image_url ?? undefined,
        "article",
        post.published_at,
        post.category
      );

      const schema = {
        "@context": "https://schema.org",
        "@type": "NewsArticle",
        headline: post.title,
        description: post.summary,
        url,
        image: post.image_url ? [post.image_url] : undefined,
        thumbnailUrl: post.image_url ?? undefined,
        datePublished: post.published_at ?? undefined,
        articleSection: post.category || undefined,
        publisher: {
          "@type": "Organization",
          name: SITE_NAME,
          url: baseUrl,
          logo: {
            "@type": "ImageObject",
            url: `${baseUrl}/brand/kyllang-logo-cropped.png`,
          },
        },
        mainEntityOfPage: {
          "@type": "WebPage",
          "@id": url,
        },
      };

      let script = document.getElementById("kyllang-article-schema");
      if (!script) {
        script = document.createElement("script");
        script.id = "kyllang-article-schema";
        script.setAttribute("type", "application/ld+json");
        document.head.appendChild(script);
      }
      script.textContent = JSON.stringify(schema);
    } else if (!slug) {
      setSeo(
        "Kyllang | Short News and Updates from Meghalaya",
        SITE_DESCRIPTION,
        `${baseUrl}/kyllang`
      );
    }

    return () => {
      document.getElementById("kyllang-article-schema")?.remove();
    };
  }, [slug, post]);


  const categories = ["All", ...Array.from(new Set(posts.map((item) => item.category).filter(Boolean)))];
  const visiblePosts = category === "All"
    ? posts
    : posts.filter((item) => item.category === category);

  return (
    <main className="newspaper">
      <header className="topbar">
        <a className="back-link" href="/" aria-label="KYLLANG home">
          <img
            className="publisher-brand-wordmark"
            src="/brand/kyllang-logo-cropped.png"
            alt="KYLLANG — Meghalaya News and Stories"
          />
        </a>
      </header>

      <section className="masthead">
        <h1>KYLLANG <span>News</span></h1>
        <p className="masthead-description">
          Short news, local voices and stories from Meghalaya.
        </p>
        <div className="masthead-bottom">
          <span>{posts.length.toLocaleString("en-IN")} ARTICLES</span>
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
            <div className="eyebrow">EXPLORE KYLLANG</div>
            <h2>Latest stories</h2>
          </div>
        </div>

        {loading ? (
          <div className="status">Loading Kyllang...</div>
        ) : error ? (
          <div className="status error">{error}</div>
        ) : slug ? (
          !post ? (
            <div className="status">This Kyllang post could not be found.</div>
          ) : (
            <article className="kyllang-detail">
              <a className="kyllang-back" href="/kyllang">
                ← All Kyllang posts
              </a>
              <img
                className="detail-image"
                src={post.image_url || "/news-fallback.svg"}
                alt={post.title}
              />
              <div className="article-meta">
                <span>{post.category}</span>
                <span>{formatDate(post.published_at)}</span>
              </div>
              <h2>{post.title}</h2>
              <p className="detail-summary">{post.summary}</p>

              {post.source_name && (
                <p className="detail-note">Source: {post.source_name}</p>
              )}
              {post.editorial_note && (
                <p className="detail-note">{post.editorial_note}</p>
              )}
              {post.verification_status === "unconfirmed" && (
                <p className="detail-note warning">
                  This information has not yet been independently confirmed.
                </p>
              )}
            </article>
          )
        ) : visiblePosts.length === 0 ? (
          <div className="status">No Kyllang posts have been published yet.</div>
        ) : (
          <>
            <div className="results-line">
              Showing {visiblePosts.length.toLocaleString("en-IN")} of{" "}
              {posts.length.toLocaleString("en-IN")} articles
            </div>

            <div className="stories-grid">
              {visiblePosts.map((item) => {
                const expanded = expandedPostId === item.id;

                return (
                  <article className={`story-card${expanded ? " expanded" : ""}`} key={item.id}>
                    <div className="story-image">
                      <img
                        src={item.image_url || "/news-fallback.svg"}
                        alt=""
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.src = "/news-fallback.svg";
                        }}
                      />
                    </div>

                    <div className="story-body">
                      <div className="article-meta">
                        <span>{item.category || "NEWS"}</span>
                        <span>{formatDate(item.published_at)}</span>
                      </div>

                      <h3>{item.title}</h3>

                      <button
                        type="button"
                        className="card-read"
                        aria-expanded={expanded}
                        onClick={() =>
                          setExpandedPostId(expanded ? null : item.id)
                        }
                      >
                        {expanded ? "Close story −" : "Read story +"}
                      </button>

                      {expanded && (
                        <div className="expanded-story">
                          <p>{item.summary}</p>

                          {item.source_name && (
                            <p className="detail-note">
                              Source: {item.source_name}
                            </p>
                          )}
                          {item.editorial_note && (
                            <p className="detail-note">
                              {item.editorial_note}
                            </p>
                          )}
                          {item.verification_status === "unconfirmed" && (
                            <p className="detail-note warning">
                              This information has not yet been independently confirmed.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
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
          className="archive-refresh-control"
          aria-label="Refresh Kyllang archive"
          title="Refresh Kyllang stories"
          onClick={() => window.location.reload()}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 11a8 8 0 0 0-14.9-4M4 4v4h4M4 13a8 8 0 0 0 14.9 4M20 20v-4h-4" />
          </svg>
          <span>Refresh</span>
        </button>
      </footer>

      <style>{`
        * { box-sizing: border-box; }

        .newspaper {
          min-height: 100vh;
          background: #FFF9F0;
          color: #292B32;
          font-family: Arial, Helvetica, sans-serif;
          padding: 0 24px 24px;
        }

        .topbar {
          max-width: 1180px;
          height: 60px;
          margin: auto;
          display: flex;
          align-items: center;
          border-bottom: 1px solid #E9E3DA;
        }

        .back-link {
          display: inline-flex;
          align-items: center;
          text-decoration: none;
        }

        .publisher-brand-wordmark {
          display: block;
          width: auto;
          max-width: 150px;
          max-height: 38px;
          object-fit: contain;
        }

        .masthead {
          max-width: 1180px;
          margin: auto;
          padding: 38px 0 22px;
          border-bottom: 1px solid #E9E3DA;
        }

        .masthead h1 {
          margin: 0;
          color: #292B32;
          font-size: clamp(34px, 6vw, 58px);
          line-height: 1.05;
          font-weight: 900;
          letter-spacing: -.055em;
        }

        .masthead h1 span { color: #B94E32; }

        .masthead-description {
          margin: 10px 0 0;
          color: #626B74;
          font-size: 14px;
        }

        .masthead-bottom {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          margin-top: 25px;
          color: #737B83;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: .08em;
        }

        .categories {
          display: flex;
          gap: 8px;
          overflow-x: auto;
          padding: 20px 0 2px;
          scrollbar-width: none;
        }

        .categories::-webkit-scrollbar { display: none; }

        .categories button {
          flex: 0 0 auto;
          border: 1px solid #E9E3DA;
          border-radius: 30px;
          padding: 9px 15px;
          background: #fff;
          color: #555B64;
          font-size: 11px;
          font-weight: 750;
          cursor: pointer;
        }

        .categories button.selected {
          background: #B94E32;
          border-color: #B94E32;
          color: #fff;
        }

        .archive {
          max-width: 1180px;
          margin: 0 auto;
          padding: 30px 0 55px;
        }

        .archive-heading h2 {
          margin: 7px 0 0;
          color: #292B32;
          font-size: 28px;
          font-weight: 850;
          letter-spacing: -.04em;
        }

        .eyebrow {
          color: #B94E32;
          font-size: 10px;
          font-weight: 850;
          letter-spacing: .1em;
        }

        .results-line {
          padding: 15px 0;
          color: #737B83;
          font-size: 11px;
        }

        .stories-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 22px;
        }

        .story-card {
          min-width: 0;
          overflow: hidden;
          background: #fff;
          border: 1px solid #E9E3DA;
          border-radius: 16px;
          box-shadow: 0 8px 26px rgba(41,43,50,.055);
        }

        .story-image {
          display: block;
          overflow: hidden;
          aspect-ratio: 16 / 9;
          background: #EAF4FA;
        }

        .story-image img {
          width: 100%;
          height: 100%;
          display: block;
          object-fit: cover;
        }

        .story-body { padding: 17px; }

        .article-meta {
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
          color: #737B83;
          font-size: 10px;
          font-weight: 750;
        }

        .article-meta span:first-child { color: #287FAE; }

        .story-card h3 {
          margin: 12px 0 0;
          color: #292B32;
          font-size: 18px;
          line-height: 1.3;
          font-weight: 850;
          letter-spacing: -.025em;
        }

        .card-read {
          display: inline-block;
          margin-top: 16px;
          padding: 0;
          border: 0;
          background: transparent;
          color: #B94E32;
          font: inherit;
          font-size: 11px;
          font-weight: 850;
          cursor: pointer;
        }

        .expanded-story {
          margin-top: 14px;
          padding-top: 13px;
          border-top: 1px solid #E9E3DA;
        }

        .expanded-story p {
          margin: 0 0 10px;
          color: #626B74;
          font-size: 13px;
          line-height: 1.7;
        }

        .detail-note {
          padding: 10px 12px;
          border-left: 3px solid #B94E32;
          background: #FFF9F0;
          color: #626B74 !important;
          font-size: 11px !important;
        }

        .detail-note.warning { border-color: #E5A84B; }

        .status {
          padding: 55px 20px;
          text-align: center;
          color: #626B74;
          background: #fff;
          border: 1px solid #E9E3DA;
          border-radius: 14px;
        }

        .status.error { color: #B94E32; }

        .archive-footer {
          max-width: 1180px;
          margin: 0 auto;
          padding: 18px 0;
          display: flex;
          align-items: center;
          justify-content: space-between;
          border-top: 1px solid #E9E3DA;
          color: #737B83;
        }

        .archive-home-button {
          width: 36px;
          height: 36px;
          display: grid;
          place-items: center;
          border: 1px solid #E9E3DA;
          border-radius: 50%;
          color: #B94E32;
        }

        .archive-home-button svg,
        .archive-refresh-control svg {
          width: 17px;
          height: 17px;
          fill: none;
          stroke: currentColor;
          stroke-width: 1.8;
          stroke-linecap: round;
          stroke-linejoin: round;
        }

        .archive-refresh-control {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          border: 0;
          background: transparent;
          color: #B94E32;
          font-size: 11px;
          font-weight: 800;
          cursor: pointer;
        }

        .kyllang-detail {
          max-width: 820px;
          margin: 0 auto;
          padding: 25px 0;
        }

        .kyllang-back {
          display: inline-block;
          margin-bottom: 18px;
          color: #B94E32;
          text-decoration: none;
          font-size: 12px;
          font-weight: 800;
        }

        .detail-image {
          display: block;
          width: 100%;
          max-height: 460px;
          object-fit: cover;
          border-radius: 14px;
          margin-bottom: 20px;
        }

        .kyllang-detail h2 {
          font-size: clamp(26px, 5vw, 42px);
          line-height: 1.2;
        }

        .detail-summary {
          color: #626B74;
          font-size: 17px;
          line-height: 1.7;
        }

        @media (max-width: 760px) {
          .newspaper { padding-left: 16px; padding-right: 16px; }
          .stories-grid { grid-template-columns: 1fr; gap: 12px; }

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
          .story-card h3 { margin-top: 9px; font-size: 15px; line-height: 1.35; }
          .article-meta { font-size: 8px; gap: 7px; }
          .card-read { margin-top: 10px; font-size: 10px; }
        }

        @media (max-width: 380px) {
          .newspaper { padding-left: 12px; padding-right: 12px; }
          .story-card { grid-template-columns: 96px minmax(0, 1fr); }
          .story-image { min-height: 96px; }
          .story-body { padding: 10px; }
          .story-card h3 { font-size: 14px; }
        }

        /* Match Shillong Times header and footer */
        .newspaper {
          height: 100vh; height: 100dvh; min-height: 0;
          display: flex; flex-direction: column; overflow: hidden;
          padding: 0 16px env(safe-area-inset-bottom);
        }
        .topbar {
          flex: 0 0 auto; width: 100%; max-width: 720px;
          height: auto; min-height: 43px; margin: 0;
          padding: 2px 3px 5px; border: 0;
        }
        .publisher-brand-wordmark {
          flex-shrink: 0; width: 220px; max-width: none;
          height: auto; max-height: 50px; object-position: left center;
        }
        .masthead { flex: 0 0 auto; width: 100%; padding: 18px 0 10px; }
        .masthead h1 { font-size: 22px; letter-spacing: -1.2px; }
        .masthead-bottom { margin-top: 8px; }
        .categories { padding-top: 10px; }
        .archive {
          flex: 1; width: 100%; min-height: 0;
          overflow-y: auto; padding: 15px 0 24px;
        }
        .archive-footer {
          flex: 0 0 48px; width: 100%; max-width: 720px;
          min-height: 48px; margin: 0 auto; padding: 2px 0 0;
          justify-content: center; gap: 12px;
        }
        .archive-home-button {
          width: 34px; height: 30px; padding: 5px;
          border: 0; border-radius: 9px;
        }
        .archive-home-button svg,
        .archive-refresh-control svg { width: 19px; height: 19px; }
        .archive-refresh-control {
          flex-direction: column; justify-content: center;
          gap: 2px; width: 48px; height: 42px; padding: 3px;
        }
        .archive-refresh-control span { font-size: 8px; line-height: 1; }

        /* Keep header and footer fixed; scroll only the archive */
        .newspaper {
          height: 100vh;
          height: 100dvh;
          min-height: 0;
          display: flex;
          flex-direction: column;
          overflow: hidden;
        }

        .topbar,
        .masthead,
        .archive-footer {
          flex-shrink: 0;
        }

        .archive {
          flex: 1 1 auto;
          min-height: 0;
          overflow-y: auto;
          overscroll-behavior: contain;
          -webkit-overflow-scrolling: touch;
        }

        /* Expanded article reading layout */
        .story-card.expanded {
          grid-column: 1 / -1;
          display: block;
          width: 100%;
        }

        .story-card.expanded .story-image {
          width: 100%;
          aspect-ratio: 16 / 9;
          min-height: 0;
        }

        .story-card.expanded .story-body {
          padding: 20px;
        }

        .story-card.expanded h3 {
          font-size: clamp(22px, 3vw, 30px);
          line-height: 1.3;
          letter-spacing: -.035em;
          margin-top: 14px;
        }

        .story-card.expanded .card-read {
          margin-top: 18px;
        }

        .story-card.expanded .expanded-story {
          max-width: 760px;
          margin-top: 20px;
          padding-top: 18px;
        }

        .story-card.expanded .expanded-story p {
          color: #343943;
          font-size: 17px;
          line-height: 1.75;
          margin: 0 0 18px;
          overflow-wrap: anywhere;
        }

        .story-card.expanded .expanded-story .detail-note {
          font-size: 12px !important;
          line-height: 1.6;
          margin-top: 18px;
        }

        @media (max-width: 760px) {
          .story-card.expanded {
            display: block;
          }

          .story-card.expanded .story-body {
            padding: 18px;
          }

          .story-card.expanded h3 {
            font-size: 23px;
            line-height: 1.35;
          }

          .story-card.expanded .expanded-story p {
            font-size: 17px;
            line-height: 1.75;
          }
        }
      `}</style>
    </main>
  );

}
