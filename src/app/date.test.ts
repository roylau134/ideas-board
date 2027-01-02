import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatLogTimestamp } from './date.js';

describe('formatLogTimestamp', () => {
  const locale = 'en-US';

  it('labels same-day timestamps as Today with time', () => {
    const now = new Date(2026, 11, 28, 10, 30, 0);
    const sameDay = new Date(2026, 11, 28, 9, 5, 12);

    assert.equal(
      formatLogTimestamp(sameDay.toISOString(), now, locale),
      `Today, ${sameDay.toLocaleTimeString(locale)}`,
    );
  });

  it('labels previous calendar day timestamps as Yesterday even across midnight', () => {
    const now = new Date(2026, 11, 28, 0, 1, 0);
    const justBeforeMidnight = new Date(2026, 11, 27, 23, 59, 0);

    assert.equal(
      formatLogTimestamp(justBeforeMidnight, now, locale),
      `Yesterday, ${justBeforeMidnight.toLocaleTimeString(locale)}`,
    );
  });

  it('uses calendar days rather than 24-hour intervals for older events', () => {
    const now = new Date(2026, 11, 28, 0, 1, 0);
    const twoCalendarDaysAgo = new Date(2026, 11, 26, 23, 59, 0);

    assert.equal(
      formatLogTimestamp(twoCalendarDaysAgo, now, locale),
      `Dec 26, ${twoCalendarDaysAgo.toLocaleTimeString(locale)}`,
    );
  });

  it('handles month and year boundaries for Yesterday', () => {
    const newYearDay = new Date(2027, 0, 1, 8, 0, 0);
    const newYearEve = new Date(2026, 11, 31, 22, 15, 0);

    assert.equal(
      formatLogTimestamp(newYearEve, newYearDay, locale),
      `Yesterday, ${newYearEve.toLocaleTimeString(locale)}`,
    );

    const marchFirst = new Date(2024, 2, 1, 9, 0, 0);
    const leapDay = new Date(2024, 1, 29, 18, 30, 0);

    assert.equal(
      formatLogTimestamp(leapDay, marchFirst, locale),
      `Yesterday, ${leapDay.toLocaleTimeString(locale)}`,
    );
  });

  it('includes the year for dates from a different year', () => {
    const now = new Date(2026, 11, 28, 10, 0, 0);
    const lastYear = new Date(2025, 11, 21, 14, 20, 30);

    assert.equal(
      formatLogTimestamp(lastYear, now, locale),
      `Dec 21, 2025, ${lastYear.toLocaleTimeString(locale)}`,
    );
  });

  it('formats future dates with date and time', () => {
    const now = new Date(2026, 11, 28, 10, 0, 0);
    const tomorrow = new Date(2026, 11, 29, 10, 0, 0);
    const nextYear = new Date(2027, 0, 2, 10, 0, 0);

    assert.equal(
      formatLogTimestamp(tomorrow, now, locale),
      `Dec 29, ${tomorrow.toLocaleTimeString(locale)}`,
    );
    assert.equal(
      formatLogTimestamp(nextYear, now, locale),
      `Jan 2, 2027, ${nextYear.toLocaleTimeString(locale)}`,
    );
  });

  it('falls back safely on invalid date input', () => {
    assert.equal(
      formatLogTimestamp('not-a-date', new Date(), locale),
      'not-a-date',
    );
    assert.equal(
      formatLogTimestamp(new Date('invalid'), new Date(), locale),
      '',
    );
  });
});
