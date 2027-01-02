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
    <div
      className={cx(
        modalStyles.field,
        planStyles.planSection,
        isApproved && planStyles.planSectionApproved,
      )}
    >
      <div className={planStyles.planSectionHeader}>
        <label className={planStyles.planSectionTitle}>
          <ClipboardList size={14} aria-hidden="true" />
          Implementation Plan
        </label>
        <div className={planStyles.planHeaderRight}>
          {!isTerminal && !isEditing && (
            <button
              type="button"
              className={cx(baseStyles.btn, baseStyles.btnSm)}
              onClick={startEditing}
              disabled={isBusy}
              title="Edit plan Markdown, Mermaid diagrams, or attach screenshots"
            >
              <Pencil size={12} />
              Edit
            </button>
          )}
          <span
            className={cx(
              planStyles.planStatusBadge,
              isApproved
                ? planStyles.planStatusApproved
                : planStyles.planStatusAwaiting,
            )}
            data-testid="plan-status-badge"
          >
            {isApproved ? 'Approved' : 'Awaiting Approval'}
          </span>
        </div>
      </div>

      {isEditing ? (
        <div className={planStyles.planEditor}>
          <div className={planStyles.planEditorToolbar}>
            <div className={planStyles.planEditorTabs} role="tablist">
              <button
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
              </button>
              <button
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
              </button>
            </div>
            <button
              type="button"
              className={cx(baseStyles.btn, baseStyles.btnSm)}
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingImage || savingPlan}
              title="Attach a screenshot image to the plan"
            >
              {uploadingImage ? (
                <RefreshCw size={12} className={baseStyles.spin} />
              ) : (
                <ImagePlus size={12} />
              )}
              {uploadingImage ? 'Uploading...' : 'Attach Screenshot'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className={planStyles.planFileInput}
              data-testid="plan-file-input"
              aria-label="Attach screenshot image"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handleImageUpload(file);
              }}
            />
          </div>

          {editorTab === 'write' ? (
            <textarea
              ref={textareaRef}
              className={cx(
                modalStyles.textarea,
                planStyles.planEditorTextarea,
              )}
              value={draftContent}
              onChange={(e) => setDraftContent(e.target.value)}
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
            <div className={planStyles.planEmpty}>Nothing to preview yet.</div>
          )}

          <div className={planStyles.planActions}>
            <button
              type="button"
              className={cx(
                baseStyles.btn,
                baseStyles.btnPrimary,
                baseStyles.btnSm,
              )}
              onClick={() => void handleSavePlan()}
              disabled={savingPlan || uploadingImage}
            >
              {savingPlan ? (
                <RefreshCw size={13} className={baseStyles.spin} />
              ) : (
                <Save size={13} />
              )}
              {savingPlan ? 'Saving...' : 'Save Plan'}
            </button>
            <button
              type="button"
              className={cx(baseStyles.btn, baseStyles.btnSm)}
              onClick={cancelEditing}
              disabled={savingPlan}
            >
              <X size={13} />
              Cancel
            </button>
          </div>
        </div>
      ) : normalizedPlanContent ? (
        <MarkdownRenderer
          content={normalizedPlanContent}
          className={planStyles.planContent}
          dataTestId="plan-content"
        />
      ) : (
        <div className={planStyles.planEmpty}>
          No plan drafted yet. Click <strong>Draft Plan</strong> to ask the LLM
          to propose an implementation plan, or click <strong>Edit</strong> to
          write one yourself.
        </div>
      )}

      {!isTerminal && !isApproved && !isEditing && (
        <div className={planStyles.planActions}>
          <button
            type="button"
            className={cx(baseStyles.btn, planStyles.btnApprove)}
            onClick={() => void handlePlanAction('approve')}
            disabled={isBusy}
            title="Approve this plan and start implementing code changes"
          >
            {approvingPlan ? (
              <RefreshCw size={14} className={baseStyles.spin} />
            ) : (
              <CheckCircle2 size={14} />
            )}
            {approvingPlan ? 'Starting...' : 'Approve & Implement'}
          </button>
          <button
            type="button"
            className={baseStyles.btn}
            onClick={() => void handlePlanAction('draft')}
            disabled={isBusy}
            title="Re-draft the plan (incorporating any new comments above)"
          >
            {draftingPlan ? (
              <RefreshCw size={14} className={baseStyles.spin} />
            ) : (
              <ClipboardList size={14} />
            )}
            {draftingPlan ? 'Planning...' : plan ? 'Revise Plan' : 'Draft Plan'}
          </button>
        </div>
      )}
    </div>
  );
}
