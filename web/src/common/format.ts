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
