import { ArticleFormatError } from "./errors.js";

export const TITLE_MAX = 32;
export const AUTHOR_MAX = 16;
export const DIGEST_MAX = 120;
export const CONTENT_MAX = 20000;
export const CONTENT_MAX_BYTES = 1024 * 1024;

export function charLength(text: string): number {
  return Array.from(text).length;
}

export function assertMaxChars(label: string, text: string, max: number): void {
  const length = charLength(text);
  if (length > max) {
    throw new ArticleFormatError(`${label}有 ${length} 个字，公众号上限是 ${max} 个字。`);
  }
}
