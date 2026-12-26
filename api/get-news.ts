import { createClient } from "@supabase/supabase-js";

export default async function handler(req, res) {
  try {
    const supabase = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_ANON_KEY!
    );

    const requestedLimit = Number(req.query?.limit ?? 12);
    const requestedOffset = Number(req.query?.offset ?? 0);

    const limit = Number.isFinite(requestedLimit)
      ? Math.min(Math.max(Math.floor(requestedLimit), 1), 30)
      : 12;

    const offset = Number.isFinite(requestedOffset)
      ? Math.max(Math.floor(requestedOffset), 0)
      : 0;

    const language = req.query?.language === "kha" ? "kha" : "en";
    const category =
      typeof req.query?.category === "string"
        ? req.query.category.trim()
        : "all";

    const { data, error } = await supabase.rpc("get_news_page", {
      p_language: language,
      p_category: category || "all",
      p_limit: limit,
      p_offset: offset,
    });

    if (error) {
      console.error("News feed RPC failed", error);
      return res.status(500).json({ error: "Unable to load news" });
    }

    return res.status(200).json(data);
  } catch (err) {
    console.error("News feed request failed", err);
    return res.status(500).json({ error: "Server error" });
  }
}
