import { Fragment } from 'react';

import {
  parseInlineMarkdown,
  parseMarkdownBlocks,
} from '../../markdown/markdown';
import { cx } from '../../styles/cx';
import { MermaidDiagram } from '../MermaidDiagram/MermaidDiagram';

import * as planStyles from './MarkdownRenderer.css';

const headingClassByLevel = {
  1: planStyles.mdH1,
  2: planStyles.mdH2,
  3: planStyles.mdH3,
  4: planStyles.mdH4,
} as const;

interface MarkdownRendererProps {
  content: string;
  className?: string;
  dataTestId?: string;
}

function renderInline(text: string) {
  const tokens = parseInlineMarkdown(text);
  return tokens.map((token, idx) => {
    switch (token.type) {
      case 'text':
        return <Fragment key={idx}>{token.text}</Fragment>;
      case 'strong':
        return <strong key={idx}>{token.text}</strong>;
      case 'em':
        return <em key={idx}>{token.text}</em>;
      case 'strike':
        return <del key={idx}>{token.text}</del>;
      case 'code':
        return (
          <code
            key={idx}
            className={planStyles.mdInlineCode}
            data-testid="md-inline-code"
          >
            {token.code}
          </code>
        );
      case 'link':
        return (
          <a
            key={idx}
            href={token.href}
            target="_blank"
            rel="noreferrer"
            className={planStyles.mdLink}
          >
            {token.text}
          </a>
        );
      case 'image':
        return (
          <a
            key={idx}
            href={token.src}
            target="_blank"
            rel="noreferrer"
            className={planStyles.mdImageLink}
            title={token.alt || 'Open screenshot in new tab'}
          >
            <img
              src={token.src}
              alt={token.alt || 'Screenshot'}
              className={planStyles.mdImage}
              data-testid="md-image"
            />
          </a>
        );
    }
  });
}

export function MarkdownRenderer({
  content,
  className,
  dataTestId,
}: MarkdownRendererProps) {
  const blocks = parseMarkdownBlocks(content);

  return (
    <div className={cx(planStyles.mdBody, className)} data-testid={dataTestId}>
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'heading': {
            const Tag = `h${block.level}` as 'h1' | 'h2' | 'h3' | 'h4';
            return (
              <Tag key={idx} className={headingClassByLevel[block.level]}>
                {renderInline(block.text)}
              </Tag>
            );
          }
          case 'paragraph':
            return (
              <p key={idx} className={planStyles.mdP}>
                {renderInline(block.text)}
              </p>
            );
          case 'code':
            return (
              <pre
                key={idx}
                className={planStyles.mdCodeBlock}
                data-testid="md-code-block"
                data-lang={block.lang || undefined}
              >
                <code>{block.code}</code>
              </pre>
            );
          case 'mermaid':
            return <MermaidDiagram key={idx} code={block.code} />;
          case 'list':
            return block.ordered ? (
              <ol key={idx} className={planStyles.mdList}>
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className={planStyles.mdListItem}>
                    {renderInline(item)}
                  </li>
                ))}
              </ol>
            ) : (
              <ul key={idx} className={planStyles.mdList}>
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className={planStyles.mdListItem}>
                    {renderInline(item)}
                  </li>
                ))}
              </ul>
            );
          case 'blockquote':
            return (
              <blockquote key={idx} className={planStyles.mdBlockquote}>
                {renderInline(block.text)}
              </blockquote>
            );
          case 'table':
            return (
              <div key={idx} className={planStyles.mdTableWrap}>
                <table className={planStyles.mdTable}>
                  <thead>
                    <tr>
                      {block.headers.map((header, hIdx) => (
                        <th key={hIdx} className={planStyles.mdTableHeader}>
                          {renderInline(header)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className={planStyles.mdTableCell}>
                            {renderInline(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case 'hr':
            return <hr key={idx} className={planStyles.mdHr} />;
        }
      })}
    </div>
  );
}
