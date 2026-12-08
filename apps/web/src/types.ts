export type ReviewState = "checked" | "unchecked";

export interface LibraryItem {
  collection: string;
  review: ReviewState;
  index: number;
  author: string;
  title: string;
  written: boolean;
  listed: boolean;
  path?: string;
  publishTitle?: string;
  draftMediaId?: string;
  coverPath?: string;
  createdAt?: number;
  writtenAt?: number;
}

export interface LibraryResponse {
  total: number;
  written: number;
  items: LibraryItem[];
}

export interface StatusResponse {
  configured: boolean;
  author: string;
}

export interface PreviewResponse {
  path: string;
  title: string;
  digest: string;
  notes: string[];
  html: string;
  coverPath?: string;
}

export interface DraftNewsItem {
  title?: string;
  author?: string;
  digest?: string;
}

export interface DraftListItem {
  media_id: string;
  update_time?: number;
  content?: { news_item?: DraftNewsItem[] };
  sourcePath?: string;
}

export interface DraftListResponse {
  total_count?: number;
  item?: DraftListItem[];
}

export interface DraftMutationResponse {
  media_id?: string;
  title?: string;
  notes?: string[];
}

export type CatalogFilter = "written" | "pending" | "drafted";

export type PreviewState =
  | { kind: "idle" }
  | { kind: "empty" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; title: string; notes: string[]; html: string; coverPath?: string };
