import { useState } from "react";

export function coverUrl(collectionId: string, cover: string | undefined): string | undefined {
  if (!cover) return undefined;
  return `/media/${encodeURIComponent(collectionId)}/${encodeURIComponent(cover)}`;
}

export function Cover({
  src,
  alt,
  className,
}: {
  src: string | undefined;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!src || failed)
    return <div className={`cover-fallback ${className ?? ""}`} aria-hidden="true" />;
  return (
    <img
      className={className}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}
