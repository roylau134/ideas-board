export interface PlanReviewDisplayState {
  enabled: boolean;
  headerButtonLabel: string;
  headerButtonTitle: string;
  emptyHint: string;
}

export const computePlanReviewDisplayState = (
  requirePlanApproval: boolean,
): PlanReviewDisplayState => {
  const enabled = Boolean(requirePlanApproval);

  if (enabled) {
    return {
      enabled: true,
      headerButtonLabel: 'Plan First',
      headerButtonTitle:
        'Plan-first is ON — TODO cards draft a plan here for approval before implementation. Click to switch to Manual.',
      emptyHint:
        'TODO cards will draft a plan here for your approval before implementation.',
    };
  }

  return {
    enabled: false,
    headerButtonLabel: 'Manual',
    headerButtonTitle:
      'Plan-first is OFF — TODO cards skip Plan Review and implement directly. Click to enable Plan First.',
    emptyHint:
      'Plan-first is off. Toggle Plan First above, drag a card here, or click Draft Plan on a card.',
  };
};
