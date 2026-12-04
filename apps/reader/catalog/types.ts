export type PieceKind = "shi" | "ci" | "qu";

export interface CollectionSummary {
  id: string;
  title: string;
  blurb: string;
  count: number;
}

export interface CollectionIndex {
  collections: CollectionSummary[];
}

export interface Piece {
  id: string;
  index: number;
  author: string;
  title: string;
  heading: string;
  /** 标题下、原文前的一段，多半是作者和这篇的来历。 */
  intro: string;
  /** 原文及注释、译文、赏析、作者简介与生平，不含一级标题和导语。 */
  body: string;
  cover?: string;
}

export interface CollectionDetail {
  id: string;
  title: string;
  blurb: string;
  kind: PieceKind;
  pieces: Piece[];
}
