// api/scrape-news-hf.ts
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import * as cheerio from "cheerio";

// ----------------------
// CONFIGURATION
// ----------------------
const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_ANON_KEY!
);

const SOURCE_URL = "https://theshillongtimes.com";
const MAX_ARTICLES = 5;

// HuggingFace Model Choices (pick one)
const HF_MODELS = {
  // 🏆 RECOMMENDED: Fast, good quality
  BART: "https://api-inference.huggingface.co/models/facebook/bart-large-cnn",
  
  // 🔧 Alternative: Smaller, faster
  T5: "https://api-inference.huggingface.co/models/google/flan-t5-base",
  
  // 📰 News-specific (slower but better)
  PEGASUS: "https://api-inference.huggingface.co/models/google/pegasus-xsum"
};

// Use BART as default (best balance)
const HF_API_URL = HF_MODELS.BART;
const HF_TOKEN = process.env.HUGGINGFACE_TOKEN || ""; // Optional for higher limits

// ----------------------
// HUGGINGFACE SUMMARIZER
// ----------------------
async function summarizeWithHF(text: string, retries = 2): Promise<string> {
  // Clean and truncate text
  const cleanText = text.replace(/\s+/g, ' ').trim();
  const inputText = cleanText.substring(0, 1024); // HF free tier limit
  
  if (inputText.length < 50) {
    return "Article too short for summary";
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  
  // Add token if available (for higher limits)
  if (HF_TOKEN) {
    headers["Authorization"] = `Bearer ${HF_TOKEN}`;
  }

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      console.log(`   🤖 HuggingFace attempt ${attempt}/${retries}...`);
      
      const response = await fetch(HF_API_URL, {
        method: "POST",
        headers,
        body: JSON.stringify({
          inputs: inputText,
          parameters: {
            max_length: 150,    // Maximum summary length
            min_length: 40,     // Minimum summary length
            do_sample: false,   // Greedy decoding (faster)
            num_beams: 4,       // Beam search (better quality)
            temperature: 1.0,
            repetition_penalty: 1.5, // Avoid repetition
          },
        }),
        signal: AbortSignal.timeout(30000), // 30-second timeout
      });

      // Handle different response statuses
      if (response.status === 503) {
        // Model is loading, wait and retry
        console.log(`   ⏳ Model loading, waiting 10s...`);
        await new Promise(r => setTimeout(r, 10000));
        continue;
      }

      if (!response.ok) {
        throw new Error(`HF API error: ${response.status} ${response.statusText}`);
      }

      const result = await response.json();
      
      // Handle HuggingFace response format
      if (Array.isArray(result) && result[0]?.summary_text) {
        return result[0].summary_text.trim();
      } else if (result?.summary_text) {
        return result.summary_text.trim();
      } else if (result?.generated_text) {
        return result.generated_text.trim();
      } else {
        console.log("   ⚠️ Unexpected HF response format:", JSON.stringify(result).substring(0, 200));
        throw new Error("Unexpected response format");
      }

    } catch (error: any) {
      console.log(`   ❌ Attempt ${attempt} failed:`, error.message);
      
      if (attempt === retries) {
        // Final fallback
        return generateFallbackSummary(cleanText);
      }
      
      // Wait before retry (exponential backoff)
      await new Promise(r => setTimeout(r, attempt * 3000));
    }
  }
  
  return generateFallbackSummary(text);
}

// Simple fallback summarization
function generateFallbackSummary(text: string): string {
  // Extract first meaningful paragraph
  const paragraphs = text.split(/\n\n+/);
  for (const para of paragraphs) {
    if (para.length > 50 && para.length < 300) {
      return para.trim();
    }
  }
  
  // Or take first 2 sentences
  const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 20);
  if (sentences.length >= 2) {
    return sentences.slice(0, 2).join(". ") + ".";
  }
  
  // Final fallback
  return text.substring(0, 150) + (text.length > 150 ? "..." : "");
}

// ----------------------
// ARTICLE PROCESSING
// ----------------------
async function extractArticleContent(link: string) {
  const response = await fetch(link, {
    headers: { "User-Agent": "Mozilla/5.0" },
  });
  
  if (!response.ok) {
    throw new Error(`Failed to fetch article: ${response.status}`);
  }
  
  const html = await response.text();
  const $$ = cheerio.load(html);
  
  // Extract image
  const image = $$('meta[property="og:image"]').attr("content") || 
                $$('meta[name="twitter:image"]').attr("content") ||
                $$("article img").first().attr("src") ||
                "";
  
  // Extract text content
  const contentSelectors = [
    "article .entry-content",
    "article .post-content",
    ".td-post-content",
    ".article-content",
    "article",
    ".post"
  ];
  
  let articleText = "";
  for (const selector of contentSelectors) {
    const content = $$(selector);
    if (content.length > 0) {
      articleText = content.find("p")
        .map((_, p) => $$(p).text())
        .get()
        .join(" ");
      break;
    }
  }
  
  // Fallback to all paragraphs
  if (articleText.length < 100) {
    articleText = $$("body p")
      .map((_, p) => $$(p).text())
      .get()
      .join(" ");
  }
  
  return { image, text: articleText, $$ };
}

// ----------------------
// MAIN HANDLER
// ----------------------
export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  // Health check
  if (req.method === "GET" && !req.query.scrape) {
    return res.json({ 
      status: "ready", 
      model: "HuggingFace BART-large-CNN",
      endpoint: "POST to /api/scrape-news-hf?scrape=true"
    });
  }

  try {
    console.log("🚀 Scraper with HuggingFace summarization");
    
    // 1️⃣ Fetch homepage
    const homepageRes = await fetch(SOURCE_URL, {
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    
    if (!homepageRes.ok) {
      throw new Error(`Homepage failed: ${homepageRes.status}`);
    }
    
    const homepageHtml = await homepageRes.text();
    const $ = cheerio.load(homepageHtml);
    
    // 2️⃣ Extract articles
    const articles: Array<{
      title: string;
      link: string;
      source: string;
      category: string;
      published_at: string;
      image: string;
      summary: string;
    }> = [];
    
    $("h3 a, h2 a").each((_, el) => {
      if (articles.length >= MAX_ARTICLES) return false;
      
      const title = $(el).text().trim();
      let link = $(el).attr("href");
      
      if (!title || !link || title.length < 10) return;
      
      if (!link.startsWith("http")) {
        link = link.startsWith("/") 
          ? `${SOURCE_URL}${link}`
          : `${SOURCE_URL}/${link}`;
      }
      
      // Skip non-article links
      if (link.includes("/category/") || link.includes("/author/") || link.includes("/tag/")) {
        return;
      }
      
      articles.push({
        title,
        link,
        source: "theshillongtimes.com",
        category: "General",
        published_at: new Date().toISOString(),
        image: "",
        summary: "",
      });
    });
    
    console.log(`📰 Found ${articles.length} articles to process`);
    
    if (articles.length === 0) {
      return res.json({ 
        success: false, 
        error: "No articles found. Check selectors." 
      });
    }
    
    let inserted = 0;
    const errors: string[] = [];
    
    // 3️⃣ Process each article
    for (const [index, article] of articles.entries()) {
      try {
        console.log(`\n--- [${index + 1}/${articles.length}] ${article.title.substring(0, 60)}...`);
        
        // Fetch article content
        const { image, text: articleText, $$ } = await extractArticleContent(article.link);
        article.image = image;
        
        // Generate summary with HuggingFace
        if (articleText.length > 100) {
          console.log(`   📝 Text length: ${articleText.length} chars`);
          article.summary = await summarizeWithHF(articleText);
          console.log(`   ✅ Summary: ${article.summary.substring(0, 80)}...`);
        } else {
          article.summary = "Article content too short";
          console.log(`   ⚠️ Skipped: Article too short (${articleText.length} chars)`);
        }
        
        // Extract publish date from URL if available
        const dateMatch = article.link.match(/\/(\d{4})\/(\d{1,2})\/(\d{1,2})\//);
        if (dateMatch) {
          const [_, year, month, day] = dateMatch;
          article.published_at = new Date(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`).toISOString();
        }
        
        // 4️⃣ Save to Supabase
        console.log(`   💾 Saving to database...`);
        const { error } = await supabase
          .from("news")
          .upsert(
            {
              title: article.title.substring(0, 255),
              summary: article.summary.substring(0, 2000),
              link: article.link.substring(0, 500),
              image: article.image.substring(0, 500),
              source: article.source,
              published_at: article.published_at,
              category: article.category,
              language: "en",
            },
            {
              onConflict: "link",
              defaultToNull: false,
            }
          );
        
        if (error) {
          console.error(`   ❌ Database error:`, error.message);
          errors.push(`${article.title}: ${error.message}`);
        } else {
          inserted++;
          console.log(`   ✅ Saved successfully`);
        }
        
        // Small delay to be respectful
        if (index < articles.length - 1) {
          await new Promise(r => setTimeout(r, 1000));
        }
        
      } catch (err: any) {
        console.error(`   ❌ Failed:`, err.message);
        errors.push(`${article.title}: ${err.message}`);
      }
    }
    
    // 5️⃣ Final response
    return res.json({
      success: true,
      processed: articles.length,
      inserted,
      errors: errors.length ? errors : undefined,
      model: "HuggingFace BART-large-CNN",
      cost: "$0.00",
      sample: articles.length > 0 ? {
        title: articles[0].title.substring(0, 50) + "...",
        summary_length: articles[0].summary.length,
      } : undefined,
    });
    
  } catch (err: any) {
    console.error("🔥 Scraper crashed:", err);
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
}
