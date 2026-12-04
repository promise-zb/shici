import { Modal } from "antd";
import { useLocation, useNavigate } from "react-router-dom";
import type { Piece, PieceKind } from "../catalog/types.ts";
import { ArticleBody } from "./article.tsx";
import { Cover, coverUrl } from "./Cover.tsx";

export function PreviewDialog({
  collectionId,
  kind,
  piece,
  onClose,
}: {
  collectionId: string;
  kind: PieceKind;
  piece?: Piece;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const markdown = piece ? (piece.intro ? `${piece.intro}\n\n${piece.body}` : piece.body) : "";

  return (
    <Modal
      open={piece !== undefined}
      title={piece?.title ?? "预览"}
      okText="查看详情"
      cancelText="关闭"
      destroyOnHidden
      centered
      width="min(760px, calc(100vw - 32px))"
      onCancel={onClose}
      onOk={() => {
        if (!piece) return;
        const from = `${location.pathname}${location.search}`;
        onClose();
        navigate(`/${collectionId}/${piece.id}`, { state: { from } });
      }}
      styles={{ body: { maxHeight: "70vh", overflowX: "hidden", overflowY: "auto" } }}
    >
      {piece ? (
        <article className="preview-article">
          <p className="preview-meta">
            {piece.index > 0 ? `第 ${piece.index} 首` : "篇外成稿"}
            {piece.author ? ` · ${piece.author}` : ""}
          </p>
          <Cover className="preview-cover" src={coverUrl(collectionId, piece.cover)} alt="" />
          <h2 className="preview-heading">{piece.heading}</h2>
          <ArticleBody markdown={markdown} kind={kind} />
        </article>
      ) : null}
    </Modal>
  );
}
