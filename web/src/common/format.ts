const day = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** Writes the API's "2027-01-10" as "Sun 10 Jan". */
export function formatDay(date: string): string {
  return day.format(new Date(date)).replace(',', '');
}

const cairoDay = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'Africa/Cairo',
});
const cairoTime = new Intl.DateTimeFormat('en-GB', {
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZone: 'Africa/Cairo',
});

/** Writes a moment as the time in Egypt, such as "Sun 10 Jan, 9:30 pm". */
export function formatTime(moment: string): string {
  const date = new Date(moment);
  return `${cairoDay.format(date).replace(',', '')}, ${cairoTime.format(date)}`;
}

/** Writes the API's "1320.00" as "1,320 EGP". Piastres show only if any. */
export function formatEgp(amount: string | number): string {
  const text = Number(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${text.replace(/\.00$/, '')} EGP`;
}
