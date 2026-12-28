import fs from 'node:fs';
import path from 'node:path';
import type { BoardState, Card, ColumnId, Comment, RepoConfig } from '../src/types.js';
import { DEFAULT_NEW_CARD_COLUMN } from '../src/types.js';
import { normalizePrUrl, resolveCardPrUrl } from '../src/pr.js';

const DATA_FILE = process.env.IDEAS_BOARD_DATA_FILE || path.join(process.cwd(), '.ideas-board.json');

const DEFAULT_STATE: BoardState = {
  config: {
    repoPath: '',
    repoPrompt: '',
    agentCommand: 'agy',
    autoPickDelaySec: 5,
  },
  cards: [],
};

type Listener = (state: BoardState) => void;

export type CardUpdatePatch = Partial<
  Pick<Card, 'title' | 'description' | 'column' | 'agentStatus'>
> & {
  prUrl?: string | null;
};

export class Store {
  private state: BoardState;
  private listeners = new Set<Listener>();
  private readonly dataFile: string;

  constructor(dataFile: string = DATA_FILE) {
    this.dataFile = dataFile;
    this.state = this.load();
  }

  private load(): BoardState {
    try {
      if (fs.existsSync(this.dataFile)) {
        const raw = fs.readFileSync(this.dataFile, 'utf8');
        const parsed = JSON.parse(raw) as Partial<BoardState>;
        let hydrated = false;
        const cards = Array.isArray(parsed.cards)
          ? parsed.cards.map((card) => {
              const resolvedPrUrl = resolveCardPrUrl(card);
              if (resolvedPrUrl && card.prUrl !== resolvedPrUrl) {
                hydrated = true;
                return { ...card, prUrl: resolvedPrUrl };
              }
              return card;
            })
          : [];
        const loaded: BoardState = {
          config: { ...DEFAULT_STATE.config, ...(parsed.config ?? {}) },
          cards,
        };
        if (hydrated) {
          try {
            fs.writeFileSync(this.dataFile, JSON.stringify(loaded, null, 2), 'utf8');
          } catch (persistErr) {
            console.error('Failed to persist hydrated PR URLs on load:', persistErr);
          }
        }
        return loaded;
      }
    } catch (err) {
      console.error('Failed to load .ideas-board.json, using default state:', err);
    }
    return structuredClone(DEFAULT_STATE);
  }

  private save() {
    fs.writeFileSync(this.dataFile, JSON.stringify(this.state, null, 2), 'utf8');
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getState(): BoardState {
    return this.state;
  }

  updateConfig(patch: Partial<RepoConfig>): RepoConfig {
    this.state.config = { ...this.state.config, ...patch };
    this.save();
    return this.state.config;
  }

  getCard(id: string): Card | undefined {
    return this.state.cards.find((c) => c.id === id);
  }

  createCard(input: { title: string; description?: string; column?: ColumnId }): Card {
    const now = new Date().toISOString();
    const card: Card = {
      id: `card_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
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

  updateCard(id: string, patch: CardUpdatePatch): Card | undefined {
    const card = this.getCard(id);
    if (!card) return undefined;

    if (patch.title !== undefined) card.title = patch.title;
    if (patch.description !== undefined) card.description = patch.description;
    if (patch.column !== undefined) card.column = patch.column;
    if (patch.agentStatus !== undefined) card.agentStatus = patch.agentStatus;

    if ('prUrl' in patch && patch.prUrl !== undefined) {
      if (patch.prUrl === null || !patch.prUrl.trim()) {
        delete card.prUrl;
      } else {
        card.prUrl = normalizePrUrl(patch.prUrl) ?? patch.prUrl.trim();
      }
    }

    card.updatedAt = new Date().toISOString();
    this.save();
    return card;
  }

  deleteCard(id: string): boolean {
    const before = this.state.cards.length;
    this.state.cards = this.state.cards.filter((c) => c.id !== id);
    if (this.state.cards.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  addComment(cardId: string, author: 'user' | 'agent', text: string): Comment | undefined {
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
}

export const store = new Store();
