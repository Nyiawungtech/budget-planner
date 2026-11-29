import { describe, expect, it } from "vitest";
import { demoState } from "./demo";
import { blankMonth, savingsPool, totals } from "./domain";
import { isState } from "./snapshot";
import {
  defaultTemplateSource,
  isPlanningMonth,
  monthTemplate,
  movePlanDate,
  templateIncome,
} from "./month-template";

describe("a new month from an existing plan", () => {
  it("carries category budgets, expected income, notes and sources into independent entries", () => {
    const from = demoState().months["2026-12"];
    const original = structuredClone(from);
    const next = monthTemplate(from, "2027-01", "calendar");
    expect(next.key).toBe("2027-01");
    expect(next.categories.map(({ id, ...c }) => c)).toEqual(
      from.categories.map(({ id, ...c }) => c),
    );
    expect(next.paychecks.map((p) => [p.sourceId, p.expected, p.note])).toEqual(
      from.paychecks.map((p) => [p.sourceId, p.expected, p.note]),
    );
    expect(next.paychecks.map((p) => p.date)).toEqual([
      "2027-01-04", "2027-01-11", "2027-01-18", "2027-01-28",
    ]);
    const oldIds = new Set([...from.categories, ...from.paychecks].map((x) => x.id));
    const newIds = [...next.categories, ...next.paychecks].map((x) => x.id);
    expect(new Set(newIds).size).toBe(newIds.length);
    expect(newIds.every((id) => !oldIds.has(id))).toBe(true);
    next.categories[0].budget = 100;
    next.paychecks[0].expected = 100;
    expect(from).toEqual(original);
  });

  it("starts an open plan with no historical spending or checked receipts", () => {
    const from = demoState().months["2026-12"];
    from.closed = true;
    const next = monthTemplate(from, "2027-01", "calendar");
    expect(next.closed).toBe(false);
    expect(next.expenses).toEqual([]);
    expect(next.paychecks.every((p) => p.received === null && p.receivedOn === null)).toBe(true);
    expect(totals(next).expected).toBe(1000000);
    expect(totals(next).spent).toBe(0);
    expect(totals(next).received).toBe(0);
    expect(totals(next).savings).toBe(300000);
    expect(totals(next).fundedSavings).toBe(0);
  });

  it("does not duplicate confirmed savings, goal allocations, or prior actual receipts", () => {
    const s = demoState();
    const before = structuredClone(s);
    const pool = savingsPool(s);
    const next = monthTemplate(s.months["2026-12"], "2027-01");
    s.months[next.key] = next;
    s.selectedMonth = next.key;
    expect(savingsPool(s)).toEqual(pool);
    expect(s.contributions).toEqual(before.contributions);
    expect(s.months["2026-12"]).toEqual(before.months["2026-12"]);
    expect(isState(s)).toBe(true);
  });

  it("clamps short-month dates without combining two distinct income entries", () => {
    const from = blankMonth("2027-01");
    from.paychecks = ["2027-01-30", "2027-01-31"].map((date, i) => ({
      id: `pay-${i}`, sourceId: "job", date, expected: 100000,
      received: null, receivedOn: null, note: "",
    }));
    const next = monthTemplate(from, "2027-02");
    expect(next.paychecks.map((p) => p.date)).toEqual(["2027-02-28", "2027-02-28"]);
    expect(next.paychecks).toHaveLength(2);
    expect(totals(next).expected).toBe(200000);
    expect(movePlanDate("2028-01-31", "2028-01", "2028-02")).toBe("2028-02-29");
  });

  it("preserves next-month and earlier-month paydays across a year boundary or skipped months", () => {
    expect(movePlanDate("2026-12-04", "2026-11", "2026-12")).toBe("2027-01-04");
    expect(movePlanDate("2026-10-31", "2026-11", "2027-02")).toBe("2027-01-31");
    expect(movePlanDate("2026-12-04", "2026-11", "2027-02")).toBe("2027-03-04");
    const from = blankMonth("2026-11");
    from.paychecks.push({
      id: "late-pay", sourceId: "job", date: "2026-12-04", expected: 100000,
      received: 90000, receivedOn: "2026-12-05", note: "November income",
    });
    expect(monthTemplate(from, "2026-12").paychecks[0]).toMatchObject({
      date: "2027-01-04", expected: 100000, received: null, receivedOn: null,
    });
  });

  it("chooses the nearest earlier populated month, skipping blank months and the destination", () => {
    const s = demoState();
    s.months["2027-01"] = blankMonth("2027-01");
    s.months["2027-02"] = monthTemplate(s.months["2026-12"], "2027-02");
    s.months["2027-04"] = monthTemplate(s.months["2026-12"], "2027-04");
    expect(defaultTemplateSource(s, "2027-02")?.key).toBe("2026-12");
    expect(defaultTemplateSource(s, "2027-03")?.key).toBe("2027-02");
    expect(defaultTemplateSource(s, "2027-04")?.key).toBe("2027-02");
    expect(defaultTemplateSource(s, "2027-01")?.key).toBe("2026-12");
  });

  it("can start blank, including on a user's first month", () => {
    expect(monthTemplate(undefined, "2027-01")).toEqual(blankMonth("2027-01"));
    const s = demoState();
    s.months = { "2026-12": blankMonth("2026-12") };
    expect(defaultTemplateSource(s, "2027-01")).toBeUndefined();
  });

  it("continues biweekly paydays into a three-paycheck month and permits calendar-date timing instead", () => {
    const from = demoState().months["2026-12"];
    const next = monthTemplate(from, "2027-01");
    expect(next.paychecks.filter((p) => p.sourceId === "job").map((p) => p.date)).toEqual([
      "2027-01-01", "2027-01-15", "2027-01-29",
    ]);
    expect(totals(next).expected).toBe(1250000);
    expect(totals(next).received).toBe(0);
    expect(templateIncome(from, "2027-01", "calendar").filter((p) => p.sourceId === "job").map((p) => p.date)).toEqual([
      "2027-01-04", "2027-01-18",
    ]);
    expect(monthTemplate(next, "2027-02").paychecks.filter((p) => p.sourceId === "job").map((p) => p.date)).toEqual([
      "2027-02-12", "2027-02-26",
    ]);
  });

  it("continues weekly paydays, handles reverse planning, and keeps a next-month income offset", () => {
    const from = blankMonth("2026-11");
    from.paychecks = ["2026-12-04", "2026-12-11", "2026-12-18", "2026-12-25"].map((date, i) => ({
      id: `weekly-${i}`, sourceId: "job", date, expected: 50000,
      received: null, receivedOn: null, note: "Weekly income",
    }));
    expect(monthTemplate(from, "2026-12").paychecks.map((p) => p.date)).toEqual([
      "2027-01-01", "2027-01-08", "2027-01-15", "2027-01-22", "2027-01-29",
    ]);
    expect(monthTemplate(from, "2026-10").paychecks.map((p) => p.date)).toEqual([
      "2026-11-06", "2026-11-13", "2026-11-20", "2026-11-27",
    ]);
  });

  it("rejects invalid dates and planning months before creating a draft", () => {
    for (const bad of ["", "2026-00", "2026-13", "1999-12", "2101-01"]) {
      expect(isPlanningMonth(bad)).toBe(false);
      expect(() => monthTemplate(undefined, bad)).toThrow();
    }
    expect(() => movePlanDate("2027-02-30", "2027-02", "2027-03")).toThrow();
  });
});
