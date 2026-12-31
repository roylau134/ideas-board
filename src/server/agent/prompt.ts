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
      case 'continue':
        return 'Continuing work from comment';
      case 'update':
        return 'Continuing PR update';
      case 'implement':
        return 'Continuing task';
    }
  }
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

function getInstruction(mode: AgentTaskMode, runMode: RunMode = 'run'): string {
  if (runMode === 'continue') {
    switch (mode) {
      case 'resolve_conflict':
        return 'Instruction: The previous conflict-resolution run stopped because it ran out of credit/quota. Inspect the current workspace, branch, git status/diff, and comment history above, then continue resolving the merge conflicts from where the previous run stopped without redoing completed work. Run the relevant tests/build to verify, commit and push the resolved branch, output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR has no conflicts and is ready for review.';
      case 'continue':
        return 'Instruction: The previous agent run stopped because it ran out of credit/quota. Inspect the current workspace, branch, git status/diff, and comment history above, then continue addressing the user comment from where the previous run stopped without redoing completed work. Update and push to the branch/PR, output the PR URL on its own line as `PR_URL: <url>`, and stop once the requested changes are applied and the PR is ready for review.';
      case 'update':
        return 'Instruction: The previous agent run stopped because it ran out of credit/quota. Inspect the current workspace, branch, git status/diff, and comment history above, then continue applying the requested updates from where the previous run stopped without redoing completed work. Push the updates, output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR is updated and ready for review.';
      case 'implement':
        return 'Instruction: The previous agent run stopped because it ran out of credit/quota. Inspect the current workspace, branch, git status/diff, and comment history above, then continue from where the previous run stopped without redoing completed work. Finish implementing the task, prepare/open or update the PR (e.g. with `gh pr create --title ... --body ...`), output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR is ready for review.';
    }
  }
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

const PR_SCREENSHOT_GUIDANCE = [
  'UI Screenshots (when this task changes visible UI):',
  '- Capture screenshot(s) showing the updated UI (e.g., with Playwright).',
  '- Push the image(s) to a dedicated `pr-screenshots` branch (e.g. `screenshots/<branch-or-card>/<name>.png`) rather than committing them to the PR branch, so the PR diff and `main` stay clean.',
  '- Embed each image directly in the PR description (`gh pr create --body` or `gh pr edit --body`, e.g. under a `## Screenshots` section) using `![caption](https://github.com/<owner>/<repo>/blob/pr-screenshots/<path>?raw=true)` so it renders in both public and private GitHub repos.',
].join('\n');

export interface BuildPromptOptions {
  runMode?: RunMode;
  triggerCommentId?: string;
}

export function buildPrompt(
  card: Card,
  repoPrompt: string,
  explicitMode?: AgentTaskMode,
  runModeOrOptions: RunMode | BuildPromptOptions = 'run',
): string {
  const runMode: RunMode =
    typeof runModeOrOptions === 'string'
      ? runModeOrOptions
      : (runModeOrOptions.runMode ?? 'run');
  const triggerCommentId =
    typeof runModeOrOptions === 'string' ? undefined : runModeOrOptions.triggerCommentId;
  const mode = resolveAgentTaskMode(card, explicitMode, runMode);
  const prUrl = card.prUrl?.trim() || extractPrUrl(card);
  const commentsText = card.comments
    .map((c) => `[${c.author.toUpperCase()} @ ${c.createdAt}]: ${c.text}`)
    .join('\n');

  let triggerCommentText = '';
  if (mode === 'continue') {
    const triggerComment = triggerCommentId
      ? card.comments.find((c) => c.id === triggerCommentId && c.author === 'user')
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
    mode !== 'resolve_conflict' ? PR_SCREENSHOT_GUIDANCE : '',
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
