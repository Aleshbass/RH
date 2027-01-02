/**
 * The Christmas logo (owner, 25 Dec 2026): a Santa hat on the header logo and the browser tab icon
 * from 15 December to 1 January every year, Lagos time (UTC+1). It comes and goes by itself.
 */
export function isChristmasSeason(now: number = Date.now()): boolean {
  const lagos = new Date(now + 60 * 60 * 1000);
  const month = lagos.getUTCMonth() + 1;
  const day = lagos.getUTCDate();
  return (month === 12 && day >= 15) || (month === 1 && day === 1);
}

/** Confetti when people sign in, 1 to 15 January every year, Lagos time (components/common/NewYearHello.tsx). */
export function isNewYearSeason(now: number = Date.now()): boolean {
  const lagos = new Date(now + 60 * 60 * 1000);
  return lagos.getUTCMonth() === 0 && lagos.getUTCDate() <= 15;
}
