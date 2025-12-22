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

// Multiple HuggingFace models for better summaries
const HF_MODELS = [
  "https://api-inference.huggingface.co/models/facebook/bart-large-cnn",
  "https://api-inference.huggingface.co/models/google/pegasus-cnn_dailymail",
  "https://api-inference.huggingface.co/models/google/flan-t5-base",
];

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
// IMAGE SOLUTIONS
// --------------------

// SOLUTION 1: Category-specific Unsplash images
function getCategoryImage(category: string, title: string): string {
  const categoryMap: Record<string, string[]> = {
    "Meghalaya": ["meghalaya", "shillong", "northeast", "india", "hills"],
    "National": ["india", "delhi", "parliament", "government", "politics"],
    "Sports": ["sports", "cricket", "football", "stadium", "athlete"],
    "Regional": ["northeast", "assam", "manipur", "nagaland", "culture"],
    "Editorial": ["newspaper", "editorial", "writing", "journalism", "press"],
    "General": ["news", "headlines", "breaking", "media", "reporting"]
  };

  const keywords = categoryMap[category] || ["news", "article"];
  const mainKeyword = keywords[0];
  const timestamp = Date.now();
  const randomNum = Math.floor(Math.random() * 1000);
  
  // Use Unsplash API with category-specific keywords
  return `https://source.unsplash.com/random/800x600/?${mainKeyword},${keywords.join(",")}&sig=${timestamp}${randomNum}`;
}

// SOLUTION 2: Title-based images (more relevant)
function getTitleBasedImage(title: string, category: string): string {
  // Extract keywords from title
  const titleWords = title.toLowerCase().split(/\s+/);
  const meaningfulWords = titleWords.filter(word => 
    word.length > 4 && 
    !["about", "their", "which", "would", "could", "should"].includes(word)
  );
  
  // Add category keywords
  const keywords = [...meaningfulWords.slice(0, 3), category.toLowerCase()];
  const uniqueKeywords = [...new Set(keywords)].filter(k => k);
  
  const timestamp = Date.now();
  const seed = Math.floor(Math.random() * 10000);
  
  if (uniqueKeywords.length > 0) {
    // Try Unsplash with title keywords
    return `https://source.unsplash.com/random/800x600/?${uniqueKeywords.join(",")}&sig=${timestamp}${seed}`;
  }
  
  // Fallback to category image
  return getCategoryImage(category, title);
}

// SOLUTION 3: Smart image selection
function getSmartImage(articleImage: string, title: string, category: string): string {
  // Priority 1: Use actual article image if valid
  if (articleImage && 
      articleImage.length > 10 && 
      articleImage.startsWith("http") &&
      !articleImage.includes("placeholder") &&
      !articleImage.includes("default")) {
    return articleImage;
  }
  
  // Priority 2: Title-based image
  return getTitleBasedImage(title, category);
}

// --------------------
// IMPROVED CONTENT EXTRACTION
// --------------------
async function extractArticleContent(url: string): Promise<{ 
  text: string; 
  image: string;
  hasRealImage: boolean;
}> {
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      },
      signal: AbortSignal.timeout(15000)
    });
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    
    const html = await response.text();
    const $ = cheerio.load(html);
    
    // Extract text content
    let articleText = "";
    const contentSelectors = [
      "article .td-post-content",
      "article .entry-content",
      ".td-post-content",
      "article",
      ".post-content",
      ".entry-content"
    ];
    
    for (const selector of contentSelectors) {
      const content = $(selector);
      if (content.length > 0) {
        const paragraphs = content.find("p")
          .map((_, p) => $(p).text().trim())
          .get()
          .filter(p => 
            p.length > 40 && 
            !p.includes("ADVERTISEMENT") &&
            !p.includes("Read also") &&
            !p.includes("Also read") &&
            !p.match(/^©\s*/)
          );
        
        if (paragraphs.length >= 2) {
          articleText = paragraphs.join(" ");
          break;
        }
      }
    }
    
    // Fallback to all paragraphs
    if (articleText.length < 200) {
      const allParagraphs = $("p")
        .map((_, p) => $(p).text().trim())
        .get()
        .filter(p => p.length > 50);
      
      articleText = allParagraphs.join(" ");
    }
    
    // EXTRACT IMAGE WITH MULTIPLE STRATEGIES
    let articleImage = "";
    
    // Strategy 1: Open Graph image (usually best)
    articleImage = $('meta[property="og:image"]').attr("content") || "";
    
    // Strategy 2: Twitter image
    if (!articleImage) {
      articleImage = $('meta[name="twitter:image"]').attr("content") || "";
    }
    
    // Strategy 3: First featured image
    if (!articleImage) {
      articleImage = $(".td-featured-image img, .wp-post-image, .featured-image img").attr("src") || "";
    }
    
    // Strategy 4: First image in article content
    if (!articleImage) {
      articleImage = $("article img, .td-post-content img").first().attr("src") || "";
    }
    
    // Strategy 5: Any image that looks like content
    if (!articleImage) {
      const allImages = $("img")
        .map((_, img) => $(img).attr("src"))
        .get()
        .filter(src => 
          src && 
          src.includes("uploads") || 
          src.includes("wp-content") ||
          src.includes("theshillongtimes.com")
        );
      
      if (allImages.length > 0) {
        articleImage = allImages[0];
      }
    }
    
    // Fix relative URLs
    if (articleImage) {
      if (articleImage.startsWith("//")) {
        articleImage = "https:" + articleImage;
      } else if (articleImage.startsWith("/")) {
        articleImage = SOURCE_URL + articleImage;
      } else if (!articleImage.startsWith("http")) {
        articleImage = SOURCE_URL + "/" + articleImage;
      }
    }
    
    return {
      text: articleText,
      image: articleImage,
      hasRealImage: articleImage.length > 0
    };
    
  } catch (err: any) {
    console.error(`Failed to extract from ${url}:`, err.message);
    return { text: "", image: "", hasRealImage: false };
  }
}

// --------------------
// SUMMARY GENERATION
// --------------------
async function generateSummary(text: string): Promise<string> {
  const cleanText = text.replace(/\s+/g, " ").trim();
  
  if (cleanText.length < 300) {
    return cleanText.substring(0, 200) + (cleanText.length > 200 ? "..." : "");
  }
  
  // Prepare text for summarization
  let inputText = cleanText;
  if (cleanText.length > 1200) {
    const paragraphs = cleanText.split(/\.\s+/);
    if (paragraphs.length > 4) {
      inputText = paragraphs.slice(0, 3).join(". ") + ". " + 
                  paragraphs[paragraphs.length - 1] + ".";
    }
    inputText = inputText.substring(0, 1000);
  }
  
  const headers: Record<string, string> = { 
    "Content-Type": "application/json" 
  };
  
  if (HF_TOKEN) {
    headers["Authorization"] = `Bearer ${HF_TOKEN}`;
  }

  // Try multiple models
  for (const modelUrl of HF_MODELS) {
    try {
      const response = await fetch(modelUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          inputs: inputText,
          parameters: {
            max_length: 160,
            min_length: 80,
            do_sample: true,
            temperature: 0.7,
            repetition_penalty: 1.5,
          },
        }),
        signal: AbortSignal.timeout(20000),
      });

      if (response.ok) {
        const data = await response.json();
        let summary = data?.[0]?.summary_text || 
                     data?.summary_text || 
                     data?.generated_text ||
                     "";

        if (summary) {
          summary = summary.replace(/\n+/g, " ").replace(/\s+/g, " ").trim();
          if (summary.length >= 60) {
            return summary;
          }
        }
      }
    } catch (err) {
      // Try next model
      continue;
    }
  }
  
  // Fallback: extract meaningful content
  const sentences = cleanText.split(/[.!?]+/).filter(s => s.trim().length > 30);
  if (sentences.length >= 2) {
    return sentences[0] + ". " + sentences[1] + ".";
  }
  
  return cleanText.substring(0, 150) + "...";
}

// --------------------
// MAIN SCRAPER FUNCTION
// --------------------
async function scrapeSection(section: typeof SECTIONS[0]) {
  console.log(`\n📂 Scraping: ${section.name.toUpperCase()} (${section.url})`);
  
  try {
    const response = await fetch(section.url, {
      headers: { "User-Agent": "Mozilla/5.0" }
    });
    
    if (!response.ok) {
      console.log(`   ⚠️ Failed to fetch: ${response.status}`);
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
    
    // Find article links
    $("h3 a, h2 a, h1 a").each((_, el) => {
      if (articles.length >= MAX_ARTICLES_PER_SECTION) return false;
      
      const title = $(el).text().trim();
      let link = $(el).attr("href");
      
      if (!title || !link || title.length < 10) return;
      
      // Skip non-article links
      const invalidPaths = ["/category/", "/author/", "/tag/", "/page/", "#", "javascript:"];
      if (invalidPaths.some(path => link.includes(path))) return;
      
      // Make URL absolute
      if (!link.startsWith("http")) {
        link = link.startsWith("/") 
          ? `${SOURCE_URL}${link}`
          : `${SOURCE_URL}/${link}`;
      }
      
      // Skip if already in this batch
      if (articles.some(a => a.link === link)) return;
      
      articles.push({
        title,
        link,
        category: section.category,
        section: section.name
      });
    });
    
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
    console.log("🚀 Starting multi-section scraper...");
    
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
      
      // Avoid rate limiting
      if (section.name !== SECTIONS[SECTIONS.length - 1].name) {
        await new Promise(r => setTimeout(r, 2000));
      }
    }
    
    // Remove duplicates across sections
    const uniqueArticles = Array.from(
      new Map(allArticles.map(article => [article.link, article])).values()
    ).slice(0, MAX_TOTAL_ARTICLES);
    
    console.log(`\n📊 TOTAL: ${uniqueArticles.length} unique articles from ${SECTIONS.length} sections`);
    
    if (uniqueArticles.length === 0) {
      return res.json({
        success: true,
        message: "No articles found in any section",
        sections_scraped: SECTIONS.length,
        inserted: 0
      });
    }
    
    // Step 2: Process articles
    let inserted = 0;
    const results = [];
    
    for (const [index, article] of uniqueArticles.entries()) {
      console.log(`\n--- [${index + 1}/${uniqueArticles.length}] ${article.section.toUpperCase()}: ${article.title.substring(0, 60)}...`);
      
      try {
        // Check if already exists
        const { data: exists } = await supabase
          .from("news")
          .select("id, image")
          .eq("link", article.link)
          .maybeSingle();
        
        if (exists) {
          console.log("   ⏭️ Already exists in database");
          results.push({ 
            title: article.title, 
            section: article.section,
            status: "duplicate" 
          });
          continue;
        }
        
        // Extract article content
        const { text, image: extractedImage, hasRealImage } = await extractArticleContent(article.link);
        
        if (text.length < 200) {
          console.log(`   ⚠️ Content too short (${text.length} chars), skipping`);
          results.push({ 
            title: article.title, 
            section: article.section,
            status: "short_content" 
          });
          continue;
        }
        
        console.log(`   📝 Content: ${text.length} chars`);
        console.log(`   🖼️ Extracted image: ${hasRealImage ? "YES" : "NO"}`);
        
        // Generate summary
        const summary = await generateSummary(text);
        console.log(`   📄 Summary: ${summary.length} chars`);
        
        // SMART IMAGE SELECTION - SOLVES YOUR IMAGE ISSUE
        const finalImage = getSmartImage(extractedImage, article.title, article.category);
        console.log(`   🎯 Final image: ${hasRealImage ? "Article image" : "Smart generated"}`);
        
        // Insert into database
        const { error } = await supabase.from("news").insert({
          title: article.title.substring(0, 255),
          link: article.link.substring(0, 500),
          summary: summary.substring(0, 2000),
          image: finalImage.substring(0, 500),
          source: "theshillongtimes.com",
          category: article.category,
          section: article.section,
          language: "en",
          published_at: new Date().toISOString(),
          has_custom_image: hasRealImage,
        });
        
        if (error) {
          console.error("   ❌ Insert failed:", error.message);
          results.push({ 
            title: article.title, 
            section: article.section,
            status: "db_error",
            error: error.message 
          });
        } else {
          inserted++;
          console.log("   ✅ Inserted successfully");
          results.push({ 
            title: article.title, 
            section: article.section,
            status: "inserted",
            summary_length: summary.length,
            has_real_image: hasRealImage
          });
        }
        
      } catch (err: any) {
        console.error(`   ❌ Failed:`, err.message);
        results.push({ 
          title: article.title, 
          section: article.section,
          status: "error",
          error: err.message 
        });
      }
      
      // Delay between articles
      if (index < uniqueArticles.length - 1) {
        await new Promise(r => setTimeout(r, 1500));
      }
    }
    
    // Step 3: Return results
    return res.json({
      success: true,
      sections_scraped: SECTIONS.length,
      total_articles_found: uniqueArticles.length,
      inserted,
      image_solution: "Smart selection (article images + category-based fallbacks)",
      sections: SECTIONS.map(s => s.name),
      results: results
    });
    
  } catch (err: any) {
    console.error("🔥 Scraper crashed:", err);
    return res.status(500).json({
      success: false,
      error: err.message
    });
  }
}
