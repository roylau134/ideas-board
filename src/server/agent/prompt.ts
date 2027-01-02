import fs from 'node:fs';

import type { AgentTaskMode, Card, RunMode } from '../../shared/types.js';
import { extractPrUrl } from '../pr-sync/parsers/parsers.js';

export const resolveAgentTaskMode = (
  card: Pick<Card, 'column' | 'agentProgress' | 'plan'>,
  explicitMode?: AgentTaskMode,
  runMode: RunMode = 'run',
  requirePlanApproval = false,
): AgentTaskMode => {
  if (explicitMode) return explicitMode;
  if (card.column === 'request_ai_update') return 'update';
  if (runMode === 'continue' && card.agentProgress?.mode) {
    return card.agentProgress.mode;
  }
  if (
    requirePlanApproval &&
    card.plan?.status !== 'approved' &&
    (card.column === 'triage' ||
      card.column === 'todo' ||
      card.column === 'plan_review')
  ) {
    return 'plan';
  }
  return 'implement';
};

export const getStartActionLabel = (
  mode: AgentTaskMode,
  runMode: RunMode = 'run',
): string => {
  if (runMode === 'continue') {
    switch (mode) {
      case 'plan':
        return 'Continuing implementation plan';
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
    case 'plan':
      return 'Drafting implementation plan';
    case 'resolve_conflict':
      return 'Resolving merge conflicts';
    case 'continue':
      return 'Continuing work from comment';
    case 'update':
      return 'Updating PR';
    case 'implement':
      return 'Starting task';
  }
};

const getInstruction = (
  mode: AgentTaskMode,
  runMode: RunMode = 'run',
): string => {
  if (runMode === 'continue') {
    switch (mode) {
      case 'plan':
        return 'Instruction: The previous planning run stopped because it ran out of credit/quota. Do NOT modify any code, commit changes, or open a PR yet. Finish drafting a clear, structured Markdown implementation plan (summary, files to change, step-by-step approach, a `mermaid` system flow diagram when helpful, optional screenshot/image references, and testing strategy) wrapped between `PLAN_START` and `PLAN_END` lines, then stop so the user can review, edit, and approve the plan.';
      case 'resolve_conflict':
        return 'Instruction: The previous conflict-resolution run stopped because it ran out of credit/quota. Inspect the current workspace, branch, git status/diff, and comment history above, then continue resolving the merge conflicts from where the previous run stopped without redoing completed work. Always merge the base branch into the task branch (do NOT rebase or force-push) so all commits and history are preserved. Run the relevant tests/build to verify, commit and push the resolved branch, output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR has no conflicts and is ready for review.';
      case 'continue':
        return 'Instruction: The previous agent run stopped because it ran out of credit/quota. Inspect the current workspace, branch, git status/diff, and comment history above, then continue addressing the user comment from where the previous run stopped without redoing completed work. Push new commits to the existing branch/PR (do NOT rebase or force-push so all commits and history are preserved), output the PR URL on its own line as `PR_URL: <url>`, and stop once the requested changes are applied and the PR is ready for review.';
      case 'update':
        return 'Instruction: The previous agent run stopped because it ran out of credit/quota. Inspect the current workspace, branch, git status/diff, and comment history above, then continue applying the requested updates from where the previous run stopped without redoing completed work. Push new commits to the existing branch/PR (do NOT amend, rebase, or force-push so all commits and history are preserved), output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR is updated and ready for review.';
      case 'implement':
        return 'Instruction: The previous agent run stopped because it ran out of credit/quota. Inspect the current workspace, branch, git status/diff, and comment history above, then continue from where the previous run stopped without redoing completed work. Keep any extra edits or fixes as new commits (do NOT amend, rebase, or force-push), finish implementing the task, prepare/open or update the PR (e.g. with `gh pr create --title ... --body ...`), output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR is ready for review.';
    }
  }
  switch (mode) {
    case 'plan':
      return 'Instruction: Inspect the repository and analyze this task, but do NOT modify any files, create branches, commit changes, or open a PR yet. Draft a clear, structured implementation plan in Markdown covering: (1) approach & design decisions, (2) a `mermaid` fenced code block illustrating the system flow or architecture when helpful, (3) files to add/modify, (4) edge cases & any relevant screenshot/image links (`![caption](url)`), and (5) testing plan. Wrap the final Markdown plan between `PLAN_START` and `PLAN_END` on their own lines, then stop so the user can review, edit, and approve it before any code changes.';
    case 'resolve_conflict':
      return "Instruction: Resolve any merge conflicts on this task's PR/branch. Fetch the latest base branch and merge it into the task branch (do NOT rebase or force-push — always use `git merge` so all extra changes and commit history are preserved), resolve all conflict markers cleanly preserving intended behavior from both sides, run the relevant tests/build to verify, commit and push the resolved branch, output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR has no conflicts and is ready for review.";
    case 'continue':
      return 'Instruction: Continue working on this task by addressing the user comment above. If a branch or PR already exists for this task, push the new commits to that existing branch/PR (do NOT rebase or force-push so all commits and history are preserved); otherwise implement on a new branch and prepare/open a PR. Output the PR URL on its own line as `PR_URL: <url>`, and stop once the requested changes are applied and the PR is ready for review.';
    case 'update':
      return 'Instruction: Apply the requested updates to the existing PR/branch as new commits (do NOT amend, rebase, or force-push so all commits and history are preserved), push the new commits, output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR is updated and ready for review.';
    case 'implement':
      return 'Instruction: Implement this task on a branch (keeping any follow-up edits or fixes as new commits; never amend, rebase, or force-push), prepare/open a PR (e.g. with `gh pr create --title ... --body ...`), output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR is ready for review.';
  }
};

const GIT_HISTORY_GUIDANCE = [
  'Git History Policy (strict):',
  '- Keep every follow-up edit, fix, or extra change pushed to the branch as a **new commit** so the full history of what was done is visible (do NOT amend, squash, or rewrite existing commits).',
  '- **No rebase at all** — never run `git rebase` or force-push (`git push --force` / `--force-with-lease`).',
  '- When catching up with `main`/`master` (the base branch), **always use `git merge`** (e.g. `git fetch origin && git merge origin/main` or `origin/master`), never `git rebase`, so all commit history is preserved.',
].join('\n');

const PR_SCREENSHOT_GUIDANCE = [
  'UI Screenshots (when this task changes visible UI):',
  '- Capture screenshot(s) showing the updated UI (e.g., with Playwright).',
  '- Push the image(s) to a dedicated `pr-screenshots` branch (e.g. `screenshots/<branch-or-card>/<name>.png`) rather than committing them to the PR branch, so the PR diff and `main` stay clean.',
  '- Embed each image directly in the PR description (`gh pr create --body` or `gh pr edit --body`, e.g. under a `## Screenshots` section) using `![caption](https://github.com/<owner>/<repo>/blob/pr-screenshots/<path>?raw=true)` so it renders in both public and private GitHub repos.',
].join('\n');

export interface BuildPromptOptions {
  runMode?: RunMode;
  triggerCommentId?: string;
  requirePlanApproval?: boolean;
}

export const buildPrompt = (
  card: Card,
  repoPrompt: string,
  explicitMode?: AgentTaskMode,
  runModeOrOptions: RunMode | BuildPromptOptions = 'run',
): string => {
  const runMode: RunMode =
    typeof runModeOrOptions === 'string'
      ? runModeOrOptions
      : (runModeOrOptions.runMode ?? 'run');
  const triggerCommentId =
    typeof runModeOrOptions === 'string'
      ? undefined
      : runModeOrOptions.triggerCommentId;
  const requirePlanApproval =
    typeof runModeOrOptions === 'string'
      ? false
      : Boolean(runModeOrOptions.requirePlanApproval);
  const mode = resolveAgentTaskMode(
    card,
    explicitMode,
    runMode,
    requirePlanApproval,
  );
  const prUrl = card.prUrl?.trim() || extractPrUrl(card);
  const commentsText = card.comments
    .map((c) => `[${c.author.toUpperCase()} @ ${c.createdAt}]: ${c.text}`)
    .join('\n');

  let triggerCommentText = '';
  if (mode === 'continue') {
    const triggerComment = triggerCommentId
      ? card.comments.find(
          (c) => c.id === triggerCommentId && c.author === 'user',
        )
      : [...card.comments].reverse().find((c) => c.author === 'user');
    if (triggerComment) {
      triggerCommentText = `User Comment to Continue From:\n${triggerComment.text}`;
    }
  }

  const approvedPlanText =
    mode === 'implement' && card.plan?.content?.trim()
      ? `Approved Implementation Plan:\n${card.plan.content.trim()}`
      : '';

  const prConflictText =
    mode !== 'plan' && card.prStatus?.mergeable === 'conflicting'
      ? 'PR Merge Status: Merge conflicts detected against the base branch — fetch the latest base branch, merge it into the task branch (do NOT rebase or force-push so commit history is preserved), and resolve all conflict markers cleanly before pushing.'
      : '';

  return [
    repoPrompt ? `Repository Context:\n${repoPrompt}\n` : '',
    card.key ? `Task ID: ${card.key}` : '',
    `Task Title: ${card.title}`,
    card.description ? `Task Description:\n${card.description}` : '',
    prUrl ? `PR URL: ${prUrl}` : '',
    prConflictText,
    approvedPlanText,
    commentsText ? `Comment History:\n${commentsText}` : '',
    triggerCommentText,
    mode !== 'plan' ? GIT_HISTORY_GUIDANCE : '',
    mode !== 'resolve_conflict' && mode !== 'plan'
      ? PR_SCREENSHOT_GUIDANCE
      : '',
    getInstruction(mode, runMode),
  ]
    .filter(Boolean)
    .join('\n\n');
};

export const validateAgentRepoPath = (repoPath: string): string | null => {
  const trimmed = repoPath.trim();
  if (!trimmed || !fs.existsSync(trimmed)) {
    return `Cannot run agent: invalid or missing local repo path "${trimmed || '(empty)'}".`;
  }
  return null;
};

export const validateAgentCommand = (agentCommand: string): string | null => {
  const trimmed = agentCommand.trim();
  if (!trimmed) {
    return 'Cannot run agent: local agent CLI command is empty. Configure it in Repo Settings.';
  }
  return null;
};
