import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import * as cheerio from "cheerio";

// --------------------
// CONFIGURATION
// --------------------
const SOURCE_URL = "https://theshillongtimes.com";
const MAX_ARTICLES_PER_SECTION = 10; // Increased from 8
const MAX_TOTAL_ARTICLES = 25; // Increased from 20

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_ANON_KEY!
);

// HuggingFace model - use faster model for reliability
const HF_API_URL = "https://api-inference.huggingface.co/models/google/flan-t5-base"; // Faster than BART
const HF_TOKEN = process.env.HUGGINGFACE_TOKEN || "";

// --------------------
// SECTIONS TO SCRAPE
// --------------------
const SECTIONS = [
  {
    name: "homepage",
    url: "https://theshillongtimes.com",
    category: "General"
  },
  {
    name: "meghalaya",
    url: "https://theshillongtimes.com/meghalaya-news/",
    category: "Meghalaya"
  },
  {
    name: "national",
    url: "https://theshillongtimes.com/national-news/",
    category: "National"
  },
  {
    name: "sports",
    url: "https://theshillongtimes.com/sports/",
    category: "Sports"
  },
  {
    name: "regional",
    url: "https://theshillongtimes.com/regional-news/",
    category: "Regional"
  },
  {
    name: "editorial",
    url: "https://theshillongtimes.com/editorial/",
    category: "Editorial"
  }
];

// --------------------
// SMART IMAGE GENERATION
// --------------------
function generateSmartImage(title: string, category: string): string {
  // Clean title for keywords
  const titleWords = title.toLowerCase().split(/\s+/);
  const meaningfulWords = titleWords
    .filter(word => word.length > 3)
    .slice(0, 3);
  
  // Category-based keywords
  const categoryKeywords: Record<string, string[]> = {
    "Meghalaya": ["meghalaya", "shillong", "northeast", "hills", "rainfall"],
    "National": ["india", "delhi", "government", "parliament", "flag"],
    "Sports": ["sports", "cricket", "football", "stadium", "athlete"],
    "Regional": ["northeast", "assam", "culture", "tradition", "festival"],
    "Editorial": ["newspaper", "editorial", "writing", "journalism", "press"],
    "General": ["news", "headlines", "newspaper", "media", "reporting"]
  };
  
  // Combine keywords
  const keywords = [
    ...meaningfulWords,
    ...(categoryKeywords[category] || ["news", "article"])
  ];
  
  const uniqueKeywords = [...new Set(keywords)].filter(k => k);
  const seed = uniqueKeywords.join("-").substring(0, 40).replace(/[^a-z0-9-]/g, '');
  const timestamp = Date.now();
  
  // Use Picsum.photos with unique seed
  return `https://picsum.photos/seed/${seed}-${timestamp}/800/600`;
}

// --------------------
// IMPROVED CONTENT EXTRACTION
// --------------------
async function extractArticleContent(url: string): Promise<{ 
  text: string; 
  success: boolean;
}> {
  try {
    const response = await fetch(url, {
      headers: { 
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      },
      signal: AbortSignal.timeout(20000) // Increased timeout
    });
    
    if (!response.ok) {
      console.log(`   ❌ HTTP Error: ${response.status} ${response.statusText}`);
      return { text: "", success: false };
    }
    
    const html = await response.text();
    const $ = cheerio.load(html);
    
    // Try multiple extraction strategies in order
    
    // Strategy 1: Look for article content containers
    const contentSelectors = [
      "article .td-post-content",
      "article .entry-content",
      ".td-post-content",
      ".post-content",
      ".article-content",
      "article",
      ".post",
      ".entry"
    ];
    
    let bestText = "";
    let bestLength = 0;
    
    for (const selector of contentSelectors) {
      const content = $(selector);
      if (content.length > 0) {
        // Extract paragraphs from this container
        const paragraphs = content.find("p")
          .map((_, p) => $(p).text().trim())
          .get()
          .filter(p => {
            const lower = p.toLowerCase();
            return p.length > 30 && 
                   !lower.includes("advertisement") &&
                   !lower.includes("sponsored") &&
                   !lower.includes("read also") &&
                   !lower.includes("also read") &&
                   !lower.startsWith("share") &&
                   !lower.match(/^©\s*/) &&
                   !lower.match(/^follow us/i);
          });
        
        if (paragraphs.length > 0) {
          const text = paragraphs.join(" ");
          if (text.length > bestLength) {
            bestText = text;
            bestLength = text.length;
          }
        }
      }
    }
    
    // Strategy 2: If we found decent content, return it
    if (bestLength >= 100) {
      return { text: bestText, success: true };
    }
    
    // Strategy 3: Extract all paragraphs and filter intelligently
    const allParagraphs = $("p")
      .map((_, p) => $(p).text().trim())
      .get()
      .filter(p => {
        const lower = p.toLowerCase();
        const isMeaningful = p.length > 40;
        const isNotJunk = !lower.includes("advertisement") &&
                         !lower.includes("sponsored") &&
                         !lower.includes("related posts") &&
                         !lower.includes("also read") &&
                         !lower.match(/^©\s*20\d{2}/) &&
                         !lower.match(/^tags?:/i) &&
                         !lower.match(/^category:/i) &&
                         !lower.startsWith("share on") &&
                         !lower.startsWith("follow us");
        
        return isMeaningful && isNotJunk;
      });
    
    if (allParagraphs.length >= 2) {
      const combinedText = allParagraphs.join(" ");
      if (combinedText.length >= 80) {
        return { text: combinedText, success: true };
      }
    }
    
    // Strategy 4: Try meta descriptions
    const metaDescription = $('meta[property="og:description"]').attr("content") || 
                           $('meta[name="description"]').attr("content");
    
    if (metaDescription && metaDescription.length > 50) {
      return { text: metaDescription, success: true };
    }
    
    // Strategy 5: Extract text from the whole body (last resort)
    const bodyText = $("body").text()
      .replace(/\s+/g, " ")
      .trim()
      .substring(0, 1000); // Limit length
    
    if (bodyText.length > 100) {
      return { text: bodyText, success: true };
    }
    
    console.log(`   ⚠️ No meaningful content found`);
    return { text: "", success: false };
    
  } catch (err: any) {
    console.log(`   ❌ Extraction error: ${err.message}`);
    return { text: "", success: false };
  }
}

// --------------------
// SMART SUMMARY GENERATION
// --------------------
async function generateSmartSummary(text: string, title: string): Promise<string> {
  // If text is very short, enhance it with title
  if (text.length < 120) {
    return `${title}. ${text || "Latest news update."}`;
  }
  
  // Clean and prepare text for HuggingFace
  const cleanText = text.replace(/\s+/g, " ").trim();
  const inputText = cleanText.substring(0, 1000); // Limit for API
  
  try {
    const headers: Record<string, string> = { 
      "Content-Type": "application/json" 
    };
    
    if (HF_TOKEN) {
      headers["Authorization"] = `Bearer ${HF_TOKEN}`;
    }
    
    const response = await fetch(HF_API_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({
        inputs: `Summarize this news article: ${inputText}`,
        parameters: { 
          max_length: 150, 
          min_length: 60,
          temperature: 0.7,
          do_sample: true
        }
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (response.ok) {
      const data = await response.json();
      const summary = data?.[0]?.generated_text || 
                     data?.generated_text ||
                     "";
      
      if (summary && summary.length > 40) {
        return summary.replace(/\n+/g, " ").trim();
      }
    }
  } catch (err: any) {
    console.log(`   ⚠️ HuggingFace failed: ${err.message}`);
    // Continue to fallback
  }
  
  // Fallback 1: Extract first and last meaningful sentences
  const sentences = cleanText.split(/[.!?]+/).filter(s => s.trim().length > 30);
  if (sentences.length >= 2) {
    return sentences[0] + ". " + sentences[sentences.length - 1] + ".";
  }
  
  // Fallback 2: Use first 2-3 sentences
  if (sentences.length >= 1) {
    const firstTwo = sentences.slice(0, Math.min(3, sentences.length)).join(". ");
    return firstTwo + ".";
  }
  
  // Fallback 3: Use title + beginning of text
  return `${title}. ${cleanText.substring(0, 120)}...`;
}

// --------------------
// SCRAPE SECTION
// --------------------
async function scrapeSection(section: typeof SECTIONS[0]) {
  console.log(`📂 Scraping: ${section.name.toUpperCase()}`);
  
  try {
    const response = await fetch(section.url, {
      headers: { 
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      },
      signal: AbortSignal.timeout(15000)
    });
    
    if (!response.ok) {
      console.log(`   ⚠️ Failed to fetch section: ${response.status}`);
      return [];
    }
    
    const html = await response.text();
    const $ = cheerio.load(html);
    
    const articles: Array<{
      title: string;
      link: string;
      category: string;
      section: string;
    }> = [];
    
    // Look for article links - expanded selectors
    const linkSelectors = [
      "h3 a", 
      "h2 a", 
      "h1 a",
      ".td-module-title a",
      ".entry-title a",
      ".post-title a",
      "a[href*='/2024/']",
      "a[href*='/2025/']"
    ];
    
    for (const selector of linkSelectors) {
      if (articles.length >= MAX_ARTICLES_PER_SECTION) break;
      
      $(selector).each((_, el) => {
        if (articles.length >= MAX_ARTICLES_PER_SECTION) return false;
        
        const title = $(el).text().trim();
        let link = $(el).attr("href");
        
        if (!title || !link || title.length < 8) return;
        
        // Skip non-article links
        const invalidPatterns = [
          "/category/", "/author/", "/tag/", "/page/", 
          "#", "javascript:", "mailto:", "tel:", ".pdf"
        ];
        
        if (invalidPatterns.some(pattern => link.includes(pattern))) {
          return;
        }
        
        // Make URL absolute
        if (!link.startsWith("http")) {
          link = link.startsWith("/") 
            ? `${SOURCE_URL}${link}`
            : `${SOURCE_URL}/${link}`;
        }
        
        // Skip if already in this batch
        if (articles.some(a => a.link === link)) return;
        
        // Additional filter: Should look like an article URL
        if (link.match(/\/\d{4}\/\d{2}\/\d{2}\//) || 
            link.includes("-news") || 
            title.split(" ").length >= 4) {
          
          articles.push({
            title,
            link,
            category: section.category,
            section: section.name
          });
        }
      });
    }
    
    console.log(`   ✅ Found ${articles.length} articles`);
    return articles;
    
  } catch (err: any) {
    console.log(`   ❌ Error scraping ${section.name}:`, err.message);
    return [];
  }
}

// --------------------
// API HANDLER
// --------------------
export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  try {
    console.log("🚀 Starting optimized multi-section scraper...");
    console.log("=".repeat(60));
    
    // Step 1: Scrape ALL sections
    const allArticles: Array<{
      title: string;
      link: string;
      category: string;
      section: string;
    }> = [];
    
    for (const section of SECTIONS) {
      const sectionArticles = await scrapeSection(section);
      allArticles.push(...sectionArticles);
      
      // Small delay between sections
      if (section !== SECTIONS[SECTIONS.length - 1]) {
        await new Promise(r => setTimeout(r, 1500));
      }
    }
    
    // Remove duplicates across sections
    const uniqueArticles = Array.from(
      new Map(allArticles.map(article => [article.link, article])).values()
    ).slice(0, MAX_TOTAL_ARTICLES);
    
    console.log("=".repeat(60));
    console.log(`📊 TOTAL ARTICLES FOUND: ${uniqueArticles.length} (from ${SECTIONS.length} sections)`);
    console.log("=".repeat(60));
    
    if (uniqueArticles.length === 0) {
      return res.json({
        success: true,
        message: "No articles found in any section",
        inserted: 0
      });
    }
    
    // Step 2: Process articles
    let inserted = 0;
    let duplicates = 0;
    let failed = 0;
    const results = [];
    
    for (const [index, article] of uniqueArticles.entries()) {
      console.log(`\n--- [${index + 1}/${uniqueArticles.length}] ${article.category.toUpperCase()} ---`);
      console.log(`   📰 ${article.title}`);
      console.log(`   📍 Section: ${article.section}`);
      
      try {
        // Check if already exists
        const { data: exists } = await supabase
          .from("news")
          .select("id")
          .eq("link", article.link)
          .maybeSingle();
        
        if (exists) {
          console.log("   ⏭️ SKIP: Already exists in database");
          duplicates++;
          results.push({ 
            title: article.title, 
            category: article.category,
            status: "duplicate" 
          });
          continue;
        }
        
        // Extract article content
        console.log("   🔍 Extracting content...");
        const { text, success: extractionSuccess } = await extractArticleContent(article.link);
        
        if (!extractionSuccess || text.length < 50) {
          console.log(`   ⚠️ SKIP: Content extraction failed (${text.length} chars)`);
          
          // Even if extraction failed, try to create a basic article
          if (text.length > 10) {
            console.log("   🔄 Creating basic article from limited content...");
            const summary = `${article.title}. ${text.substring(0, 100)}...`;
            await insertArticle(article, summary, index);
            inserted++;
            continue;
          }
          
          failed++;
          results.push({ 
            title: article.title, 
            category: article.category,
            status: "no_content",
            content_length: text.length
          });
          continue;
        }
        
        console.log(`   ✅ Content: ${text.length} characters`);
        
        // Generate summary
        console.log("   🤖 Generating summary...");
        const summary = await generateSmartSummary(text, article.title);
        console.log(`   📄 Summary: ${summary.length} characters`);
        
        // Insert into database
        const insertSuccess = await insertArticle(article, summary, index);
        
        if (insertSuccess) {
          inserted++;
          results.push({ 
            title: article.title, 
            category: article.category,
            status: "inserted",
            summary_length: summary.length
          });
        } else {
          failed++;
          results.push({ 
            title: article.title, 
            category: article.category,
            status: "insert_failed"
          });
        }
        
      } catch (err: any) {
        console.error(`   ❌ ERROR:`, err.message);
        failed++;
        results.push({ 
          title: article.title, 
          category: article.category,
          status: "error",
          error: err.message 
        });
      }
      
      // Delay between articles (reduced for speed)
      if (index < uniqueArticles.length - 1) {
        await new Promise(r => setTimeout(r, 800));
      }
    }
    
    // Helper function for database insertion
    async function insertArticle(
      article: typeof uniqueArticles[0], 
      summary: string, 
      index: number
    ): Promise<boolean> {
      try {
        // Generate image
        const imageUrl = generateSmartImage(article.title, article.category);
        
        // Prepare insert data
        const insertData: any = {
          title: article.title.substring(0, 250),
          link: article.link.substring(0, 400),
          summary: summary.substring(0, 1500),
          image: imageUrl.substring(0, 400),
          source: "theshillongtimes.com",
          category: article.category,
          language: "en",
          published_at: new Date().toISOString(),
        };
        
        // Try to extract date from URL
        const dateMatch = article.link.match(/\/(\d{4})\/(\d{2})\/(\d{2})\//);
        if (dateMatch) {
          const [_, year, month, day] = dateMatch;
          insertData.published_at = new Date(`${year}-${month}-${day}`).toISOString();
        }
        
        const { error } = await supabase.from("news").insert(insertData);
        
        if (error) {
          console.error(`   ❌ Database error:`, error.message);
          return false;
        }
        
        console.log(`   ✅ INSERTED: ${article.title.substring(0, 50)}...`);
        return true;
        
      } catch (err: any) {
        console.error(`   ❌ Insert failed:`, err.message);
        return false;
      }
    }
    
    // Step 3: Return comprehensive results
    console.log("\n" + "=".repeat(60));
    console.log("🎯 FINAL RESULTS");
    console.log("=".repeat(60));
    console.log(`Total articles found: ${uniqueArticles.length}`);
    console.log(`✅ Inserted: ${inserted}`);
    console.log(`⚡ Duplicates: ${duplicates}`);
    console.log(`❌ Failed: ${failed}`);
    console.log("=".repeat(60));
    
    return res.json({
      success: true,
      sections_scraped: SECTIONS.length,
      total_articles_found: uniqueArticles.length,
      inserted,
      duplicates,
      failed,
      success_rate: `${Math.round((inserted / uniqueArticles.length) * 100)}%`,
      note: inserted > 0 ? 
        `Successfully inserted ${inserted} new articles with optimized extraction` : 
        "No new articles could be inserted",
      sections: SECTIONS.map(s => s.name),
      summary_by_category: results.reduce((acc, result) => {
        acc[result.category] = (acc[result.category] || 0) + 1;
        return acc;
      }, {} as Record<string, number>)
    });
    
  } catch (err: any) {
    console.error("\n🔥 SCRAPER CRASHED:", err);
    return res.status(500).json({
      success: false,
      error: err.message,
      note: "Check Vercel logs for detailed error information"
    });
  }
}
