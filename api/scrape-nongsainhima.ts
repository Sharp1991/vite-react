import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import * as cheerio from "cheerio";
import OpenAI from "openai";

const SOURCE_URL = "https://unongsainhima.com";
const CATEGORY_SECTIONS = [
  { category: "Meghalaya", slug: "meghalaya" },
  { category: "Regional", slug: "regional" },
  { category: "National", slug: "national" },
  { category: "International", slug: "international" },
  { category: "Sports", slug: "sports" },
  { category: "Entertainment", slug: "entertainment" },
] as const;

const MAX_ARTICLES_PER_CATEGORY = 10;
const MAX_TOTAL_ARTICLES = 25;
const MAX_ARTICLE_AGE_HOURS = 240;
const CONCURRENCY = 4;
const MAX_RETRIES = 2;

type Article = {
  title: string;
  link: string;
  category: string;
  publishedAt?: string;
};

function log(
  level: "info" | "warn" | "error",
  msg: string,
  meta?: Record<string, unknown>,
) {
  console.log(
    JSON.stringify({
      level,
      msg,
      ...meta,
      ts: new Date().toISOString(),
    }),
  );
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
  fn: (item: T, index: number) => Promise<R>,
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
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );

  return results;
}

async function fetchWithRetry(
  url: string,
  timeoutMs: number,
  retries = MAX_RETRIES,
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
    } catch (err) {
      log("warn", "Fetch failed", {
        url,
        attempt,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    if (attempt < retries) {
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }

  return null;
}

function isRelevantNews(title: string, text: string): boolean {
  if (text.trim().length < 160) return false;

  const content = `${title} ${text}`.toLowerCase();

  if (/\b(advertisement|sponsored content|paid promotion)\b/i.test(content)) {
    return false;
  }

  return true;
}

function collectJsonDates(value: unknown, dates: string[]) {
  if (!value || typeof value !== "object") return;

  const object = value as Record<string, unknown>;

  if (typeof object.datePublished === "string") {
    dates.push(object.datePublished);
  }

  if (Array.isArray(value)) {
    value.forEach((item) => collectJsonDates(item, dates));
  } else {
    Object.values(object).forEach((item) => collectJsonDates(item, dates));
  }
}

function getPublishedDate(
  $: cheerio.CheerioAPI,
  fallback?: string,
): Date | null {
  const candidates: string[] = [
    $('meta[property="article:published_time"]').attr("content") || "",
    $('meta[itemprop="datePublished"]').attr("content") || "",
    $('meta[name="pubdate"]').attr("content") || "",
  ];

  $('script[type="application/ld+json"]').each((_, element) => {
    try {
      collectJsonDates(JSON.parse($(element).html() || ""), candidates);
    } catch {
      // Ignore malformed JSON-LD.
    }
  });

  candidates.push(
    $("article.post time[datetime]").first().attr("datetime") || "",
    fallback || "",
  );

  for (const value of candidates) {
    if (!value) continue;
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
  }

  return null;
}

function validImageUrl(
  raw: string | undefined,
  baseUrl: string,
): string | null {
  if (!raw) return null;

  try {
    const imageUrl = new URL(raw.trim(), baseUrl);

    if (!["http:", "https:"].includes(imageUrl.protocol)) return null;
    if (
      !["unongsainhima.com", "www.unongsainhima.com"].includes(
        imageUrl.hostname,
      )
    )
      return null;

    const path = imageUrl.pathname.toLowerCase();

    if (
      /splash-screen|logo|avatar|icon|banner|advert|placeholder/i.test(path) ||
      /\.(svg|gif)$/i.test(path)
    ) {
      return null;
    }

    return imageUrl.href;
  } catch {
    return null;
  }
}

function imageSizeScore(url: string): number {
  const match = url.match(/-(\d{2,4})x(\d{2,4})\./i);
  if (!match) return 100000;

  return Number(match[1]) * Number(match[2]);
}

async function extractArticleContent(
  url: string,
  listingDate?: string,
): Promise<{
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

  const publishedDate = getPublishedDate($, listingDate);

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

  // Use the article container, not MAIN, which also contains widgets
  // and related stories.
  const content = $("article.post").first();

  if (!content.length) {
    log("warn", "Article container not found", { url });
    return {
      text: "",
      success: false,
      imageUrl: null,
      publishedAt,
    };
  }

  content
    .find(
      "script, style, iframe, form, nav, .sharedaddy, .post-share, .related-posts",
    )
    .remove();

  // Collect genuine images from the article itself.
  // The site's generic splash-screen image is deliberately rejected.
  const imageCandidates: string[] = [];

  content.find("img").each((_, element) => {
    const img = $(element);
    const candidates = [
      img.attr("data-src"),
      img.attr("data-lazy-src"),
      img.attr("src"),
      img.attr("srcset")?.split(",").pop()?.trim().split(/\s+/)[0],
    ];

    for (const candidate of candidates) {
      if (!candidate) continue;
      const valid = validImageUrl(candidate, url);
      if (valid) imageCandidates.push(valid);
    }
  });

  // Prefer a larger image over a small thumbnail.
  const uniqueImages = [...new Set(imageCandidates)];
  uniqueImages.sort((a, b) => imageSizeScore(b) - imageSizeScore(a));

  const imageUrl = uniqueImages[0] || null;

  const paragraphs = content
    .find("p")
    .map((_, element) => $(element).text().replace(/\s+/g, " ").trim())
    .get()
    .filter(
      (text) =>
        text.length >= 30 &&
        !/^(advertisement|sponsored|read also|related post|latest|city)\b/i.test(
          text,
        ),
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

  log("warn", "No meaningful article content found", { url });

  return {
    text: "",
    success: false,
    imageUrl,
    publishedAt,
  };
}

async function scrapeSection(
  section: (typeof CATEGORY_SECTIONS)[number],
): Promise<Article[]> {
  const sectionUrl = `${SOURCE_URL}/topic/${section.slug}/`;
  const response = await fetchWithRetry(sectionUrl, 15000);

  if (!response) {
    log("warn", "Failed to fetch category page", {
      category: section.category,
      url: sectionUrl,
    });
    return [];
  }

  const html = await response.text();
  const $ = cheerio.load(html);
  const articles: Article[] = [];
  const seen = new Set<string>();

  $(".post-list").each((_, element) => {
    if (articles.length >= MAX_ARTICLES_PER_CATEGORY) return false;

    const card = $(element);
    const anchor = card.find(".post-content h3 a").first();
    const title = anchor.text().replace(/\s+/g, " ").trim();
    const rawLink = anchor.attr("href");
    const rawDate = card.find("time[datetime]").first().attr("datetime");

    if (!title || !rawLink || title.length < 8) return;

    let link: string;

    try {
      const parsed = new URL(rawLink, SOURCE_URL);

      if (
        parsed.hostname !== "unongsainhima.com" &&
        parsed.hostname !== "www.unongsainhima.com"
      ) return;

      if (
        parsed.pathname.includes("/topic/") ||
        parsed.pathname.includes("/page/")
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
      publishedAt: rawDate || undefined,
    });
  });

  log("info", "Category page scraped", {
    category: section.category,
    count: articles.length,
    url: sectionUrl,
  });

  return articles;
}

async function generateKhasiSummary(
  text: string,
  title: string,
  apiKey: string,
): Promise<string> {
  const cleanText = text.replace(/\s+/g, " ").trim();

  const sentences =
    cleanText
      .match(/[^.!?।]+[.!?।]?/g)
      ?.map((sentence) => sentence.trim())
      .filter((sentence) => sentence.length > 25) || [];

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
        "Return only the Khasi summary, without a headline or introduction.",
      ].join(" "),
      input: `Headline: ${title}\n\nArticle:\n${cleanText.substring(0, 12000)}`,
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
  supabase: ReturnType<typeof createClient<any>>,
  article: Article,
  imageUrl: string | null,
): Promise<"inserted" | "duplicate" | "error"> {
  const insertData = {
    title: article.title.substring(0, 250),
    link: article.link.substring(0, 400),
    summary: "",
    image: imageUrl ? imageUrl.substring(0, 400) : null,
    source: "unongsainhima.com",
    category: article.category,
    language: "kha",
    published_at: article.publishedAt!,
    is_featured: false,
  };

  const { error, count } = await supabase.from("news").upsert(insertData, {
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
  supabase: ReturnType<typeof createClient<any>>,
  article: Article,
  summary: string,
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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  let env;

  try {
    env = getEnv();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log("error", "Environment misconfigured", { error: message });

    return res.status(500).json({
      success: false,
      error: message,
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

  const supabase = createClient<any>(env.SUPABASE_URL, env.SUPABASE_ANON_KEY);

  try {
    log("info", "Nongsain Hima scraper starting");

    const sectionResults = await Promise.all(
      CATEGORY_SECTIONS.map((section) => scrapeSection(section)),
    );

    const seenLinks = new Set<string>();
    const candidates = sectionResults.flat().filter((article) => {
      if (seenLinks.has(article.link)) return false;
      seenLinks.add(article.link);
      return true;
    });

    log("info", "All category pages scraped", {
      categories: CATEGORY_SECTIONS.length,
      candidates: candidates.length,
      byCategory: Object.fromEntries(
        CATEGORY_SECTIONS.map((section, index) => [
          section.category,
          sectionResults[index].length,
        ]),
      ),
    });

    const evaluatedResults = await mapWithConcurrency(
      candidates,
      CONCURRENCY,
      async (article) => {
        try {
          const { text, success, imageUrl, publishedAt } =
            await extractArticleContent(article.link, article.publishedAt);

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
          };
        } catch (err) {
          log("error", "Article extraction failed", {
            link: article.link,
            error: err instanceof Error ? err.message : String(err),
          });

          return null;
        }
      },
    );

    const evaluated = evaluatedResults.filter(
      (item): item is NonNullable<typeof item> => item !== null,
    );

    evaluated.sort(
      (a, b) =>
        new Date(b.article.publishedAt!).getTime() -
        new Date(a.article.publishedAt!).getTime(),
    );

    const selected = evaluated.slice(0, MAX_TOTAL_ARTICLES);

    log("info", "Relevant articles evaluated", {
      candidates: candidates.length,
      relevant: evaluated.length,
      selected: selected.length,
    });

    let inserted = 0;
    let duplicates = 0;
    let failed = 0;

    // Save every eligible article first, without generating summaries.
    const persistenceResults = await mapWithConcurrency(
      evaluated,
      CONCURRENCY,
      async (item) => {
        try {
          return {
            link: item.article.link,
            outcome: await upsertArticle(supabase, item.article, item.imageUrl),
          };
        } catch (err) {
          log("error", "Article database save failed", {
            link: item.article.link,
            error: err instanceof Error ? err.message : String(err),
          });
          return { link: item.article.link, outcome: "error" as const };
        }
      },
    );

    const persistenceByLink = new Map(
      persistenceResults.map((result) => [result.link, result.outcome]),
    );

    for (const result of persistenceResults) {
      if (result.outcome === "inserted") inserted++;
      else if (result.outcome === "duplicate") duplicates++;
      else failed++;
    }

    // Only selected articles that were saved or already existed reach AI.
    const selectedForSummary = selected.filter(
      (item) => persistenceByLink.get(item.article.link) !== "error",
    );

    await mapWithConcurrency(selectedForSummary, CONCURRENCY, async (item) => {
      try {
        const summary = await generateKhasiSummary(
          item.text,
          item.article.title,
          env.OPENAI_API_KEY,
        );

        const featured = await featureArticle(supabase, item.article, summary);

        if (!featured) failed++;
      } catch (err) {
        log("error", "Article summarization failed", {
          link: item.article.link,
          error: err instanceof Error ? err.message : String(err),
        });
        failed++;
      }
    });

    log("info", "Nongsain Hima scraper complete", {
      candidates: candidates.length,
      relevant: evaluated.length,
      selected: selected.length,
      inserted,
      duplicates,
      failed,
    });

    return res.status(200).json({
      success: true,
      source: "unongsainhima.com",
      total_articles_found: candidates.length,
      total_relevant_articles: evaluated.length,
      articles_selected: selected.length,
      inserted,
      duplicates,
      failed,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log("error", "Nongsain Hima scraper crashed", { error: message });

    return res.status(500).json({
      success: false,
      error: message,
    });
  }
}
