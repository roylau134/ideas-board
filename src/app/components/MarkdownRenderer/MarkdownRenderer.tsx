import { Box, Strong } from 'braid-design-system';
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

const renderInline = (text: string) => {
  const tokens = parseInlineMarkdown(text);
  return tokens.map((token, idx) => {
    switch (token.type) {
      case 'text':
        return <Fragment key={idx}>{token.text}</Fragment>;
      case 'strong':
        return <Strong key={idx}>{token.text}</Strong>;
      case 'em':
        return (
          <Box component="em" key={idx}>
            {token.text}
          </Box>
        );
      case 'strike':
        return (
          <Box component="del" key={idx}>
            {token.text}
          </Box>
        );
      case 'code':
        return (
          <Box
            component="code"
            key={idx}
            className={planStyles.mdInlineCode}
            data-testid="md-inline-code"
          >
            {token.code}
          </Box>
        );
      case 'link':
        return (
          <Box
            component="a"
            key={idx}
            href={token.href}
            target="_blank"
            rel="noreferrer"
            className={planStyles.mdLink}
          >
            {token.text}
          </Box>
        );
      case 'image':
        return (
          <Box
            component="a"
            key={idx}
            href={token.src}
            target="_blank"
            rel="noreferrer"
            className={planStyles.mdImageLink}
            title={token.alt || 'Open screenshot in new tab'}
          >
            <Box
              component="img"
              src={token.src}
              alt={token.alt || 'Screenshot'}
              className={planStyles.mdImage}
              data-testid="md-image"
            />
          </Box>
        );
    }
  });
};

export const MarkdownRenderer = ({
  content,
  className,
  dataTestId,
}: MarkdownRendererProps) => {
  const blocks = parseMarkdownBlocks(content);

  return (
    <Box className={cx(planStyles.mdBody, className)} data-testid={dataTestId}>
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'heading': {
            const headingTag = `h${block.level}` as 'h1' | 'h2' | 'h3' | 'h4';
            return (
              <Box
                component={headingTag}
                key={idx}
                className={headingClassByLevel[block.level]}
              >
                {renderInline(block.text)}
              </Box>
            );
          }
          case 'paragraph':
            return (
              <Box component="p" key={idx} className={planStyles.mdP}>
                {renderInline(block.text)}
              </Box>
            );
          case 'code':
            return (
              <Box
                component="pre"
                key={idx}
                className={planStyles.mdCodeBlock}
                data-testid="md-code-block"
                data-lang={block.lang || undefined}
              >
                <Box component="code">{block.code}</Box>
              </Box>
            );
          case 'mermaid':
            return <MermaidDiagram key={idx} code={block.code} />;
          case 'list':
            return block.ordered ? (
              <Box component="ol" key={idx} className={planStyles.mdList}>
                {block.items.map((item, itemIdx) => (
                  <Box
                    component="li"
                    key={itemIdx}
                    className={planStyles.mdListItem}
                  >
                    {renderInline(item)}
                  </Box>
                ))}
              </Box>
            ) : (
              <Box component="ul" key={idx} className={planStyles.mdList}>
                {block.items.map((item, itemIdx) => (
                  <Box
                    component="li"
                    key={itemIdx}
                    className={planStyles.mdListItem}
                  >
                    {renderInline(item)}
                  </Box>
                ))}
              </Box>
            );
          case 'blockquote':
            return (
              <Box
                component="blockquote"
                key={idx}
                className={planStyles.mdBlockquote}
              >
                {renderInline(block.text)}
              </Box>
            );
          case 'table':
            return (
              <Box key={idx} className={planStyles.mdTableWrap}>
                <Box component="table" className={planStyles.mdTable}>
                  <Box component="thead">
                    <Box component="tr">
                      {block.headers.map((header, hIdx) => (
                        <Box
                          component="th"
                          key={hIdx}
                          className={planStyles.mdTableHeader}
                        >
                          {renderInline(header)}
                        </Box>
                      ))}
                    </Box>
                  </Box>
                  <Box component="tbody">
                    {block.rows.map((row, rIdx) => (
                      <Box component="tr" key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <Box
                            component="td"
                            key={cIdx}
                            className={planStyles.mdTableCell}
                          >
                            {renderInline(cell)}
                          </Box>
                        ))}
                      </Box>
                    ))}
                  </Box>
                </Box>
              </Box>
            );
          case 'hr':
            return <Box component="hr" key={idx} className={planStyles.mdHr} />;
        }
      })}
    </Box>
  );
};
