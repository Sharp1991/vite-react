import { useCallback, useEffect, useRef, useState } from "react";

type ArticleIdentity = { id: string | number };
type PageResponse<T> = {
  articles?: T[];
  categories?: string[];
  total?: number;
  hasMore?: boolean;
};
type PagedState<T> = {
  key: string;
  items: T[];
  categories: string[];
  total: number;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: boolean;
};

export function usePagedArticles<T extends ArticleIdentity>(
  endpoint: string,
  params: Record<string, string>,
  limit: number
) {
  const query = new URLSearchParams({ ...params, limit: String(limit) }).toString();
  const key = `${endpoint}?${query}`;
  const request = useRef<AbortController | null>(null);
  const requestId = useRef(0);
  const busy = useRef(false);
  const nextOffset = useRef(0);
  const [state, setState] = useState<PagedState<T>>({
    key: "", items: [], categories: [], total: 0,
    hasMore: false, loading: true, loadingMore: false, error: false,
  });

  const load = useCallback(async (offset: number): Promise<T[] | undefined> => {
    if (offset > 0 && busy.current) return;

    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const activeRequestId = ++requestId.current;
    busy.current = true;
    setState((current) => ({
      ...current,
      key,
      items: offset === 0 ? [] : current.key === key ? current.items : [],
      total: offset === 0 ? 0 : current.key === key ? current.total : 0,
      loading: offset === 0,
      loadingMore: offset > 0,
      error: false,
    }));

    try {
      const requestParams = new URLSearchParams(query);
      requestParams.set("offset", String(offset));
      const response = await fetch(`${endpoint}?${requestParams.toString()}`, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = (await response.json()) as PageResponse<T>;
      if (controller.signal.aborted || activeRequestId !== requestId.current) return;

      const incoming = Array.isArray(result.articles) ? result.articles : [];
      setState((current) => {
        if (activeRequestId !== requestId.current) return current;
        const existing = offset === 0 || current.key !== key ? [] : current.items;
        const ids = new Set(existing.map((item) => String(item.id)));
        const uniqueIncoming = incoming.filter((item) => {
          const id = String(item.id);
          if (ids.has(id)) return false;
          ids.add(id);
          return true;
        });
        return {
          key,
          items: [...existing, ...uniqueIncoming],
          categories: Array.isArray(result.categories) ? result.categories : current.categories,
          total: Number.isFinite(Number(result.total)) ? Number(result.total) : 0,
          hasMore: Boolean(result.hasMore) && incoming.length > 0,
          loading: false,
          loadingMore: false,
          error: false,
        };
      });
      // Advance by records returned by the server, not unique records displayed.
      nextOffset.current = offset + incoming.length;
      busy.current = false;
      return incoming;
    } catch (error) {
      if (controller.signal.aborted || activeRequestId !== requestId.current) return;
      console.error("Article request failed", error);
      busy.current = false;
      setState((current) => ({ ...current, loading: false, loadingMore: false, error: true }));
      return undefined;
    }
  }, [endpoint, key, query]);

  useEffect(() => {
    nextOffset.current = 0;
    busy.current = false;
    setState({
      key, items: [], categories: [], total: 0,
      hasMore: false, loading: true, loadingMore: false, error: false,
    });
    void load(0);
    return () => {
      requestId.current += 1;
      request.current?.abort();
      request.current = null;
      busy.current = false;
    };
  }, [key, load]);

  const loadMore = useCallback(() => {
    if (!busy.current && state.hasMore && !state.error) void load(nextOffset.current);
  }, [load, state.hasMore, state.error]);

  const refresh = useCallback(() => {
    nextOffset.current = 0;
    return load(0);
  }, [load]);

  const retry = useCallback(() => {
    if (!busy.current) void load(state.items.length === 0 ? 0 : nextOffset.current);
  }, [load, state.items.length]);

  return { ...state, loadMore, refresh, retry };
}
