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

function setSeo(title: string, description: string, url: string, image?: string) {
  document.title = title;
  setMeta("description", description);
  setMeta("og:type", "article", true);
  setMeta("og:site_name", SITE_NAME, true);
  setMeta("og:title", title, true);
  setMeta("og:description", description, true);
  setMeta("og:url", url, true);
  setMeta("twitter:card", "summary_large_image");

  if (image) {
    setMeta("og:image", image, true);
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
      setSeo(`${post.title} | KYLLANG`, post.summary, url, post.image_url ?? undefined);

      const schema = {
        "@context": "https://schema.org",
        "@type": "NewsArticle",
        headline: post.title,
        description: post.summary,
        image: post.image_url ? [post.image_url] : undefined,
        datePublished: post.published_at ?? undefined,
        publisher: {
          "@type": "Organization",
          name: SITE_NAME,
          url: baseUrl,
        },
        mainEntityOfPage: url,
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

  return (
    <main className="kyllang-page">
      <header className="kyllang-header">
        <a href="/" className="kyllang-brand">KYLLANG</a>
        <a href="/" className="kyllang-home-link">Main news feed</a>
      </header>

      <section className="kyllang-intro">
        <p className="kyllang-eyebrow">MEGHALAYA · THE HILLS · THE PEOPLE</p>
        <h1>{slug ? "Kyllang" : "Short news. Local voices."}</h1>
        <p>{SITE_DESCRIPTION}</p>
      </section>

      {loading ? (
        <p className="kyllang-message">Loading Kyllang...</p>
      ) : error ? (
        <p className="kyllang-message">{error}</p>
      ) : slug ? (
        !post ? (
          <p className="kyllang-message">This Kyllang post could not be found.</p>
        ) : (
          <article className="kyllang-article">
            <a className="kyllang-back" href="/kyllang">← All Kyllang posts</a>
            {post.image_url && (
              <img className="kyllang-hero" src={post.image_url} alt={post.title} />
            )}
            <div className="kyllang-meta">
              <span>{post.category}</span>
              <span>{formatDate(post.published_at)}</span>
            </div>
            <h1>{post.title}</h1>
            <p className="kyllang-summary">{post.summary}</p>
            {post.source_name && (
              <p className="kyllang-source">Source: {post.source_name}</p>
            )}
            {post.editorial_note && (
              <p className="kyllang-note">{post.editorial_note}</p>
            )}
            {post.verification_status === "unconfirmed" && (
              <p className="kyllang-warning">
                This information has not yet been independently confirmed.
              </p>
            )}
          </article>
        )
      ) : posts.length === 0 ? (
        <p className="kyllang-message">No Kyllang posts have been published yet.</p>
      ) : (
        <section className="kyllang-grid">
          {posts.map((item) => (
            <a className="kyllang-card" href={`/kyllang/${encodeURIComponent(item.slug)}`} key={item.id}>
              {item.image_url ? (
                <img src={item.image_url} alt={item.title} loading="lazy" />
              ) : (
                <div className="kyllang-image-placeholder">KYLLANG</div>
              )}
              <div className="kyllang-card-body">
                <span className="kyllang-category">{item.category}</span>
                <h2>{item.title}</h2>
                <p>{item.summary}</p>
                <span className="kyllang-date">{formatDate(item.published_at)}</span>
              </div>
            </a>
          ))}
        </section>
      )}

      <footer className="kyllang-footer">
        KYLLANG · News and updates from Meghalaya
      </footer>

      <style>{`
        .kyllang-page {
          min-height: 100vh;
          overflow-y: auto;
          background: #F7F5EF;
          color: #29272D;
          padding: 0 20px 45px;
          font-family: Arial, Helvetica, sans-serif;
        }
        .kyllang-header {
          max-width: 920px;
          margin: auto;
          min-height: 65px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          border-bottom: 1px solid #E8E2D9;
        }
        .kyllang-brand {
          color: #45364B;
          font-size: 22px;
          font-weight: 900;
          letter-spacing: 1.5px;
          text-decoration: none;
        }
        .kyllang-home-link, .kyllang-back {
          color: #8A4B40;
          font-size: 13px;
          font-weight: 700;
          text-decoration: none;
        }
        .kyllang-intro, .kyllang-grid, .kyllang-article {
          max-width: 920px;
          margin: auto;
        }
        .kyllang-intro { padding: 38px 0 24px; }
        .kyllang-eyebrow, .kyllang-category {
          color: #A45C4E;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 1.3px;
          text-transform: uppercase;
        }
        .kyllang-intro h1 {
          margin: 10px 0;
          font-size: clamp(30px, 6vw, 48px);
          letter-spacing: -1.5px;
        }
        .kyllang-intro > p:last-child {
          color: #716D70;
          line-height: 1.6;
        }
        .kyllang-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 18px;
        }
        .kyllang-card {
          overflow: hidden;
          border: 1px solid #E8E2D9;
          border-radius: 15px;
          background: white;
          color: inherit;
          text-decoration: none;
        }
        .kyllang-card img, .kyllang-image-placeholder {
          width: 100%;
          aspect-ratio: 16 / 9;
          object-fit: cover;
          display: block;
        }
        .kyllang-image-placeholder {
          display: grid;
          place-items: center;
          background: #EAE5DC;
          color: #8A4B40;
          font-weight: 900;
          letter-spacing: 2px;
        }
        .kyllang-card-body { padding: 16px; }
        .kyllang-card h2 {
          margin: 8px 0;
          font-size: 19px;
          line-height: 1.35;
        }
        .kyllang-card p, .kyllang-summary {
          color: #625E62;
          line-height: 1.65;
        }
        .kyllang-date { color: #898388; font-size: 11px; }
        .kyllang-article { padding-top: 25px; }
        .kyllang-hero {
          display: block;
          width: 100%;
          max-height: 460px;
          object-fit: cover;
          border-radius: 15px;
          margin: 22px 0;
        }
        .kyllang-meta {
          display: flex;
          gap: 15px;
          color: #8A4B40;
          font-size: 12px;
          font-weight: 700;
        }
        .kyllang-article h1 {
          font-size: clamp(27px, 5vw, 42px);
          line-height: 1.2;
        }
        .kyllang-summary { font-size: 18px; }
        .kyllang-source, .kyllang-note, .kyllang-warning {
          padding: 12px 15px;
          border-left: 3px solid #D96C5F;
          background: white;
          color: #625E62;
          font-size: 13px;
        }
        .kyllang-warning { border-color: #E5A84B; }
        .kyllang-message {
          max-width: 920px;
          margin: 35px auto;
          color: #716D70;
        }
        .kyllang-footer {
          max-width: 920px;
          margin: 50px auto 0;
          padding-top: 18px;
          border-top: 1px solid #E8E2D9;
          color: #898388;
          font-size: 11px;
        }
        @media (max-width: 600px) {
          .kyllang-page { padding-left: 15px; padding-right: 15px; }
          .kyllang-grid { grid-template-columns: 1fr; gap: 13px; }
          .kyllang-intro { padding-top: 28px; }
        }
      `}</style>
    </main>
  );
}
