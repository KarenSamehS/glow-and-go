import { cairoDay } from './cairo-day';

describe('cairoDay', () => {
  it.each([
    ['2027-01-09T21:59:59Z', '2027-01-09'],
    ['2027-01-09T22:00:00Z', '2027-01-10'], // 2 hours ahead in winter.
    ['2027-07-09T20:59:59Z', '2027-07-09'],
    ['2027-07-09T21:00:00Z', '2027-07-10'], // 3 hours ahead in summer.
  ])('%s is %s in Egypt', (at, day) => {
    expect(cairoDay(new Date(at))).toBe(day);
  });
});
