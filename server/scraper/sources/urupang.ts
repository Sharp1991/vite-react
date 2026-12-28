import * as cheerio from "cheerio";
import type { SupabaseClient } from "@supabase/supabase-js";
import OpenAI from "openai";

import type {
  ScraperSource,
  SavedArticle,
} from "../engine.js";

import {
  fetchWithRetry,
} from "../fetch.js";

import {
  firstValidImage,
  largestSrcsetUrl,
} from "../extract-images.js";

import {
  saveArticle,
  featureArticle,
  type NewsArticleInput,
} from "../save-article.js";

import {
  summarizeArticle,
} from "../summarize.js";

const SOURCE_URL = "https://www.urupang.com";
const CATEGORY_URL = `${SOURCE_URL}/category/khubor/`;

const MAX_ARTICLE_AGE_HOURS = 40;
const MAX_SUMMARIES_PER_RUN = 10;
const CONCURRENCY = 4;

interface UrupangCandidate {
  title: string;
  link: string;
}

interface UrupangArticle extends NewsArticleInput {
  text: string;
}

function getPublishedDate(
  $: cheerio.CheerioAPI
): Date | null {
  const candidates = [
    $('meta[property="article:published_time"]').attr("content"),
    $('meta[itemprop="datePublished"]').attr("content"),
    $("time[datetime]").first().attr("datetime"),
  ];

  for (const value of candidates) {
    if (!value) continue;

    const date = new Date(value);

    if (!Number.isNaN(date.getTime())) {
      return date;
    }
  }

  return null;
}

function getArticleText(
  $: cheerio.CheerioAPI
): string {
  const content = $(".entry-content").first().clone();

  content.find([
    ".swp_social_panel",
    ".blockensert-insertion",
    ".adsbygoogle",
    "script",
    "style",
    "iframe",
    "ins",
    ".sharedaddy",
    ".jp-relatedposts",
  ].join(",")).remove();

  return content
    .find("p")
    .map((_, element) => $(element).text().trim())
    .get()
    .filter(Boolean)
    .join("\n\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}


function getArticleImage(
  $: cheerio.CheerioAPI,
  articleUrl: string
): string | null {
  const candidates: string[] = [];

  $(".entry-content img").each((_, element) => {
    const img = $(element);

    const srcset = largestSrcsetUrl(
      img.attr("srcset") || img.attr("data-srcset")
    );

    if (srcset) candidates.push(srcset);

    candidates.push(
      img.attr("data-lazy-src") || "",
      img.attr("data-src") || "",
      img.attr("src") || ""
    );
  });

  return firstValidImage(
    candidates,
    articleUrl,
    {
      allowedHosts: [
        "www.urupang.com",
        "urupang.com",
      ],
      blockedPatterns: [
        /banner/i,
        /advert/i,
        /logo/i,
        /placeholder/i,
        /default-featured/i,
      ],
    }
  );
}

export function createUrupangSource(
  supabase: SupabaseClient,
  openai: OpenAI
): ScraperSource<UrupangCandidate, UrupangArticle> {
  return {
    name: "U Rupang",
    concurrency: CONCURRENCY,

    async discover() {
      const response = await fetchWithRetry(
        CATEGORY_URL,
        20000,
        2,
        {
          headers: {
            "Accept-Language": "en-US,en;q=0.9,hi;q=0.7",
            "Referer": "https://www.urupang.com/",
            "Cache-Control": "no-cache",
          },
        }
      );

      if (!response) {
        throw new Error(
          "Could not fetch U Rupang Khubor category"
        );
      }

      const html = await response.text();
      const $ = cheerio.load(html);

      const candidates: UrupangCandidate[] = [];

      $("a.entry-title-link").each((_, element) => {
        const anchor = $(element);
        const href = anchor.attr("href");
        const title = anchor.text().trim();

        if (!href || !title) return;

        try {
          const url = new URL(href, CATEGORY_URL);

          if (
            url.hostname !== "www.urupang.com" &&
            url.hostname !== "urupang.com"
          ) {
            return;
          }

          if (url.pathname === "/category/khubor/") {
            return;
          }

          url.hash = "";

          candidates.push({
            title,
            link: url.href,
          });
        } catch {
          // Ignore malformed article links.
        }
      });

      return candidates;
    },

    getCandidateKey(candidate) {
      return candidate.link;
    },

    async extract(candidate) {
      const response = await fetchWithRetry(
        candidate.link,
        20000,
        2,
        {
          headers: {
            "Accept-Language": "en-US,en;q=0.9,hi;q=0.7",
            "Referer": "https://www.urupang.com/category/khubor/",
            "Cache-Control": "no-cache",
          },
        }
      );

      if (!response) return null;

      const html = await response.text();
      const $ = cheerio.load(html);

      const title =
        $("h1.entry-title").first().text().trim() ||
        candidate.title;

      if (!title) return null;

      const publishedDate = getPublishedDate($);

      if (!publishedDate) {
        console.warn(
          "U Rupang article skipped: missing publication date",
          candidate.link
        );
        return null;
      }

      const ageMs = Date.now() - publishedDate.getTime();
      const maxAgeMs =
        MAX_ARTICLE_AGE_HOURS * 60 * 60 * 1000;

      if (
        ageMs > maxAgeMs ||
        ageMs < -5 * 60 * 1000
      ) {
        return null;
      }

      const text = getArticleText($);

      if (text.length < 160) {
        return null;
      }

      const image = getArticleImage(
        $,
        candidate.link
      );

      return {
        title,
        link: candidate.link,
        text,
        image,
        source: "urupang.com",
        category: "Khubor",
        language: "kha",
        published_at: publishedDate.toISOString(),
      };
    },

    async save(article) {
      return saveArticle(supabase, article);
    },

    selectForSummary(
      articles: SavedArticle<UrupangArticle>[]
    ) {
      return articles
        .filter(item => item.outcome === "inserted")
        .map(item => item.article)
        .sort(
          (a, b) =>
            new Date(b.published_at).getTime() -
            new Date(a.published_at).getTime()
        )
        .slice(0, MAX_SUMMARIES_PER_RUN);
    },

    async summarize(article) {
      return summarizeArticle({
        client: openai,
        model: "gpt-6-luna",
        language: "Khasi",
        title: article.title,
        text: article.text,

        instructions: [
          "You are a professional Khasi-language news editor.",
          "Summarise the supplied news article in clear, natural Khasi.",
          "Preserve the original meaning and important factual details.",
          "Keep names, places, dates and figures accurate.",
          "Do not invent information or add outside facts.",
          "Do not translate the summary into English.",
          "Write one concise news paragraph.",
          "Avoid repeating the headline unnecessarily.",
        ].join(" "),

        fallback: () => {
          const firstPart = article.text
            .split(/(?<=[.!?।])\s+/)
            .slice(0, 3)
            .join(" ");

          return firstPart || article.title;
        },

        maxInputLength: 12000,
        maxSummaryLength: 1500,
      });
    },

    async feature(article, summary) {
      return featureArticle(
        supabase,
        article.link,
        summary
      );
    },
  };
}
