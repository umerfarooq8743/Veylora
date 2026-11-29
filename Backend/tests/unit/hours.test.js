const { openStatus } = require('../../src/core/utils/hours');

// 2026-06-03 is a Wednesday (day 3).
const at = (iso) => new Date(iso);
const week = (open, close, closedDays = []) => [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open, close, closed: closedDays.includes(day) }));

describe('openStatus', () => {
  it('is always open when no hours are configured', () => {
    expect(openStatus([], at('2026-06-03T03:00:00Z'), 'UTC')).toEqual({ open: true, alwaysOpen: true });
  });

  it('reports open with the closing time inside the window', () => {
    expect(openStatus(week('09:00', '22:00'), at('2026-06-03T10:30:00Z'), 'UTC')).toEqual({ open: true, closesAt: '22:00' });
  });

  it('includes the opening minute and excludes the closing minute', () => {
    expect(openStatus(week('09:00', '22:00'), at('2026-06-03T09:00:00Z'), 'UTC').open).toBe(true);
    expect(openStatus(week('09:00', '22:00'), at('2026-06-03T22:00:00Z'), 'UTC').open).toBe(false);
  });

  it('says when it opens later today or tomorrow', () => {
    expect(openStatus(week('09:00', '22:00'), at('2026-06-03T07:00:00Z'), 'UTC')).toEqual({ open: false, opensAt: '09:00', opensDay: 'today' });
    expect(openStatus(week('09:00', '22:00'), at('2026-06-03T23:00:00Z'), 'UTC')).toEqual({ open: false, opensAt: '09:00', opensDay: 'tomorrow' });
  });

  it('skips closed days and names the next open day', () => {
    // Wednesday evening; Thursday and Friday closed -> opens Saturday.
    expect(openStatus(week('09:00', '22:00', [4, 5]), at('2026-06-03T23:00:00Z'), 'UTC')).toEqual({ open: false, opensAt: '09:00', opensDay: 'Saturday' });
  });

  it('handles windows that run past midnight', () => {
    const late = week('18:00', '02:00');
    expect(openStatus(late, at('2026-06-03T23:30:00Z'), 'UTC')).toEqual({ open: true, closesAt: '02:00' });
    expect(openStatus(late, at('2026-06-04T01:30:00Z'), 'UTC')).toEqual({ open: true, closesAt: '02:00' });
    expect(openStatus(late, at('2026-06-04T02:00:00Z'), 'UTC').open).toBe(false);
  });

  it('does not use an overnight carry-over from a closed previous day', () => {
    const hours = week('18:00', '02:00', [2]); // Tuesday closed
    expect(openStatus(hours, at('2026-06-03T01:00:00Z'), 'UTC').open).toBe(false);
  });

  it('treats equal open and close times as open all day', () => {
    expect(openStatus(week('00:00', '00:00'), at('2026-06-03T13:37:00Z'), 'UTC').open).toBe(true);
  });

  it('evaluates in the business timezone', () => {
    // 20:00 UTC is 01:00 the next day in Karachi.
    expect(openStatus(week('09:00', '22:00'), at('2026-06-03T20:00:00Z'), 'Asia/Karachi')).toEqual({ open: false, opensAt: '09:00', opensDay: 'today' });
  });

  it('reports closed when every day is closed', () => {
    expect(openStatus(week('09:00', '22:00', [0, 1, 2, 3, 4, 5, 6]), at('2026-06-03T10:00:00Z'), 'UTC')).toEqual({ open: false });
  });
});
