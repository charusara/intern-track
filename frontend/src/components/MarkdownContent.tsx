import React from "react";

/** Render inline markdown tokens (**bold**, *italic*, `code`) safely as React elements. */
function renderInline(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      tokens.push(
        <strong key={`b-${key++}`} className="font-semibold text-ink">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      tokens.push(
        <code
          key={`c-${key++}`}
          className="rounded border border-border-subtle bg-surface px-1 py-0.5 font-mono text-[11px] text-sapphire"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      tokens.push(
        <em key={`i-${key++}`} className="italic text-ink">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed);
}

/**
 * Lightweight, XSS-safe Markdown renderer for structured AI Assistant responses
 * (headings, bold/italic/code, bullet & numbered lists, and Markdown tables).
 */
export function MarkdownContent({
  content,
  className = "",
}: {
  content: string;
  className?: string;
}) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const raw = lines[idx];
    const trimmed = raw.trim();

    if (!trimmed) {
      idx += 1;
      continue;
    }

    if (/^-{3,}$|^\*{3,}$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${idx}`} className="my-2 border-t border-border-subtle" />);
      idx += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const body = renderInline(headingMatch[2]);
      if (level === 1) {
        blocks.push(
          <h3 key={`h-${idx}`} className="pt-1 text-base font-bold text-ink">
            {body}
          </h3>
        );
      } else if (level === 2) {
        blocks.push(
          <h4 key={`h-${idx}`} className="pt-1 text-sm font-semibold text-midnight">
            {body}
          </h4>
        );
      } else {
        blocks.push(
          <h5
            key={`h-${idx}`}
            className="pt-1 text-xs font-semibold uppercase tracking-wide text-sapphire"
          >
            {body}
          </h5>
        );
      }
      idx += 1;
      continue;
    }

    // Markdown table
    if (trimmed.includes("|") && idx + 1 < lines.length && isTableSeparator(lines[idx + 1])) {
      const headers = splitTableRow(trimmed);
      idx += 2;
      const tableRows: string[][] = [];
      while (idx < lines.length && lines[idx].trim().includes("|") && lines[idx].trim() !== "") {
        tableRows.push(splitTableRow(lines[idx]));
        idx += 1;
      }
      blocks.push(
        <div key={`tbl-${idx}`} className="overflow-x-auto rounded-lg border border-border-subtle">
          <table className="min-w-full border-collapse text-left text-xs">
            <thead className="bg-table-head text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
              <tr>
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="px-2.5 py-1.5 whitespace-nowrap">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle bg-surface">
              {tableRows.map((row, rIdx) => (
                <tr key={rIdx} className="odd:bg-surface even:bg-surface-subtle/50">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-2.5 py-1.5 text-ink tabular-nums">
                      {renderInline(row[cIdx] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Unordered list (-, *, •)
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      const startIdx = idx;
      while (idx < lines.length && /^[-*•]\s+/.test(lines[idx].trim())) {
        items.push(lines[idx].trim().replace(/^[-*•]\s+/, ""));
        idx += 1;
      }
      blocks.push(
        <ul key={`ul-${startIdx}`} className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-ink">
          {items.map((item, itemIdx) => (
            <li key={itemIdx}>{renderInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list (1. 2. ...)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      const startIdx = idx;
      while (idx < lines.length && /^\d+\.\s+/.test(lines[idx].trim())) {
        items.push(lines[idx].trim().replace(/^\d+\.\s+/, ""));
        idx += 1;
      }
      blocks.push(
        <ol key={`ol-${startIdx}`} className="list-decimal space-y-1 pl-5 text-xs leading-relaxed text-ink">
          {items.map((item, itemIdx) => (
            <li key={itemIdx}>{renderInline(item)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (gather consecutive non-empty plain lines)
    const paraLines: string[] = [];
    const startIdx = idx;
    while (idx < lines.length) {
      const lineTrimmed = lines[idx].trim();
      if (
        !lineTrimmed ||
        /^(#{1,4})\s+/.test(lineTrimmed) ||
        /^[-*•]\s+/.test(lineTrimmed) ||
        /^\d+\.\s+/.test(lineTrimmed) ||
        /^-{3,}$|^\*{3,}$/.test(lineTrimmed) ||
        (lineTrimmed.includes("|") && idx + 1 < lines.length && isTableSeparator(lines[idx + 1]))
      ) {
        break;
      }
      paraLines.push(lineTrimmed);
      idx += 1;
    }
    blocks.push(
      <p key={`p-${startIdx}`} className="text-xs leading-relaxed text-ink">
        {renderInline(paraLines.join(" "))}
      </p>
    );
  }

  return <div className={`space-y-2 ${className}`.trim()}>{blocks}</div>;
}
