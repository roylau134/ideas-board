import { Check, Copy, FileText, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { AgentProgress } from '../../../shared/types';
import { getAgentTaskModeLabel } from '../../resolve-conflict/resolve-conflict';
import { cx } from '../../styles/cx';

import * as baseStyles from '../../styles/base.css';
import * as modalStyles from '../../styles/modal.css';
import * as progressStyles from '../AgentProgressPanel/AgentProgressPanel.css';
import * as promptModalStyles from './InitialPromptModal.css';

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
      className={cx(
        modalStyles.modalBackdrop,
        promptModalStyles.promptModalBackdrop,
      )}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className={cx(modalStyles.modal, promptModalStyles.promptModal)}
        data-testid="prompt-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Initial LLM Prompt"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={modalStyles.modalHeader}>
          <div className={modalStyles.modalHeaderTitle}>
            <FileText size={16} />
            <strong>Initial LLM Prompt</strong>
            <span className={progressStyles.progressTag}>
              {getAgentTaskModeLabel(progress.mode)}
            </span>
          </div>
          <div className={promptModalStyles.promptModalHeaderActions}>
            <button
              type="button"
              className={cx(baseStyles.btn, baseStyles.btnSm)}
              onClick={() => void handleCopy()}
              disabled={!promptText}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              className={baseStyles.btn}
              onClick={onClose}
              aria-label="Close initial prompt modal"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div
          className={cx(
            modalStyles.modalBody,
            promptModalStyles.promptModalBody,
          )}
        >
          <div className={promptModalStyles.promptModalMeta}>
            <span>
              Command:{' '}
              <code className={promptModalStyles.promptModalCode}>
                {progress.command}
              </code>
            </span>
            <span>
              Started: {new Date(progress.startedAt).toLocaleString()}
            </span>
          </div>
          <pre
            className={promptModalStyles.promptModalContent}
            data-testid="prompt-modal-content"
          >
            {promptText}
          </pre>
        </div>
      </div>
    </div>
  );
}
