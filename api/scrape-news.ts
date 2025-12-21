import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import * as cheerio from "cheerio";

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_ANON_KEY!
);

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  // Set response timeout
  res.setTimeout(10000, () => {
    return res.status(408).json({ error: "Request timeout" });
  });

  try {
    // 1️⃣ Fetch with headers
    const response = await fetch("https://theshillongtimes.com/", {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
        "Accept-Encoding": "gzip, deflate, br",
        "Connection": "keep-alive",
      }
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch: ${response.status} ${response.statusText}`);
    }

    const html = await response.text();
    const $ = cheerio.load(html);

    const articles: any[] = [];

    // 2️⃣ Try multiple selectors
    const selectors = [
      "article",
      ".td_module_wrap",
      ".post",
      ".tdb_module_loop",
      ".td-block-span6"
    ];

    selectors.forEach(selector => {
      $(selector).each((_, el) => {
        const $el = $(el);
        
        // Try different title selectors
        const title = $el.find(".entry-title, .td-module-title, h3 a, h2 a").text().trim();
        
        // Try different link selectors
        let link = $el.find("a").first().attr("href");
        
        // Try different image selectors (including lazy loading)
        const image = 
          $el.find("img").attr("data-src") ||
          $el.find("img").attr("data-lazy-src") ||
          $el.find("img").attr("src");

        if (!title || !link) return;

        // Ensure absolute URL
        if (link && !link.startsWith("http")) {
          link = `https://theshillongtimes.com${link.startsWith("/") ? link : "/" + link}`;
        }

        // Avoid duplicates in this run
        if (!articles.some(a => a.link === link)) {
          articles.push({
            title,
            link,
            image,
            source: "Shillong Times",
            published_at: new Date().toISOString(),
          });
        }
      });
    });

    console.log(`Found ${articles.length} articles`);

    // 3️⃣ Insert into Supabase
    if (articles.length > 0) {
      const { error } = await supabase
        .from("news")
        .upsert(articles, { onConflict: "link" });

      if (error) {
        console.error("Supabase error:", error);
      }
    }

    return res.status(200).json({
      success: true,
      count: articles.length,
      articles: articles.slice(0, 5) // Return first 5 for debugging
    });

  } catch (error: any) {
    console.error("Scraping error:", error);
    return res.status(500).json({
      error: "Scraping failed",
      details: error.message,
      stack: process.env.NODE_ENV === "development" ? error.stack : undefined
    });
  }
}
