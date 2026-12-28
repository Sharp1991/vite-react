import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import OpenAI from "openai";

import { runSource } from "../server/scraper/engine.js";
import { createUrupangSource } from "../server/scraper/sources/urupang.js";

function getEnv() {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const CRON_SECRET = process.env.CRON_SECRET || "";
  const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

  if (!SUPABASE_URL) {
    throw new Error("SUPABASE_URL is not configured");
  }

  if (!SUPABASE_ANON_KEY) {
    throw new Error("SUPABASE_ANON_KEY is not configured");
  }

  if (!OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is not configured");
  }

  if (!CRON_SECRET) {
    throw new Error("CRON_SECRET is not configured");
  }

  return {
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    CRON_SECRET,
    OPENAI_API_KEY,
  };
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  try {
    const env = getEnv();

    const authorization = req.headers.authorization;

    if (authorization !== `Bearer ${env.CRON_SECRET}`) {
      return res.status(401).json({
        success: false,
        error: "Unauthorized",
      });
    }

    const supabase = createClient(
      env.SUPABASE_URL,
      env.SUPABASE_ANON_KEY
    );

    const openai = new OpenAI({
      apiKey: env.OPENAI_API_KEY,
    });

    console.log("[U Rupang] Scraper started");

    const result = await runSource(
      createUrupangSource(supabase, openai)
    );

    console.log("[U Rupang] Scraper complete", result);

    return res.status(200).json({
      success: true,
      source: "urupang.com",
      category: "Khubor",
      language: "kha",
      ...result,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : String(err);

    console.error("[U Rupang] Scraper crashed", {
      error: message,
    });

    return res.status(500).json({
      success: false,
      error: message,
    });
  }
}
