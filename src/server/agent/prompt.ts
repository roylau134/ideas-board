import fs from 'node:fs';
import type { AgentTaskMode, Card } from '../../shared/types.js';
import { extractPrUrl } from '../pr-sync/parsers.js';

export function resolveAgentTaskMode(
  card: Pick<Card, 'column'>,
  explicitMode?: AgentTaskMode,
): AgentTaskMode {
  if (explicitMode) return explicitMode;
  return card.column === 'request_ai_update' ? 'update' : 'implement';
}

export function getStartActionLabel(mode: AgentTaskMode): string {
  switch (mode) {
    case 'resolve_conflict':
      return 'Resolving merge conflicts';
    case 'continue':
      return 'Continuing work from comment';
    case 'update':
      return 'Updating PR';
    case 'implement':
      return 'Starting task';
  }
}

function getInstruction(mode: AgentTaskMode): string {
  switch (mode) {
    case 'resolve_conflict':
      return 'Instruction: Resolve any merge conflicts on this task\'s PR/branch. Fetch the latest base branch, merge or rebase it into the task branch, resolve all conflict markers cleanly preserving intended behavior from both sides, run the relevant tests/build to verify, commit and push the resolved branch, output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR has no conflicts and is ready for review.';
    case 'continue':
      return 'Instruction: Continue working on this task by addressing the user comment above. If a branch or PR already exists for this task, update and push to that existing branch/PR; otherwise implement on a new branch and prepare/open a PR. Output the PR URL on its own line as `PR_URL: <url>`, and stop once the requested changes are applied and the PR is ready for review.';
    case 'update':
      return 'Instruction: Apply the requested updates to the existing PR/branch, push the updates, output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR is updated and ready for review.';
    case 'implement':
      return 'Instruction: Implement this task on a branch, prepare/open a PR (e.g. with `gh pr create --title ... --body ...`), output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR is ready for review.';
  }
}

export function buildPrompt(
  card: Card,
  repoPrompt: string,
  explicitMode?: AgentTaskMode,
  options?: { triggerCommentId?: string },
): string {
  const mode = resolveAgentTaskMode(card, explicitMode);
  const prUrl = card.prUrl?.trim() || extractPrUrl(card);
  const commentsText = card.comments
    .map((c) => `[${c.author.toUpperCase()} @ ${c.createdAt}]: ${c.text}`)
    .join('\n');

  let triggerCommentText = '';
  if (mode === 'continue') {
    const triggerComment = options?.triggerCommentId
      ? card.comments.find((c) => c.id === options.triggerCommentId && c.author === 'user')
      : [...card.comments].reverse().find((c) => c.author === 'user');
    if (triggerComment) {
      triggerCommentText = `User Comment to Continue From:\n${triggerComment.text}`;
    }
  }

  return [
    repoPrompt ? `Repository Context:\n${repoPrompt}\n` : '',
    `Task Title: ${card.title}`,
    card.description ? `Task Description:\n${card.description}` : '',
    prUrl ? `PR URL: ${prUrl}` : '',
    commentsText ? `Comment History:\n${commentsText}` : '',
    triggerCommentText,
    getInstruction(mode),
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function validateAgentRepoPath(repoPath: string): string | null {
  const trimmed = repoPath.trim();
  if (!trimmed || !fs.existsSync(trimmed)) {
    return `Cannot run agent: invalid or missing local repo path "${trimmed || '(empty)'}".`;
  }
  return null;
}

export function validateAgentCommand(agentCommand: string): string | null {
  const trimmed = agentCommand.trim();
  if (!trimmed) {
    return 'Cannot run agent: local agent CLI command is empty. Configure it in Repo Settings.';
  }
  return null;
}
