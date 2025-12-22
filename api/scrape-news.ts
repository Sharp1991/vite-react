// api/scrape-news.ts

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import * as cheerio from "cheerio";
import OpenAI from "openai";
import fetch from "node-fetch";

// ----------------------
// ENV VALIDATION
// ----------------------
if (
  !process.env.SUPABASE_URL ||
  !process.env.SUPABASE_ANON_KEY ||
  !process.env.OPENAI_API_KEY
) {
  throw new Error("❌ Missing required environment variables");
}

// ----------------------
// CLIENTS
// ----------------------
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY
);

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// ----------------------
// CONSTANTS
// ----------------------
const SOURCE_URL = "https://theshillongtimes.com";
const MAX_ARTICLES = 5;

// ----------------------
// HANDLER
// ----------------------
export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  try {
    console.log("🚀 Scraper started");

    // 1️⃣ Fetch homepage
    const homepageRes = await fetch(SOURCE_URL, {
      headers: { "User-Agent": "Mozilla/5.0" },
    });

    if (!homepageRes.ok) {
      throw new Error(`Homepage fetch failed: ${homepageRes.status}`);
    }

    const homepageHtml = await homepageRes.text();
    const $ = cheerio.load(homepageHtml);

    // 2️⃣ Extract article links (limit 5)
    const articles: any[] = [];

    $("article h3 a")
      .slice(0, MAX_ARTICLES)
      .each((_, el) => {
        const title = $(el).text().trim();
        let link = $(el).attr("href");

        if (!title || !link) return;

        if (!link.startsWith("http")) {
          link = `${SOURCE_URL}${link}`;
        }

        articles.push({
          title,
          link,
          source: "theshillongtimes.com",
          category: "General",
          language: "en",
          published_at: new Date().toISOString(),
          image: "",
          summary: "",
        });
      });

    console.log(`📰 Found ${articles.length} articles`);

    let inserted = 0;
    const errors: string[] = [];

    // 3️⃣ Process articles one-by-one
    for (const article of articles) {
      try {
        console.log(`➡️ Processing: ${article.link}`);

        const articleRes = await fetch(article.link);
        if (!articleRes.ok) {
          throw new Error(`Article fetch failed: ${articleRes.status}`);
        }

        const articleHtml = await articleRes.text();
        const $$ = cheerio.load(articleHtml);

        // 🖼️ Image
        let image =
          $$('meta[property="og:image"]').attr("content") ||
          $$("article img").first().attr("src") ||
          "";

        if (image && image.startsWith("/")) {
          image = `${SOURCE_URL}${image}`;
        }

        article.image = image;

        // 📝 Article text
        const text =
          $$('meta[property="og:description"]').attr("content") ||
          $$("article p")
            .map((_, p) => $$(p).text())
            .get()
            .join(" ");

        // 🤖 AI Summary
        let summary = "No summary available";

        if (text && text.length > 100) {
          const ai = await openai.chat.completions.create({
            model: "gpt-4o-mini",
            messages: [
              {
                role: "user",
                content: `Write a concise single-paragraph news summary (max 200 words):\n\n${text}`,
              },
            ],
            temperature: 0.6,
            max_tokens: 300,
          });

          summary = ai.choices[0]?.message?.content?.trim() || summary;
        }

        article.summary = summary;

        // 4️⃣ UPSERT into Supabase
        const { error } = await supabase
          .from("news")
          .upsert(
            {
              title: article.title || "",
              summary: article.summary || "",
              link: article.link || "",
              image: article.image || "",
              source: article.source,
              published_at: article.published_at,
              category: article.category,
              language: article.language,
            },
            {
              onConflict: "link",
              defaultToNull: false,
            }
          );

        if (error) {
          console.error("❌ Supabase error:", error);
          errors.push(`${article.title}: ${error.message}`);
        } else {
          inserted++;
          console.log(`✅ Inserted: ${article.title}`);
        }
      } catch (err: any) {
        console.error("❌ Article failed:", err.message);
        errors.push(`${article.title}: ${err.message}`);
      }
    }

    // 5️⃣ Final response
    return res.status(200).json({
      success: true,
      processed: articles.length,
      inserted,
      errors: errors.length ? errors : undefined,
    });
  } catch (err: any) {
    console.error("🔥 Scraper crashed:", err);
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
}
