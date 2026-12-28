export interface ImageValidationOptions {
  allowedHosts?: string[];
  blockedPatterns?: RegExp[];
  allowSvg?: boolean;
  allowGif?: boolean;
}

export function resolveImageUrl(
  raw: string | undefined | null,
  baseUrl: string,
  options: ImageValidationOptions = {}
): string | null {
  if (!raw?.trim()) return null;

  try {
    const imageUrl = new URL(raw.trim(), baseUrl);

    if (!["http:", "https:"].includes(imageUrl.protocol)) {
      return null;
    }

    if (imageUrl.username || imageUrl.password) {
      return null;
    }

    const pathname = imageUrl.pathname.toLowerCase();

    if (!options.allowSvg && pathname.endsWith(".svg")) {
      return null;
    }

    if (!options.allowGif && pathname.endsWith(".gif")) {
      return null;
    }

    if (
      options.allowedHosts?.length &&
      !options.allowedHosts.includes(imageUrl.hostname.toLowerCase())
    ) {
      return null;
    }

    const blockedPatterns = options.blockedPatterns ?? [
      /banner/i,
      /advert/i,
      /placeholder/i,
      /avatar/i,
      /default-image/i,
    ];

    if (blockedPatterns.some(pattern =>
      pattern.test(imageUrl.pathname)
    )) {
      return null;
    }

    return imageUrl.href;
  } catch {
    return null;
  }
}

export function firstValidImage(
  candidates: Array<string | undefined | null>,
  baseUrl: string,
  options: ImageValidationOptions = {}
): string | null {
  for (const candidate of candidates) {
    const imageUrl = resolveImageUrl(
      candidate,
      baseUrl,
      options
    );

    if (imageUrl) return imageUrl;
  }

  return null;
}

export function largestSrcsetUrl(
  srcset: string | undefined | null
): string | null {
  if (!srcset?.trim()) return null;

  const candidates = srcset
    .split(",")
    .map(item => {
      const parts = item.trim().split(/\s+/);
      const url = parts[0];

      const descriptor = parts[1] ?? "1x";
      const match = descriptor.match(/^(\d+(?:\.\d+)?)(w|x)$/i);

      if (!url) return null;

      const value = match ? Number(match[1]) : 1;
      const unit = match?.[2].toLowerCase() ?? "x";

      return {
        url,
        score: unit === "w" ? value : value * 1000,
      };
    })
    .filter(
      (item): item is { url: string; score: number } =>
        item !== null
    )
    .sort((a, b) => b.score - a.score);

  return candidates[0]?.url ?? null;
}
