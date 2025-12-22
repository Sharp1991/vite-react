import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import * as cheerio from "cheerio";

// --------------------
// CONFIGURATION
// --------------------
const SOURCE_URL = "https://theshillongtimes.com";
const MAX_ARTICLES_PER_SECTION = 8;
const MAX_TOTAL_ARTICLES = 20;

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_ANON_KEY!
);

// HuggingFace model
const HF_API_URL = "https://api-inference.huggingface.co/models/facebook/bart-large-cnn";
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
  }
];

// --------------------
// SMART IMAGE GENERATION (SIMPLIFIED)
// --------------------
function generateSmartImage(title: string, category: string): string {
  // Clean title for keywords
  const titleWords = title.toLowerCase().split(/\s+/);
  const meaningfulWords = titleWords
    .filter(word => word.length > 4)
    .slice(0, 3);
  
  // Category-based keywords
  const categoryKeywords: Record<string, string[]> = {
    "Meghalaya": ["meghalaya", "shillong", "northeast", "india", "mountains"],
    "National": ["india", "delhi", "government", "parliament", "news"],
    "Sports": ["sports", "cricket", "football", "stadium", "athlete"],
    "Regional": ["northeast", "assam", "arunachal", "culture", "tradition"],
    "General": ["news", "headlines", "newspaper", "media", "breaking"]
  };
  
  // Combine title and category keywords
  const keywords = [
    ...meaningfulWords,
    ...(categoryKeywords[category] || ["news", "article"])
  ];
  
  const uniqueKeywords = [...new Set(keywords)].filter(k => k);
  const timestamp = Date.now();
  
  // Use Picsum.photos for reliable generic images
  if (uniqueKeywords.length > 0) {
    const seed = uniqueKeywords.join("-").substring(0, 30);
    return `https://picsum.photos/seed/${seed}-${timestamp}/800/600`;
  }
  
  // Fallback: category-based image
  return `https://picsum.photos/seed/${category}-${timestamp}/800/600`;
}

// --------------------
// CONTENT EXTRACTION (SIMPLIFIED)
// --------------------
async function extractArticleContent(url: string): Promise<{ 
  text: string; 
}> {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(10000)
    });
    
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    
    const html = await response.text();
    const $ = cheerio.load(html);
    
    // Extract text content
    let articleText = "";
    const contentSelectors = [
      "article .td-post-content p",
      "article p",
      ".td-post-content p",
      ".entry-content p"
    ];
    
    for (const selector of contentSelectors) {
      const paragraphs = $(selector)
        .map((_, p) => $(p).text().trim())
        .get()
        .filter(p => p.length > 40);
      
      if (paragraphs.length >= 2) {
        articleText = paragraphs.join(" ");
        break;
      }
    }
    
    return { text: articleText };
    
  } catch (err) {
    return { text: "" };
  }
}

// --------------------
// SUMMARY GENERATION (SIMPLIFIED)
// --------------------
async function generateSummary(text: string): Promise<string> {
  const cleanText = text.replace(/\s+/g, " ").trim();
  
  if (cleanText.length < 300) {
    return cleanText.substring(0, 200) + (cleanText.length > 200 ? "..." : "");
  }
  
  // Truncate for HuggingFace
  const inputText = cleanText.substring(0, 800);
  
  try {
    const headers: Record<string, string> = { 
      "Content-Type": "application/json" 
    };
    
    if (HF_TOKEN) headers["Authorization"] = `Bearer ${HF_TOKEN}`;
    
    const response = await fetch(HF_API_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({
        inputs: inputText,
        parameters: { max_length: 120, min_length: 50 }
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (response.ok) {
      const data = await response.json();
      const summary = data?.[0]?.summary_text || data?.summary_text || "";
      if (summary) return summary.replace(/\n+/g, " ").trim();
    }
  } catch (err) {
    // Continue to fallback
  }
  
  // Fallback summary
  const sentences = cleanText.split(/[.!?]+/).filter(s => s.trim().length > 30);
  if (sentences.length >= 2) {
    return sentences[0] + ". " + sentences[1] + ".";
  }
  
  return cleanText.substring(0, 150) + "...";
}

// --------------------
// SCRAPE SECTION
// --------------------
async function scrapeSection(section: typeof SECTIONS[0]) {
  console.log(`📂 Scraping: ${section.name.toUpperCase()}`);
  
  try {
    const response = await fetch(section.url, {
      headers: { "User-Agent": "Mozilla/5.0" }
    });
    
    if (!response.ok) return [];
    
    const html = await response.text();
    const $ = cheerio.load(html);
    
    const articles: Array<{
      title: string;
      link: string;
      category: string;
    }> = [];
    
    $("h3 a, h2 a, h1 a").each((_, el) => {
      if (articles.length >= MAX_ARTICLES_PER_SECTION) return false;
      
      const title = $(el).text().trim();
      let link = $(el).attr("href");
      
      if (!title || !link || title.length < 10) return;
      
      // Skip non-article links
      if (link.includes("/category/") || link.includes("/author/") || link.includes("/tag/")) {
        return;
      }
      
      // Make URL absolute
      if (!link.startsWith("http")) {
        link = link.startsWith("/") 
          ? `${SOURCE_URL}${link}`
          : `${SOURCE_URL}/${link}`;
      }
      
      // Avoid duplicates in this batch
      if (!articles.some(a => a.link === link)) {
        articles.push({ title, link, category: section.category });
      }
    });
    
    console.log(`   ✅ Found ${articles.length} articles`);
    return articles;
    
  } catch (err) {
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
    console.log("🚀 Starting multi-section scraper...");
    
    // Step 1: Scrape all sections
    const allArticles: Array<{
      title: string;
      link: string;
      category: string;
    }> = [];
    
    for (const section of SECTIONS) {
      const sectionArticles = await scrapeSection(section);
      allArticles.push(...sectionArticles);
      
      // Small delay between sections
      await new Promise(r => setTimeout(r, 1000));
    }
    
    // Remove duplicates across sections
    const uniqueArticles = Array.from(
      new Map(allArticles.map(article => [article.link, article])).values()
    ).slice(0, MAX_TOTAL_ARTICLES);
    
    console.log(`\n📊 TOTAL: ${uniqueArticles.length} unique articles`);
    
    if (uniqueArticles.length === 0) {
      return res.json({
        success: true,
        message: "No articles found",
        inserted: 0
      });
    }
    
    // Step 2: Process articles
    let inserted = 0;
    let duplicates = 0;
    
    for (const [index, article] of uniqueArticles.entries()) {
      console.log(`\n--- [${index + 1}/${uniqueArticles.length}] ${article.category}: ${article.title.substring(0, 60)}...`);
      
      try {
        // Check if already exists
        const { data: exists } = await supabase
          .from("news")
          .select("id")
          .eq("link", article.link)
          .maybeSingle();
        
        if (exists) {
          console.log("   ⏭️ Already exists");
          duplicates++;
          continue;
        }
        
        // Extract article content
        const { text } = await extractArticleContent(article.link);
        
        if (text.length < 200) {
          console.log(`   ⚠️ Content too short (${text.length} chars), skipping`);
          continue;
        }
        
        console.log(`   📝 Content: ${text.length} chars`);
        
        // Generate summary
        const summary = await generateSummary(text);
        console.log(`   📄 Summary: ${summary.length} chars`);
        
        // Generate smart image (NO has_custom_image tracking)
        const imageUrl = generateSmartImage(article.title, article.category);
        console.log(`   🖼️ Generated image`);
        
        // ✅ FIXED INSERT - Only columns that exist in your table
        const { error } = await supabase.from("news").insert({
          title: article.title.substring(0, 255),
          link: article.link.substring(0, 500),
          summary: summary.substring(0, 2000),
          image: imageUrl.substring(0, 500),
          source: "theshillongtimes.com",
          category: article.category,
          language: "en",
          published_at: new Date().toISOString(),
          // NO has_custom_image - removed!
          // NO section - removed unless you added it to table!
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
      
      // Delay between articles
      if (index < uniqueArticles.length - 1) {
        await new Promise(r => setTimeout(r, 1000));
      }
    }
    
    // Step 3: Return results
    return res.json({
      success: true,
      sections_scraped: SECTIONS.length,
      total_articles_found: uniqueArticles.length,
      inserted,
      duplicates,
      note: inserted > 0 ? 
        `Added ${inserted} new articles with smart images` : 
        "All articles already exist in database",
      sections: SECTIONS.map(s => s.name)
    });
    
  } catch (err: any) {
    console.error("🔥 Scraper crashed:", err);
    return res.status(500).json({
      success: false,
      error: err.message
    });
  }
}
