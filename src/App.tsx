import { useState } from "react";

type NewsItem = {
  title: string;
  summary: string;
  image: string;
  link: string;
  source: string;
  date: string;
};

const dummyNews: NewsItem[] = [
  {
    title: "Meghalaya CM launches new rural scheme",
    summary:
      "The Chief Minister of Meghalaya launched a new rural development scheme aimed at improving infrastructure and employment opportunities in remote areas.",
    image:
      "https://images.unsplash.com/photo-1581090700227-1e37b190418e",
    link: "https://example.com/article-1",
    source: "The Shillong Times",
    date: "21 Dec 2025",
  },
  {
    title: "Heavy rainfall alert issued in East Khasi Hills",
    summary:
      "The meteorological department has issued a heavy rainfall warning for East Khasi Hills district. Residents are advised to remain cautious.",
    image:
      "https://images.unsplash.com/photo-1501594907352-04cda38ebc29",
    link: "https://example.com/article-2",
    source: "Meghalaya Today",
    date: "20 Dec 2025",
  },
  {
    title: "Shillong tourism sees winter boost",
    summary:
      "Shillong experiences a surge in tourist arrivals this winter season, with hotels and local businesses reporting increased activity.",
    image:
      "https://images.unsplash.com/photo-1528909514045-2fa4ac7a08ba",
    link: "https://example.com/article-3",
    source: "Northeast Now",
    date: "19 Dec 2025",
  },
];

export default function App() {
  const [index, setIndex] = useState(0);
  const [startX, setStartX] = useState(0);
  const [direction, setDirection] = useState<"left" | "right">("left");

  const news = dummyNews[index];

  function handleTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    setStartX(e.touches[0].clientX);
  }

  function handleTouchEnd(e: React.TouchEvent<HTMLDivElement>) {
    const endX = e.changedTouches[0].clientX;
    const diff = startX - endX;

    // swipe left → next
    if (diff > 60 && index < dummyNews.length - 1) {
      setDirection("left");
      setIndex(index + 1);
    }

    // swipe right → previous
    if (diff < -60 && index > 0) {
      setDirection("right");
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
          maxWidth: "680px",
          width: "94%",
          background: "rgba(0,0,0,0.65)",
          borderRadius: "22px",
          overflow: "hidden",
          boxShadow: "0 20px 40px rgba(0,0,0,0.45)",
          animation: `${
            direction === "left" ? "slideLeft" : "slideRight"
          } 0.4s ease-out`,
          backdropFilter: "blur(8px)",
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

        {/* Source & Date */}
        <div
          style={{
            padding: "10px 16px",
            fontSize: "12px",
            color: "#9ca3af",
            display: "flex",
            justifyContent: "space-between",
            background: "rgba(0,0,0,0.7)",
          }}
        >
          <span>{news.source}</span>
          <span>{news.date}</span>
        </div>

        {/* Content */}
        <div style={{ padding: "22px" }}>
          <h2
            style={{
              marginBottom: "14px",
              fontSize: "22px",
              fontWeight: 600,
            }}
          >
            {news.title}
          </h2>

          <p
            style={{
              fontSize: "16px",
              lineHeight: "1.65",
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
              color: "#60a5fa",
              fontSize: "14px",
              textDecoration: "none",
            }}
          >
            Read full article →
          </a>

          <div
            style={{
              marginTop: "22px",
              fontSize: "12px",
              color: "#9ca3af",
            }}
          >
            Swipe left ⬅️ • Swipe right ➡️
          </div>
        </div>
      </div>

      <style>
        {`
          @keyframes slideLeft {
            from {
              transform: translateX(80px);
              opacity: 0;
            }
            to {
              transform: translateX(0);
              opacity: 1;
            }
          }

          @keyframes slideRight {
            from {
              transform: translateX(-80px);
              opacity: 0;
            }
            to {
              transform: translateX(0);
              opacity: 1;
            }
          }
        `}
      </style>
    </div>
  );
}
