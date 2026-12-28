export type SaveOutcome = "inserted" | "duplicate" | "error";

export interface SavedArticle<TArticle> {
  article: TArticle;
  outcome: SaveOutcome;
}

export interface ScraperSource<TCandidate, TArticle> {
  name: string;
  concurrency?: number;

  // Newspaper-specific article discovery.
  discover(): Promise<TCandidate[]>;

  // Newspaper-specific duplicate identification.
  getCandidateKey(candidate: TCandidate): string;

  // Newspaper-specific date, content, image and relevance rules.
  extract(candidate: TCandidate): Promise<TArticle | null>;

  // Save eligible articles before summarisation.
  save(article: TArticle): Promise<SaveOutcome>;

  // Each newspaper decides which saved articles receive summaries.
  selectForSummary(
    articles: SavedArticle<TArticle>[]
  ): TArticle[];

  // Newspaper-specific model, prompt and fallback behaviour.
  summarize(article: TArticle): Promise<string | null>;

  // Newspaper-specific summary update / featuring logic.
  feature(article: TArticle, summary: string): Promise<boolean>;
}

export interface ScraperRunResult {
  source: string;
  discovered: number;
  unique: number;
  extracted: number;
  inserted: number;
  duplicates: number;
  saveFailed: number;
  selectedForSummary: number;
  summarized: number;
  featureFailed: number;
  extractionFailed: number;
}

const DEFAULT_CONCURRENCY = 4;

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (true) {
      const index = nextIndex++;

      if (index >= items.length) return;

      results[index] = await fn(items[index], index);
    }
  }

  const workerCount = Math.min(
    Math.max(1, concurrency),
    items.length
  );

  await Promise.all(
    Array.from({ length: workerCount }, () => worker())
  );

  return results;
}

export async function runSource<TCandidate, TArticle>(
  source: ScraperSource<TCandidate, TArticle>
): Promise<ScraperRunResult> {
  const concurrency = Math.max(
    1,
    Math.floor(source.concurrency ?? DEFAULT_CONCURRENCY)
  );

  const candidates = await source.discover();

  const seen = new Set<string>();
  const uniqueCandidates: TCandidate[] = [];

  for (const candidate of candidates) {
    const key = source.getCandidateKey(candidate)?.trim();

    if (!key || seen.has(key)) continue;

    seen.add(key);
    uniqueCandidates.push(candidate);
  }

  let extractionFailed = 0;

  const extractedResults = await mapWithConcurrency(
    uniqueCandidates,
    concurrency,
    async candidate => {
      try {
        return await source.extract(candidate);
      } catch (error) {
        extractionFailed++;

        console.warn(JSON.stringify({
          level: "error",
          source: source.name,
          stage: "extraction",
          error: error instanceof Error
            ? error.message
            : String(error),
        }));

        return null;
      }
    }
  );

  const articles = extractedResults.filter(
    (article): article is TArticle => article !== null
  );

  const saveResults = await mapWithConcurrency(
    articles,
    concurrency,
    async article => {
      try {
        return {
          article,
          outcome: await source.save(article),
        };
      } catch (error) {
        console.warn(JSON.stringify({
          level: "error",
          source: source.name,
          stage: "save",
          error: error instanceof Error
            ? error.message
            : String(error),
        }));

        return {
          article,
          outcome: "error" as SaveOutcome,
        };
      }
    }
  );

  const inserted = saveResults.filter(
    item => item.outcome === "inserted"
  ).length;

  const duplicates = saveResults.filter(
    item => item.outcome === "duplicate"
  ).length;

  const saveFailed = saveResults.filter(
    item => item.outcome === "error"
  ).length;

  const successfullySaved = saveResults.filter(
    item => item.outcome !== "error"
  );

  const selected = source.selectForSummary(successfullySaved);

  let summarized = 0;
  let featureFailed = 0;

  await mapWithConcurrency(
    selected,
    concurrency,
    async article => {
      try {
        const summary = await source.summarize(article);

        if (!summary?.trim()) {
          featureFailed++;
          return;
        }

        const featured = await source.feature(
          article,
          summary.trim()
        );

        if (featured) {
          summarized++;
        } else {
          featureFailed++;
        }
      } catch (error) {
        featureFailed++;

        console.warn(JSON.stringify({
          level: "error",
          source: source.name,
          stage: "summarisation",
          error: error instanceof Error
            ? error.message
            : String(error),
        }));
      }
    }
  );

  const result: ScraperRunResult = {
    source: source.name,
    discovered: candidates.length,
    unique: uniqueCandidates.length,
    extracted: articles.length,
    inserted,
    duplicates,
    saveFailed,
    selectedForSummary: selected.length,
    summarized,
    featureFailed,
    extractionFailed,
  };

  console.log(JSON.stringify({
    level: "info",
    msg: "Scraper run completed",
    ...result,
  }));

  return result;
}
