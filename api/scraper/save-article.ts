import type { SupabaseClient } from "@supabase/supabase-js";

export interface NewsArticleInput {
  title: string;
  link: string;
  image: string | null;
  source: string;
  category: string;
  language: string;
  published_at: string;
}

export type SaveArticleResult =
  | "inserted"
  | "duplicate"
  | "error";

export async function saveArticle(
  supabase: SupabaseClient,
  article: NewsArticleInput
): Promise<SaveArticleResult> {
  const insertData = {
    title: article.title.substring(0, 250),
    link: article.link.substring(0, 400),
    summary: "",
    image: article.image
      ? article.image.substring(0, 400)
      : null,
    source: article.source,
    category: article.category,
    language: article.language,
    published_at: article.published_at,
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
    console.error(JSON.stringify({
      level: "error",
      stage: "database_save",
      link: article.link,
      error: error.message,
    }));

    return "error";
  }

  if (!count || count === 0) {
    const { error: updateError } = await supabase
      .from("news")
      .update({ category: article.category })
      .eq("link", article.link.substring(0, 400));

    if (updateError) {
      console.warn(JSON.stringify({
        level: "warn",
        stage: "duplicate_category_update",
        link: article.link,
        error: updateError.message,
      }));
    }

    return "duplicate";
  }

  return "inserted";
}

export async function featureArticle(
  supabase: SupabaseClient,
  link: string,
  summary: string
): Promise<boolean> {
  const { error } = await supabase
    .from("news")
    .update({
      summary: summary.substring(0, 1500),
      is_featured: true,
    })
    .eq("link", link.substring(0, 400));

  if (error) {
    console.error(JSON.stringify({
      level: "error",
      stage: "feature_article",
      link,
      error: error.message,
    }));

    return false;
  }

  return true;
}
