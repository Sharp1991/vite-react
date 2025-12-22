import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import * as cheerio from "cheerio";

// --------------------
// CONFIG
// --------------------
const SOURCE_URL = "https://theshillongtimes.com";
const MAX_ARTICLES = 5;

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_ANON_KEY!
);

const HF_API_URL =
  "https://api-inference.huggingface.co/models/facebook/bart-large-cnn";

const HF_TOKEN = process.env.HUGGINGFACE_TOKEN || "";

// --------------------
// HELPERS
// --------------------
function randomImage() {
  return `https://picsum.photos/seed/${Math.floor(Math.random() * 100000)}/800/400`;
}

async function hfSummary(text: string): Promise<string> {
  const clean = text.replace(/\s+/g, " ").trim();
  
  // More conservative truncation for free tier
  const inputText = clean.substring(0, 800); // Reduced from 1024
  
  if (inputText.length < 100) return "Summary unavailable.";

  const headers: Record<string, string> = { 
    "Content-Type": "application/json" 
  };
  
  if (HF_TOKEN) {
    headers["Authorization"] = `Bearer ${HF_TOKEN}`;
  }

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      console.log(`   🤖 HF attempt ${attempt}/3...`);
      
      const res = await fetch(HF_API_URL, {
        method: "POST",
        headers,
        body: JSON.stringify({
          inputs: inputText,
          parameters: {
            max_length: 100,    // Reduced for faster response
            min_length: 30,
            do_sample: false,
            num_beams: 2,       // Reduced for speed
          },
        }),
        signal: AbortSignal.timeout(20000), // Reduced timeout
      });

      if (res.status === 503) {
        console.log(`   ⏳ Model loading, waiting 5s...`);
        await new Promise(r => setTimeout(r, 5000));
        continue;
      }

      if (!res.ok) {
        throw new Error(`HF API error: ${res.status}`);
      }

      const data = await res.json();
      const summary =
        data?.[0]?.summary_text ||
        data?.summary_text ||
        data?.generated_text;

      if (summary) {
        return summary.replace(/\n+/g, " ").trim();
      }
    } catch (err: any) {
      console.log(`   ❌ Attempt ${attempt} failed:`, err.message);
      if (attempt === 3) break;
      await new Promise(r => setTimeout(r, 3000 * attempt));
    }
  }

  // Better fallback: extract first meaningful paragraph
  const paragraphs = clean.split(/\.\s+/);
  for (const para of paragraphs) {
    if (para.length > 50 && para.length < 200) {
      return para + ".";
    }
  }
  
  // Final fallback
  return clean.split(/[.!?]/).slice(0, 2).join(". ") + ".";
}

async function extractArticleContent(url: string) {
  try {
    const res = await fetch(url, { 
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(10000)
    });
    
    if (!res.ok) throw new Error(`Failed to fetch: ${res.status}`);
    
    const html = await res.text();
    const $ = cheerio.load(html);
    
    // Try multiple content selectors
    const contentSelectors = [
      "article p",
      ".entry-content p",
      ".post-content p",
      ".td-post-content p",
      "article",
      ".post"
    ];
    
    let articleText = "";
    for (const selector of contentSelectors) {
      const content = $(selector);
      if (content.length > 0) {
        articleText = content.find("p").length > 0 
          ? content.find("p").map((_, p) => $(p).text()).get().join(" ")
          : content.text();
        if (articleText.length > 200) break;
      }
    }
    
    // Extract image if available
    const image = $('meta[property="og:image"]').attr("content") || 
                  $('meta[name="twitter:image"]').attr("content") ||
                  $("article img").first().attr("src") ||
                  "";
    
    return { text: articleText, image };
    
  } catch (err) {
    console.error(`Failed to fetch ${url}:`, err);
    return { text: "", image: "" };
  }
}

// --------------------
// HANDLER
// --------------------
export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  try {
    console.log("🚀 Starting HuggingFace scraper...");
    
    // 1. Fetch homepage
    const home = await fetch(SOURCE_URL, {
      headers: { "User-Agent": "Mozilla/5.0" }
    });
    
    if (!home.ok) {
      throw new Error(`Failed to fetch homepage: ${home.status}`);
    }
    
    const html = await home.text();
    const $ = cheerio.load(html);
    
    // DEBUG: See what we're working with
    console.log("Page title:", $("title").text());
    console.log("h3 a count:", $("h3 a").length);
    console.log("h2 a count:", $("h2 a").length);
    console.log("article h3 a count:", $("article h3 a").length);

    // 2. ✅ CORRECTED SELECTOR - This is the key fix!
    const candidates: Array<{ title: string; link: string }> = [];

    $("h3 a, h2 a").each((_, el) => {
      if (candidates.length >= MAX_ARTICLES) return false;

      const title = $(el).text().trim();
      let link = $(el).attr("href");

      if (!title || !link || title.length < 10) return;
      
      // Skip non-article links
      if (link.includes("/category/") || 
          link.includes("/author/") || 
          link.includes("/tag/") ||
          link.includes("/page/")) {
        return;
      }
      
      if (!link.startsWith("http")) {
        link = link.startsWith("/") 
          ? `${SOURCE_URL}${link}`
          : `${SOURCE_URL}/${link}`;
      }

      candidates.push({ title, link });
    });

    console.log(`📰 Found ${candidates.length} candidate articles`);
    
    if (candidates.length === 0) {
      return res.json({
        success: true,
        inserted: 0,
        message: "No articles found with selector 'h3 a, h2 a'",
        debug: {
          total_h3_a: $("h3 a").length,
          total_h2_a: $("h2 a").length,
          page_title: $("title").text()
        }
      });
    }

    let inserted = 0;
    let processed = 0;

    // 3. Process each article
    for (const [index, item] of candidates.entries()) {
      processed++;
      console.log(`\n--- [${index + 1}/${candidates.length}] ${item.title.substring(0, 50)}...`);
      
      try {
        // Duplicate check
        const { data: exists } = await supabase
          .from("news")
          .select("id")
          .eq("link", item.link)
          .maybeSingle();

        if (exists) {
          console.log("   ⏭️ Already exists, skipping");
          continue;
        }

        // Extract article content
        const { text, image } = await extractArticleContent(item.link);
        
        if (text.length < 200) {
          console.log(`   ⚠️ Content too short (${text.length} chars), skipping`);
          continue;
        }

        console.log(`   📝 Content length: ${text.length} chars`);
        
        // Generate summary with HuggingFace
        const summary = await hfSummary(text);
        console.log(`   ✅ Summary: ${summary.substring(0, 80)}...`);

        // Use real image if available, otherwise random
        const finalImage = image && image.length > 10 
          ? (image.startsWith("http") ? image : `${SOURCE_URL}${image}`)
          : randomImage();

        // Insert into database
        const { error } = await supabase.from("news").insert({
          title: item.title.substring(0, 255),
          link: item.link.substring(0, 500),
          summary: summary.substring(0, 2000),
          image: finalImage.substring(0, 500),
          source: "theshillongtimes.com",
          category: "General",
          language: "en",
          published_at: new Date().toISOString(),
        });

        if (error) {
          console.error("   ❌ Insert failed:", error.message);
        } else {
          inserted++;
          console.log("   ✅ Inserted successfully");
        }

      } catch (err: any) {
        console.error(`   ❌ Failed:`, err.message);
      }
      
      // Small delay between articles
      if (index < candidates.length - 1) {
        await new Promise(r => setTimeout(r, 1000));
      }
    }

    return res.json({
      success: true,
      processed,
      inserted,
      model: "HuggingFace BART-large-CNN",
      cost: "$0.00",
      note: inserted > 0 ? "Successfully scraped articles" : "No new articles found",
    });
    
  } catch (err: any) {
    console.error("🔥 Scraper crashed:", err);
    return res.status(500).json({ 
      success: false,
      error: err.message,
      note: "Check if selectors match the website structure"
    });
  }
    }
