import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import * as cheerio from "cheerio";

// --------------------
// CONFIGURATION
// --------------------
const SOURCE_URL = "https://theshillongtimes.com";
const MAX_ARTICLES_PER_SECTION = 25;
const MAX_TOTAL_ARTICLES = 40;
const MAX_ARTICLE_AGE_HOURS = 168;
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
  { name: "meghalaya", url: "https://theshillongtimes.com/meghalaya-news/", category: "Meghalaya" },
  { name: "regional", url: "https://theshillongtimes.com/regional-news/", category: "Regional" },
  { name: "national", url: "https://theshillongtimes.com/national-news/", category: "National" },
  { name: "sports", url: "https://theshillongtimes.com/sports/", category: "Sports" },
  { name: "editorial", url: "https://theshillongtimes.com/editorial/", category: "Editorial" },
  { name: "homepage", url: "https://theshillongtimes.com", category: "General" },
];

type Article = {
  title: string;
  link: string;
  category: string;
  section: string;
  publishedAt?: string;
};

function isRelevantNews(title: string, text: string): boolean {
  const headline = title.toLowerCase().replace(/\s+/g, " ").trim();
  const content = text.toLowerCase();

  const nonNewsHeadline =
    /\b(merry christmas|happy christmas|happy new year|season'?s greetings|christmas decorations?|festive decorations?|decorative lights|christmas display|festival decorations?|greeting message|special offers?|promotional offer)\b/i;

  if (nonNewsHeadline.test(headline)) return false;

  if (/\b(sponsored content|advertisement|paid promotion)\b/i.test(content)) {
    return false;
  }

  return text.trim().length >= 160;
}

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

async function extractArticleContent(
  url: string
): Promise<{
  text: string;
  success: boolean;
  imageUrl: string | null;
  publishedAt: string | null;
}> {
  const response = await fetchWithRetry(url, 20000);
  if (!response) return { text: "", success: false, imageUrl: null, publishedAt: null };

  const html = await response.text();
  const $ = cheerio.load(html);

  const dateCandidates: string[] = [
    $('meta[property="article:published_time"]').attr("content") || "",
    $('meta[property="og:article:published_time"]').attr("content") || "",
    $('meta[name="pubdate"]').attr("content") || "",
    $('meta[name="publish-date"]').attr("content") || "",
    $('meta[itemprop="datePublished"]').attr("content") || "",
  ];

  // Also check structured article metadata.
  $('script[type="application/ld+json"]').each((_, element) => {
    try {
      const data = JSON.parse($(element).html() || "");

      function collectDates(value: any) {
        if (!value || typeof value !== "object") return;

        if (typeof value.datePublished === "string") {
          dateCandidates.push(value.datePublished);
        }

        if (Array.isArray(value)) {
          value.forEach(collectDates);
        } else {
          Object.values(value).forEach(collectDates);
        }
      }

      collectDates(data);
    } catch {
      // Ignore malformed structured metadata.
    }
  });

  // Use the page's time element only when structured publication dates are unavailable.
  dateCandidates.push($('time[datetime]').first().attr("datetime") || "");

  const publishedDate = dateCandidates
    .map(value => new Date(value))
    .find(date => !Number.isNaN(date.getTime()));

  if (!publishedDate) {
    log("info", "Skipping article without publication date", { url });
    return { text: "", success: false, imageUrl: null, publishedAt: null };
  }

  const publishedAt = publishedDate.toISOString();
  const ageMs = Date.now() - publishedDate.getTime();
  const maxAgeMs = MAX_ARTICLE_AGE_HOURS * 60 * 60 * 1000;

  if (ageMs > maxAgeMs || ageMs < -5 * 60 * 1000) {
    log("info", "Skipping article outside recency window", {
      url,
      publishedAt,
      ageHours: Math.round(ageMs / 3600000),
    });
    return { text: "", success: false, imageUrl: null, publishedAt };
  }

  function validImageUrl(raw: string | undefined): string | null {
    if (!raw) return null;

    try {
      const imageUrl = new URL(raw.trim(), url);
      if (!["http:", "https:"].includes(imageUrl.protocol)) return null;

      // Reject the generic 728x90 site banner.
      if (/728x90|banner|advert/i.test(imageUrl.pathname)) return null;
      if (/\.(svg|gif)(?:$|\?)/i.test(imageUrl.pathname)) return null;
      return imageUrl.href;
    } catch {
      return null;
    }
  }

  function getImageFromSrcset(srcset: string | undefined): string | null {
    if (!srcset) return null;
    const candidates = srcset.split(",").map((item) => item.trim());
    for (const candidate of candidates.reverse()) {
      const raw = candidate.split(/\s+/)[0];
      const image = validImageUrl(raw);
      if (image) return image;
    }
    return null;
  }

  let imageUrl: string | null = null;

  // The Shillong Times often stores its featured image in CSS.
  // Extract it before checking metadata, which may contain advertisements.
  const featuredImageRules = html.matchAll(
    /[^{}]*\.tdb-featured-image-bg[^{}]*\{([^}]*)\}/gi
  );

  for (const rule of featuredImageRules) {
    const backgroundMatch = rule[1].match(
      /background(?:-image)?\s*:\s*url\(\s*(['"]?)(.*?)\1\s*\)/i
    );

    imageUrl = validImageUrl(backgroundMatch?.[2]);
    if (imageUrl) break;
  }

  const imageMetaSelectors = [
    'meta[property="og:image:secure_url"]',
    'meta[property="og:image"]',
    'meta[name="twitter:image"]',
    'meta[name="twitter:image:src"]',
    'link[rel="image_src"]',
  ];

  if (!imageUrl) {
    for (const selector of imageMetaSelectors) {
      const element = $(selector).first();
      const raw = element.attr("content") || element.attr("href");
      imageUrl = validImageUrl(raw);
      if (imageUrl) break;
    }
  }

  if (!imageUrl) {
    const imageSelectors = [
      "article .td-post-featured-image img",
      "article .wp-post-image",
      ".post-thumbnail img",
      ".featured-image img",
      "article img",
    ];

    for (const selector of imageSelectors) {
      const images = $(selector);
      for (let i = 0; i < images.length; i++) {
        const img = images.eq(i);
        const details = [
          img.attr("class") || "",
          img.attr("alt") || "",
        ].join(" ").toLowerCase();

        if (/logo|avatar|icon|advert|banner/.test(details)) continue;

        const width = Number(img.attr("width") || 0);
        const height = Number(img.attr("height") || 0);
        if ((width > 0 && width < 150) || (height > 0 && height < 100)) continue;

        imageUrl =
          validImageUrl(
            img.attr("data-src") ||
            img.attr("data-lazy-src") ||
            img.attr("data-original") ||
            img.attr("data-orig-file") ||
            img.attr("src")
          ) || getImageFromSrcset(img.attr("srcset"));

        if (imageUrl) break;
      }
      if (imageUrl) break;
    }
  }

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

  if (bestLength >= 100) {
    return { text: bestText, success: true, imageUrl, publishedAt };
  }

  const allParagraphs = $("p")
    .map((_, p) => $(p).text().trim())
    .get()
    .filter((p) => !isJunkParagraph(p, 40));

  if (allParagraphs.length >= 2) {
    const combined = allParagraphs.join(" ");
    if (combined.length >= 80) {
      return { text: combined, success: true, imageUrl, publishedAt };
    }
  }

  const metaDescription =
    $('meta[property="og:description"]').attr("content") ||
    $('meta[name="description"]').attr("content");

  if (metaDescription && metaDescription.length > 50) {
    return { text: metaDescription, success: true, imageUrl, publishedAt };
  }

  log("warn", "No meaningful content found", { url });
  return { text: "", success: false, imageUrl, publishedAt };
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
  imageUrl: string | null
): Promise<"inserted" | "duplicate" | "error"> {
  const insertData: Record<string, unknown> = {
    title: article.title.substring(0, 250),
    link: article.link.substring(0, 400),
    summary: "",
    image: imageUrl ? imageUrl.substring(0, 400) : null,
    source: "theshillongtimes.com",
    category: article.category,
    language: "en",
    published_at: article.publishedAt!,
    is_featured: false,
  };

  const { error, count } = await supabase
    .from("news")
    .upsert(insertData, { onConflict: "link", ignoreDuplicates: true, count: "exact" });

  if (error) {
    log("error", "Database upsert failed", { link: article.link, error: error.message });
    return "error";
  }

  if (!count || count === 0) {
    const { error: updateError } = await supabase
      .from("news")
      .update({ category: article.category })
      .eq("link", article.link);

    if (updateError) {
      log("warn", "Could not update duplicate article category", {
        link: article.link,
        error: updateError.message,
      });
    }

    return "duplicate";
  }

  return "inserted";
}

async function featureArticle(
  supabase: ReturnType<typeof createClient>,
  article: Article,
  summary: string
): Promise<boolean> {
  const { error } = await supabase
    .from("news")
    .update({
      summary: summary.substring(0, 1500),
      is_featured: true,
    })
    .eq("link", article.link.substring(0, 400));

  if (error) {
    log("error", "Could not feature article", {
      link: article.link,
      error: error.message,
    });
    return false;
  }

  return true;
}

function sectionPriority(section: string): number {
  const priorities: Record<string, number> = {
    meghalaya: 0,
    regional: 1,
    national: 2,
    sports: 3,
    editorial: 4,
    homepage: 5,
  };

  return priorities[section] ?? 6;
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

  if (!env.CRON_SECRET) {
    return res.status(500).json({ success: false, error: "CRON_SECRET is not configured" });
  }

  const authHeader = req.headers.authorization;
  if (authHeader !== `Bearer ${env.CRON_SECRET}`) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY);

  try {
    log("info", "Scraper run starting", { sections: SECTIONS.length });

    const sectionResults = await mapWithConcurrency(SECTIONS, 3, (section) => scrapeSection(section));
    const allArticles = sectionResults.flat();

    // Deduplicate URLs, preferring the more relevant section over homepage discovery.
    const articleMap = new Map<string, Article>();

    for (const article of allArticles) {
      const existing = articleMap.get(article.link);

      if (!existing || sectionPriority(article.section) < sectionPriority(existing.section)) {
        articleMap.set(article.link, article);
      }
    }

    const candidates = Array.from(articleMap.values());

    log("info", "Unique candidates collected", { total: candidates.length });

    if (candidates.length === 0) {
      return res.json({ success: true, message: "No articles found in any section", inserted: 0 });
    }

    // Check publication date before extracting full text and images.
    const evaluatedResults = await mapWithConcurrency(candidates, CONCURRENCY, async (article) => {
      try {
        const { text, success, imageUrl, publishedAt } =
          await extractArticleContent(article.link);

        if (!success || !publishedAt || !isRelevantNews(article.title, text)) {
          return null;
        }

        return {
          article: { ...article, publishedAt },
          text,
          imageUrl,
          priority: sectionPriority(article.section),
        };
      } catch (err: any) {
        log("error", "Article extraction failed", {
          link: article.link,
          error: err.message,
        });
        return null;
      }
    });

    const evaluated = evaluatedResults
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) =>
        a.priority - b.priority ||
        new Date(b.article.publishedAt!).getTime() -
          new Date(a.article.publishedAt!).getTime()
      );

    const selected = evaluated.slice(0, MAX_TOTAL_ARTICLES);

    log("info", "Relevant articles ranked", {
      candidates: candidates.length,
      relevant: evaluated.length,
      selected: selected.length,
    });

    if (evaluated.length === 0) {
      return res.json({
        success: true,
        message: "No sufficiently relevant articles found",
        total_articles_found: candidates.length,
        total_relevant_articles: 0,
        inserted: 0,
        duplicates: 0,
        failed: 0,
      });
    }

    let inserted = 0;
    let duplicates = 0;
    let failed = 0;

    // First save every eligible article without generating summaries.
    const persistenceResults = await mapWithConcurrency(
      evaluated,
      CONCURRENCY,
      async (item) => {
        try {
          return {
            link: item.article.link,
            outcome: await upsertArticle(supabase, item.article, item.imageUrl),
          };
        } catch (err: any) {
          log("error", "Article database save failed", {
            link: item.article.link,
            error: err.message,
          });
          return { link: item.article.link, outcome: "error" as const };
        }
      }
    );

    const persistenceByLink = new Map(
      persistenceResults.map((result) => [result.link, result.outcome])
    );

    for (const result of persistenceResults) {
      if (result.outcome === "inserted") inserted++;
      else if (result.outcome === "duplicate") duplicates++;
      else failed++;
    }

    // Only successfully saved or previously existing selected articles reach AI.
    const selectedForSummary = selected.filter((item) => {
      return persistenceByLink.get(item.article.link) !== "error";
    });

    await mapWithConcurrency(selectedForSummary, CONCURRENCY, async (item) => {
      try {
        const summary = await generateSmartSummary(
          item.text,
          item.article.title,
          env.HF_TOKEN
        );

        const featured = await featureArticle(
          supabase,
          item.article,
          summary
        );

        if (!featured) failed++;
      } catch (err: any) {
        log("error", "Article summarization failed", {
          link: item.article.link,
          error: err.message,
        });
        failed++;
      }
    });

    log("info", "Scraper run complete", {
      candidates: candidates.length,
      relevant: evaluated.length,
      selected: selected.length,
      inserted,
      duplicates,
      failed,
    });

    return res.json({
      success: true,
      sections_scraped: SECTIONS.length,
      total_articles_found: candidates.length,
      total_relevant_articles: evaluated.length,
      articles_selected: selected.length,
      inserted,
      duplicates,
      failed,
      success_rate: `${Math.round(((inserted + duplicates) / evaluated.length) * 100)}%`,
    });
  } catch (err: any) {
    log("error", "Scraper crashed", { error: err.message });
    return res.status(500).json({ success: false, error: err.message });
  }
}
