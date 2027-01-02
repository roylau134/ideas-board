import {
  getNormalizedRepos,
  resolveCardRepo,
} from '../../shared/repos/repos.js';
import {
  isPreImplementationColumn,
  isTerminalColumn,
  type CardPrStatus,
} from '../../shared/types.js';
import { store as defaultStore } from '../store.js';

import {
  detectLocalGithubRepo,
  fetchLocalMergedPrNumbers,
  fetchRepoPrStates,
} from './github-cli.js';
import {
  countPrTracking,
  extractBranchNames,
  extractPrUrl,
  matchesOwnerRepo,
  parseGithubPrUrl,
} from './parsers/parsers.js';
import type {
  ParsedGithubPr,
  RemotePrInfo,
  SyncOptions,
  SyncResult,
} from './types.js';

function hasPrStatusChanged(
  prev: CardPrStatus | undefined,
  next: CardPrStatus,
): boolean {
  if (!prev) return true;
  return (
    prev.number !== next.number ||
    prev.state !== next.state ||
    prev.mergeable !== next.mergeable ||
    prev.reviewDecision !== next.reviewDecision ||
    prev.headRefName !== next.headRefName
  );
}

let syncInFlight: Promise<SyncResult> | null = null;

export async function runSyncMergedPrs(
  options?: SyncOptions,
): Promise<SyncResult> {
  const targetStore = options?.store ?? defaultStore;
  const nowFn = options?.now ?? (() => Date.now());
  const config = targetStore.getState().config;
  const { repos, defaultRepoId } = getNormalizedRepos(config);
  const detectRepo = options?.detectDefaultRepo ?? detectLocalGithubRepo;

  const repoOwnerById = new Map<string, string>();
  const repoPathByOwner = new Map<string, string>();
  for (const repo of repos) {
    const trimmedPath = repo.path.trim();
    if (!trimmedPath) continue;
    const detected = await detectRepo(trimmedPath);
    if (detected) {
      repoOwnerById.set(repo.id, detected);
      if (!repoPathByOwner.has(detected)) {
        repoPathByOwner.set(detected, trimmedPath);
      }
    }
  }
  const defaultRepo = repoOwnerById.get(defaultRepoId) ?? null;

  const customFetcherProvided = Boolean(
    options?.fetchPrStates || options?.fetchMerged,
  );
  const fetchPrStates =
    options?.fetchPrStates ??
    (options?.fetchMerged
      ? async (ownerRepo: string): Promise<Map<number, RemotePrInfo>> => {
          const merged = await options.fetchMerged!(ownerRepo);
          const map = new Map<number, RemotePrInfo>();
          for (const num of merged) {
            map.set(num, { number: num, state: 'merged' });
          }
          return map;
        }
      : fetchRepoPrStates);

  const result: SyncResult = {
    checkedRepos: 0,
    trackedPrCards: 0,
    untrackedPrReviewCards: 0,
    mergedCardIds: [],
    closedCardIds: [],
    updatedPrUrlCardIds: [],
    statusUpdatedCardIds: [],
    errors: [],
  };

  const allCards = targetStore.getState().cards;
  const candidateCards = options?.cardId
    ? allCards.filter((c) => c.id === options.cardId)
    : allCards;

  const byRepo = new Map<
    string,
    Array<{ cardId: string; pr: ParsedGithubPr }>
  >();
  const untrackedWithBranches: Array<{
    cardId: string;
    branches: string[];
    ownerRepo: string;
  }> = [];

  for (const card of candidateCards) {
    if (isTerminalColumn(card.column) || isPreImplementationColumn(card.column))
      continue;
    const cardRepo = resolveCardRepo(card, config);
    const cardOwnerRepo = repoOwnerById.get(cardRepo.id) ?? defaultRepo;
    const url = extractPrUrl(card, cardOwnerRepo);
    if (!url) {
      if (card.prUrl && cardOwnerRepo) {
        const existingPr = parseGithubPrUrl(card.prUrl);
        if (existingPr && !matchesOwnerRepo(existingPr, cardOwnerRepo)) {
          targetStore.updateCard(card.id, { prUrl: '' });
          result.updatedPrUrlCardIds.push(card.id);
        }
      }
      if (card.column === 'pr_review' || card.column === 'request_ai_update') {
        const branches = extractBranchNames(card);
        if (branches.length > 0 && cardOwnerRepo) {
          untrackedWithBranches.push({
            cardId: card.id,
            branches,
            ownerRepo: cardOwnerRepo,
          });
        }
      }
      continue;
    }
    const pr = parseGithubPrUrl(url);
    if (!pr) continue;

    if (card.prUrl !== pr.canonicalUrl) {
      targetStore.updateCard(card.id, { prUrl: pr.canonicalUrl });
      result.updatedPrUrlCardIds.push(card.id);
    }

    const ownerRepo = `${pr.owner}/${pr.repo}`;
    const list = byRepo.get(ownerRepo) ?? [];
    list.push({ cardId: card.id, pr });
    byRepo.set(ownerRepo, list);
  }

  // Ensure every repo with untracked branch-mention cards is queried.
  for (const untracked of untrackedWithBranches) {
    if (!byRepo.has(untracked.ownerRepo)) {
      byRepo.set(untracked.ownerRepo, []);
    }
  }

  for (const [ownerRepo, entries] of byRepo) {
    result.checkedRepos += 1;
    let prStates: Map<number, RemotePrInfo>;
    const trackedNumbers = entries.map((e) => e.pr.number);

    try {
      prStates = await fetchPrStates(ownerRepo, trackedNumbers);
    } catch (err) {
      result.errors.push({
        repo: ownerRepo,
        message: err instanceof Error ? err.message : String(err),
      });

      // Local git fallback when default gh lookup fails and this repo matches a configured local repoPath.
      const localRepoPath =
        repoPathByOwner.get(ownerRepo) ??
        (defaultRepo === ownerRepo ? (config.repoPath?.trim() ?? '') : '');
      const allowLocalFallback =
        Boolean(options?.fetchLocalMerged) ||
        (!customFetcherProvided && Boolean(localRepoPath));
      if (!allowLocalFallback) {
        continue;
      }

      const fetchLocal = options?.fetchLocalMerged ?? fetchLocalMergedPrNumbers;
      let localMerged: Set<number>;
      try {
        localMerged = await fetchLocal(localRepoPath);
      } catch {
        continue;
      }
      if (localMerged.size === 0) continue;

      prStates = new Map<number, RemotePrInfo>();
      for (const num of localMerged) {
        prStates.set(num, { number: num, state: 'merged' });
      }
    }

    // Attempt exact branch-name PR discovery for untracked PR Review / Request AI Update cards.
    const repoUntracked = untrackedWithBranches.filter(
      (u) => u.ownerRepo === ownerRepo,
    );
    if (repoUntracked.length > 0) {
      const byHeadRef = new Map<string, RemotePrInfo[]>();
      for (const info of prStates.values()) {
        if (!info.headRefName) continue;
        const list = byHeadRef.get(info.headRefName) ?? [];
        list.push(info);
        byHeadRef.set(info.headRefName, list);
      }

      for (const { cardId, branches } of repoUntracked) {
        let matchedPr: RemotePrInfo | undefined;
        for (const branch of branches) {
          const candidates = byHeadRef.get(branch);
          if (candidates && candidates.length === 1) {
            matchedPr = candidates[0];
            break;
          }
        }
        if (!matchedPr) continue;

        const [owner, repo] = ownerRepo.split('/');
        const canonicalUrl = `https://github.com/${owner}/${repo}/pull/${matchedPr.number}`;
        const latest = targetStore.getCard(cardId);
        if (
          !latest ||
          isTerminalColumn(latest.column) ||
          isPreImplementationColumn(latest.column)
        ) {
          continue;
        }

        targetStore.updateCard(cardId, { prUrl: canonicalUrl });
        result.updatedPrUrlCardIds.push(cardId);
        entries.push({
          cardId,
          pr: {
            owner,
            repo,
            number: matchedPr.number,
            canonicalUrl,
          },
        });
      }
    }

    const checkedAt = new Date(nowFn()).toISOString();

    for (const { cardId, pr } of entries) {
      const info = prStates.get(pr.number);
      if (!info) continue;

      const latest = targetStore.getCard(cardId);
      if (
        !latest ||
        isTerminalColumn(latest.column) ||
        isPreImplementationColumn(latest.column)
      ) {
        continue;
      }

      const nextPrStatus: CardPrStatus = {
        number: pr.number,
        state: info.state,
        ...(info.mergeable ? { mergeable: info.mergeable } : {}),
        ...(info.reviewDecision ? { reviewDecision: info.reviewDecision } : {}),
        ...(info.headRefName ? { headRefName: info.headRefName } : {}),
        checkedAt,
      };

      if (info.state === 'merged') {
        options?.onBeforeMarkDone?.(cardId, pr);
        targetStore.updateCard(cardId, {
          column: 'done',
          agentStatus: 'idle',
          prUrl: pr.canonicalUrl,
          prStatus: nextPrStatus,
        });
        targetStore.addComment(
          cardId,
          'system',
          `✅ PR #${pr.number} is merged (${pr.canonicalUrl}). Auto-moved to **Done**.`,
        );
        result.mergedCardIds.push(cardId);
        continue;
      }

      if (info.state === 'closed') {
        const alreadyAutoMovedForThisClosedPr =
          latest.prStatus?.state === 'closed' &&
          latest.prStatus?.number === pr.number;
        const shouldAutoMoveClosed =
          !alreadyAutoMovedForThisClosedPr &&
          (latest.column === 'pr_review' ||
            latest.column === 'request_ai_update');

        if (shouldAutoMoveClosed) {
          targetStore.updateCard(cardId, {
            column: 'triage',
            agentStatus: 'idle',
            prUrl: pr.canonicalUrl,
            prStatus: nextPrStatus,
          });
          targetStore.addComment(
            cardId,
            'system',
            `🔒 PR #${pr.number} was closed without merging (${pr.canonicalUrl}). Auto-moved to **Triage**.`,
          );
          result.closedCardIds.push(cardId);
        } else if (hasPrStatusChanged(latest.prStatus, nextPrStatus)) {
          targetStore.updateCard(cardId, { prStatus: nextPrStatus });
          result.statusUpdatedCardIds.push(cardId);
        }
        continue;
      }

      // Open or draft PR: keep card in its column and persist live PR status metadata when changed.
      if (hasPrStatusChanged(latest.prStatus, nextPrStatus)) {
        targetStore.updateCard(cardId, { prStatus: nextPrStatus });
        result.statusUpdatedCardIds.push(cardId);
      }
    }
  }

  const afterCounts = countPrTracking(targetStore.getState().cards, (card) => {
    const cardRepo = resolveCardRepo(card, config);
    return repoOwnerById.get(cardRepo.id) ?? defaultRepo;
  });
  result.trackedPrCards = afterCounts.trackedPrCards;
  result.untrackedPrReviewCards = afterCounts.untrackedPrReviewCards;

  return result;
}

export function syncMergedPrs(options?: SyncOptions): Promise<SyncResult> {
  if (options?.cardId) {
    return runSyncMergedPrs(options);
  }
  if (syncInFlight) return syncInFlight;
  const run = runSyncMergedPrs(options).finally(() => {
    if (syncInFlight === run) {
      syncInFlight = null;
    }
  });
  syncInFlight = run;
  return run;
}
