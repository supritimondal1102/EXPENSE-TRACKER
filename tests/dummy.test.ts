import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let local: Map<string, string>;
let tab: Map<string, string>;
function storage(values: Map<string, string>) {
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
}
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("VITE_DATA_MODE", "dummy");
  local = new Map();
  tab = new Map();
  const localStore = storage(local),
    tabStore = storage(tab);
  vi.stubGlobal("localStorage", localStore);
  vi.stubGlobal("sessionStorage", tabStore);
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), {
      sessionStorage: tabStore,
      location: { pathname: "/login", origin: "http://localhost:5173" },
      history: { replaceState: vi.fn() },
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("local account operations", () => {
  it("seeds one sample account and logs in with case-insensitive email", async () => {
    const dummy = await import("../src/dummy");
    await Promise.all([
      dummy.initializeDummyAccounts(),
      dummy.initializeDummyAccounts(),
    ]);
    const session = await dummy.loginDummy(" ALEX@PennyWise.TEST ", "PennyWise123!");
    expect(session.id).toBe("local-alex");
    expect(dummy.getDummySession()).toEqual(session);
    expect(JSON.parse(local.get(dummy.accountsKey)!)).toHaveLength(1);
    expect(local.get(dummy.accountsKey)).not.toContain("PennyWise123!");
    await expect(
      dummy.loginDummy("alex@PennyWise.test", "Wrong123!"),
    ).rejects.toThrow("incorrect");
  });
  it("registers and persists an account without storing its password", async () => {
    const dummy = await import("../src/dummy");
    const session = await dummy.registerDummy(
      " Alice ",
      " ALICE@example.test ",
      "Alice123!",
      "Alice123!",
    );
    expect(session.name).toBe("Alice");
    expect(session.email).toBe("alice@example.test");
    expect(local.get(dummy.accountsKey)).not.toContain("Alice123!");
    dummy.clearDummySession();
    expect(dummy.getDummySession()).toBeNull();
    expect(await dummy.loginDummy("alice@example.test", "Alice123!")).toEqual(
      session,
    );
    await expect(
      dummy.registerDummy(
        "Other",
        "alice@example.test",
        "Other123!",
        "Other123!",
      ),
    ).rejects.toThrow("already exists");
  });
  it("rejects invalid signup input and mismatched confirmation", async () => {
    const { registerDummy } = await import("../src/dummy");
    await expect(
      registerDummy(" ", "test@example.test", "Good123!", "Good123!"),
    ).rejects.toThrow("name");
    await expect(
      registerDummy("Test", "invalid", "Good123!", "Good123!"),
    ).rejects.toThrow("email");
    await expect(
      registerDummy("Test", "test@example.test", "weak", "weak"),
    ).rejects.toThrow("8–128");
    await expect(
      registerDummy("Test", "test@example.test", "Good123!", "Wrong123!"),
    ).rejects.toThrow("do not match");
    expect(local.size).toBe(0);
  });
  it("resets a password using a single-use code and invalidates the old session", async () => {
    const dummy = await import("../src/dummy");
    await dummy.loginDummy("alex@PennyWise.test", "PennyWise123!");
    const previousSession = tab.get(dummy.dummySessionKey)!;
    const code = await dummy.requestDummyReset("alex@PennyWise.test");
    expect(code).toMatch(/^\d{6}$/);
    await expect(
      dummy.resetDummyPassword(
        "alex@PennyWise.test",
        "wrong",
        "Changed123!",
        "Changed123!",
      ),
    ).rejects.toThrow("incorrect or expired");
    await dummy.resetDummyPassword(
      "alex@PennyWise.test",
      code,
      "Changed123!",
      "Changed123!",
    );
    tab.set(dummy.dummySessionKey, previousSession);
    expect(dummy.getDummySession()).toBeNull();
    await expect(
      dummy.loginDummy("alex@PennyWise.test", "PennyWise123!"),
    ).rejects.toThrow("incorrect");
    expect((await dummy.loginDummy("alex@PennyWise.test", "Changed123!")).id).toBe(
      "local-alex",
    );
    await expect(
      dummy.resetDummyPassword(
        "alex@PennyWise.test",
        code,
        "Another123!",
        "Another123!",
      ),
    ).rejects.toThrow("incorrect or expired");
  });
  it("expires sessions and password-reset codes", async () => {
    const dummy = await import("../src/dummy");
    await dummy.loginDummy("alex@PennyWise.test", "PennyWise123!");
    const code = await dummy.requestDummyReset("alex@PennyWise.test");
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 9 * 60 * 60 * 1000);
    expect(dummy.getDummySession()).toBeNull();
    await expect(
      dummy.resetDummyPassword(
        "alex@PennyWise.test",
        code,
        "Changed123!",
        "Changed123!",
      ),
    ).rejects.toThrow("expired");
  });
  it("preserves corrupt account storage and reports write failures", async () => {
    const dummy = await import("../src/dummy");
    local.set(dummy.accountsKey, "broken");
    await expect(dummy.initializeDummyAccounts()).rejects.toThrow("preserved");
    expect(local.get(dummy.accountsKey)).toBe("broken");
    local.delete(dummy.accountsKey);
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("Storage full");
      },
    });
    await expect(dummy.initializeDummyAccounts()).rejects.toThrow(
      "Storage full",
    );
  });
});

describe("dummy expenses and integration", () => {
  const input = {
    title: "Test lunch",
    amountMinor: 15000,
    currency: "INR" as const,
    category: "Food & drinks" as const,
    date: "2026-12-03",
  };
  it("runs create, list, update, delete, and empty-list persistence", async () => {
    const dummy = await import("../src/dummy");
    const api = await import("../src/expenses");
    await dummy.registerDummy(
      "Alice",
      "alice@example.test",
      "Alice123!",
      "Alice123!",
    );
    expect((await api.listExpenses()).items).toEqual([]);
    const created = await api.saveExpense(input);
    const updated = await api.saveExpense(
      { ...input, amountMinor: 30 },
      created.id,
    );
    expect(updated.createdAt).toBe(created.createdAt);
    expect((await api.listExpenses()).items).toEqual([updated]);
    await api.deleteExpense(created.id);
    expect((await api.listExpenses()).items).toEqual([]);
    await expect(api.saveExpense(input, created.id)).rejects.toThrow(
      "no longer exists",
    );
    await expect(api.deleteExpense(created.id)).rejects.toThrow(
      "no longer exists",
    );
  });
  it("keeps each account’s records separate and makes no network requests", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const dummy = await import("../src/dummy");
    const api = await import("../src/expenses");
    await dummy.registerDummy(
      "Alice",
      "alice@example.test",
      "Alice123!",
      "Alice123!",
    );
    const expense = await api.saveExpense(input);
    await dummy.registerDummy(
      "Bob",
      "bob@example.test",
      "Bobpass123!",
      "Bobpass123!",
    );
    expect((await api.listExpenses()).items).toEqual([]);
    await expect(api.saveExpense(input, expense.id)).rejects.toThrow(
      "no longer exists",
    );
    await expect(api.deleteExpense(expense.id)).rejects.toThrow(
      "no longer exists",
    );
    await dummy.loginDummy("alice@example.test", "Alice123!");
    expect((await api.listExpenses()).items[0].id).toBe(expense.id);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("paginates account records and preserves corrupt expense storage", async () => {
    const dummy = await import("../src/dummy");
    const api = await import("../src/expenses");
    const session = await dummy.loginDummy("alex@PennyWise.test", "PennyWise123!");
    const initial = (await api.listExpenses()).items.length;
    for (let i = 0; i < 20; i++)
      await api.saveExpense({ ...input, title: `Expense ${i}` });
    const first = await api.listExpenses();
    expect(first.items).toHaveLength(25);
    expect(first.nextToken).toBeTruthy();
    const second = await api.listExpenses(first.nextToken);
    expect(first.items.length + second.items.length).toBe(initial + 20);
    expect(second.nextToken).toBeUndefined();
    await expect(api.listExpenses("another-user:25")).rejects.toThrow(
      "Invalid page token",
    );
    const key = `PennyWise.dummy.expenses.v1.${session.id}`;
    local.set(key, "broken");
    await expect(api.listExpenses()).rejects.toThrow("preserved");
    expect(local.get(key)).toBe("broken");
  });
  it("restores login and clears it on logout", async () => {
    const dummy = await import("../src/dummy");
    const auth = await import("../src/auth");
    const api = await import("../src/expenses");
    await dummy.loginDummy("alex@PennyWise.test", "PennyWise123!");
    expect((await auth.restoreSession())?.id).toBe("local-alex");
    await auth.signOut();
    expect(dummy.getDummySession()).toBeNull();
    await expect(api.listExpenses()).rejects.toThrow("sign in");
  });
});
