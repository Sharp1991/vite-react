// File: /api/scrape-news.ts
import { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import fetch from "node-fetch";
import * as cheerio from "cheerio";
import OpenAI from "openai";

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_ANON_KEY!
);

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY!
});

const HOME_URL = "https://theshillongtimes.com/";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    // 1️⃣ Fetch homepage HTML
    const homepage = await fetch(HOME_URL, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (!homepage.ok) throw new Error("Failed to fetch homepage");
    const html = await homepage.text();
    const $ = cheerio.load(html);

    const articles: any[] = [];
    let count = 0;

    // 2️⃣ Extract article links and titles
    $("h3 a, h2 a, .td_module_title a").each((_, el) => {
      const title = $(el).text().trim();
      let link = $(el).attr("href");
      if (!title || !link) return;

      // Ensure absolute URL
      if (!link.startsWith("http")) link = `https://theshillongtimes.com${link}`;

      articles.push({ title, link });
    });

    // 3️⃣ Fetch each article for image, date, and summary
    for (const [i, article] of articles.entries()) {
      try {
        const pageResp = await fetch(article.link, { headers: { "User-Agent": "Mozilla/5.0" } });
        if (!pageResp.ok) continue;
        const pageHtml = await pageResp.text();
        const $$ = cheerio.load(pageHtml);

        // Extract image
        const image =
          $$('meta[property="og:image"]').attr("content") ||
          $$("article img").first().attr("src") ||
          "";

        // Extract published date
        const published_at =
          $$("time").attr("datetime") ||
          $$('meta[property="article:published_time"]').attr("content") ||
          new Date().toISOString();

        // Extract main text for AI summary
        const text =
          $$('meta[property="og:description"]').attr("content") ||
          $$("article p").map((i, el) => $$(el).text()).get().join(" ");

        // Generate AI summary (1 paragraph)
        let summary = "";
        try {
          const aiResp = await openai.chat.completions.create({
            model: "gpt-4o-mini",
            messages: [
              { role: "user", content: `Write a concise 1-paragraph summary:\n\n${text}` }
            ],
            temperature: 0.7
          });
          summary = aiResp.choices[0].message.content;
        } catch (err) {
          console.error("OpenAI summary failed:", err);
          summary = text.slice(0, 200) + "..."; // fallback
        }

        // Add numbering
        article.number = i + 1;
        article.image = image;
        article.published_at = published_at;
        article.summary = summary;
        article.source = "Shillong Times";

        // Upsert to Supabase
        const { error } = await supabase
          .from("news_summaries")
          .upsert(article, { onConflict: ["link"] });

        if (error) console.error("Supabase upsert error:", error);
      } catch (err) {
        console.error("Article fetch error:", article.link, err);
      }
    }

    res.status(200).json({
      success: true,
      count: articles.length,
      articles: articles.slice(0, 10) // return first 10 for debugging
    });
  } catch (err: any) {
    console.error("Scraper error:", err);
    res.status(500).json({ error: "Scraper failed", details: err.message });
  }
}
