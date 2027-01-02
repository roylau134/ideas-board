import { Check, Copy, FileText, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { AgentProgress } from '../../shared/types';
import { getAgentTaskModeLabel } from '../resolve-conflict/resolve-conflict';

interface InitialPromptModalProps {
  progress: AgentProgress;
  onClose: () => void;
}

export function InitialPromptModal({
  progress,
  onClose,
}: InitialPromptModalProps) {
  const [copied, setCopied] = useState(false);
  const promptText = progress.initialPrompt ?? '';

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(id);
  }, [copied]);

  async function handleCopy() {
    if (!promptText) return;
    try {
      await navigator.clipboard.writeText(promptText);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div
      className="modal-backdrop prompt-modal-backdrop"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="modal prompt-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Initial LLM Prompt"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-header-title">
            <FileText size={16} />
            <strong>Initial LLM Prompt</strong>
            <span className="progress-tag">
              {getAgentTaskModeLabel(progress.mode)}
            </span>
          </div>
          <div className="prompt-modal-header-actions">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void handleCopy()}
              disabled={!promptText}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={onClose}
              aria-label="Close initial prompt modal"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="modal-body prompt-modal-body">
          <div className="prompt-modal-meta">
            <span>
              Command: <code>{progress.command}</code>
            </span>
            <span>
              Started: {new Date(progress.startedAt).toLocaleString()}
            </span>
          </div>
          <pre className="prompt-modal-content">{promptText}</pre>
        </div>
      </div>
    </div>
  );
}
