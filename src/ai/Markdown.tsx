import { Fragment, useState, type ReactNode } from 'react';
import katex from 'katex';
import { Check, Copy } from 'lucide-react';
import { getBridge } from './bridge';

function renderTex(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex, { displayMode, throwOnError: false, strict: 'ignore', output: 'html' });
  } catch {
    return tex;
  }
}

function MathSpan({ tex, display }: { tex: string; display?: boolean }) {
  const html = renderTex(tex, !!display);
  if (display) return <div className="ai-math-block" dangerouslySetInnerHTML={{ __html: html }} />;
  return <span className="ai-math" dangerouslySetInnerHTML={{ __html: html }} />;
}

const ESCAPABLE = '\\`*_{}[]()#+-.!$|>~';

function renderInline(text: string, keyBase = 'i'): ReactNode[] {
  const nodes: ReactNode[] = [];
  let buf = '';
  let i = 0;
  let k = 0;
  const flush = () => {
    if (buf) {
      nodes.push(buf);
      buf = '';
    }
  };
  const push = (n: ReactNode) => {
    flush();
    nodes.push(n);
  };

  while (i < text.length) {
    const ch = text[i];

    if (ch === '\\' && i + 1 < text.length && ESCAPABLE.includes(text[i + 1])) {
      buf += text[i + 1];
      i += 2;
      continue;
    }

    if (ch === '`') {
      const m = /^(`+)([\s\S]*?)\1/.exec(text.slice(i));
      if (m) {
        push(
          <code key={`${keyBase}-c${k++}`} className="ai-inline-code">
            {m[2].trim()}
          </code>,
        );
        i += m[0].length;
        continue;
      }
    }

    if (ch === '$') {
      if (text[i + 1] === '$') {
        const end = text.indexOf('$$', i + 2);
        if (end > i + 2) {
          push(<MathSpan key={`${keyBase}-m${k++}`} tex={text.slice(i + 2, end).trim()} />);
          i = end + 2;
          continue;
        }
      } else {
        const m = /^\$([^$\n]+?)\$/.exec(text.slice(i));
        if (m && m[1].trim()) {
          push(<MathSpan key={`${keyBase}-m${k++}`} tex={m[1].trim()} />);
          i += m[0].length;
          continue;
        }
      }
    }

    if (text.startsWith('**', i)) {
      const end = text.indexOf('**', i + 2);
      if (end > i + 2) {
        const inner = text.slice(i + 2, end);
        push(
          <strong key={`${keyBase}-b${k++}`}>{renderInline(inner, `${keyBase}-b${k}`)}</strong>,
        );
        i = end + 2;
        continue;
      }
    }

    if (text.startsWith('~~', i)) {
      const end = text.indexOf('~~', i + 2);
      if (end > i + 2) {
        push(
          <del key={`${keyBase}-d${k++}`}>{renderInline(text.slice(i + 2, end), `${keyBase}-d${k}`)}</del>,
        );
        i = end + 2;
        continue;
      }
    }

    if (ch === '*' && text[i + 1] && text[i + 1] !== ' ' && text[i + 1] !== '*') {
      const end = text.indexOf('*', i + 1);
      if (end > i + 1 && text[end - 1] !== ' ') {
        push(<em key={`${keyBase}-e${k++}`}>{renderInline(text.slice(i + 1, end), `${keyBase}-e${k}`)}</em>);
        i = end + 1;
        continue;
      }
    }

    if (ch === '[') {
      const m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(text.slice(i));
      if (m) {
        const url = m[2];
        if (/^https?:\/\//.test(url)) {
          push(
            <a key={`${keyBase}-a${k++}`} href={url} target="_blank" rel="noreferrer noopener">
              {renderInline(m[1], `${keyBase}-a${k}`)}
            </a>,
          );
          i += m[0].length;
          continue;
        }
      }
    }

    buf += ch;
    i++;
  }
  flush();
  return nodes;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const b = getBridge();
    try {
      if (b) await b.copyText(code);
      else await navigator.clipboard.writeText(code);
    } catch {
      /* ignore */
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className="ai-code">
      <div className="ai-code-head">
        <span>{lang || 'text'}</span>
        <button type="button" onClick={copy}>
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

function Heading({ level, children }: { level: number; children: ReactNode }) {
  if (level <= 2) return <h4 className="ai-md-h ai-md-h1">{children}</h4>;
  if (level === 3) return <h5 className="ai-md-h ai-md-h2">{children}</h5>;
  return <h6 className="ai-md-h ai-md-h3">{children}</h6>;
}

function isBlockStart(line: string): boolean {
  return (
    /^\s*(```|~~~)/.test(line) ||
    /^\s*\$\$/.test(line) ||
    /^#{1,4}\s+/.test(line) ||
    /^\s*>\s?/.test(line) ||
    /^\s*([-*+]|\d+[.)])\s+/.test(line) ||
    /^\s*([-*_])\s*(\1\s*){2,}$/.test(line) ||
    /^\s*\|.*\|\s*$/.test(line)
  );
}

interface Li {
  ordered: boolean;
  level: number;
  content: string;
}

function renderList(items: Li[], start: number, level: number, keyBase: string): { node: ReactNode; next: number } {
  const ordered = items[start].ordered;
  const children: ReactNode[] = [];
  let i = start;
  while (i < items.length && items[i].level === level && items[i].ordered === ordered) {
    const it = items[i];
    i++;
    const sub: ReactNode[] = [];
    while (i < items.length && items[i].level > level) {
      const res = renderList(items, i, items[i].level, `${keyBase}-${i}`);
      sub.push(res.node);
      i = res.next;
    }
    children.push(
      <li key={`${keyBase}-${i}`}>
        <span>{renderInline(it.content, `${keyBase}-${i}`)}</span>
        {sub}
      </li>,
    );
  }
  const node = ordered ? (
    <ol key={keyBase} className="ai-md-list">
      {children}
    </ol>
  ) : (
    <ul key={keyBase} className="ai-md-list">
      {children}
    </ul>
  );
  return { node, next: i };
}

function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

function parseBlocks(src: string): ReactNode[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    const fence = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/.exec(line);
    if (fence) {
      const marker = fence[1];
      const lang = fence[2] || '';
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(marker)) {
        buf.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      out.push(<CodeBlock key={key++} lang={lang} code={buf.join('\n')} />);
      continue;
    }

    if (/^\s*\$\$/.test(line)) {
      const trimmed = line.trim();
      if (trimmed.length > 4 && trimmed.endsWith('$$')) {
        out.push(<MathSpan key={key++} tex={trimmed.slice(2, -2).trim()} display />);
        i++;
        continue;
      }
      const buf: string[] = [];
      const rest = trimmed.slice(2);
      if (rest) buf.push(rest);
      i++;
      while (i < lines.length && !lines[i].includes('$$')) {
        buf.push(lines[i]);
        i++;
      }
      if (i < lines.length) {
        const before = lines[i].slice(0, lines[i].indexOf('$$'));
        if (before.trim()) buf.push(before);
        i++;
      }
      out.push(<MathSpan key={key++} tex={buf.join('\n').trim()} display />);
      continue;
    }

    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      out.push(
        <Heading key={key++} level={h[1].length}>
          {renderInline(h[2], `h${key}`)}
        </Heading>,
      );
      i++;
      continue;
    }

    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) {
      out.push(<hr key={key++} className="ai-md-hr" />);
      i++;
      continue;
    }

    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1])
    ) {
      const headers = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map((c) => {
        const left = c.startsWith(':');
        const right = c.endsWith(':');
        if (left && right) return 'center';
        if (right) return 'right';
        return 'left';
      });
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      out.push(
        <div key={key++} className="ai-table-wrap">
          <table className="ai-table">
            <thead>
              <tr>
                {headers.map((h, ci) => (
                  <th key={ci} style={{ textAlign: aligns[ci] as 'left' | 'center' | 'right' | undefined }}>
                    {renderInline(h, `th${key}-${ci}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>
                  {headers.map((_, ci) => (
                    <td key={ci} style={{ textAlign: aligns[ci] as 'left' | 'center' | 'right' | undefined }}>
                      {renderInline(row[ci] ?? '', `td${key}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      out.push(
        <blockquote key={key++} className="ai-quote">
          {parseBlocks(buf.join('\n'))}
        </blockquote>,
      );
      continue;
    }

    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const items: Li[] = [];
      while (i < lines.length) {
        const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (m) {
          const level = Math.min(3, Math.floor(m[1].replace(/\t/g, '  ').length / 2));
          items.push({ ordered: /\d/.test(m[2]), level, content: m[3] });
          i++;
          continue;
        }
        if (lines[i].trim() && items.length && /^\s{2,}/.test(lines[i])) {
          items[items.length - 1].content += ' ' + lines[i].trim();
          i++;
          continue;
        }
        break;
      }
      const res = renderList(items, 0, items[0]?.level ?? 0, `l${key++}`);
      out.push(res.node);
      continue;
    }

    const buf: string[] = [line];
    i++;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
      buf.push(lines[i]);
      i++;
    }
    out.push(
      <p key={key++}>
        {buf.map((l, idx) => (
          <Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(l, `p${key}-${idx}`)}
          </Fragment>
        ))}
      </p>,
    );
  }
  return out;
}

export function Markdown({ text }: { text: string }) {
  return <div className="ai-md">{parseBlocks(text)}</div>;
}
