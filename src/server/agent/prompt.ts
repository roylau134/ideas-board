import fs from 'node:fs';
import type { AgentTaskMode, Card, RunMode } from '../../shared/types.js';
import { extractPrUrl } from '../pr-sync/parsers.js';

export function resolveAgentTaskMode(
  card: Pick<Card, 'column' | 'agentProgress'>,
  explicitMode?: AgentTaskMode,
  runMode: RunMode = 'run',
): AgentTaskMode {
  if (explicitMode) return explicitMode;
  if (card.column === 'request_ai_update') return 'update';
  if (runMode === 'continue' && card.agentProgress?.mode) {
    return card.agentProgress.mode;
  }
  return 'implement';
}

export function getStartActionLabel(mode: AgentTaskMode, runMode: RunMode = 'run'): string {
  if (runMode === 'continue') {
    switch (mode) {
      case 'resolve_conflict':
        return 'Continuing conflict resolution';
      case 'update':
        return 'Continuing PR update';
      case 'implement':
        return 'Continuing task';
    }
  }
  switch (mode) {
    case 'resolve_conflict':
      return 'Resolving merge conflicts';
    case 'update':
      return 'Updating PR';
    case 'implement':
      return 'Starting task';
  }
}

function getInstruction(mode: AgentTaskMode, runMode: RunMode = 'run'): string {
  if (runMode === 'continue') {
    switch (mode) {
      case 'resolve_conflict':
        return 'Instruction: The previous conflict-resolution run stopped because it ran out of credit/quota. Inspect the current workspace, branch, git status/diff, and comment history above, then continue resolving the merge conflicts from where the previous run stopped without redoing completed work. Run the relevant tests/build to verify, commit and push the resolved branch, output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR has no conflicts and is ready for review.';
      case 'update':
        return 'Instruction: The previous agent run stopped because it ran out of credit/quota. Inspect the current workspace, branch, git status/diff, and comment history above, then continue applying the requested updates from where the previous run stopped without redoing completed work. Push the updates, output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR is updated and ready for review.';
      case 'implement':
        return 'Instruction: The previous agent run stopped because it ran out of credit/quota. Inspect the current workspace, branch, git status/diff, and comment history above, then continue from where the previous run stopped without redoing completed work. Finish implementing the task, prepare/open or update the PR (e.g. with `gh pr create --title ... --body ...`), output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR is ready for review.';
    }
  }
  switch (mode) {
    case 'resolve_conflict':
      return 'Instruction: Resolve any merge conflicts on this task\'s PR/branch. Fetch the latest base branch, merge or rebase it into the task branch, resolve all conflict markers cleanly preserving intended behavior from both sides, run the relevant tests/build to verify, commit and push the resolved branch, output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR has no conflicts and is ready for review.';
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
  runMode: RunMode = 'run',
): string {
  const mode = resolveAgentTaskMode(card, explicitMode, runMode);
  const prUrl = card.prUrl?.trim() || extractPrUrl(card);
  const commentsText = card.comments
    .map((c) => `[${c.author.toUpperCase()} @ ${c.createdAt}]: ${c.text}`)
    .join('\n');

  return [
    repoPrompt ? `Repository Context:\n${repoPrompt}\n` : '',
    `Task Title: ${card.title}`,
    card.description ? `Task Description:\n${card.description}` : '',
    prUrl ? `PR URL: ${prUrl}` : '',
    commentsText ? `Comment History:\n${commentsText}` : '',
    getInstruction(mode, runMode),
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
