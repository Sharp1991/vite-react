import { createClient } from "@supabase/supabase-js";

export default async function handler(req, res) {
  try {
    const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!);
    const requestedLimit = Number(req.query?.limit ?? 12);
    const requestedOffset = Number(req.query?.offset ?? 0);
    const limit = Number.isFinite(requestedLimit) ? Math.min(Math.max(Math.floor(requestedLimit), 1), 30) : 12;
    const offset = Number.isFinite(requestedOffset) ? Math.max(Math.floor(requestedOffset), 0) : 0;
    const language = req.query?.language === "kha" ? "kha" : "en";
    const category = typeof req.query?.category === "string" ? req.query.category.trim() : "all";

    let articlesQuery = supabase.from("news").select("*")
      .eq("is_featured", true).eq("language", language);
    let countQuery = supabase.from("news").select("id", { count: "exact", head: true })
      .eq("is_featured", true).eq("language", language);

    if (category !== "all") {
      articlesQuery = articlesQuery.eq("category", category);
      countQuery = countQuery.eq("category", category);
    }

    const [categoriesResult, countResult] = await Promise.all([
      supabase.from("news").select("category").eq("is_featured", true).eq("language", language),
      countQuery,
    ]);

    if (categoriesResult.error) return res.status(500).json({ error: categoriesResult.error.message });
    if (countResult.error) return res.status(500).json({ error: countResult.error.message });

    const categories = Array.from(new Set((categoriesResult.data || [])
      .map((row) => row.category?.trim()).filter((value) => Boolean(value)))).sort();

    const total = countResult.count || 0;
    const allArticles = [];
    const batchSize = 1000;

    for (let start = 0; start < total; start += batchSize) {
      const { data, error } = await articlesQuery
        .order("published_at", { ascending: false })
        .order("id", { ascending: false })
        .range(start, start + batchSize - 1);

      if (error) return res.status(500).json({ error: error.message });
      allArticles.push(...(data || []));
    }

    const getGeographyPriority = (category) => {
      const value = (category || "").trim().toLowerCase();

      if (value === "meghalaya") return 1;
      if (value === "north east" || value === "north-east" || value === "regional") return 2;
      if (value === "national") return 3;
      if (value === "international") return 4;

      return 5;
    };

    allArticles.sort((a, b) => {
      const dateA = String(a.published_at || "").slice(0, 10);
      const dateB = String(b.published_at || "").slice(0, 10);

      if (dateA !== dateB) return dateB.localeCompare(dateA);

      const priorityDifference =
        getGeographyPriority(a.category) - getGeographyPriority(b.category);

      if (priorityDifference !== 0) return priorityDifference;

      const timeA = new Date(a.published_at || 0).getTime();
      const timeB = new Date(b.published_at || 0).getTime();

      if (timeA !== timeB) return timeB - timeA;

      const createdA = new Date(a.created_at || 0).getTime();
      const createdB = new Date(b.created_at || 0).getTime();

      if (createdA !== createdB) return createdB - createdA;

      return String(b.id).localeCompare(String(a.id), undefined, { numeric: true });
    });

    const articles = allArticles.slice(offset, offset + limit);
    return res.status(200).json({ articles, categories, total, hasMore: offset + articles.length < total });
  } catch (err) {
    return res.status(500).json({ error: "Server error", details: err instanceof Error ? err.message : String(err) });
  }
}
