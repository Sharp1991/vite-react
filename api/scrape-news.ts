// File: /api/scrape-news.ts
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import fetch from "node-fetch";
import * as cheerio from "cheerio";
import OpenAI from "openai";

// Connect Supabase
const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_ANON_KEY!
);

// OpenAI client
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

const HOME_URL = "https://theshillongtimes.com/";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const homepage = await fetch(HOME_URL);
    const html = await homepage.text();
    const $ = cheerio.load(html);

    const articles: { title: string; link: string; image: string; published_at: string }[] = [];

    // 1️⃣ Collect first 5 article links
    $("h3 a").each((i, el) => {
      if (articles.length >= 5) return false; // stop at 5
      let link = $(el).attr("href");
      const title = $(el).text().trim();
      if (!link || !title) return;

      if (!link.startsWith("http")) link = `https://theshillongtimes.com${link}`;
      articles.push({ title, link, image: "", published_at: new Date().toISOString() });
    });

    let insertedCount = 0;

    // 2️⃣ Fetch each article and generate summary
    for (const article of articles) {
      try {
        const page = await fetch(article.link);
        const pageHtml = await page.text();
        const $$ = cheerio.load(pageHtml);

        // Extract image
        const image =
          $$("meta[property='og:image']").attr("content") ||
          $$("article img").first().attr("src") ||
          "";
        article.image = image;

        // Extract text for AI summary
        const text =
          $$("meta[property='og:description']").attr("content") ||
          $$("article p").map((i, el) => $$(el).text()).get().join(" ");

        // Generate AI summary
        const summaryResponse = await openai.chat.completions.create({
          model: "gpt-4o-mini",
          messages: [
            { role: "user", content: `Write a concise 1-paragraph summary of this article:\n\n${text}` }
          ],
          temperature: 0.7,
        });

        const summary = summaryResponse.choices[0].message.content;

        // Insert into Supabase
        const { error } = await supabase.from("news_summaries").upsert(
          {
            title: article.title,
            link: article.link,
            image: article.image,
            published_at: article.published_at,
            summary,
          },
          { onConflict: ["link"] }
        );

        if (!error) insertedCount++;
      } catch (err) {
        console.error("Article error:", article.link, err);
      }
    }

    res.status(200).json({
      message: `Processed ${articles.length} articles. Inserted/Updated: ${insertedCount}`,
    });
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ message: "Server error", error: err.message });
  }
}
