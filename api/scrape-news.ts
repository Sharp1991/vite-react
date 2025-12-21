import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import * as cheerio from "cheerio";

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_KEY!
);

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  try {
    // 1️⃣ Fetch news page
    const response = await fetch("https://theshillongtimes.com/");
    const html = await response.text();

    // 2️⃣ Load HTML
    const $ = cheerio.load(html);

    const articles: any[] = [];

    // 3️⃣ Parse articles (basic selectors)
    $("article").each((_, el) => {
      const title = $(el).find("h3, h2").first().text().trim();
      const link = $(el).find("a").first().attr("href");
      const image =
        $(el).find("img").first().attr("src") || null;

      if (!title || !link) return;

      articles.push({
        title,
        link: link.startsWith("http")
          ? link
          : `https://theshillongtimes.com${link}`,
        image,
        source: "Shillong Times",
        published_at: new Date().toISOString(),
      });
    });

    // 4️⃣ Insert into Supabase (ignore duplicates)
    for (const article of articles) {
      await supabase
        .from("news")
        .upsert(article, { onConflict: "link" });
    }

    return res.status(200).json({
      success: true,
      inserted: articles.length,
    });
  } catch (error: any) {
    console.error(error);
    return res.status(500).json({
      error: "Scraping failed",
      details: error.message,
    });
  }
}
