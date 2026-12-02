import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { endSession, getAccessToken } from "../src/auth";
vi.mock("../src/auth", () => ({
  authConfig: { dummy: false },
  getAccessToken: vi.fn().mockResolvedValue("test-access-token"),
  getSessionSignal: () => new AbortController().signal,
  endSession: vi.fn().mockResolvedValue(undefined),
}));
import {
  filterExpenses,
  localDate,
  money,
  parseAmount,
  readExpense,
  totalExpenses,
  validDate,
  type Expense,
} from "../src/expenses";

const expense: Expense = {
  id: "one",
  title: "Lunch",
  amountMinor: 15000,
  currency: "INR",
  category: "Food & drinks",
  date: "2026-12-02",
  createdAt: "2026-12-02T08:00:00Z",
};

describe("money and date validation", () => {
  it("converts decimal amounts exactly into paise", () => {
    expect(parseAmount("0.10") + parseAmount("0.20")).toBe(30);
    expect(parseAmount(" 150.5 ")).toBe(15050);
    expect(parseAmount("1000000")).toBe(100_000_000);
    expect(money(30)).toBe("₹0.30");
  });
  it.each([
    "",
    "-5",
    "0",
    "1.234",
    "1e3",
    "Infinity",
    "12abc",
    "1,000",
    "1000000.01",
  ])("rejects invalid amount %s", (value) => {
    expect(() => parseAmount(value)).toThrow();
  });
  it("validates actual calendar dates without UTC shifting", () => {
    expect(validDate("2024-02-29")).toBe(true);
    expect(validDate("2026-02-29")).toBe(false);
    expect(validDate("2026-04-31")).toBe(false);
    expect(localDate(new Date(2026, 11, 2, 0, 5))).toBe("2026-12-02");
  });
  it("rejects corrupt API or stored records", () => {
    expect(readExpense(expense)).toEqual(expense);
    for (const change of [
      { amountMinor: 1.5 },
      { amountMinor: -1 },
      { title: " " },
      { currency: "USD" },
      { category: "bad" },
      { date: "bad" },
      { id: "" },
      { createdAt: "bad" },
    ]) {
      expect(() => readExpense({ ...expense, ...change })).toThrow();
    }
  });
  it("filters without mutating records and sums only selected expenses", () => {
    const items = [
      expense,
      {
        ...expense,
        id: "two",
        title: "Bus fare",
        category: "Transport" as const,
        amountMinor: 4000,
        date: "2026-11-28",
      },
    ];
    expect(filterExpenses(items, " LUNCH ", "2026-12", "")).toEqual([expense]);
    expect(filterExpenses(items, "", "", "Transport")).toHaveLength(1);
    expect(filterExpenses(items, "", "2026-10", "")).toEqual([]);
    expect(totalExpenses(items)).toBe(19000);
    expect(totalExpenses([])).toBe(0);
    expect(items[0]).toBe(expense);
  });
});

describe("API contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAccessToken).mockResolvedValue("test-access-token");
    vi.resetModules();
    vi.stubEnv("VITE_API_BASE_URL", "https://example.test/api/");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it("rejects a missing API URL before making a request", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const api = await import("../src/expenses");
    await expect(api.listExpenses()).rejects.toThrow("API is not configured");
    await expect(api.saveExpense(expense)).rejects.toThrow(
      "API is not configured",
    );
    await expect(api.deleteExpense("one")).rejects.toThrow(
      "API is not configured",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("reads pagination, encodes tokens, and validates records", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ items: [expense], nextToken: "next" })),
      );
    vi.stubGlobal("fetch", fetchMock);
    const api = await import("../src/expenses");
    expect(await api.listExpenses("a/b+")).toEqual({
      items: [expense],
      nextToken: "next",
    });
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://example.test/api/expenses?nextToken=a%2Fb%2B",
    );
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe(
      "Bearer test-access-token",
    );
  });
  it("sends PATCH and handles a bodyless DELETE", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(expense)))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const api = await import("../src/expenses");
    await api.saveExpense(expense, "a/b");
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://example.test/api/expenses/a%2Fb",
    );
    expect(fetchMock.mock.calls[0][1].method).toBe("PATCH");
    await expect(api.deleteExpense("a/b")).resolves.toBeUndefined();
  });
  it("rejects HTTP errors and invalid response data", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response("", { status: 403 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({ wrong: [] }))),
    );
    const api = await import("../src/expenses");
    await expect(api.listExpenses()).rejects.toThrow("permission");
    await expect(api.listExpenses()).rejects.toThrow("items array");
  });
  it("reports API failures without creating local records", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    const api = await import("../src/expenses");
    await expect(api.listExpenses()).rejects.toThrow("Could not reach");
    await expect(api.saveExpense(expense)).rejects.toThrow(
      "may have been saved",
    );
  });
  it("does not call the API without a valid session", async () => {
    vi.mocked(getAccessToken).mockRejectedValue(
      new Error("Please sign in again."),
    );
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const api = await import("../src/expenses");
    await expect(api.listExpenses()).rejects.toThrow("sign in");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("ends the session on 401 without retrying a write", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    const api = await import("../src/expenses");
    await expect(api.saveExpense(expense)).rejects.toThrow("session expired");
    expect(endSession).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
