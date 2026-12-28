import OpenAI from "openai";

export interface SummarizeOptions {
  client: OpenAI;
  model: string;
  language: string;
  title: string;
  text: string;
  instructions: string;
  fallback: () => string;
  maxInputLength?: number;
  maxSummaryLength?: number;
}

export async function summarizeArticle(
  options: SummarizeOptions
): Promise<string> {
  const {
    client,
    model,
    language,
    title,
    text,
    instructions,
    fallback,
    maxInputLength = 12000,
    maxSummaryLength = 1500,
  } = options;

  const cleanText = text.replace(/\s+/g, " ").trim();

  if (!cleanText) {
    return fallback().substring(0, maxSummaryLength);
  }

  try {
    const response = await client.responses.create({
      model,
      instructions,
      input: [
        `Language: ${language}`,
        `Headline: ${title}`,
        "",
        "Article:",
        cleanText.substring(0, maxInputLength),
      ].join("\n"),
    });

    const summary = response.output_text?.trim();

    if (summary) {
      return summary.substring(0, maxSummaryLength);
    }

    console.warn(JSON.stringify({
      level: "warn",
      stage: "summarisation",
      message: "AI returned an empty summary",
      model,
      language,
      title,
    }));
  } catch (error) {
    console.error(JSON.stringify({
      level: "error",
      stage: "summarisation",
      message: "AI summarisation failed",
      model,
      language,
      title,
      error: error instanceof Error
        ? error.message
        : String(error),
    }));
  }

  return fallback().substring(0, maxSummaryLength);
}
