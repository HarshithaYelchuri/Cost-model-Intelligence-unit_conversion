import type { ReactNode } from 'react';
import { Link } from 'react-router';

const TOKEN_RE = /\[\[(term|cei):([0-9a-f-]{36})\|([^\]]*)\]\]/gi;

export function stripAgentSummaryTokens(text: string): string {
  return text
    .replace(/\[\[(term|cei):[0-9a-f-]{36}\|[^\]]*\]\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

type AgentSummaryRichTextProps = {
  text: string;
  /** When set, `[[term:uuid|label]]` and `[[cei:uuid|label]]` render as links to contract review. */
  contractId?: string;
  className?: string;
};

/**
 * Renders validation / agent summary text with optional deep links to contract terms
 * (`/contracts/:id/review?term=`) or extracted ingredient lines (`?ingredient=`).
 */
export function AgentSummaryRichText({ text, contractId, className }: AgentSummaryRichTextProps) {
  if (!text) return null;
  if (!contractId) {
    return <span className={className}>{text}</span>;
  }

  const parts: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  const re = new RegExp(TOKEN_RE.source, 'gi');
  let k = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      parts.push(<span key={`t-${k++}`}>{text.slice(last, m.index)}</span>);
    }
    const kind = m[1].toLowerCase();
    const id = m[2];
    const rawLabel = (m[3] || '').trim();
    const label = rawLabel || (kind === 'term' ? 'Contract term' : 'Extracted line');
    const to =
      kind === 'term'
        ? `/contracts/${contractId}/review?term=${encodeURIComponent(id)}`
        : `/contracts/${contractId}/review?ingredient=${encodeURIComponent(id)}`;
    parts.push(
      <Link
        key={`l-${k++}`}
        to={to}
        className="text-primary underline font-medium hover:opacity-90"
      >
        {label}
      </Link>
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    parts.push(<span key={`t-${k++}`}>{text.slice(last)}</span>);
  }

  return <span className={className}>{parts.length ? parts : text}</span>;
}
