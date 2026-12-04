import { useEffect, useState } from "react";
import type { CollectionDetail, CollectionIndex } from "../catalog/types.ts";

export interface LoadState<T> {
  loading: boolean;
  data?: T;
  error?: string;
}

let indexTask: Promise<CollectionIndex> | undefined;
const collectionCache = new Map<string, CollectionDetail>();
const collectionPending = new Map<string, Promise<CollectionDetail>>();

export function peekCollection(id: string): CollectionDetail | undefined {
  return collectionCache.get(id);
}

export function fetchIndex(): Promise<CollectionIndex> {
  if (!indexTask) {
    indexTask = fetch("/data/index.json")
      .then(async (response) => {
        if (!response.ok) throw new Error("读不到文集目录");
        const data: unknown = await response.json();
        if (!isIndex(data)) throw new Error("文集目录不正确");
        return data;
      })
      .catch((error: unknown) => {
        indexTask = undefined;
        throw error;
      });
  }
  return indexTask;
}

export function fetchCollection(id: string): Promise<CollectionDetail> {
  const cached = collectionCache.get(id);
  if (cached) return Promise.resolve(cached);
  const pending = collectionPending.get(id);
  if (pending) return pending;
  const request = fetch(`/data/${encodeURIComponent(id)}.json`).then(async (response) => {
    if (!response.ok) throw new Error("没有这套诗集");
    const data: unknown = await response.json();
    if (!isDetail(data)) throw new Error("文集数据不正确");
    collectionCache.set(id, data);
    return data;
  });
  collectionPending.set(id, request);
  request
    .finally(() => {
      collectionPending.delete(id);
    })
    .catch(() => undefined);
  return request;
}

export function useIndex(): LoadState<CollectionIndex> {
  const [state, setState] = useState<LoadState<CollectionIndex>>({ loading: true });
  useEffect(() => {
    let alive = true;
    fetchIndex().then(
      (data) => {
        if (alive) setState({ loading: false, data });
      },
      (error: unknown) => {
        if (alive) setState({ loading: false, error: messageOf(error) });
      },
    );
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

export function useCollection(id: string | undefined): LoadState<CollectionDetail> {
  const [loaded, setLoaded] = useState<{ id: string; data?: CollectionDetail; error?: string }>();

  useEffect(() => {
    if (!id || peekCollection(id)) return;
    let alive = true;
    fetchCollection(id).then(
      (data) => {
        if (alive) setLoaded({ id, data });
      },
      (error: unknown) => {
        if (alive) setLoaded({ id, error: messageOf(error) });
      },
    );
    return () => {
      alive = false;
    };
  }, [id]);

  if (!id) return { loading: false };
  const cached = peekCollection(id);
  if (cached) return { loading: false, data: cached };
  if (loaded?.id === id) {
    if (loaded.data) return { loading: false, data: loaded.data };
    if (loaded.error) return { loading: false, error: loaded.error };
  }
  return { loading: true };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "读取失败";
}

function isIndex(value: unknown): value is CollectionIndex {
  if (!value || typeof value !== "object") return false;
  return Array.isArray((value as Partial<CollectionIndex>).collections);
}

function isDetail(value: unknown): value is CollectionDetail {
  if (!value || typeof value !== "object") return false;
  const detail = value as Partial<CollectionDetail>;
  return (
    typeof detail.id === "string" &&
    typeof detail.title === "string" &&
    (detail.kind === "shi" || detail.kind === "ci" || detail.kind === "qu") &&
    Array.isArray(detail.pieces)
  );
}
