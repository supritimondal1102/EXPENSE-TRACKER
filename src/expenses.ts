import {
  authConfig,
  endSession,
  getAccessToken,
  getSessionSignal,
} from "./auth";
import { getDummySession } from "./dummy";

export const categories = [
  "Food & drinks",
  "Shopping",
  "Transport",
  "Bills & utilities",
  "Entertainment",
  "Health",
  "Other",
] as const;
export type Category = (typeof categories)[number];
export type Expense = {
  id: string;
  title: string;
  amountMinor: number;
  currency: "INR";
  category: Category;
  date: string;
  createdAt: string;
};
export type ExpenseInput = Omit<Expense, "id" | "createdAt">;
export type ExpensePage = { items: Expense[]; nextToken?: string };
export const apiBase = (import.meta.env.VITE_API_BASE_URL ?? "")
  .trim()
  .replace(/\/$/, "");

export function localDate(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00`);
  return Number.isFinite(date.getTime()) && localDate(date) === value;
}

export function parseAmount(value: string): number {
  const normalized = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(normalized))
    throw new Error("Enter a positive amount with up to two decimal places.");
  const [whole, fraction = ""] = normalized.split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 100_000_000) {
    throw new Error("Enter an amount between ₹0.01 and ₹10,00,000.");
  }
  return amount;
}

export function money(amountMinor: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}

export function validateInput(input: ExpenseInput): void {
  if (!input.title.trim() || input.title.length > 80)
    throw new Error("Use a title between 1 and 80 characters.");
  if (
    !Number.isSafeInteger(input.amountMinor) ||
    input.amountMinor <= 0 ||
    input.amountMinor > 100_000_000
  )
    throw new Error("Invalid expense amount.");
  if (input.currency !== "INR" || !categories.includes(input.category))
    throw new Error("Invalid currency or category.");
  if (!validDate(input.date)) throw new Error("Choose a valid date.");
}

export function readExpense(value: unknown): Expense {
  if (!value || typeof value !== "object")
    throw new Error("Invalid expense data.");
  const item = value as Expense;
  if (
    typeof item.id !== "string" ||
    !item.id ||
    typeof item.title !== "string" ||
    typeof item.createdAt !== "string" ||
    !Number.isFinite(Date.parse(item.createdAt))
  )
    throw new Error("Invalid expense data.");
  validateInput(item);
  return {
    id: item.id,
    title: item.title,
    amountMinor: item.amountMinor,
    currency: item.currency,
    category: item.category,
    date: item.date,
    createdAt: item.createdAt,
  };
}

function readDummyExpenses(): {
  key: string;
  userId: string;
  items: Expense[];
} {
  const user = getDummySession();
  if (!user) {
    void endSession("Your session expired. Please sign in again.");
    throw new Error("Please sign in to manage expenses.");
  }
  const key = `PennyWise.dummy.expenses.v1.${user.id}`;
  let raw = localStorage.getItem(key);
  if (raw === null) {
    const rows: [string, number, Category, number][] =
      user.id === "local-alex"
        ? [
            ["Weekly groceries", 185000, "Food & drinks", 0],
            ["Coffee with friends", 42000, "Food & drinks", 0],
            ["Metro recharge", 50000, "Transport", 0],
            ["Internet subscription", 89900, "Bills & utilities", 0],
            ["New headphones", 249900, "Shopping", 0],
            ["Movie night", 65000, "Entertainment", 0],
            ["Last month’s groceries", 225000, "Food & drinks", 1],
            ["Weekend trip", 480000, "Transport", 2],
            ["Health check-up", 150000, "Health", 3],
            ["Household essentials", 320000, "Shopping", 4],
            ["Concert tickets", 280000, "Entertainment", 5],
          ]
        : [];
    raw = JSON.stringify(
      rows.map(([title, amountMinor, category, monthsAgo]) => {
        const date = new Date();
        date.setDate(Math.min(date.getDate(), 15));
        date.setMonth(date.getMonth() - monthsAgo);
        return {
          id: crypto.randomUUID(),
          title,
          amountMinor,
          category,
          currency: "INR",
          date: localDate(date),
          createdAt: date.toISOString(),
        } satisfies Expense;
      }),
    );
    localStorage.setItem(key, raw);
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error();
    const items = parsed.map(readExpense);
    if (new Set(items.map((item) => item.id)).size !== items.length)
      throw new Error();
    return { key, userId: user.id, items };
  } catch {
    throw new Error(
      "Stored test expenses could not be read. Your saved data has been preserved.",
    );
  }
}

async function request(
  path: string,
  method = "GET",
  body?: ExpenseInput,
  signal?: AbortSignal,
): Promise<unknown> {
  if (!apiBase) throw new Error("The expense API is not configured.");
  const authSignal = getSessionSignal();
  const token = await getAccessToken();
  authSignal.throwIfAborted();
  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      method,
      signal: AbortSignal.any([
        authSignal,
        ...(signal ? [signal] : []),
        AbortSignal.timeout(15_000),
      ]),
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (signal?.aborted || authSignal.aborted) throw error;
    throw new Error(
      method === "GET"
        ? "Could not reach the server. Check your connection and try again."
        : "The server response was not received. Refresh the list before retrying; your change may have been saved.",
    );
  }
  authSignal.throwIfAborted();
  if (response.status === 401) {
    await endSession("Your session expired. Please sign in again.");
    throw new Error("Your session expired. Please sign in again.");
  }
  if (!response.ok) {
    const messages: Record<number, string> = {
      400: "The server rejected this expense. Check the fields.",
      403: "You do not have permission for this action.",
      404: "This expense no longer exists. Refresh the list.",
      429: "Too many requests. Please wait and try again.",
    };
    throw new Error(
      messages[response.status] ??
        `The server could not complete the request (${response.status}). Please try again.`,
    );
  }
  if (response.status === 204) return undefined;
  try {
    return await response.json();
  } catch {
    throw new Error(
      "The server returned an invalid response. Refresh before retrying a save.",
    );
  }
}

export async function listExpenses(
  nextToken?: string,
  signal?: AbortSignal,
): Promise<ExpensePage> {
  if (authConfig.dummy) {
    const { userId, items } = readDummyExpenses();
    const prefix = `${userId}:`;
    if (
      nextToken &&
      (!nextToken.startsWith(prefix) ||
        !/^\d+$/.test(nextToken.slice(prefix.length)))
    )
      throw new Error("Invalid page token.");
    const offset = nextToken ? Number(nextToken.slice(prefix.length)) : 0;
    if (!Number.isSafeInteger(offset) || offset > items.length)
      throw new Error("Invalid page token.");
    const sorted = filterExpenses(items, "", "", "");
    return {
      items: sorted.slice(offset, offset + 25),
      nextToken:
        offset + 25 < items.length ? `${prefix}${offset + 25}` : undefined,
    };
  }
  const data = await request(
    `/expenses${nextToken ? `?nextToken=${encodeURIComponent(nextToken)}` : ""}`,
    "GET",
    undefined,
    signal,
  );
  if (
    !data ||
    typeof data !== "object" ||
    !("items" in data) ||
    !Array.isArray(data.items)
  )
    throw new Error("The API must return an object containing an items array.");
  const token = "nextToken" in data ? data.nextToken : undefined;
  if (token != null && typeof token !== "string")
    throw new Error("The API returned an invalid pagination token.");
  if (token && token === nextToken)
    throw new Error(
      "The API repeated its pagination token. Contact your backend developer.",
    );
  return { items: data.items.map(readExpense), nextToken: token || undefined };
}

export async function saveExpense(
  input: ExpenseInput,
  id?: string,
): Promise<Expense> {
  validateInput(input);
  if (authConfig.dummy) {
    const { key, items } = readDummyExpenses();
    const existing = id ? items.find((item) => item.id === id) : undefined;
    if (id && !existing)
      throw new Error("This expense no longer exists. Refresh the list.");
    const saved: Expense = {
      title: input.title.trim(),
      amountMinor: input.amountMinor,
      currency: input.currency,
      category: input.category,
      date: input.date,
      id: id ?? crypto.randomUUID(),
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    localStorage.setItem(
      key,
      JSON.stringify(
        id
          ? items.map((item) => (item.id === id ? saved : item))
          : [...items, saved],
      ),
    );
    return saved;
  }
  return readExpense(
    await request(
      id ? `/expenses/${encodeURIComponent(id)}` : "/expenses",
      id ? "PATCH" : "POST",
      input,
    ),
  );
}

export async function deleteExpense(id: string): Promise<void> {
  if (authConfig.dummy) {
    const { key, items } = readDummyExpenses();
    if (!items.some((item) => item.id === id))
      throw new Error("This expense no longer exists. Refresh the list.");
    localStorage.setItem(
      key,
      JSON.stringify(items.filter((item) => item.id !== id)),
    );
    return;
  }
  await request(`/expenses/${encodeURIComponent(id)}`, "DELETE");
}

export function filterExpenses(
  items: Expense[],
  search: string,
  month: string,
  category: string,
): Expense[] {
  const query = search.trim().toLowerCase();
  return items
    .filter(
      (item) =>
        (!query ||
          `${item.title} ${item.category}`.toLowerCase().includes(query)) &&
        (!month || item.date.startsWith(month)) &&
        (!category || item.category === category),
    )
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
    );
}

export function totalExpenses(items: Expense[]): number {
  const total = items.reduce((sum, item) => sum + item.amountMinor, 0);
  if (!Number.isSafeInteger(total))
    throw new Error("The total is too large to display accurately.");
  return total;
}
