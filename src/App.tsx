import { useState } from "react";

type NewsItem = {
  title: string;
  summary: string;
};

const dummyNews: NewsItem[] = [
  {
    title: "Meghalaya CM launches new rural scheme",
    summary:
      "The Chief Minister of Meghalaya launched a new rural development scheme aimed at improving infrastructure and employment opportunities in remote areas.",
  },
  {
    title: "Heavy rainfall alert issued in East Khasi Hills",
    summary:
      "The meteorological department has issued a heavy rainfall warning for East Khasi Hills district. Residents are advised to remain cautious.",
  },
  {
    title: "Tourism in Shillong sees winter boost",
    summary:
      "Shillong experiences a surge in tourist arrivals this winter season, with hotels and local businesses reporting increased activity.",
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
          background: "rgba(0,0,0,0.65)",
          borderRadius: "20px",
          padding: "28px",
          boxShadow: "0 20px 40px rgba(0,0,0,0.4)",
          textAlign: "center",
          animation: `${
            direction === "up" ? "slideUp" : "slideDown"
          } 0.35s ease`,
          backdropFilter: "blur(6px)",
        }}
      >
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

        <div
          style={{
            marginTop: "28px",
            fontSize: "12px",
            color: "#9ca3af",
          }}
        >
          Swipe up ⬆️ • Swipe down ⬇️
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
