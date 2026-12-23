import { useEffect, useState } from "react";

type NewsItem = {
  id: string;
  title: string;
  summary: string;
  image: string | null;
  link: string;
  source: string;
  published_at: string;
  category?: string;
};

export default function App() {
  const [newsList, setNewsList] = useState<NewsItem[]>([]);
  const [index, setIndex] = useState(0);
  const [startX, setStartX] = useState(0);
  const [direction, setDirection] = useState<"left" | "right">("left");
  const [loading, setLoading] = useState(true);

  // ✅ Fetch from API (NOT Supabase)
  useEffect(() => {
    async function fetchNews() {
      try {
        const res = await fetch("/api/get-news");
        const data = await res.json();
        setNewsList(data || []);
      } catch (err) {
        console.error("Failed to fetch news", err);
      } finally {
        setLoading(false);
      }
    }
    fetchNews();
  }, []);

  function handleTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    setStartX(e.touches[0].clientX);
  }

  function handleTouchEnd(e: React.TouchEvent<HTMLDivElement>) {
    const endX = e.changedTouches[0].clientX;
    const diff = startX - endX;

    if (diff > 60 && index < newsList.length - 1) {
      setDirection("left");
      setIndex(index + 1);
    }

    if (diff < -60 && index > 0) {
      setDirection("right");
      setIndex(index - 1);
    }
  }

  const news = newsList[index];

  if (loading || !news) {
    return (
      <div style={{
        height: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#000",
        color: "#fff"
      }}>
        Loading Meghalaya News…
      </div>
    );
  }

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      style={{
        height: "100vh",
        width: "100vw",
        background: "linear-gradient(180deg, #0f2027, #203a43, #2c5364)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        color: "#fff",
      }}
    >
      <div
        key={news.id}
        style={{
          maxWidth: "680px",
          width: "94%",
          background: "rgba(0,0,0,0.65)",
          borderRadius: "22px",
          overflow: "hidden",
          animation: `${direction === "left" ? "slideLeft" : "slideRight"} 0.35s ease`,
          boxShadow: "0 20px 40px rgba(0,0,0,0.45)",
        }}
      >
        <img
          src={news.image || "/news-fallback.svg"}
          onError={(e) => {
            (e.target as HTMLImageElement).src = "/news-fallback.svg";
          }}
          style={{
            width: "100%",
            height: "220px",
            objectFit: "cover",
          }}
        />

        <div style={{
          padding: "10px 16px",
          fontSize: "12px",
          color: "#9ca3af",
          display: "flex",
          justifyContent: "space-between",
          background: "rgba(0,0,0,0.7)",
        }}>
          <span>{news.source}</span>
          <span>{new Date(news.published_at).toDateString()}</span>
        </div>

        <div style={{ padding: "22px" }}>
          <h2 style={{ marginBottom: "14px", fontSize: "22px" }}>
            {news.title}
          </h2>

          <p style={{ fontSize: "16px", lineHeight: "1.65", color: "#d1d5db" }}>
            {news.summary}
          </p>

          {news.category && (
            <div style={{ marginTop: "10px", fontSize: "12px", color: "#aaa" }}>
              Category: {news.category}
            </div>
          )}

          <a
            href={news.link}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-block",
              marginTop: "20px",
              color: "#60a5fa",
              textDecoration: "none",
            }}
          >
            Read full article →
          </a>

          <div style={{ marginTop: "20px", fontSize: "12px", color: "#9ca3af" }}>
            Swipe left ⬅️ • Swipe right ➡️
          </div>
        </div>
      </div>

      <style>
        {`
          @keyframes slideLeft {
            from { transform: translateX(60px); opacity: 0; }
            to { transform: translateX(0); opacity: 1; }
          }
          @keyframes slideRight {
            from { transform: translateX(-60px); opacity: 0; }
            to { transform: translateX(0); opacity: 1; }
          }
        `}
      </style>
    </div>
  );
}
