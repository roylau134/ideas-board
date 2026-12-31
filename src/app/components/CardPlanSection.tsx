import { useEffect, useState } from 'react';
import { CheckCircle2, ClipboardList, RefreshCw } from 'lucide-react';
import { isTerminalColumn, type Card } from '../../shared/types';
import { approveCardPlanApi, draftCardPlanApi } from '../api/boardApi';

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

  useEffect(() => {
    setApprovingPlan(false);
    setDraftingPlan(false);
  }, [card.id]);

  const { plan } = card;
  const isPlanReview = card.column === 'plan_review';

  if (!plan && !isPlanReview) {
    return null;
  }

  const isTerminal = isTerminalColumn(card.column);
  const isBusy =
    approvingPlan ||
    draftingPlan ||
    card.agentStatus === 'running' ||
    card.agentStatus === 'queued';
  const isApproved = plan?.status === 'approved';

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
        kind === 'approve' ? 'Failed to approve plan.' : 'Failed to start planning.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`field plan-section ${isApproved ? 'plan-section-approved' : 'plan-section-pending'}`}>
      <div className="plan-section-header">
        <label className="plan-section-title">
          <ClipboardList size={14} aria-hidden="true" />
          Implementation Plan
        </label>
        <span className={`plan-status-badge ${isApproved ? 'plan-status-approved' : 'plan-status-awaiting'}`}>
          {isApproved ? 'Approved' : 'Awaiting Approval'}
        </span>
      </div>

      {plan?.content ? (
        <div className="plan-content">{plan.content}</div>
      ) : (
        <div className="plan-empty">
          No plan drafted yet. Click <strong>Draft Plan</strong> to ask the LLM to propose an
          implementation plan before making code changes.
        </div>
      )}

      {!isTerminal && !isApproved && (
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
