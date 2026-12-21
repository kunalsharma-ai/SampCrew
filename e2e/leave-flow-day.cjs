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
  throw new Error('No Tuesday left this year with the Thursday after it (run the leave flow before 27 December)');
}

module.exports = { leaveFlowTuesday };
