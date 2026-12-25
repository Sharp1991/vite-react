import { createClient } from "@supabase/supabase-js";

export default async function handler(req, res) {
  try {
    const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!);
    const requestedLimit = Number(req.query?.limit ?? 20);
    const requestedOffset = Number(req.query?.offset ?? 0);
    const limit = Number.isFinite(requestedLimit) ? Math.min(Math.max(Math.floor(requestedLimit), 1), 50) : 20;
    const offset = Number.isFinite(requestedOffset) ? Math.max(Math.floor(requestedOffset), 0) : 0;
    const category = typeof req.query?.category === "string" ? req.query.category.trim() : "All";

    let articlesQuery = supabase.from("news").select("*", { count: "exact" })
      .eq("source", "theshillongtimes.com");
    if (category !== "All") articlesQuery = articlesQuery.eq("category", category);

    const [articlesResult, categoriesResult] = await Promise.all([
      articlesQuery.order("published_at", { ascending: false }).order("id", { ascending: false })
        .range(offset, offset + limit - 1),
      supabase.from("news").select("category").eq("source", "theshillongtimes.com"),
    ]);
    if (articlesResult.error) return res.status(500).json({ error: articlesResult.error.message });
    if (categoriesResult.error) return res.status(500).json({ error: categoriesResult.error.message });

    const categories = Array.from(new Set((categoriesResult.data || [])
      .map((row) => row.category?.trim()).filter((value) => Boolean(value)))).sort();
    const articles = articlesResult.data || [];
    const total = articlesResult.count || 0;
    return res.status(200).json({ articles, categories, total, hasMore: offset + articles.length < total });
  } catch (err) {
    return res.status(500).json({ error: "Server error", details: err instanceof Error ? err.message : String(err) });
  }
}
