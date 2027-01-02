import { Box, Button, Inline, Stack, Strong, Text } from 'braid-design-system';
import {
  CheckCircle2,
  ClipboardList,
  Eye,
  ImagePlus,
  Pencil,
  RefreshCw,
  Save,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';

import { normalizePlanContent } from '../../../shared/plan/plan';
import { isTerminalColumn, type Card } from '../../../shared/types';
import {
  approveCardPlanApi,
  draftCardPlanApi,
  updateCardPlanApi,
  uploadCardAttachmentApi,
} from '../../api/boardApi';
import { cx } from '../../styles/cx';
import { MarkdownRenderer } from '../MarkdownRenderer/MarkdownRenderer';

import * as baseStyles from '../../styles/base.css';
import * as modalStyles from '../../styles/modal.css';
import * as planStyles from './CardPlanSection.css';

interface CardPlanSectionProps {
  card: Card;
  onCardUpdated: (updated: Card) => void;
  onActionError: (error: string | null) => void;
}

export function CardPlanSection({
  card,
  onCardUpdated,
  onActionError,
}: CardPlanSectionProps) {
  const [approvingPlan, setApprovingPlan] = useState(false);
  const [draftingPlan, setDraftingPlan] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editorTab, setEditorTab] = useState<'write' | 'preview'>('write');
  const [draftContent, setDraftContent] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const { plan } = card;
  const normalizedPlanContent = plan?.content
    ? normalizePlanContent(plan.content)
    : '';
  const isPlanReview = card.column === 'plan_review';

  if (!plan && !isPlanReview) {
    return null;
  }

  const isTerminal = isTerminalColumn(card.column);
  const isBusy =
    approvingPlan ||
    draftingPlan ||
    savingPlan ||
    uploadingImage ||
    card.agentStatus === 'running' ||
    card.agentStatus === 'queued';
  const isApproved = plan?.status === 'approved';

  function startEditing() {
    onActionError(null);
    setDraftContent(normalizedPlanContent);
    setEditorTab('write');
    setIsEditing(true);
  }

  function cancelEditing() {
    setIsEditing(false);
    setEditorTab('write');
  }

  function insertMarkdownAtCursor(snippet: string) {
    const textarea = textareaRef.current;
    if (!textarea) {
      setDraftContent((prev) => (prev ? `${prev}\n\n${snippet}` : snippet));
      return;
    }
    const start = textarea.selectionStart ?? draftContent.length;
    const end = textarea.selectionEnd ?? draftContent.length;
    const next = `${draftContent.slice(0, start)}${snippet}${draftContent.slice(end)}`;
    setDraftContent(next);
    requestAnimationFrame(() => {
      textarea.focus();
      const pos = start + snippet.length;
      textarea.setSelectionRange(pos, pos);
    });
  }

  async function handleImageUpload(file: File) {
    onActionError(null);
    setUploadingImage(true);
    try {
      const result = await uploadCardAttachmentApi(card.id, file);
      if (!result.ok || !result.markdown) {
        onActionError(result.error ?? 'Failed to upload screenshot.');
        return;
      }
      insertMarkdownAtCursor(`\n${result.markdown}\n`);
    } catch {
      onActionError('Failed to upload screenshot.');
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleSavePlan() {
    onActionError(null);
    setSavingPlan(true);
    try {
      const result = await updateCardPlanApi(card.id, draftContent);
      if (result.card) onCardUpdated(result.card);
      if (!result.ok) {
        onActionError(result.error ?? 'Failed to save plan.');
        return;
      }
      setIsEditing(false);
      setEditorTab('write');
    } catch {
      onActionError('Failed to save plan.');
    } finally {
      setSavingPlan(false);
    }
  }

  async function handlePlanAction(kind: 'draft' | 'approve') {
    onActionError(null);
    const setBusy = kind === 'approve' ? setApprovingPlan : setDraftingPlan;
    setBusy(true);
    try {
      const result =
        kind === 'approve'
          ? await approveCardPlanApi(card.id)
          : await draftCardPlanApi(card.id);
      if (result.card) onCardUpdated(result.card);
      if (!result.ok && result.error) onActionError(result.error);
    } catch {
      onActionError(
        kind === 'approve'
          ? 'Failed to approve plan.'
          : 'Failed to start planning.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box
      className={cx(
        modalStyles.field,
        planStyles.planSection,
        isApproved && planStyles.planSectionApproved,
      )}
    >
      <Box className={planStyles.planSectionHeader}>
        <Inline space="xsmall" alignY="center">
          <ClipboardList size={14} aria-hidden="true" />
          <Text size="small" weight="strong">
            Implementation Plan
          </Text>
        </Inline>
        <Inline space="xsmall" alignY="center">
          {!isTerminal && !isEditing && (
            <Button
              type="button"
              size="small"
              variant="soft"
              onClick={startEditing}
              loading={isBusy}
            >
              <Box component="span" className={baseStyles.braidBtnInner}>
                <Pencil size={12} />
                Edit
              </Box>
            </Button>
          )}
          <Box
            component="span"
            className={cx(
              planStyles.planStatusBadge,
              isApproved
                ? planStyles.planStatusApproved
                : planStyles.planStatusAwaiting,
            )}
            data-testid="plan-status-badge"
          >
            {isApproved ? 'Approved' : 'Awaiting Approval'}
          </Box>
        </Inline>
      </Box>

      {isEditing ? (
        <Stack space="small">
          <Box className={planStyles.planEditorToolbar}>
            <Inline space="xsmall" alignY="center">
              <Box
                component="button"
                type="button"
                role="tab"
                aria-selected={editorTab === 'write'}
                className={cx(
                  baseStyles.btn,
                  baseStyles.btnSm,
                  editorTab === 'write' && planStyles.planTabBtnActive,
                )}
                onClick={() => setEditorTab('write')}
              >
                <Pencil size={12} />
                Write
              </Box>
              <Box
                component="button"
                type="button"
                role="tab"
                aria-selected={editorTab === 'preview'}
                className={cx(
                  baseStyles.btn,
                  baseStyles.btnSm,
                  editorTab === 'preview' && planStyles.planTabBtnActive,
                )}
                onClick={() => setEditorTab('preview')}
              >
                <Eye size={12} />
                Preview
              </Box>
            </Inline>
            <Button
              type="button"
              size="small"
              variant="soft"
              onClick={() => fileInputRef.current?.click()}
              loading={uploadingImage || savingPlan}
            >
              <Box component="span" className={baseStyles.braidBtnInner}>
                {uploadingImage ? (
                  <RefreshCw size={12} className={baseStyles.spin} />
                ) : (
                  <ImagePlus size={12} />
                )}
                {uploadingImage ? 'Uploading...' : 'Attach Screenshot'}
              </Box>
            </Button>
            <Box
              component="input"
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className={planStyles.planFileInput}
              data-testid="plan-file-input"
              aria-label="Attach screenshot image"
              onChange={(e) => {
                const input = e.currentTarget as HTMLInputElement;
                const file = input.files?.[0];
                input.value = '';
                if (file) void handleImageUpload(file);
              }}
            />
          </Box>

          {editorTab === 'write' ? (
            <Box
              component="textarea"
              ref={textareaRef}
              className={cx(
                modalStyles.textarea,
                planStyles.planEditorTextarea,
              )}
              value={draftContent}
              onChange={(e) =>
                setDraftContent((e.currentTarget as HTMLTextAreaElement).value)
              }
              onPaste={(e) => {
                const items = Array.from(e.clipboardData?.items ?? []);
                const imageItem = items.find((item) =>
                  item.type.startsWith('image/'),
                );
                const file = imageItem?.getAsFile();
                if (file) {
                  e.preventDefault();
                  void handleImageUpload(file);
                }
              }}
              placeholder="Write your plan in Markdown... Supports headings, lists, ```mermaid flow diagrams, and pasted or attached screenshots."
              rows={10}
              aria-label="Implementation plan markdown"
            />
          ) : draftContent.trim() ? (
            <MarkdownRenderer
              content={draftContent}
              className={planStyles.planContent}
              dataTestId="plan-content"
            />
          ) : (
            <Text size="small" tone="secondary">
              Nothing to preview yet.
            </Text>
          )}

          <Inline space="small" alignY="center">
            <Button
              type="button"
              size="small"
              variant="solid"
              onClick={() => void handleSavePlan()}
              loading={savingPlan || uploadingImage}
            >
              <Box component="span" className={baseStyles.braidBtnInner}>
                {savingPlan ? (
                  <RefreshCw size={13} className={baseStyles.spin} />
                ) : (
                  <Save size={13} />
                )}
                {savingPlan ? 'Saving...' : 'Save Plan'}
              </Box>
            </Button>
            <Button
              type="button"
              size="small"
              variant="soft"
              onClick={cancelEditing}
              loading={savingPlan}
            >
              <Box component="span" className={baseStyles.braidBtnInner}>
                <X size={13} />
                Cancel
              </Box>
            </Button>
          </Inline>
        </Stack>
      ) : normalizedPlanContent ? (
        <MarkdownRenderer
          content={normalizedPlanContent}
          className={planStyles.planContent}
          dataTestId="plan-content"
        />
      ) : (
        <Text size="small" tone="secondary">
          No plan drafted yet. Click <Strong>Draft Plan</Strong> to ask the LLM
          to propose an implementation plan, or click <Strong>Edit</Strong> to
          write one yourself.
        </Text>
      )}

      {!isTerminal && !isApproved && !isEditing && (
        <Inline space="small" alignY="center">
          <Button
            type="button"
            size="small"
            variant="solid"
            tone="formAccent"
            onClick={() => void handlePlanAction('approve')}
            loading={isBusy}
          >
            <Box component="span" className={baseStyles.braidBtnInner}>
              {approvingPlan ? (
                <RefreshCw size={14} className={baseStyles.spin} />
              ) : (
                <CheckCircle2 size={14} />
              )}
              {approvingPlan ? 'Starting...' : 'Approve & Implement'}
            </Box>
          </Button>
          <Button
            type="button"
            size="small"
            variant="soft"
            onClick={() => void handlePlanAction('draft')}
            loading={isBusy}
          >
            <Box component="span" className={baseStyles.braidBtnInner}>
              {draftingPlan ? (
                <RefreshCw size={14} className={baseStyles.spin} />
              ) : (
                <ClipboardList size={14} />
              )}
              {draftingPlan
                ? 'Planning...'
                : plan
                  ? 'Revise Plan'
                  : 'Draft Plan'}
            </Box>
          </Button>
        </Inline>
      )}
    </Box>
  );
}
