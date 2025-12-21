import { useState } from "react";

type NewsItem = {
  title: string;
  summary: string;
  image: string;
  link: string;
};

const dummyNews: NewsItem[] = [
  {
    title: "Meghalaya CM launches new rural scheme",
    summary:
      "The Chief Minister of Meghalaya launched a new rural development scheme aimed at improving infrastructure and employment opportunities in remote areas.",
    image:
      "https://images.unsplash.com/photo-1581090700227-1e37b190418e",
    link: "https://example.com/article-1",
  },
  {
    title: "Heavy rainfall alert issued in East Khasi Hills",
    summary:
      "The meteorological department has issued a heavy rainfall warning for East Khasi Hills district. Residents are advised to remain cautious.",
    image:
      "https://images.unsplash.com/photo-1501594907352-04cda38ebc29",
    link: "https://example.com/article-2",
  },
  {
    title: "Tourism in Shillong sees winter boost",
    summary:
      "Shillong experiences a surge in tourist arrivals this winter season, with hotels and local businesses reporting increased activity.",
    image:
      "https://images.unsplash.com/photo-1548013146-72479768bada",
    link: "https://example.com/article-3",
  },
];

export default function App() {
  const [index, setIndex] = useState<number>(0);
  const [touchStartY, setTouchStartY] = useState<number>(0);
  const [direction, setDirection] = useState<"up" | "down">("up");

  const news = dummyNews[index];

  function handleTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    setTouchStartY(e.touches[0].clientY);
  }

  function handleTouchEnd(e: React.TouchEvent<HTMLDivElement>) {
    const touchEndY = e.changedTouches[0].clientY;
    const diff = touchStartY - touchEndY;

    if (diff > 50 && index < dummyNews.length - 1) {
      setDirection("up");
      setIndex(index + 1);
    }

    if (diff < -50 && index > 0) {
      setDirection("down");
      setIndex(index - 1);
    }
  }

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      style={{
        height: "100vh",
        width: "100vw",
        background:
          "linear-gradient(180deg, #0f2027, #203a43, #2c5364)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        color: "#fff",
      }}
    >
      <div
        key={index}
        style={{
          maxWidth: "640px",
          width: "92%",
          background: "rgba(0,0,0,0.7)",
          borderRadius: "20px",
          boxShadow: "0 20px 40px rgba(0,0,0,0.4)",
          animation: `${
            direction === "up" ? "slideUp" : "slideDown"
          } 0.35s ease`,
          overflow: "hidden",
        }}
      >
        {/* Image */}
        <img
          src={news.image}
          alt={news.title}
          style={{
            width: "100%",
            height: "220px",
            objectFit: "cover",
          }}
        />

        {/* Content */}
        <div style={{ padding: "24px", textAlign: "center" }}>
          <h2
            style={{
              marginBottom: "12px",
              fontSize: "22px",
              fontWeight: 600,
            }}
          >
            {news.title}
          </h2>

          <p
            style={{
              fontSize: "16px",
              lineHeight: "1.6",
              color: "#d1d5db",
            }}
          >
            {news.summary}
          </p>

          {/* Read more */}
          <a
            href={news.link}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-block",
              marginTop: "20px",
              padding: "10px 18px",
              borderRadius: "999px",
              background: "#2563eb",
              color: "#fff",
              textDecoration: "none",
              fontSize: "14px",
              fontWeight: 500,
            }}
          >
            Read full article →
          </a>

          <div
            style={{
              marginTop: "20px",
              fontSize: "12px",
              color: "#9ca3af",
            }}
          >
            Swipe up ⬆️ • Swipe down ⬇️
          </div>
        </div>
      </div>

      <style>
        {`
          @keyframes slideUp {
            from {
              transform: translateY(60px);
              opacity: 0;
            }
            to {
              transform: translateY(0);
              opacity: 1;
            }
          }

          @keyframes slideDown {
            from {
              transform: translateY(-60px);
              opacity: 0;
            }
            to {
              transform: translateY(0);
              opacity: 1;
            }
          }
        `}
      </style>
    </div>
  );
}
