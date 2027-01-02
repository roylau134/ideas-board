import mermaid from 'mermaid';
import { useEffect, useId, useState } from 'react';

let mermaidInitialized = false;

function ensureMermaidInitialized() {
  if (mermaidInitialized) return;
  mermaid.initialize({
    startOnLoad: false,
    theme: 'dark',
    securityLevel: 'strict',
    fontFamily: 'inherit',
  });
  mermaidInitialized = true;
}

interface MermaidDiagramProps {
  code: string;
}

export function MermaidDiagram({ code }: MermaidDiagramProps) {
  const reactId = useId();
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const renderId = `mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}-${Date.now()}`;

    async function render() {
      try {
        ensureMermaidInitialized();
        const result = await mermaid.render(renderId, code.trim());
        if (!cancelled) {
          setSvg(result.svg);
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
    }

    void render();
    return () => {
      cancelled = true;
    };
  }, [code, reactId]);

  if (error) {
    return (
      <div className="md-mermaid-fallback">
        <div className="md-mermaid-error">Mermaid diagram error: {error}</div>
        <pre className="md-code-block">
          <code>{code}</code>
        </pre>
      </div>
    );
  }

  if (!svg) {
    return (
      <div className="md-mermaid-loading">Rendering system flow diagram…</div>
    );
  }

  return (
    <div
      className="md-mermaid-diagram"
      role="img"
      aria-label="System flow diagram"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
