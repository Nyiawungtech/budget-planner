import {
  addDays,
  blankMonth,
  copyBudgets,
  isCalendarDate,
  monthEnd,
  shiftMonth,
  uid,
  type Month,
  type Paycheck,
  type State,
} from "./domain";

export type PaydayTiming = "patterns" | "calendar";

export const isPlanningMonth = (key: string) =>
  /^\d{4}-(0[1-9]|1[0-2])$/.test(key) &&
  key >= "2000-01" && key <= "2100-12";

/** Use the closest earlier populated plan, including when a month was skipped. */
export function defaultTemplateSource(s: State, key: string): Month | undefined {
  const candidates = Object.values(s.months)
    .filter((m) => m.key !== key && (m.categories.length || m.paychecks.length))
    .sort((a, b) => b.key.localeCompare(a.key));
  return candidates.find((m) => m.key < key) ||
    candidates.find((m) => m.key === s.selectedMonth) || candidates[0];
}

/** Keep the date's offset from its owning plan, including a next-month payday. */
export function movePlanDate(date: string, from: string, to: string): string {
  if (!isCalendarDate(date) || !isPlanningMonth(from) || !isPlanningMonth(to))
    throw new Error("Choose valid plan months and a valid payday.");
  const [fromYear, fromMonth] = from.split("-").map(Number);
  const [toYear, toMonth] = to.split("-").map(Number);
  const offset = (toYear - fromYear) * 12 + toMonth - fromMonth;
  const month = shiftMonth(date.slice(0, 7), offset);
  const day = Math.min(Number(date.slice(-2)), Number(monthEnd(month).slice(-2)));
  return `${month}-${String(day).padStart(2, "0")}`;
}

function incomeGroups(from: Month): Paycheck[][] {
  const groups = new Map<string, Paycheck[]>();
  for (const p of from.paychecks) {
    const key = `${p.sourceId}:${p.date.slice(0, 7)}`;
    groups.set(key, [...(groups.get(key) || []), p]);
  }
  return [...groups.values()].map((group) =>
    group.sort((a, b) => a.date.localeCompare(b.date)),
  );
}

function intervalDays(group: Paycheck[]): 7 | 14 | null {
  if (group.length < 2) return null;
  const days = (Date.parse(group[1].date) - Date.parse(group[0].date)) / 86400000;
  if (days !== 7 && days !== 14) return null;
  return group.every((p, i) => !i || p.date === addDays(group[i - 1].date, days))
    ? days : null;
}

export function incomeTiming(from: Month) {
  return incomeGroups(from).map((group) => ({
    sourceId: group[0].sourceId,
    days: intervalDays(group),
  }));
}

export function templateIncome(
  from: Month,
  key: string,
  timing: PaydayTiming = "patterns",
): Paycheck[] {
  return incomeGroups(from).flatMap((group) => {
    const days = timing === "patterns" ? intervalDays(group) : null;
    let dates = group.map((p) => movePlanDate(p.date, from.key, key));
    if (days) {
      const paydayMonth = dates[0].slice(0, 7);
      const start = `${paydayMonth}-01`;
      const gap = (Date.parse(start) - Date.parse(group[0].date)) / 86400000;
      let date = addDays(group[0].date, Math.ceil(gap / days) * days);
      dates = [];
      while (date <= monthEnd(paydayMonth)) {
        dates.push(date);
        date = addDays(date, days);
      }
    }
    return dates.map((date, i) => {
      const p = group[i % group.length];
      return {
        id: uid(), sourceId: p.sourceId, date, expected: p.expected,
        received: null, receivedOn: null, note: p.note,
      };
    });
  }).sort((a, b) => a.date.localeCompare(b.date));
}

/** Create independent planned entries; historical receipts and spending stay put. */
export function monthTemplate(
  from: Month | undefined,
  key: string,
  timing: PaydayTiming = "patterns",
): Month {
  if (!isPlanningMonth(key))
    throw new Error("Choose a month between 2000 and 2100.");
  if (!from) return blankMonth(key);
  return {
    ...copyBudgets(from, key),
    paychecks: templateIncome(from, key, timing),
  };
}
