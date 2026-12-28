import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Card } from '../src/types.js';
import { parseGithubPrUrl, resolveCardPrUrl, type ParsedGithubPr } from '../src/pr.js';
import { store as defaultStore } from './store.js';

const execFileAsync = promisify(execFile);

export { parseGithubPrUrl, type ParsedGithubPr };

export interface SyncResult {
  checkedRepos: number;
  mergedCardIds: string[];
  updatedPrUrlCardIds: string[];
  errors: Array<{ repo: string; message: string }>;
}

export interface SyncOptions {
  store?: typeof defaultStore;
  fetchMerged?: (ownerRepo: string) => Promise<Set<number>>;
  onBeforeMarkDone?: (cardId: string, pr: ParsedGithubPr) => void;
}

export function extractPrUrl(card: Card): string | undefined {
  return resolveCardPrUrl(card);
}

export async function fetchMergedPrNumbers(ownerRepo: string): Promise<Set<number>> {
  const { stdout } = await execFileAsync(
    'gh',
    ['pr', 'list', '--repo', ownerRepo, '--state', 'merged', '--limit', '100', '--json', 'number'],
    { timeout: 10000 },
  );
  const items = JSON.parse(stdout) as Array<{ number?: unknown }>;
  const numbers = new Set<number>();
  if (Array.isArray(items)) {
    for (const item of items) {
      if (typeof item?.number === 'number' && Number.isInteger(item.number)) {
        numbers.add(item.number);
      }
    }
  }
  return numbers;
}

let syncInFlight: Promise<SyncResult> | null = null;

async function runSyncMergedPrs(options?: SyncOptions): Promise<SyncResult> {
  const targetStore = options?.store ?? defaultStore;
  const fetchMerged = options?.fetchMerged ?? fetchMergedPrNumbers;
  const result: SyncResult = {
    checkedRepos: 0,
    mergedCardIds: [],
    updatedPrUrlCardIds: [],
    errors: [],
  };

  const byRepo = new Map<string, Array<{ cardId: string; pr: ParsedGithubPr }>>();

  for (const card of targetStore.getState().cards) {
    const url = extractPrUrl(card);
    if (!url) continue;

    if (card.prUrl !== url) {
      targetStore.updateCard(card.id, { prUrl: url });
      result.updatedPrUrlCardIds.push(card.id);
    }

    if (card.column === 'done') continue;

    const pr = parseGithubPrUrl(url);
    if (!pr) continue;

    const ownerRepo = `${pr.owner}/${pr.repo}`;
    const list = byRepo.get(ownerRepo) ?? [];
    list.push({ cardId: card.id, pr });
    byRepo.set(ownerRepo, list);
  }

  for (const [ownerRepo, entries] of byRepo) {
    result.checkedRepos += 1;
    let mergedNumbers: Set<number>;
    try {
      mergedNumbers = await fetchMerged(ownerRepo);
    } catch (err) {
      result.errors.push({
        repo: ownerRepo,
        message: err instanceof Error ? err.message : String(err),
      });
      continue;
    }

    for (const { cardId, pr } of entries) {
      if (!mergedNumbers.has(pr.number)) continue;
      const latest = targetStore.getCard(cardId);
      if (!latest || latest.column === 'done') continue;

      options?.onBeforeMarkDone?.(cardId, pr);
      targetStore.updateCard(cardId, {
        column: 'done',
        agentStatus: 'idle',
        prUrl: pr.canonicalUrl,
      });
      targetStore.addComment(
        cardId,
        'agent',
        `✅ PR #${pr.number} is merged (${pr.canonicalUrl}). Auto-moved to **Done**.`,
      );
      result.mergedCardIds.push(cardId);
    }
  }

  return result;
}

export function syncMergedPrs(options?: SyncOptions): Promise<SyncResult> {
  if (syncInFlight) return syncInFlight;
  const run = runSyncMergedPrs(options).finally(() => {
    if (syncInFlight === run) {
      syncInFlight = null;
    }
  });
  syncInFlight = run;
  return run;
}
