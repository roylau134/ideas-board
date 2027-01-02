import { Box, Button, Inline, Strong, Text } from 'braid-design-system';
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
          <Inline space="small" alignY="center">
            <FileText size={16} />
            <Text>
              <Strong>Initial LLM Prompt</Strong>
            </Text>
            <Box component="span" className={progressStyles.progressTag}>
              {getAgentTaskModeLabel(progress.mode)}
            </Box>
          </Inline>
          <Inline space="xsmall" alignY="center">
            <Button
              type="button"
              size="small"
              variant="soft"
              onClick={() => void handleCopy()}
              loading={!promptText}
            >
              <Box component="span" className={baseStyles.braidBtnInner}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy'}
              </Box>
            </Button>
            <Button
              type="button"
              size="small"
              variant="transparent"
              onClick={onClose}
              aria-label="Close initial prompt modal"
            >
              <X size={15} />
            </Button>
          </Inline>
        </Box>

        <Box
          className={cx(
            modalStyles.modalBody,
            promptModalStyles.promptModalBody,
          )}
        >
          <Inline space="medium" alignY="center">
            <Text size="small" tone="secondary">
              Command:{' '}
              <Box
                component="code"
                className={promptModalStyles.promptModalCode}
              >
                {progress.command}
              </Box>
            </Text>
            <Text size="small" tone="secondary">
              Started: {new Date(progress.startedAt).toLocaleString()}
            </Text>
          </Inline>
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
}
