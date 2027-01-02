import { Box, Strong } from 'braid-design-system';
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

export const InitialPromptModal = ({
  progress,
  onClose,
}: InitialPromptModalProps) => {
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

  const handleCopy = async () => {
    if (!promptText) return;
    try {
      await navigator.clipboard.writeText(promptText);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Box
      className={cx(
        modalStyles.modalBackdrop,
        promptModalStyles.promptModalBackdrop,
      )}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <Box
        className={cx(modalStyles.modal, promptModalStyles.promptModal)}
        data-testid="prompt-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Initial LLM Prompt"
        onClick={(e) => e.stopPropagation()}
      >
        <Box className={modalStyles.modalHeader}>
          <Box className={modalStyles.modalHeaderTitle}>
            <FileText size={16} />
            <Strong>Initial LLM Prompt</Strong>
            <Box component="span" className={progressStyles.progressTag}>
              {getAgentTaskModeLabel(progress.mode)}
            </Box>
          </Box>
          <Box className={promptModalStyles.promptModalHeaderActions}>
            <Box
              component="button"
              type="button"
              className={cx(baseStyles.btn, baseStyles.btnSm)}
              onClick={() => void handleCopy()}
              disabled={!promptText}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? 'Copied' : 'Copy'}
            </Box>
            <Box
              component="button"
              type="button"
              className={baseStyles.btn}
              onClick={onClose}
              aria-label="Close initial prompt modal"
            >
              <X size={15} />
            </Box>
          </Box>
        </Box>

        <Box
          className={cx(
            modalStyles.modalBody,
            promptModalStyles.promptModalBody,
          )}
        >
          <Box className={promptModalStyles.promptModalMeta}>
            <Box component="span">
              Command:{' '}
              <Box
                component="code"
                className={promptModalStyles.promptModalCode}
              >
                {progress.command}
              </Box>
            </Box>
            <Box component="span">
              Started: {new Date(progress.startedAt).toLocaleString()}
            </Box>
          </Box>
          <Box
            component="pre"
            className={promptModalStyles.promptModalContent}
            data-testid="prompt-modal-content"
          >
            {promptText}
          </Box>
        </Box>
      </Box>
    </Box>
  );
};
