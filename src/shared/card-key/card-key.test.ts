import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildCardShareUrl,
  DEFAULT_CARD_KEY_PREFIX,
  findCardByRef,
  formatCardKey,
  normalizeCardKeyPrefix,
  parseCardKeyNumber,
  parseCardRefFromLocation,
} from './card-key.js';

describe('card-key helpers', () => {
  it('normalizes valid and invalid prefixes', () => {
    assert.equal(normalizeCardKeyPrefix('idea'), 'IDEA');
    assert.equal(normalizeCardKeyPrefix('  proj-123! '), 'PROJ123');
    assert.equal(normalizeCardKeyPrefix('abcdefghijklm'), 'ABCDEFGHIJ');
    assert.equal(normalizeCardKeyPrefix(''), DEFAULT_CARD_KEY_PREFIX);
    assert.equal(normalizeCardKeyPrefix('123'), DEFAULT_CARD_KEY_PREFIX);
    assert.equal(normalizeCardKeyPrefix(undefined), DEFAULT_CARD_KEY_PREFIX);
    assert.equal(normalizeCardKeyPrefix(null), DEFAULT_CARD_KEY_PREFIX);
  });

  it('formats card keys with normalized prefix and positive integer', () => {
    assert.equal(formatCardKey('idea', 1), 'IDEA-1');
    assert.equal(formatCardKey('eng', 42.9), 'ENG-42');
    assert.equal(formatCardKey('', 0), 'IDEA-1');
    assert.equal(formatCardKey('proj', -5), 'PROJ-1');
  });

  it('parses card key numbers', () => {
    assert.equal(parseCardKeyNumber('IDEA-1'), 1);
    assert.equal(parseCardKeyNumber('proj-128'), 128);
    assert.equal(parseCardKeyNumber('IDEA-0'), null);
    assert.equal(parseCardKeyNumber('card_123_abc'), null);
    assert.equal(parseCardKeyNumber(''), null);
    assert.equal(parseCardKeyNumber(undefined), null);
  });

  it('finds cards by internal id or case-insensitive JIRA key', () => {
    const cards = [
      { id: 'card_1', key: 'IDEA-1' },
      { id: 'card_2', key: 'PROJ-2' },
    ];
    assert.equal(findCardByRef(cards, 'card_1')?.id, 'card_1');
    assert.equal(findCardByRef(cards, 'IDEA-1')?.id, 'card_1');
    assert.equal(findCardByRef(cards, 'idea-1')?.id, 'card_1');
    assert.equal(findCardByRef(cards, 'proj-2')?.id, 'card_2');
    assert.equal(findCardByRef(cards, 'IDEA-999'), undefined);
    assert.equal(findCardByRef(cards, ''), undefined);
  });

  it('parses card reference from query string or /card(s)/:key path', () => {
    assert.equal(
      parseCardRefFromLocation({ pathname: '/', search: '?card=IDEA-7' }),
      'IDEA-7',
    );
    assert.equal(
      parseCardRefFromLocation({ pathname: '/card/IDEA-7', search: '' }),
      'IDEA-7',
    );
    assert.equal(
      parseCardRefFromLocation({ pathname: '/cards/PROJ-12/', search: '' }),
      'PROJ-12',
    );
    assert.equal(parseCardRefFromLocation({ pathname: '/', search: '' }), null);
  });

  it('builds shareable deep-link URLs', () => {
    assert.equal(
      buildCardShareUrl(
        { id: 'card_1', key: 'IDEA-3' },
        'http://localhost:3000',
      ),
      'http://localhost:3000/?card=IDEA-3',
    );
    assert.equal(
      buildCardShareUrl({ id: 'card_1' }, 'http://localhost:3000/'),
      'http://localhost:3000/?card=card_1',
    );
  });
});
