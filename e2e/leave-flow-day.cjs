/**
 * The Tuesday the leave flow (e2e/leave-flow.cjs) books for operator2, with the Wednesday and Thursday after it. Other
 * flows that book operator2's leave in the same CI step keep clear of these days (experience-flow.cjs).
 *
 * A Tuesday at least ten days away in the current year. In the last days of December it takes the nearest Tuesday at
 * least two days away whose Thursday is still this year (leave must fall in the current year).
 */
function leaveFlowTuesday(now = new Date()) {
  const year = now.getUTCFullYear();
  for (const ahead of [10, 2]) {
    const d = new Date(now.getTime());
    d.setUTCDate(d.getUTCDate() + ahead);
    while (d.getUTCDay() !== 2) d.setUTCDate(d.getUTCDate() + 1);
    if (new Date(d.getTime() + 2 * 86400000).getUTCFullYear() === year) return d.toISOString().slice(0, 10);
  }
  // 27 to 31 December: no such Tuesday is left this year, so take the first Tuesday of January at least two days away
  // (never 1 January). The flow then runs on any day of the year instead of refusing to run.
  const d = new Date(Date.UTC(year + 1, 0, 2));
  while (d.getUTCDay() !== 2 || d.getTime() < now.getTime() + 2 * 86400000) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * For flows whose leave day would otherwise fall in the past at the very end of December: the slot-th working day of
 * next January (counting only the given weekdays), never 1 January and never the leave flow's Tuesday, Wednesday and
 * Thursday. Each flow uses its own slot so two flows never book the same day. Applying for next year's leave works
 * before next year's quantities are set (the type then shows Not Assigned).
 */
function nextYearLeaveDay(slot, weekdays = [1, 2, 3, 4, 5], now = new Date()) {
  const tue = Date.parse(`${leaveFlowTuesday(now)}T00:00:00Z`);
  const taken = new Set([0, 1, 2].map((k) => new Date(tue + k * 86400000).toISOString().slice(0, 10)));
  const d = new Date(Date.UTC(now.getUTCFullYear() + 1, 0, 2));
  for (let left = slot; ; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    if (!weekdays.includes(d.getUTCDay()) || taken.has(iso) || d.getTime() < now.getTime() + 2 * 86400000) continue;
    if (left-- === 0) return iso;
  }
}

module.exports = { leaveFlowTuesday, nextYearLeaveDay };
