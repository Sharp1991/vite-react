// api/scrape-news.ts
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import * as cheerio from "cheerio";
import OpenAI from "openai";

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
// HELPER FUNCTIONS
// ----------------------
function cleanText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function extractDateFromMeta($: cheerio.CheerioAPI): string | null {
  // Try multiple date meta tags
  const dateSelectors = [
    'meta[property="article:published_time"]',
    'meta[name="pubdate"]',
    'meta[name="publish-date"]',
    'time[datetime]',
    '.date-published',
    '.post-date'
  ];
  
  for (const selector of dateSelectors) {
    const dateAttr = $(selector).attr('content') || $(selector).attr('datetime') || $(selector).text();
    if (dateAttr) {
      return new Date(dateAttr).toISOString();
    }
  }
  
  return null;
}

// ----------------------
// MAIN HANDLER
// ----------------------
export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  try {
    console.log("🚀 Scraper started for The Shillong Times");

    // 1️⃣ Fetch homepage
    const homepageRes = await fetch(SOURCE_URL, {
      headers: { 
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      },
    });

    if (!homepageRes.ok) {
      throw new Error(`Homepage fetch failed: ${homepageRes.status} ${homepageRes.statusText}`);
    }

    const homepageHtml = await homepageRes.text();
    const $ = cheerio.load(homepageHtml);

    // 2️⃣ DEBUG: Check what we're seeing
    console.log("Page title:", $("title").text());
    console.log("Total h3 elements:", $("h3").length);
    console.log("Total h2 elements:", $("h2").length);

    // 3️⃣ Extract article links - USING YOUR ANALYSIS
    const articles: Array<{
      title: string;
      link: string;
      source: string;
      category: string;
      language: string;
      published_at: string;
      image: string;
      summary: string;
      raw_text?: string;
    }> = [];

    // Selector based on your analysis: h3 > a and h2 > a
    $("h3 a, h2 a").each((index, element) => {
      if (articles.length >= MAX_ARTICLES) return false;
      
      const title = cleanText($(element).text());
      let link = $(element).attr("href");
      
      // Skip if no title or link
      if (!title || !link || title.length < 10) return;
      
      // Make link absolute if relative
      if (!link.startsWith("http")) {
        link = link.startsWith("/") 
          ? `${SOURCE_URL}${link}`
          : `${SOURCE_URL}/${link}`;
      }
      
      // Skip non-article links (categories, tags, etc.)
      if (link.includes("/category/") || 
          link.includes("/tag/") || 
          link.includes("/author/") ||
          link.includes("/page/")) {
        return;
      }
      
      // Try to extract category from nearby elements
      let category = "General";
      const parentSection = $(element).closest("div, section");
      const possibleCategory = parentSection.find(".category, .cat, .section").first().text();
      if (possibleCategory) {
        category = cleanText(possibleCategory);
      }
      
      articles.push({
        title,
        link,
        source: "theshillongtimes.com",
        category,
        language: "en",
        published_at: new Date().toISOString(), // Will update with real date later
        image: "",
        summary: "",
      });
      
      console.log(`📰 Found: ${title.substring(0, 50)}...`);
      return true;
    });

    console.log(`✅ Extracted ${articles.length} articles`);

    let inserted = 0;
    const errors: string[] = [];

    // 4️⃣ Process each article
    for (const [index, article] of articles.entries()) {
      try {
        console.log(`\n--- Processing ${index + 1}/${articles.length}: ${article.title.substring(0, 60)}...`);
        
        const articleRes = await fetch(article.link, {
          headers: { "User-Agent": "Mozilla/5.0" },
        });
        
        if (!articleRes.ok) {
          throw new Error(`Failed to fetch article: ${articleRes.status}`);
        }

        const articleHtml = await articleRes.text();
        const $$ = cheerio.load(articleHtml);

        // 🖼️ Extract image
        let image = $$('meta[property="og:image"]').attr("content") || 
                   $$('meta[name="twitter:image"]').attr("content") ||
                   $$("article img, .post-content img, .entry-content img").first().attr("src") ||
                   "";
        
        if (image && !image.startsWith("http")) {
          image = image.startsWith("/") 
            ? `${SOURCE_URL}${image}`
            : `${SOURCE_URL}/${image}`;
        }
        article.image = image || "";

        // 📅 Extract actual publish date
        const articleDate = extractDateFromMeta($$);
        if (articleDate) {
          article.published_at = articleDate;
        }

        // 📝 Extract article text for summary
        // Try multiple content selectors
        const contentSelectors = [
          "article .entry-content",
          "article .post-content",
          ".td-post-content",
          ".article-content",
          "article",
          ".post",
          ".entry"
        ];
        
        let articleText = "";
        for (const selector of contentSelectors) {
          const content = $$(selector);
          if (content.length > 0) {
            // Get text from paragraphs, remove scripts/styles
            articleText = content.find("p").map((_, p) => $$(p).text()).get().join(" ");
            if (articleText.length > 200) break;
          }
        }
        
        // Fallback: all paragraphs in body
        if (articleText.length < 200) {
          articleText = $$("body p").map((_, p) => $$(p).text()).get().join(" ");
        }
        
        article.raw_text = articleText.substring(0, 5000); // Limit for OpenAI

        // 🤖 Generate AI Summary (only if we have enough text)
        let summary = "No summary available";
        
        if (articleText.length > 100) {
          try {
            console.log(`   🤖 Generating summary (${Math.ceil(articleText.length / 100)} words)...`);
            
            const aiResponse = await openai.chat.completions.create({
              model: "gpt-4o-mini",
              messages: [
                {
                  role: "system",
                  content: "You are a news summarizer. Create a concise, one-paragraph summary (max 150 words) of the following article."
                },
                {
                  role: "user",
                  content: `Article Title: ${article.title}\n\nArticle Text: ${articleText.substring(0, 4000)}`
                }
              ],
              temperature: 0.6,
              max_tokens: 200,
            });

            summary = aiResponse.choices[0]?.message?.content?.trim() || summary;
            console.log(`   ✅ Summary generated (${summary.length} chars)`);
          } catch (aiError: any) {
            console.error(`   ❌ AI failed: ${aiError.message}`);
            summary = `Summary unavailable: ${aiError.message}`;
          }
        } else {
          console.log(`   ⚠️ Not enough text for summary (${articleText.length} chars)`);
        }
        
        article.summary = summary;

        // 5️⃣ UPSERT into Supabase
        console.log(`   💾 Saving to database...`);
        const { error } = await supabase
          .from("news")
          .upsert(
            {
              title: article.title.substring(0, 255), // Ensure fits in column
              summary: article.summary.substring(0, 2000),
              link: article.link.substring(0, 500),
              image: article.image.substring(0, 500),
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
          console.error(`   ❌ Database error:`, error);
          errors.push(`${article.title}: ${error.message}`);
        } else {
          inserted++;
          console.log(`   ✅ Saved to database`);
        }

        // Small delay to be respectful
        if (index < articles.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 500));
        }

      } catch (err: any) {
        console.error(`   ❌ Article failed:`, err.message);
        errors.push(`${article.title}: ${err.message}`);
      }
    }

    // 6️⃣ Final response
    return res.status(200).json({
      success: true,
      processed: articles.length,
      inserted,
      errors: errors.length ? errors : undefined,
      sample: articles.length > 0 ? {
        first_title: articles[0].title,
        first_link: articles[0].link,
      } : undefined,
    });

  } catch (err: any) {
    console.error("🔥 Scraper crashed:", err);
    return res.status(500).json({
      success: false,
      error: err.message,
      stack: process.env.NODE_ENV === "development" ? err.stack : undefined,
    });
  }
}
