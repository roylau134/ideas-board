const MS_PER_DAY = 24 * 60 * 60 * 1000;

const toLocalDayNumber = (date: Date): number => {
  return (
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / MS_PER_DAY
  );
};

export const formatLogTimestamp = (
  value: string | Date,
  now: Date = new Date(),
  locale?: string,
): string => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return typeof value === 'string' ? value : '';
  }

  const timeLabel = date.toLocaleTimeString(locale);
  const diffDays = toLocalDayNumber(now) - toLocalDayNumber(date);

  if (diffDays === 0) {
    return `Today, ${timeLabel}`;
  }
  if (diffDays === 1) {
    return `Yesterday, ${timeLabel}`;
  }

  const dateOptions: Intl.DateTimeFormatOptions =
    date.getFullYear() === now.getFullYear()
      ? { month: 'short', day: 'numeric' }
      : { month: 'short', day: 'numeric', year: 'numeric' };

  return `${date.toLocaleDateString(locale, dateOptions)}, ${timeLabel}`;
};
