const DEFAULT_RETRIES = 2;
const DEFAULT_TIMEOUT_MS = 15000;

export async function fetchWithRetry(
  url: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  retries = DEFAULT_RETRIES
): Promise<Response | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (compatible; MeghalayaNewsBot/1.0)",
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.ok) {
        return response;
      }

      console.warn(
        JSON.stringify({
          level: "warn",
          msg: "Non-OK response",
          url,
          status: response.status,
          attempt,
        })
      );

      // Retry only temporary server or rate-limit errors.
      if (response.status < 500 && response.status !== 429) {
        return null;
      }
    } catch (error) {
      console.warn(
        JSON.stringify({
          level: "warn",
          msg: "Fetch failed",
          url,
          attempt,
          error:
            error instanceof Error ? error.message : String(error),
        })
      );
    }

    if (attempt < retries) {
      await new Promise((resolve) =>
        setTimeout(resolve, 500 * (attempt + 1))
      );
    }
  }

  return null;
}
