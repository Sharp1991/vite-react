import { createClient } from "@supabase/supabase-js";

export default async function handler(req, res) {
  try {
    const supabase = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_ANON_KEY!
    );

    const batchSize = 1000;
    let allArticles = [];
    let offset = 0;

    while (true) {
      const { data, error } = await supabase
        .from("news")
        .select("*")
        .eq("source", "theshillongtimes.com")
        .order("published_at", { ascending: false })
        .range(offset, offset + batchSize - 1);

      if (error) {
        return res.status(500).json({ error: error.message });
      }

      allArticles = allArticles.concat(data || []);

      if (!data || data.length < batchSize) {
        break;
      }

      offset += batchSize;
    }

    return res.status(200).json({
      articles: allArticles,
      total: allArticles.length
    });
  } catch (err) {
    return res.status(500).json({
      error: "Server error",
      details: err.message
    });
  }
}
