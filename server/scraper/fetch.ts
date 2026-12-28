const DEFAULT_RETRIES = 2;
const DEFAULT_TIMEOUT_MS = 15000;

interface FetchOptions {
  headers?: Record<string, string>;
}

export async function fetchWithRetry(
  url: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  retries = DEFAULT_RETRIES,
  options: FetchOptions = {}
): Promise<Response | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
          ...options.headers,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.ok) {
        return response;
      }

      const diagnosticBody =
        response.status === 403
          ? (await response.clone().text()).slice(0, 300)
          : undefined;

      console.warn(
        JSON.stringify({
          level: "warn",
          msg: "Non-OK response",
          url,
          status: response.status,
          attempt,
          server: response.headers.get("server"),
          contentType: response.headers.get("content-type"),
          cfRay: response.headers.get("cf-ray"),
          location: response.headers.get("location"),
          bodyExcerpt: diagnosticBody,
        })
      );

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
