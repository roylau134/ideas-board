import fs from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_CARD_KEY_PREFIX,
  findCardByRef,
  formatCardKey,
  normalizeCardKeyPrefix,
  parseCardKeyNumber,
} from '../shared/card-key/card-key.js';
import { DEFAULT_AGENT_COMMAND } from '../shared/cli-args/cli-args.js';
import {
  deriveRepoName,
  getNormalizedRepos,
  normalizeRepoConfig,
} from '../shared/repos/repos.js';
import type {
  BoardState,
  Card,
  ColumnId,
  Comment,
  LocalModelsState,
  RepoConfig,
} from '../shared/types.js';
import {
  DEFAULT_MAX_CONCURRENT_CARDS,
  DEFAULT_NEW_CARD_COLUMN,
  normalizeMaxConcurrentCards,
} from '../shared/types.js';

const DATA_FILE =
  process.env.IDEAS_BOARD_DATA_FILE ||
  path.join(process.cwd(), '.ideas-board.json');

export const getDataFilePath = (): string => {
  return DATA_FILE;
};

const DEFAULT_STATE: BoardState = {
  config: {
    repoPath: '',
    repoPrompt: '',
    agentCommand: DEFAULT_AGENT_COMMAND,
    agentModel: '',
    cardKeyPrefix: DEFAULT_CARD_KEY_PREFIX,
    autoPickDelaySec: 5,
    autoPickupPaused: false,
    maxConcurrentCards: DEFAULT_MAX_CONCURRENT_CARDS,
    requirePlanApproval: true,
  },
  cards: [],
  nextCardNumber: 1,
};

type Listener = (state: BoardState) => void;

class Store {
  private state: BoardState;
  private listeners = new Set<Listener>();

  constructor() {
    this.state = this.load();
  }

  private load(): BoardState {
    try {
      if (fs.existsSync(DATA_FILE)) {
        const raw = fs.readFileSync(DATA_FILE, 'utf8');
        const parsed = JSON.parse(raw) as Partial<BoardState>;
        const mergedConfig = {
          ...DEFAULT_STATE.config,
          ...(parsed.config ?? {}),
        };
        const prefix = normalizeCardKeyPrefix(mergedConfig.cardKeyPrefix);
        const cards = Array.isArray(parsed.cards) ? parsed.cards : [];
        const { nextCardNumber } = this.ensureCardKeys(
          cards,
          prefix,
          parsed.nextCardNumber,
        );
        return {
          config: normalizeRepoConfig({
            ...mergedConfig,
            cardKeyPrefix: prefix,
            maxConcurrentCards: normalizeMaxConcurrentCards(
              mergedConfig.maxConcurrentCards,
            ),
          }),
          cards,
          nextCardNumber,
          ...(parsed.localModels && Array.isArray(parsed.localModels.models)
            ? { localModels: parsed.localModels }
            : {}),
        };
      }
    } catch (err) {
      console.error(
        'Failed to load .ideas-board.json, using default state:',
        err,
      );
    }
    const fallback = structuredClone(DEFAULT_STATE);
    fallback.config = normalizeRepoConfig(fallback.config);
    return fallback;
  }

  private ensureCardKeys(
    cards: Card[],
    prefix: string,
    storedNextNumber?: number,
  ): { nextCardNumber: number } {
    const usedNumbers = new Set<number>();
    let maxNumber = 0;
    cards.forEach((card) => {
      const parsed = parseCardKeyNumber(card.key);
      if (parsed !== null) {
        usedNumbers.add(parsed);
        if (parsed > maxNumber) maxNumber = parsed;
      }
    });

    const missingKeyCards = cards
      .filter((c) => !c.key || parseCardKeyNumber(c.key) === null)
      .sort(
        (a, b) => Date.parse(a.createdAt || '') - Date.parse(b.createdAt || ''),
      );

    let cursor = 1;
    missingKeyCards.forEach((card) => {
      while (usedNumbers.has(cursor)) {
        cursor += 1;
      }
      card.key = formatCardKey(prefix, cursor);
      usedNumbers.add(cursor);
      if (cursor > maxNumber) maxNumber = cursor;
      cursor += 1;
    });

    const baseNext =
      typeof storedNextNumber === 'number' &&
      Number.isSafeInteger(storedNextNumber) &&
      storedNextNumber >= 1
        ? storedNextNumber
        : 1;
    return { nextCardNumber: Math.max(baseNext, maxNumber + 1) };
  }

  private save() {
    const tmpFile = `${DATA_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmpFile, DATA_FILE);
    this.listeners.forEach((listener) => {
      listener(this.state);
    });
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getState(): BoardState {
    return this.state;
  }

  updateConfig(patch: Partial<RepoConfig>): RepoConfig {
    let nextRepos = patch.repos ?? this.state.config.repos;
    if (
      patch.repos === undefined &&
      (patch.repoPath !== undefined || patch.repoPrompt !== undefined)
    ) {
      const { repos, defaultRepoId } = getNormalizedRepos(this.state.config);
      nextRepos = repos.map((repo) => {
        if (repo.id !== defaultRepoId) return repo;
        const nextPath =
          patch.repoPath !== undefined ? patch.repoPath.trim() : repo.path;
        const nextPrompt =
          patch.repoPrompt !== undefined ? patch.repoPrompt : repo.prompt;
        const wasDerivedName =
          !repo.name ||
          repo.name === 'Default Repo' ||
          repo.name === deriveRepoName(repo.path, 'Default Repo');
        return {
          ...repo,
          path: nextPath,
          prompt: nextPrompt,
          name: wasDerivedName
            ? deriveRepoName(nextPath, 'Default Repo')
            : repo.name,
        };
      });
    }

    this.state.config = normalizeRepoConfig({
      ...this.state.config,
      ...patch,
      repos: nextRepos,
      agentModel:
        typeof patch.agentModel === 'string'
          ? patch.agentModel.trim()
          : (this.state.config.agentModel ?? ''),
      cardKeyPrefix: normalizeCardKeyPrefix(
        patch.cardKeyPrefix !== undefined
          ? patch.cardKeyPrefix
          : this.state.config.cardKeyPrefix,
      ),
      autoPickupPaused: Boolean(
        patch.autoPickupPaused !== undefined
          ? patch.autoPickupPaused
          : this.state.config.autoPickupPaused,
      ),
      maxConcurrentCards: normalizeMaxConcurrentCards(
        patch.maxConcurrentCards !== undefined
          ? patch.maxConcurrentCards
          : this.state.config.maxConcurrentCards,
      ),
      requirePlanApproval: Boolean(
        patch.requirePlanApproval !== undefined
          ? patch.requirePlanApproval
          : this.state.config.requirePlanApproval,
      ),
    });
    this.save();
    return this.state.config;
  }

  setLocalModels(localModels: LocalModelsState): LocalModelsState {
    this.state.localModels = localModels;
    this.save();
    return localModels;
  }

  getCard(idOrKey: string): Card | undefined {
    return findCardByRef(this.state.cards, idOrKey);
  }

  createCard(input: {
    title: string;
    description?: string;
    column?: ColumnId;
    repoId?: string;
  }): Card {
    const now = new Date().toISOString();
    const prefix = normalizeCardKeyPrefix(this.state.config.cardKeyPrefix);
    const nextNumber =
      typeof this.state.nextCardNumber === 'number' &&
      Number.isSafeInteger(this.state.nextCardNumber) &&
      this.state.nextCardNumber >= 1
        ? this.state.nextCardNumber
        : 1;
    const key = formatCardKey(prefix, nextNumber);
    this.state.nextCardNumber = nextNumber + 1;
    const resolvedRepoId =
      typeof input.repoId === 'string' && input.repoId.trim()
        ? input.repoId.trim()
        : this.state.config.defaultRepoId;

    const card: Card = {
      id: `card_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      key,
      ...(resolvedRepoId ? { repoId: resolvedRepoId } : {}),
      title: input.title.trim(),
      description: (input.description ?? '').trim(),
      column: input.column ?? DEFAULT_NEW_CARD_COLUMN,
      agentStatus: 'idle',
      comments: [],
      createdAt: now,
      updatedAt: now,
    };
    this.state.cards.unshift(card);
    this.save();
    return card;
  }

  updateCard(
    id: string,
    patch: Partial<
      Pick<
        Card,
        | 'title'
        | 'description'
        | 'column'
        | 'repoId'
        | 'prUrl'
        | 'prStatus'
        | 'plan'
        | 'agentStatus'
        | 'creditError'
        | 'agentProgress'
      >
    >,
  ): Card | undefined {
    const card = this.getCard(id);
    if (!card) return undefined;
    const prevPrUrl = card.prUrl;
    Object.assign(card, patch, { updatedAt: new Date().toISOString() });
    if ('repoId' in patch && !patch.repoId) {
      delete card.repoId;
    }
    if ('prUrl' in patch && !patch.prUrl) {
      delete card.prUrl;
      if (!('prStatus' in patch)) {
        delete card.prStatus;
      }
    } else if (
      'prUrl' in patch &&
      patch.prUrl !== prevPrUrl &&
      !('prStatus' in patch)
    ) {
      delete card.prStatus;
    }
    if ('prStatus' in patch && !patch.prStatus) {
      delete card.prStatus;
    }
    if ('creditError' in patch && !patch.creditError) {
      delete card.creditError;
    }
    if ('plan' in patch && !patch.plan) {
      delete card.plan;
    }
    this.save();
    return card;
  }

  deleteCard(idOrKey: string): boolean {
    const target = this.getCard(idOrKey);
    if (!target) return false;
    const before = this.state.cards.length;
    this.state.cards = this.state.cards.filter((c) => c.id !== target.id);
    if (this.state.cards.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  addComment(
    cardId: string,
    author: Comment['author'],
    text: string,
  ): Comment | undefined {
    const card = this.getCard(cardId);
    if (!card) return undefined;
    const comment: Comment = {
      id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      author,
      text,
      createdAt: new Date().toISOString(),
    };
    card.comments.push(comment);
    card.updatedAt = new Date().toISOString();
    this.save();
    return comment;
  }

  updateComment(cardId: string, commentId: string, text: string): void {
    const card = this.getCard(cardId);
    if (!card) return;
    const comment = card.comments.find((c) => c.id === commentId);
    if (!comment) return;
    comment.text = text;
    card.updatedAt = new Date().toISOString();
    this.save();
  }

  updateCardProgress(
    cardId: string,
    commentId: string | undefined,
    commentText: string | undefined,
    agentProgress: Card['agentProgress'],
  ): void {
    const card = this.getCard(cardId);
    if (!card) return;
    if (commentId && commentText !== undefined) {
      const comment = card.comments.find((c) => c.id === commentId);
      if (comment) {
        comment.text = commentText;
      }
    }
    card.agentProgress = agentProgress;
    card.updatedAt = new Date().toISOString();
    this.save();
  }
}

export const store = new Store();
