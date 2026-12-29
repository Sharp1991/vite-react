import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import * as cheerio from "cheerio";
import OpenAI from "openai";

const SOURCE_URL = "https://mawphor.com";
const MAX_ARTICLES_PER_SECTION = 25;
const MAX_TOTAL_ARTICLES = 40;
const MAX_ARTICLE_AGE_HOURS = 240;
const CONCURRENCY = 4;
const MAX_RETRIES = 2;

const SECTIONS = [
  { name: "meghalaya", url: `${SOURCE_URL}/category/meghalaya/`, category: "Meghalaya" },
  { name: "north-east", url: `${SOURCE_URL}/category/north-east/`, category: "North East" },
  { name: "national", url: `${SOURCE_URL}/category/national/`, category: "National" },
  { name: "cover-story", url: `${SOURCE_URL}/category/cover-story/`, category: "Cover Story" },
  { name: "education", url: `${SOURCE_URL}/category/education/`, category: "Education" },
  { name: "health", url: `${SOURCE_URL}/category/health/`, category: "Health" },
  { name: "editorial", url: `${SOURCE_URL}/category/editorial/`, category: "Editorial" },
];

type Article = {
  title: string;
  link: string;
  category: string;
  section: string;
  publishedAt?: string;
};

function log(
  level: "info" | "warn" | "error",
  msg: string,
  meta?: Record<string, unknown>
) {
  console.log(JSON.stringify({
    level,
    msg,
    ...meta,
    ts: new Date().toISOString(),
  }));
}

function getEnv() {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const CRON_SECRET = process.env.CRON_SECRET || "";
  const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

  const missing: string[] = [];
  if (!SUPABASE_URL) missing.push("SUPABASE_URL");
  if (!SUPABASE_ANON_KEY) missing.push("SUPABASE_ANON_KEY");
  if (!OPENAI_API_KEY) missing.push("OPENAI_API_KEY");

  if (missing.length) {
    throw new Error(`Missing environment variables: ${missing.join(", ")}`);
  }

  return {
    SUPABASE_URL: SUPABASE_URL!,
    SUPABASE_ANON_KEY: SUPABASE_ANON_KEY!,
    CRON_SECRET,
    OPENAI_API_KEY: OPENAI_API_KEY!,
  };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await fn(items[index], index);
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.min(limit, items.length) },
      () => worker()
    )
  );

  return results;
}

async function fetchWithRetry(
  url: string,
  timeoutMs: number,
  retries = MAX_RETRIES
): Promise<Response | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; MeghalayaNewsBot/1.0)",
          Accept: "text/html,application/xhtml+xml,*/*",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.ok) return response;

      log("warn", "Non-OK response", {
        url,
        status: response.status,
        attempt,
      });
    } catch (err: any) {
      log("warn", "Fetch failed", {
        url,
        attempt,
        error: err.message,
      });
    }

    if (attempt < retries) {
      await new Promise(resolve =>
        setTimeout(resolve, 500 * (attempt + 1))
      );
    }
  }

  return null;
}

function isRelevantNews(title: string, text: string): boolean {
  if (text.trim().length < 160) return false;

  const content = `${title} ${text}`.toLowerCase();

  if (
    /\b(advertisement|sponsored content|paid promotion)\b/i.test(content)
  ) {
    return false;
  }

  return true;
}

function collectJsonDates(value: any, dates: string[]) {
  if (!value || typeof value !== "object") return;

  if (typeof value.datePublished === "string") {
    dates.push(value.datePublished);
  }

  if (Array.isArray(value)) {
    value.forEach(item => collectJsonDates(item, dates));
  } else {
    Object.values(value).forEach(item =>
      collectJsonDates(item, dates)
    );
  }
}

function validImageUrl(raw: string | undefined, baseUrl: string): string | null {
  if (!raw) return null;

  try {
    const imageUrl = new URL(raw.trim(), baseUrl);

    if (!["http:", "https:"].includes(imageUrl.protocol)) return null;
    if (/\.(svg|gif)(?:$|\?)/i.test(imageUrl.pathname)) return null;
    if (/banner|advert|logo/i.test(imageUrl.pathname)) return null;

    return imageUrl.href;
  } catch {
    return null;
  }
}

async function extractArticleContent(url: string): Promise<{
  text: string;
  success: boolean;
  imageUrl: string | null;
  publishedAt: string | null;
}> {
  const response = await fetchWithRetry(url, 20000);

  if (!response) {
    return {
      text: "",
      success: false,
      imageUrl: null,
      publishedAt: null,
    };
  }

  const html = await response.text();
  const $ = cheerio.load(html);

  // Publication date: Open Graph first, then JSON-LD, then time element.
  const dateCandidates: string[] = [
    $('meta[property="article:published_time"]').attr("content") || "",
    $('meta[itemprop="datePublished"]').attr("content") || "",
    $('meta[name="pubdate"]').attr("content") || "",
  ];

  $('script[type="application/ld+json"]').each((_, element) => {
    try {
      collectJsonDates(
        JSON.parse($(element).html() || ""),
        dateCandidates
      );
    } catch {
      // Ignore malformed JSON-LD.
    }
  });

  dateCandidates.push(
    $('time[datetime]').first().attr("datetime") || ""
  );

  const publishedDate = dateCandidates
    .map(value => new Date(value))
    .find(date => !Number.isNaN(date.getTime()));

  if (!publishedDate) {
    log("info", "Skipping article without publication date", { url });

    return {
      text: "",
      success: false,
      imageUrl: null,
      publishedAt: null,
    };
  }

  const publishedAt = publishedDate.toISOString();
  const ageMs = Date.now() - publishedDate.getTime();
  const maxAgeMs = MAX_ARTICLE_AGE_HOURS * 60 * 60 * 1000;

  if (ageMs > maxAgeMs || ageMs < -5 * 60 * 1000) {
    log("info", "Article outside recency window", {
      url,
      publishedAt,
      ageHours: Math.round(ageMs / 3600000),
    });

    return {
      text: "",
      success: false,
      imageUrl: null,
      publishedAt,
    };
  }

  // Mawphor featured image.
  const imageMetaSelectors = [
    'meta[property="og:image:secure_url"]',
    'meta[property="og:image"]',
    'meta[name="twitter:image"]',
  ];

  let imageUrl: string | null = null;

  for (const selector of imageMetaSelectors) {
    imageUrl = validImageUrl(
      $(selector).first().attr("content"),
      url
    );

    if (imageUrl) break;
  }

  if (!imageUrl) {
    const image = $(".entry-content.single-post-content img").first();

    imageUrl = validImageUrl(
      image.attr("data-src") ||
      image.attr("data-lazy-src") ||
      image.attr("src"),
      url
    );
  }

  // Mawphor article body.
  const content = $(".entry-content.single-post-content").first();

  content.find(
    "script, style, iframe, form, .sharedaddy, .post-share"
  ).remove();

  const paragraphs = content
    .find("p")
    .map((_, element) => $(element).text().replace(/\s+/g, " ").trim())
    .get()
    .filter(text =>
      text.length >= 30 &&
      !/^(advertisement|sponsored|read also|related posts)/i.test(text)
    );

  const text = paragraphs.join(" ").trim();

  if (text.length >= 100) {
    return {
      text,
      success: true,
      imageUrl,
      publishedAt,
    };
  }

  // Avoid importing navigation or related-story text as article content.
  log("warn", "No meaningful article content found", { url });

  return {
    text: "",
    success: false,
    imageUrl,
    publishedAt,
  };
}

async function scrapeSection(
  section: typeof SECTIONS[number]
): Promise<Article[]> {
  const response = await fetchWithRetry(section.url, 15000);

  if (!response) {
    log("warn", "Failed to fetch category", {
      section: section.name,
    });
    return [];
  }

  const html = await response.text();
  const $ = cheerio.load(html);
  const articles: Article[] = [];
  const seen = new Set<string>();

  $("article").each((_, element) => {
    if (articles.length >= MAX_ARTICLES_PER_SECTION) return false;

    const article = $(element);
    const heading = article.find("h2.title").first();
    const anchor = heading.find("a").first();

    const title =
      anchor.attr("title")?.trim() ||
      anchor.text().trim() ||
      heading.text().trim();

    const rawLink = anchor.attr("href");

    if (!title || !rawLink || title.length < 8) return;

    let link: string;

    try {
      const parsed = new URL(rawLink, SOURCE_URL);

      if (parsed.hostname !== "mawphor.com" &&
          parsed.hostname !== "www.mawphor.com") return;

      if (
        parsed.pathname.includes("/category/") ||
        parsed.pathname.includes("/author/") ||
        parsed.pathname.includes("/tag/")
      ) return;

      parsed.hash = "";
      link = parsed.href;
    } catch {
      return;
    }

    if (seen.has(link)) return;
    seen.add(link);

    articles.push({
      title,
      link,
      category: section.category,
      section: section.name,
    });
  });

  log("info", "Category scraped", {
    section: section.name,
    count: articles.length,
  });

  return articles;
}

async function generateKhasiSummary(
  text: string,
  title: string,
  apiKey: string
): Promise<string> {
  const cleanText = text.replace(/\s+/g, " ").trim();

  const sentences = cleanText
    .match(/[^.!?।]+[.!?।]?/g)
    ?.map(sentence => sentence.trim())
    .filter(sentence => sentence.length > 25) || [];

  let fallback = "";
  if (sentences.length >= 2) {
    fallback = sentences.slice(0, 2).join(" ").substring(0, 1500);
  } else if (sentences.length === 1) {
    fallback = sentences[0].substring(0, 1500);
  } else {
    fallback = `${title}. ${cleanText.substring(0, 1000)}`;
  }

  try {
    const client = new OpenAI({ apiKey });
    const response = await client.responses.create({
      model: "gpt-6-luna",
      instructions: [
        "You are a professional Khasi-language news editor.",
        "Write in natural, clear Khasi, following the language and script of the source.",
        "Summarise the report in 2–3 concise sentences.",
        "Do not translate the report into English.",
        "Preserve names, locations, dates, numbers and attributions accurately.",
        "Do not invent facts, add opinions or change the meaning.",
        "Return only the Khasi summary, without a headline or introduction."
      ].join(" "),
      input: `Headline: ${title}\n\nArticle:\n${cleanText.substring(0, 12000)}`
    });

    const summary = response.output_text?.trim();
    return summary ? summary.substring(0, 1500) : fallback;
  } catch (error) {
    log("error", "Khasi AI summary failed; using article-text fallback", {
      title,
      error: error instanceof Error ? error.message : String(error),
    });
    return fallback;
  }
}

async function upsertArticle(
  supabase: ReturnType<typeof createClient>,
  article: Article,
  imageUrl: string | null
): Promise<"inserted" | "duplicate" | "error"> {
  const insertData = {
    title: article.title.substring(0, 250),
    link: article.link.substring(0, 400),
    summary: "",
    image: imageUrl ? imageUrl.substring(0, 400) : null,
    source: "mawphor.com",
    category: article.category,
    language: "kha",
    published_at: article.publishedAt!,
    is_featured: false,
  };

  const { error, count } = await supabase
    .from("news")
    .upsert(insertData, {
      onConflict: "link",
      ignoreDuplicates: true,
      count: "exact",
    });

  if (error) {
    log("error", "Database upsert failed", {
      link: article.link,
      error: error.message,
    });
    return "error";
  }

  if (!count || count === 0) {
    const { error: updateError } = await supabase
      .from("news")
      .update({ category: article.category })
      .eq("link", article.link);

    if (updateError) {
      log("warn", "Duplicate category update failed", {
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
    "north-east": 1,
    national: 2,
    "cover-story": 3,
    education: 4,
    health: 5,
    editorial: 6,
  };

  return priorities[section] ?? 7;
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  let env;

  try {
    env = getEnv();
  } catch (err: any) {
    log("error", "Environment misconfigured", {
      error: err.message,
    });
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }

  if (!env.CRON_SECRET) {
    return res.status(500).json({
      success: false,
      error: "CRON_SECRET is not configured",
    });
  }

  if (req.headers.authorization !== `Bearer ${env.CRON_SECRET}`) {
    return res.status(401).json({
      success: false,
      error: "Unauthorized",
    });
  }


  const supabase = createClient(
    env.SUPABASE_URL,
    env.SUPABASE_ANON_KEY
  );

  try {
    log("info", "Mawphor scraper starting", {
      sections: SECTIONS.length,
    });

    const sectionResults = await mapWithConcurrency(
      SECTIONS,
      3,
      section => scrapeSection(section)
    );

    const articleMap = new Map<string, Article>();

    for (const article of sectionResults.flat()) {
      const existing = articleMap.get(article.link);

      if (
        !existing ||
        sectionPriority(article.section) <
          sectionPriority(existing.section)
      ) {
        articleMap.set(article.link, article);
      }
    }

    const candidates = Array.from(articleMap.values());

    log("info", "Unique candidates collected", {
      total: candidates.length,
    });

    const evaluatedResults = await mapWithConcurrency(
      candidates,
      CONCURRENCY,
      async article => {
        try {
          const {
            text,
            success,
            imageUrl,
            publishedAt,
          } = await extractArticleContent(article.link);

          if (
            !success ||
            !publishedAt ||
            !isRelevantNews(article.title, text)
          ) {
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
      }
    );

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

    let inserted = 0;
    let duplicates = 0;
    let failed = 0;

    // Save every eligible article before spending AI credits.
    const persistenceResults = await mapWithConcurrency(
      evaluated,
      CONCURRENCY,
      async item => {
        try {
          return {
            link: item.article.link,
            outcome: await upsertArticle(
              supabase,
              item.article,
              item.imageUrl
            ),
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
      persistenceResults.map(result => [result.link, result.outcome])
    );

    for (const result of persistenceResults) {
      if (result.outcome === "inserted") inserted++;
      else if (result.outcome === "duplicate") duplicates++;
      else failed++;
    }

    // Only the top MAX_TOTAL_ARTICLES receive AI summaries.
    const selectedForSummary = selected.filter(
      item => persistenceByLink.get(item.article.link) !== "error"
    );

    await mapWithConcurrency(
      selectedForSummary,
      CONCURRENCY,
      async item => {
        try {
          const summary = await generateKhasiSummary(
            item.text,
            item.article.title,
            env.OPENAI_API_KEY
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
      }
    );

    log("info", "Mawphor scraper complete", {
      candidates: candidates.length,
      relevant: evaluated.length,
      selected: selected.length,
      inserted,
      duplicates,
      failed,
    });

    return res.status(200).json({
      success: true,
      sections_scraped: SECTIONS.length,
      total_articles_found: candidates.length,
      total_relevant_articles: evaluated.length,
      articles_selected: selected.length,
      inserted,
      duplicates,
      failed,
      success_rate: evaluated.length
        ? `${Math.round(((inserted + duplicates) / evaluated.length) * 100)}%`
        : "0%",
    });
  } catch (err: any) {
    log("error", "Mawphor scraper crashed", {
      error: err.message,
    });

    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
}
