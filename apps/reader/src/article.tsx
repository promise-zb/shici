import { isSectionHeading, paragraphBlocks } from "../catalog/parse.ts";
import type { PieceKind } from "../catalog/types.ts";

const POEM_TITLE = /^《[^》]+》$/u;
const POEM_AUTHOR = /^\[[^\]]+\]\s+\S/u;
const PREFACE = /^「[^」]*」$/u;

export function ArticleBody({ markdown, kind }: { markdown: string; kind: PieceKind }) {
  const blocks = paragraphBlocks(markdown);
  if (blocks.length === 0) return null;
  return (
    <div className="article-body">
      {blocks.map((lines, index) => (
        <Block key={`${index}:${lines[0] ?? ""}`} lines={lines} kind={kind} />
      ))}
    </div>
  );
}

function Block({ lines, kind }: { lines: string[]; kind: PieceKind }) {
  const first = lines[0] ?? "";
  if (isSectionHeading(first)) {
    return (
      <section className="section">
        <h3>{first}</h3>
        {lines.slice(1).map((line, index) => (
          <p key={`${index}:${line}`}>{line}</p>
        ))}
      </section>
    );
  }

  const second = lines[1] ?? "";
  if (POEM_TITLE.test(first) && POEM_AUTHOR.test(second)) {
    return (
      <section className={`poem poem-${kind}`}>
        <h2>{first}</h2>
        <p className="poem-author">{second}</p>
        {lines.slice(2).map((line, index) =>
          PREFACE.test(line) ? (
            <p key={`${index}:${line}`} className="poem-preface">
              {line}
            </p>
          ) : (
            <Verse key={`${index}:${line}`} line={line} kind={kind} />
          ),
        )}
      </section>
    );
  }

  return <p className="prose">{lines.join("")}</p>;
}

function Verse({ line, kind }: { line: string; kind: PieceKind }) {
  if (kind === "shi") return <p className="verse">{line}</p>;
  const clauses = splitClauses(line);
  return (
    <p className="verse">
      {clauses.map((clause, index) => (
        <span key={`${index}:${clause}`}>{clause}</span>
      ))}
    </p>
  );
}

function splitClauses(line: string): string[] {
  const clauses: string[] = [];
  let current = "";
  for (const char of line) {
    current += char;
    if (!/[。！？]/u.test(char)) continue;
    const clause = current.trim();
    if (clause) clauses.push(clause);
    current = "";
  }
  const rest = current.trim();
  if (rest) clauses.push(rest);
  return clauses.length > 0 ? clauses : [line];
}
