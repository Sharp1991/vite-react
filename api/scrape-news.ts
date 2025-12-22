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

// Multiple HuggingFace models to try
const HF_MODELS = [
  "https://api-inference.huggingface.co/models/facebook/bart-large-cnn",  // Best for news
  "https://api-inference.huggingface.co/models/google/pegasus-cnn_dailymail",  // News-specific
  "https://api-inference.huggingface.co/models/google/flan-t5-base",  // Reliable fallback
];

const HF_TOKEN = process.env.HUGGINGFACE_TOKEN || "";

// --------------------
// HELPERS
// --------------------
// FIXED: Truly random images each time
function getRandomImage() {
  const seeds = [
    "news", "article", "headline", "breaking", "update",
    "report", "coverage", "journalism", "media", "press"
  ];
  const randomSeed = seeds[Math.floor(Math.random() * seeds.length)];
  const timestamp = Date.now();
  const randomNum = Math.floor(Math.random() * 10000);
  
  // Use Picsum with truly random parameters
  return `https://picsum.photos/seed/${randomSeed}-${timestamp}-${randomNum}/800/600`;
}

// Alternative: Use relevant news-themed images
function getNewsThemedImage(keyword = "news") {
  const categories = ["business", "technology", "politics", "sports", "entertainment"];
  const category = categories[Math.floor(Math.random() * categories.length)];
  return `https://source.unsplash.com/random/800x600/?${category},${keyword}&sig=${Date.now()}`;
}

// IMPROVED: Better HuggingFace summarization
async function generateSummary(text: string): Promise<string> {
  const cleanText = text.replace(/\s+/g, " ").trim();
  
  // Prepare better input for summarization
  let inputText = cleanText;
  
  // If text is too short, don't summarize
  if (cleanText.length < 300) {
    return cleanText.substring(0, 200) + (cleanText.length > 200 ? "..." : "");
  }
  
  // Truncate to optimal length for HuggingFace
  if (cleanText.length > 1500) {
    // Take first paragraph and last paragraph for context
    const paragraphs = cleanText.split(/\.\s+/);
    if (paragraphs.length > 3) {
      inputText = paragraphs[0] + ". " + 
                  paragraphs[1] + ". " + 
                  paragraphs[paragraphs.length - 1] + ".";
    }
    inputText = inputText.substring(0, 1200);
  }
  
  const headers: Record<string, string> = { 
    "Content-Type": "application/json" 
  };
  
  if (HF_TOKEN) {
    headers["Authorization"] = `Bearer ${HF_TOKEN}`;
  }

  // Try multiple models
  for (const modelUrl of HF_MODELS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        console.log(`   🤖 Trying ${modelUrl.split('/').pop()} (attempt ${attempt})`);
        
        const response = await fetch(modelUrl, {
          method: "POST",
          headers,
          body: JSON.stringify({
            inputs: inputText,
            parameters: {
              max_length: 180,      // Increased for better summaries
              min_length: 80,       // Increased minimum
              do_sample: true,      // Better than greedy for diversity
              temperature: 0.8,     // Add some creativity
              top_p: 0.9,
              repetition_penalty: 2.0, // Prevent repetition
            },
          }),
          signal: AbortSignal.timeout(30000),
        });

        if (response.status === 503) {
          console.log(`   ⏳ Model loading, trying next...`);
          await new Promise(r => setTimeout(r, 3000));
          continue;
        }

        if (!response.ok) {
          console.log(`   ⚠️ Model failed: ${response.status}`);
          continue; // Try next model
        }

        const data = await response.json();
        let summary = data?.[0]?.summary_text || 
                     data?.summary_text || 
                     data?.generated_text ||
                     "";

        // Clean up the summary
        if (summary) {
          summary = summary
            .replace(/\n+/g, " ")
            .replace(/\s+/g, " ")
            .trim();
          
          // Ensure summary is meaningful length
          if (summary.length >= 60 && summary.length <= 300) {
            console.log(`   ✅ Good summary (${summary.length} chars)`);
            return summary;
          } else if (summary.length > 0) {
            console.log(`   📏 Summary length: ${summary.length} chars`);
            // Keep it anyway, but note the length
          }
        }
      } catch (err: any) {
        console.log(`   ❌ Attempt failed: ${err.message}`);
      }
      
      await new Promise(r => setTimeout(r, 2000));
    }
  }

  // FALLBACK: Intelligent extraction
  console.log(`   🔄 Using intelligent fallback summary`);
  return extractIntelligentSummary(cleanText);
}

// Intelligent fallback when HF fails
function extractIntelligentSummary(text: string): string {
  const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 20);
  
  if (sentences.length === 0) {
    return text.substring(0, 150) + (text.length > 150 ? "..." : "");
  }
  
  // Strategy 1: First and last sentence (often contains conclusion)
  if (sentences.length >= 3) {
    const summary = sentences[0] + ". " + sentences[sentences.length - 1] + ".";
    if (summary.length > 60 && summary.length < 250) {
      return summary;
    }
  }
  
  // Strategy 2: Extract key sentences (simple algorithm)
  const words = text.toLowerCase().split(/\s+/);
  const wordFrequency: Record<string, number> = {};
  
  // Count word frequency (excluding common words)
  const stopWords = new Set(['the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by']);
  
  words.forEach(word => {
    const cleanWord = word.replace(/[^a-z]/g, '');
    if (cleanWord.length > 3 && !stopWords.has(cleanWord)) {
      wordFrequency[cleanWord] = (wordFrequency[cleanWord] || 0) + 1;
    }
  });
  
  // Find sentences with important words
  let bestSentence = sentences[0];
  let maxScore = 0;
  
  sentences.forEach(sentence => {
    let score = 0;
    const sentenceWords = sentence.toLowerCase().split(/\s+/);
    
    sentenceWords.forEach(word => {
      const cleanWord = word.replace(/[^a-z]/g, '');
      if (wordFrequency[cleanWord]) {
        score += wordFrequency[cleanWord];
      }
    });
    
    // Prefer medium-length sentences
    if (sentence.length > 40 && sentence.length < 120) {
      score *= 1.5;
    }
    
    if (score > maxScore) {
      maxScore = score;
      bestSentence = sentence;
    }
  });
  
  const result = bestSentence.trim() + ".";
  return result.length > 300 ? result.substring(0, 300) + "..." : result;
}

// IMPROVED: Better article content extraction
async function extractArticleContent(url: string) {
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
    
    // Try multiple strategies to find main content
    let articleText = "";
    
    // Strategy 1: Look for article content divs
    const contentSelectors = [
      "article .entry-content",
      "article .post-content",
      ".td-post-content",
      ".article-content",
      ".post-content",
      "article",
      ".post"
    ];
    
    for (const selector of contentSelectors) {
      const content = $(selector);
      if (content.length > 0) {
        // Extract paragraphs
        const paragraphs = content.find("p")
          .map((_, p) => $(p).text().trim())
          .get()
          .filter(p => p.length > 30 && !p.includes("ADVERTISEMENT") && !p.includes("Read more"));
        
        if (paragraphs.length >= 2) {
          articleText = paragraphs.join(" ");
          break;
        }
      }
    }
    
    // Strategy 2: Extract all paragraphs and filter
    if (articleText.length < 200) {
      const allParagraphs = $("p")
        .map((_, p) => $(p).text().trim())
        .get()
        .filter(p => p.length > 40 && 
                !p.includes("©") && 
                !p.includes("Subscribe") &&
                !p.match(/^http/) &&
                !p.includes("Also read"));
      
      articleText = allParagraphs.join(" ");
    }
    
    // Extract image - MULTIPLE STRATEGIES
    let imageUrl = "";
    
    // 1. Open Graph image
    imageUrl = $('meta[property="og:image"]').attr("content") || "";
    
    // 2. Twitter image
    if (!imageUrl) {
      imageUrl = $('meta[name="twitter:image"]').attr("content") || "";
    }
    
    // 3. First content image
    if (!imageUrl) {
      imageUrl = $("article img, .post-content img, .entry-content img").first().attr("src") || "";
    }
    
    // 4. Any image in content
    if (!imageUrl) {
      const images = $("img").filter((_, img) => {
        const src = $(img).attr("src") || "";
        return src.includes("uploads") || src.includes("wp-content") || src.includes("news");
      });
      if (images.length > 0) {
        imageUrl = images.first().attr("src") || "";
      }
    }
    
    // Make image URL absolute if relative
    if (imageUrl && !imageUrl.startsWith("http")) {
      if (imageUrl.startsWith("//")) {
        imageUrl = "https:" + imageUrl;
      } else if (imageUrl.startsWith("/")) {
        imageUrl = SOURCE_URL + imageUrl;
      } else {
        imageUrl = SOURCE_URL + "/" + imageUrl;
      }
    }
    
    return { 
      text: articleText, 
      image: imageUrl,
      success: articleText.length > 100 
    };
    
  } catch (err: any) {
    console.error(`Failed to extract from ${url}:`, err.message);
    return { text: "", image: "", success: false };
  }
}

// --------------------
// MAIN HANDLER
// --------------------
export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  try {
    console.log("🚀 Starting improved scraper...");
    
    // Fetch homepage
    const response = await fetch(SOURCE_URL, {
      headers: { "User-Agent": "Mozilla/5.0" }
    });
    
    if (!response.ok) {
      throw new Error(`Homepage failed: ${response.status}`);
    }
    
    const html = await response.text();
    const $ = cheerio.load(html);
    
    // Extract articles - CORRECT SELECTOR
    const candidates: Array<{ title: string; link: string }> = [];

    $("h3 a, h2 a").each((_, el) => {
      if (candidates.length >= MAX_ARTICLES) return false;

      const title = $(el).text().trim();
      let link = $(el).attr("href");

      if (!title || !link || title.length < 10) return;
      
      // Skip non-article links
      if (link.includes("/category/") || link.includes("/author/") || link.includes("/tag/")) {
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
        message: "No articles found",
        debug: {
          total_links: $("a").length,
          page_title: $("title").text()
        }
      });
    }

    let inserted = 0;
    let processed = 0;
    const results = [];

    // Process each article
    for (const [index, item] of candidates.entries()) {
      processed++;
      console.log(`\n--- [${index + 1}/${candidates.length}] ${item.title.substring(0, 60)}...`);
      
      try {
        // Duplicate check
        const { data: exists } = await supabase
          .from("news")
          .select("id")
          .eq("link", item.link)
          .maybeSingle();

        if (exists) {
          console.log("   ⏭️ Already exists, skipping");
          results.push({ title: item.title, status: "duplicate" });
          continue;
        }

        // Extract article content
        const { text, image, success } = await extractArticleContent(item.link);
        
        if (!success || text.length < 200) {
          console.log(`   ⚠️ Insufficient content (${text.length} chars), skipping`);
          results.push({ title: item.title, status: "no_content", length: text.length });
          continue;
        }

        console.log(`   📝 Content: ${text.length} chars`);
        console.log(`   🖼️ Image: ${image ? "Found" : "Not found"}`);
        
        // Generate summary
        const summary = await generateSummary(text);
        console.log(`   📄 Summary: ${summary.length} chars`);
        console.log(`   Preview: ${summary.substring(0, 80)}...`);

        // Decide on image: Use article image if available, otherwise random
        const finalImage = image && image.length > 10 
          ? image 
          : getNewsThemedImage(item.title.split(" ")[0]); // Use first word as keyword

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
          results.push({ title: item.title, status: "db_error", error: error.message });
        } else {
          inserted++;
          console.log("   ✅ Inserted successfully");
          results.push({ 
            title: item.title, 
            status: "inserted", 
            summary_length: summary.length,
            has_custom_image: !!image
          });
        }

      } catch (err: any) {
        console.error(`   ❌ Failed:`, err.message);
        results.push({ title: item.title, status: "error", error: err.message });
      }
      
      // Small delay between articles
      if (index < candidates.length - 1) {
        await new Promise(r => setTimeout(r, 1500));
      }
    }

    return res.json({
      success: true,
      processed,
      inserted,
      model: "HuggingFace Multi-Model",
      cost: "$0.00",
      note: inserted > 0 ? "New articles inserted" : "No new articles",
      results: results,
      image_source: "Article images + Unsplash fallback"
    });
    
  } catch (err: any) {
    console.error("🔥 Scraper crashed:", err);
    return res.status(500).json({ 
      success: false,
      error: err.message
    });
  }
}
