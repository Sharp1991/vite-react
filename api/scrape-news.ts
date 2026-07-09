import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import * as cheerio from "cheerio";

// --------------------
// CONFIGURATION
// --------------------
const SOURCE_URL = "https://theshillongtimes.com";
const MAX_ARTICLES_PER_SECTION = 10;
const MAX_TOTAL_ARTICLES = 25;
const CONCURRENCY = 4; // how many articles to process in parallel
const MAX_RETRIES = 2; // per network call

const HF_API_URL =
  "https://api-inference.huggingface.co/models/google/flan-t5-base";

// --------------------
// ENV VALIDATION (fail fast, with a clear error, not a crash on module load)
// --------------------
function getEnv() {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const HF_TOKEN = process.env.HUGGINGFACE_TOKEN || "";
  // TODO: set CRON_SECRET later and re-enable enforcement in the handler below.
  // Leaving it optional for now so this works without extra setup.
  const CRON_SECRET = process.env.CRON_SECRET || "";

  const missing: string[] = [];
  if (!SUPABASE_URL) missing.push("SUPABASE_URL");
  if (!SUPABASE_ANON_KEY) missing.push("SUPABASE_ANON_KEY");

  if (missing.length > 0) {
    throw new Error(`Missing required env vars: ${missing.join(", ")}`);
  }

  return { SUPABASE_URL: SUPABASE_URL!, SUPABASE_ANON_KEY: SUPABASE_ANON_KEY!, HF_TOKEN, CRON_SECRET };
}

// --------------------
// SECTIONS TO SCRAPE
// --------------------
const SECTIONS = [
  { name: "homepage", url: "https://theshillongtimes.com", category: "General" },
  { name: "meghalaya", url: "https://theshillongtimes.com/meghalaya-news/", category: "Meghalaya" },
  { name: "national", url: "https://theshillongtimes.com/national-news/", category: "National" },
  { name: "sports", url: "https://theshillongtimes.com/sports/", category: "Sports" },
  { name: "regional", url: "https://theshillongtimes.com/regional-news/", category: "Regional" },
  { name: "editorial", url: "https://theshillongtimes.com/editorial/", category: "Editorial" },
];

type Article = {
  title: string;
  link: string;
  category: string;
  section: string;
};

// --------------------
// SIMPLE STRUCTURED LOGGER
// --------------------
function log(level: "info" | "warn" | "error", msg: string, meta?: Record<string, unknown>) {
  console.log(JSON.stringify({ level, msg, ...meta, ts: new Date().toISOString() }));
}

// --------------------
// CONCURRENCY LIMITER (tiny, no dependency needed)
// --------------------
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await fn(items[i], i);
    }
  }

  await Promise.all(new Array(Math.min(limit, items.length)).fill(0).map(worker));
  return results;
}

// --------------------
// FETCH WITH RETRY + TIMEOUT
// --------------------
async function fetchWithRetry(url: string, timeoutMs: number, retries = MAX_RETRIES): Promise<Response | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; NewsAggregatorBot/1.0; +mailto:you@example.com)",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok) return response;
      log("warn", "Non-OK response", { url, status: response.status, attempt });
    } catch (err: any) {
      log("warn", "Fetch failed", { url, attempt, error: err.message });
    }
    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1))); // small backoff
    }
  }
  return null;
}

// --------------------
// DETERMINISTIC IMAGE SEED (same article -> same image, every time)
// --------------------
function generateSmartImage(title: string, link: string, category: string): string {
  const titleWords = title.toLowerCase().split(/\s+/).filter((w) => w.length > 3).slice(0, 3);

  const categoryKeywords: Record<string, string[]> = {
    Meghalaya: ["meghalaya", "shillong", "northeast", "hills", "rainfall"],
    National: ["india", "delhi", "government", "parliament", "flag"],
    Sports: ["sports", "cricket", "football", "stadium", "athlete"],
    Regional: ["northeast", "assam", "culture", "tradition", "festival"],
    Editorial: ["newspaper", "editorial", "writing", "journalism", "press"],
    General: ["news", "headlines", "newspaper", "media", "reporting"],
  };

  const keywords = [...titleWords, ...(categoryKeywords[category] || ["news", "article"])];
  const uniqueKeywords = [...new Set(keywords)].filter(Boolean);
  const base = uniqueKeywords.join("-").substring(0, 40).replace(/[^a-z0-9-]/g, "");

  // Deterministic hash from the article link so the seed never changes on re-runs
  let hash = 0;
  for (let i = 0; i < link.length; i++) {
    hash = (hash * 31 + link.charCodeAt(i)) >>> 0;
  }

  return `https://picsum.photos/seed/${base}-${hash}/800/600`;
}

// --------------------
// CONTENT EXTRACTION
// --------------------
const JUNK_PATTERNS = [
  "advertisement",
  "sponsored",
  "read also",
  "also read",
  "related posts",
  "follow us",
  "share on",
];

function isJunkParagraph(p: string, minLength: number): boolean {
  const lower = p.toLowerCase();
  if (p.length < minLength) return true;
  if (JUNK_PATTERNS.some((pattern) => lower.includes(pattern))) return true;
  if (/^©\s*20\d{2}/.test(lower)) return true;
  if (/^tags?:/i.test(lower)) return true;
  if (/^category:/i.test(lower)) return true;
  return false;
}

async function extractArticleContent(url: string): Promise<{ text: string; success: boolean }> {
  const response = await fetchWithRetry(url, 20000);
  if (!response) return { text: "", success: false };

  const html = await response.text();
  const $ = cheerio.load(html);

  const contentSelectors = [
    "article .td-post-content",
    "article .entry-content",
    ".td-post-content",
    ".post-content",
    ".article-content",
    "article",
    ".post",
    ".entry",
  ];

  let bestText = "";
  let bestLength = 0;

  for (const selector of contentSelectors) {
    const content = $(selector);
    if (content.length === 0) continue;

    const paragraphs = content
      .find("p")
      .map((_, p) => $(p).text().trim())
      .get()
      .filter((p) => !isJunkParagraph(p, 30));

    if (paragraphs.length > 0) {
      const text = paragraphs.join(" ");
      if (text.length > bestLength) {
        bestText = text;
        bestLength = text.length;
      }
    }
  }

  if (bestLength >= 100) return { text: bestText, success: true };

  const allParagraphs = $("p")
    .map((_, p) => $(p).text().trim())
    .get()
    .filter((p) => !isJunkParagraph(p, 40));

  if (allParagraphs.length >= 2) {
    const combined = allParagraphs.join(" ");
    if (combined.length >= 80) return { text: combined, success: true };
  }

  const metaDescription =
    $('meta[property="og:description"]').attr("content") || $('meta[name="description"]').attr("content");

  if (metaDescription && metaDescription.length > 50) {
    return { text: metaDescription, success: true };
  }

  log("warn", "No meaningful content found", { url });
  return { text: "", success: false };
}

// --------------------
// SUMMARY GENERATION
// --------------------
async function generateSmartSummary(text: string, title: string, hfToken: string): Promise<string> {
  if (text.length < 120) {
    return `${title}. ${text || "Latest news update."}`;
  }

  const cleanText = text.replace(/\s+/g, " ").trim();
  const inputText = cleanText.substring(0, 1000);

  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (hfToken) headers["Authorization"] = `Bearer ${hfToken}`;

    const response = await fetch(HF_API_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({
        inputs: `Summarize this news article: ${inputText}`,
        parameters: { max_length: 150, min_length: 60, temperature: 0.7, do_sample: true },
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (response.ok) {
      const data = await response.json();
      const summary = data?.[0]?.generated_text || data?.generated_text || "";
      if (summary && summary.length > 40) {
        return summary.replace(/\n+/g, " ").trim();
      }
    }
  } catch (err: any) {
    log("warn", "HuggingFace summarization failed, using fallback", { error: err.message });
  }

  const sentences = cleanText.split(/[.!?]+/).filter((s) => s.trim().length > 30);
  if (sentences.length >= 2) {
    return `${sentences[0]}. ${sentences[sentences.length - 1]}.`;
  }
  if (sentences.length >= 1) {
    return `${sentences.slice(0, Math.min(3, sentences.length)).join(". ")}.`;
  }
  return `${title}. ${cleanText.substring(0, 120)}...`;
}

// --------------------
// SECTION SCRAPING
// --------------------
function currentYearPatterns(): RegExp[] {
  const thisYear = new Date().getFullYear();
  return [thisYear, thisYear - 1].map((y) => new RegExp(`/${y}/`));
}

async function scrapeSection(section: (typeof SECTIONS)[0]): Promise<Article[]> {
  const response = await fetchWithRetry(section.url, 15000);
  if (!response) {
    log("warn", "Failed to fetch section", { section: section.name });
    return [];
  }

  const html = await response.text();
  const $ = cheerio.load(html);
  const articles: Article[] = [];
  const yearPatterns = currentYearPatterns();

  const linkSelectors = [
    "h3 a",
    "h2 a",
    "h1 a",
    ".td-module-title a",
    ".entry-title a",
    ".post-title a",
  ];

  for (const selector of linkSelectors) {
    if (articles.length >= MAX_ARTICLES_PER_SECTION) break;

    $(selector).each((_, el) => {
      if (articles.length >= MAX_ARTICLES_PER_SECTION) return false;

      const title = $(el).text().trim();
      let link = $(el).attr("href");
      if (!title || !link || title.length < 8) return;

      const invalidPatterns = ["/category/", "/author/", "/tag/", "/page/", "#", "javascript:", "mailto:", "tel:", ".pdf"];
      if (invalidPatterns.some((p) => link!.includes(p))) return;

      if (!link.startsWith("http")) {
        link = link.startsWith("/") ? `${SOURCE_URL}${link}` : `${SOURCE_URL}/${link}`;
      }

      if (articles.some((a) => a.link === link)) return;

      const looksLikeArticle =
        yearPatterns.some((re) => re.test(link!)) || link!.includes("-news") || title.split(" ").length >= 4;

      if (looksLikeArticle) {
        articles.push({ title, link: link!, category: section.category, section: section.name });
      }
    });
  }

  log("info", "Section scraped", { section: section.name, count: articles.length });
  return articles;
}

// --------------------
// DB INSERT (upsert avoids the check-then-insert race condition)
// --------------------
async function upsertArticle(
  supabase: ReturnType<typeof createClient>,
  article: Article,
  summary: string
): Promise<"inserted" | "duplicate" | "error"> {
  const imageUrl = generateSmartImage(article.title, article.link, article.category);

  const insertData: Record<string, unknown> = {
    title: article.title.substring(0, 250),
    link: article.link.substring(0, 400),
    summary: summary.substring(0, 1500),
    image: imageUrl.substring(0, 400),
    source: "theshillongtimes.com",
    category: article.category,
    language: "en",
    published_at: new Date().toISOString(),
  };

  const dateMatch = article.link.match(/\/(\d{4})\/(\d{2})\/(\d{2})\//);
  if (dateMatch) {
    const [, year, month, day] = dateMatch;
    // Treat as IST midnight since the source is an Indian publication
    insertData.published_at = new Date(`${year}-${month}-${day}T00:00:00+05:30`).toISOString();
  }

  // Requires a UNIQUE constraint on the `link` column in Supabase.
  const { error, count } = await supabase
    .from("news")
    .upsert(insertData, { onConflict: "link", ignoreDuplicates: true, count: "exact" });

  if (error) {
    log("error", "Database upsert failed", { link: article.link, error: error.message });
    return "error";
  }

  // With ignoreDuplicates: true, count is 0 when the row already existed.
  return count && count > 0 ? "inserted" : "duplicate";
}

// --------------------
// API HANDLER
// --------------------
export default async function handler(req: VercelRequest, res: VercelResponse) {
  // --- Auth check ---
  // Vercel Cron sends this header automatically when triggering scheduled jobs.
  // Manual calls must pass ?secret=... or an Authorization header with the same value.
  let env;
  try {
    env = getEnv();
  } catch (err: any) {
    log("error", "Environment misconfigured", { error: err.message });
    return res.status(500).json({ success: false, error: err.message });
  }

  // TODO: enforce auth once CRON_SECRET is set up. For now this is a no-op
  // so the endpoint works without extra config — anyone with the URL can
  // trigger it in the meantime, so don't share the URL publicly yet.
  if (env.CRON_SECRET) {
    const authHeader = req.headers.authorization;
    const providedSecret = authHeader?.replace("Bearer ", "") || (req.query.secret as string | undefined);
    const isVercelCron = req.headers["x-vercel-cron"] === "1";

    if (!isVercelCron && providedSecret !== env.CRON_SECRET) {
      return res.status(401).json({ success: false, error: "Unauthorized" });
    }
  }

  const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY);

  try {
    log("info", "Scraper run starting", { sections: SECTIONS.length });

    const sectionResults = await mapWithConcurrency(SECTIONS, 3, (section) => scrapeSection(section));
    const allArticles = sectionResults.flat();

    const uniqueArticles = Array.from(new Map(allArticles.map((a) => [a.link, a])).values()).slice(
      0,
      MAX_TOTAL_ARTICLES
    );

    log("info", "Unique articles collected", { total: uniqueArticles.length });

    if (uniqueArticles.length === 0) {
      return res.json({ success: true, message: "No articles found in any section", inserted: 0 });
    }

    let inserted = 0;
    let duplicates = 0;
    let failed = 0;

    await mapWithConcurrency(uniqueArticles, CONCURRENCY, async (article) => {
      try {
        const { text, success } = await extractArticleContent(article.link);

        let summary: string;
        if (!success || text.length < 50) {
          if (text.length > 10) {
            summary = `${article.title}. ${text.substring(0, 100)}...`;
          } else {
            failed++;
            return;
          }
        } else {
          summary = await generateSmartSummary(text, article.title, env.HF_TOKEN);
        }

        const outcome = await upsertArticle(supabase, article, summary);
        if (outcome === "inserted") inserted++;
        else if (outcome === "duplicate") duplicates++;
        else failed++;
      } catch (err: any) {
        log("error", "Article processing failed", { link: article.link, error: err.message });
        failed++;
      }
    });

    log("info", "Scraper run complete", { inserted, duplicates, failed });

    return res.json({
      success: true,
      sections_scraped: SECTIONS.length,
      total_articles_found: uniqueArticles.length,
      inserted,
      duplicates,
      failed,
      success_rate: `${Math.round((inserted / uniqueArticles.length) * 100)}%`,
    });
  } catch (err: any) {
    log("error", "Scraper crashed", { error: err.message });
    return res.status(500).json({ success: false, error: err.message });
  }
}
