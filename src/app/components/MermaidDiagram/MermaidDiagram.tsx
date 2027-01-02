import { Box } from 'braid-design-system';
import mermaid from 'mermaid';
import { useEffect, useId, useState } from 'react';

import * as markdownStyles from '../MarkdownRenderer/MarkdownRenderer.css';
import * as planStyles from './MermaidDiagram.css';

let mermaidInitialized = false;

const ensureMermaidInitialized = () => {
  if (mermaidInitialized) return;
  mermaid.initialize({
    startOnLoad: false,
    theme: 'dark',
    securityLevel: 'strict',
    fontFamily: 'inherit',
  });
  mermaidInitialized = true;
};

interface MermaidDiagramProps {
  code: string;
}

export const MermaidDiagram = ({ code }: MermaidDiagramProps) => {
  const reactId = useId();
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const renderId = `mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}-${Date.now()}`;

    const render = async () => {
      try {
        ensureMermaidInitialized();
        const result = await mermaid.render(renderId, code.trim());
        const styledSvg = result.svg.replace(
          /<svg\b([^>]*)>/,
          (_, attrs: string) =>
            /\bclass=/.test(attrs)
              ? `<svg${attrs.replace(/\bclass=(["'])/, `class=$1${planStyles.mdMermaidSvg} `)}>`
              : `<svg class="${planStyles.mdMermaidSvg}"${attrs}>`,
        );
        if (!cancelled) {
          setSvg(styledSvg);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setSvg(null);
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to render Mermaid diagram',
          );
        }
      }
    };

    void render();
    return () => {
      cancelled = true;
    };
  }, [code, reactId]);

  if (error) {
    return (
      <Box>
        <Box className={planStyles.mdMermaidError}>
          Mermaid diagram error: {error}
        </Box>
        <Box component="pre" className={markdownStyles.mdCodeBlock}>
          <Box component="code">{code}</Box>
        </Box>
      </Box>
    );
  }

  if (!svg) {
    return (
      <Box className={planStyles.mdMermaidLoading}>
        Rendering system flow diagram…
      </Box>
    );
  }

  return (
    <Box
      className={planStyles.mdMermaidDiagram}
      data-testid="md-mermaid-diagram"
      role="img"
      aria-label="System flow diagram"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
};
