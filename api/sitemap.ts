import { createClient } from "@supabase/supabase-js";

const BASE_URL = "https://www.kyllang.live";

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function makeUrl(loc: string, lastmod?: string | null) {
  const date = lastmod && !Number.isNaN(Date.parse(lastmod))
    ? `<lastmod>${new Date(lastmod).toISOString().slice(0, 10)}</lastmod>`
    : "";

  return `<url><loc>${escapeXml(loc)}</loc>${date}</url>`;
}

export default async function handler(req: any, res: any) {
  try {
    const supabase = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_ANON_KEY!
    );

    const [postsResult, newsResult] = await Promise.all([
      supabase
        .from("kyllang_posts")
        .select("slug,published_at")
        .eq("status", "published"),

      supabase
        .from("news")
        .select("id,published_at")
        .eq("source", "Kyllang News"),
    ]);

    if (postsResult.error) throw postsResult.error;
    if (newsResult.error) throw newsResult.error;

    const urls = [
      makeUrl(`${BASE_URL}/`),
      makeUrl(`${BASE_URL}/kyllang`),
      makeUrl(`${BASE_URL}/the-shillong-times`),
      makeUrl(`${BASE_URL}/nongsain-hima`),

      ...(postsResult.data || []).map((post) =>
        makeUrl(
          `${BASE_URL}/kyllang/${encodeURIComponent(post.slug)}`,
          post.published_at
        )
      ),

      ...(newsResult.data || []).map((article) =>
        makeUrl(
          `${BASE_URL}/kyllang/news-${encodeURIComponent(String(article.id))}`,
          article.published_at
        )
      ),
    ];

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>`;

    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
    return res.status(200).send(xml);
  } catch (error) {
    console.error("Sitemap generation failed:", error);
    return res.status(500).send("Unable to generate sitemap");
  }
}
