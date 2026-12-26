import React from "react";

/**
 * Renders an approved copy string: [label](href) becomes an <a>,
 * **bold** becomes <strong>. Everything else stays plain text.
 */
export function Copy({ text, className }: { text: string; className?: string }) {
  return <p className={className}>{renderCopy(text)}</p>;
}

export function renderCopy(text: string | undefined): React.ReactNode {
  if (!text) return null;
  const parts: React.ReactNode[] = [];
  const re = /\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1] !== undefined) {
      parts.push(
        <a key={key++} href={m[2]}>
          {m[1]}
        </a>,
      );
    } else {
      parts.push(<strong key={key++}>{m[3]}</strong>);
    }
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
