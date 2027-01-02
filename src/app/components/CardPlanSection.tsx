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

import { normalizePlanContent } from '../../shared/plan/plan';
import { isTerminalColumn, type Card } from '../../shared/types';
import {
  approveCardPlanApi,
  draftCardPlanApi,
  updateCardPlanApi,
  uploadCardAttachmentApi,
} from '../api/boardApi';

import { MarkdownRenderer } from './MarkdownRenderer';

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
      className={`field plan-section ${isApproved ? 'plan-section-approved' : 'plan-section-pending'}`}
    >
      <div className="plan-section-header">
        <label className="plan-section-title">
          <ClipboardList size={14} aria-hidden="true" />
          Implementation Plan
        </label>
        <div className="plan-header-right">
          {!isTerminal && !isEditing && (
            <button
              type="button"
              className="btn btn-sm plan-edit-btn"
              onClick={startEditing}
              disabled={isBusy}
              title="Edit plan Markdown, Mermaid diagrams, or attach screenshots"
            >
              <Pencil size={12} />
              Edit
            </button>
          )}
          <span
            className={`plan-status-badge ${isApproved ? 'plan-status-approved' : 'plan-status-awaiting'}`}
          >
            {isApproved ? 'Approved' : 'Awaiting Approval'}
          </span>
        </div>
      </div>

      {isEditing ? (
        <div className="plan-editor">
          <div className="plan-editor-toolbar">
            <div className="plan-editor-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={editorTab === 'write'}
                className={`btn btn-sm plan-tab-btn ${editorTab === 'write' ? 'active' : ''}`}
                onClick={() => setEditorTab('write')}
              >
                <Pencil size={12} />
                Write
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={editorTab === 'preview'}
                className={`btn btn-sm plan-tab-btn ${editorTab === 'preview' ? 'active' : ''}`}
                onClick={() => setEditorTab('preview')}
              >
                <Eye size={12} />
                Preview
              </button>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingImage || savingPlan}
              title="Attach a screenshot image to the plan"
            >
              {uploadingImage ? (
                <RefreshCw size={12} className="spin" />
              ) : (
                <ImagePlus size={12} />
              )}
              {uploadingImage ? 'Uploading...' : 'Attach Screenshot'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="plan-file-input"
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
              className="textarea plan-editor-textarea"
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
            <MarkdownRenderer content={draftContent} className="plan-content" />
          ) : (
            <div className="plan-empty">Nothing to preview yet.</div>
          )}

          <div className="plan-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void handleSavePlan()}
              disabled={savingPlan || uploadingImage}
            >
              {savingPlan ? (
                <RefreshCw size={13} className="spin" />
              ) : (
                <Save size={13} />
              )}
              {savingPlan ? 'Saving...' : 'Save Plan'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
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
          className="plan-content"
        />
      ) : (
        <div className="plan-empty">
          No plan drafted yet. Click <strong>Draft Plan</strong> to ask the LLM
          to propose an implementation plan, or click <strong>Edit</strong> to
          write one yourself.
        </div>
      )}

      {!isTerminal && !isApproved && !isEditing && (
        <div className="plan-actions">
          <button
            type="button"
            className="btn btn-approve"
            onClick={() => void handlePlanAction('approve')}
            disabled={isBusy}
            title="Approve this plan and start implementing code changes"
          >
            {approvingPlan ? (
              <RefreshCw size={14} className="spin" />
            ) : (
              <CheckCircle2 size={14} />
            )}
            {approvingPlan ? 'Starting...' : 'Approve & Implement'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void handlePlanAction('draft')}
            disabled={isBusy}
            title="Re-draft the plan (incorporating any new comments above)"
          >
            {draftingPlan ? (
              <RefreshCw size={14} className="spin" />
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
