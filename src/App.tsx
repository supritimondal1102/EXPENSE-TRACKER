import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  categories,
  deleteExpense,
  filterExpenses,
  listExpenses,
  localDate,
  money,
  parseAmount,
  saveExpense,
  totalExpenses,
  type Category,
  type Expense,
} from "./expenses";
import { authConfig, type Session } from "./auth";

const colors = [
  "#087f68",
  "#5379ba",
  "#b27926",
  "#7966b3",
  "#b85b78",
  "#488b98",
  "#64748b",
];
const paths: Record<string, string> = {
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  list: "M8 5h13M8 12h13M8 19h13M3 5h.01M3 12h.01M3 19h.01",
  plus: "M12 5v14M5 12h14",
  search: "M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  edit: "M16 3l5 5-12 12H4v-5zM13 6l5 5",
  close: "M6 6l12 12M18 6 6 18",
  trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7",
  wallet: "M20 7V4H4a2 2 0 0 0 0 4h17v12H4a2 2 0 0 1-2-2V6M21 12h-6v4h6",
  calendar: "M8 2v5M16 2v5M3 10h18M3 5h18v16H3z",
  chart: "M4 20V10M12 20V4M20 20v-7",
  check: "M5 12l4 4L19 6",
  refresh: "M20 7a9 9 0 1 0 1 8M20 2v5h-5",
  food: "M5 3v7M2 3v5a3 3 0 0 0 6 0V3M5 11v10M17 3c-4 3-4 9 0 9h3V3h-3zM20 12v9",
  bag: "M4 7h16l1 14H3zM8 8V6a4 4 0 0 1 8 0v2",
  transport: "M5 17l-2 3M19 17l2 3M5 3h14v14H5zM5 11h14M8 14h.01M16 14h.01",
  bolt: "M13 2 4 14h7l-1 8 10-13h-8z",
  play: "M8 5v14l12-7z",
  heart: "M12 21 3 12C-3 4 7-1 12 6c5-7 15-2 9 6z",
  other: "M5 12h.01M12 12h.01M19 12h.01",
};
const categoryIcons = [
  "food",
  "bag",
  "transport",
  "bolt",
  "play",
  "heart",
  "other",
];
function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name] ?? paths.other} />
    </svg>
  );
}
function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
}
function dateLabel(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function useDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    const previousFocus = document.activeElement;
    element.showModal();
    return () => {
      element.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, []);
  return dialog;
}

function ExpenseDialog({
  expense,
  onClose,
  onSave,
}: {
  expense: Expense | null;
  onClose: () => void;
  onSave: (expense: Expense) => void;
}) {
  const dialog = useDialog();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [amountError, setAmountError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setAmountError("");
    const data = new FormData(event.currentTarget);
    let amountMinor: number;
    try {
      amountMinor = parseAmount(String(data.get("amount")));
    } catch (err) {
      setAmountError(errorMessage(err));
      return;
    }
    setBusy(true);
    try {
      const saved = await saveExpense(
        {
          title: String(data.get("title")).trim(),
          amountMinor,
          currency: "INR",
          category: String(data.get("category")) as Category,
          date: String(data.get("date")),
        },
        expense?.id,
      );
      onSave(saved);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="expense-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="dialog-heading">
        <div>
          <p className="eyebrow">EXPENSE DETAILS</p>
          <h2 id="expense-title">
            {expense ? "Edit expense" : "Add an expense"}
          </h2>
        </div>
        <button
          className="icon-button"
          onClick={onClose}
          disabled={busy}
          aria-label="Close expense form"
        >
          <Icon name="close" />
        </button>
      </div>
      <p className="muted">
        Enter the details below. All amounts are in Indian rupees.
      </p>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <label htmlFor="title">What was it for?</label>
          <input
            id="title"
            name="title"
            placeholder="e.g. Groceries for the week"
            defaultValue={expense?.title}
            required
            maxLength={80}
            autoFocus
          />
          <div className="form-grid">
            <div>
              <label htmlFor="amount">Amount (₹)</label>
              <input
                id="amount"
                name="amount"
                inputMode="decimal"
                placeholder="0.00"
                defaultValue={
                  expense ? (expense.amountMinor / 100).toFixed(2) : ""
                }
                required
                aria-invalid={!!amountError}
                aria-describedby={amountError ? "amount-error" : undefined}
              />
              {amountError && (
                <p id="amount-error" className="field-error" role="alert">
                  {amountError}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="date">Date</label>
              <input
                id="date"
                name="date"
                type="date"
                defaultValue={expense?.date ?? localDate()}
                required
              />
            </div>
          </div>
          <label htmlFor="category">Category</label>
          <select
            id="category"
            name="category"
            defaultValue={expense?.category ?? categories[0]}
          >
            {categories.map((category) => (
              <option key={category}>{category}</option>
            ))}
          </select>
          {error && (
            <div className="error-box" role="alert">
              {error}
            </div>
          )}
          <div className="dialog-actions">
            <button
              className="button secondary"
              type="button"
              onClick={onClose}
            >
              Cancel
            </button>
            <button className="button primary" type="submit">
              {busy ? "Saving…" : expense ? "Save changes" : "Add expense"}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}

function DeleteDialog({
  expense,
  onClose,
  onDelete,
}: {
  expense: Expense;
  onClose: () => void;
  onDelete: () => void;
}) {
  const dialog = useDialog();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    setBusy(true);
    setError("");
    try {
      await deleteExpense(expense.id);
      onDelete();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="delete-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h2 id="delete-title">Delete this expense?</h2>
      <p className="muted">
        “{expense.title}” ({money(expense.amountMinor)}) will be permanently
        removed.
      </p>
      {error && (
        <div role="alert" className="error-box">
          {error}
        </div>
      )}
      <div className="dialog-actions">
        <button
          autoFocus
          className="button secondary"
          disabled={busy}
          onClick={onClose}
        >
          Keep expense
        </button>
        <button className="button danger" disabled={busy} onClick={remove}>
          {busy ? "Deleting…" : "Delete expense"}
        </button>
      </div>
    </dialog>
  );
}

export default function App({
  session,
  onSignOut,
}: {
  session: Session;
  onSignOut: () => Promise<void>;
}) {
  const [items, setItems] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [nextToken, setNextToken] = useState<string>();
  const [view, setView] = useState<"overview" | "expenses">("overview");
  const [search, setSearch] = useState("");
  const [month, setMonth] = useState(localDate().slice(0, 7));
  const [category, setCategory] = useState("");
  const [form, setForm] = useState<{ expense: Expense | null } | null>(null);
  const [deleting, setDeleting] = useState<Expense | null>(null);
  const [notice, setNotice] = useState("");
  const requestId = useRef(0);
  const addButton = useRef<HTMLButtonElement>(null);
  async function load(append = false, signal?: AbortSignal) {
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const page = await listExpenses(append ? nextToken : undefined, signal);
      if (signal?.aborted || id !== requestId.current) return;
      setItems((previous) => [
        ...new Map(
          (append ? [...previous, ...page.items] : page.items).map((item) => [
            item.id,
            item,
          ]),
        ).values(),
      ]);
      setNextToken(page.nextToken);
      setReady(true);
    } catch (err) {
      if (!signal?.aborted && id === requestId.current)
        setError(errorMessage(err));
    } finally {
      if (!signal?.aborted && id === requestId.current) setLoading(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    void load(false, controller.signal);
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const filtered = filterExpenses(items, search, month, category);
  const total = totalExpenses(filtered);
  const breakdown = categories
    .map((name, index) => ({
      name,
      color: colors[index],
      total: totalExpenses(filtered.filter((item) => item.category === name)),
    }))
    .filter((item) => item.total > 0)
    .sort((a, b) => b.total - a.total);
  const monthLabel = month
    ? new Date(`${month}-01T12:00:00`).toLocaleDateString("en-IN", {
        month: "long",
        year: "numeric",
      })
    : "All time";
  const months = [
    ...new Set([
      localDate().slice(0, 7),
      month,
      ...items.map((item) => item.date.slice(0, 7)),
    ]),
  ]
    .filter(Boolean)
    .sort()
    .reverse();
  const bars = Array.from({ length: 6 }, (_, index) => {
    const reference = month ? new Date(`${month}-01T12:00:00`) : new Date();
    reference.setDate(1);
    reference.setMonth(reference.getMonth() - (5 - index));
    const key = localDate(reference).slice(0, 7);
    return {
      key,
      label: reference.toLocaleDateString("en-IN", { month: "short" }),
      total: totalExpenses(filterExpenses(items, search, key, category)),
    };
  });
  const maxBar = Math.max(...bars.map((bar) => bar.total), 1);
  let donutPosition = 0;
  const gradient = breakdown
    .map((item) => {
      const start = donutPosition;
      donutPosition += (item.total / total) * 100;
      return `${item.color} ${start}% ${donutPosition}%`;
    })
    .join(", ");
  const disabled = loading || !ready;

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <aside className="sidebar">
        <a
          className="brand"
          href="#"
          onClick={(event) => {
            event.preventDefault();
            setView("overview");
          }}
          aria-label="PennyWise overview"
        >
          <span className="brand-mark">
            p<span>·</span>
          </span>
          <span>
            PennyWise<span className="brand-period">.</span>
          </span>
        </a>
        <p className="nav-label">WORKSPACE</p>
        <nav aria-label="Main navigation">
          <button
            className={view === "overview" ? "nav-item active" : "nav-item"}
            aria-current={view === "overview" ? "page" : undefined}
            onClick={() => setView("overview")}
          >
            <Icon name="grid" />
            Overview
          </button>
          <button
            className={view === "expenses" ? "nav-item active" : "nav-item"}
            aria-current={view === "expenses" ? "page" : undefined}
            onClick={() => setView("expenses")}
          >
            <Icon name="list" />
            All expenses<span className="nav-count">{items.length}</span>
          </button>
        </nav>
        <div className="sidebar-bottom">
          <div className="currency-card">
            <span className="currency-symbol" aria-hidden="true">
              ₹
            </span>
            <div>
              <span>Workspace currency</span>
              <strong>INR · Indian rupee</strong>
            </div>
          </div>
          <div className="workspace-profile">
            <span className="avatar">
              <Icon name="wallet" />
            </span>
            <div>
              <strong title={session.name}>{session.name}</strong>
              <span>{session.email || "Personal account"}</span>
            </div>
          </div>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <span>
            Workspace <span className="breadcrumb-slash">/</span>{" "}
            <strong>{view === "overview" ? "Overview" : "Expenses"}</strong>
          </span>
          <div className="topbar-meta">
            <span className="mode-badge">
              <Icon name="wallet" size={15} />
              {authConfig.dummy ? "Dummy data" : "Personal workspace"}
            </span>
            <span
              className="profile-mark"
              aria-label={session.name}
              title={session.email || session.name}
            >
              {session.name.slice(0, 1).toUpperCase()}
            </span>
            <button
              className="button secondary signout-button"
              onClick={() => void onSignOut()}
            >
              Sign out
            </button>
          </div>
        </header>
        <main id="main">
          <div className="page-heading">
            <div>
              <p className="eyebrow">PERSONAL FINANCE</p>
              <h1>
                {view === "overview" ? "Expense overview" : "All expenses"}
              </h1>
              <p className="muted">
                {view === "overview"
                  ? "Understand your spending. Stay in control."
                  : "Review, organize, and manage your spending in one place."}
              </p>
            </div>
            <button
              ref={addButton}
              className="button primary"
              disabled={disabled}
              onClick={() => setForm({ expense: null })}
            >
              <Icon name="plus" />
              Add expense
            </button>
          </div>
          {error && (
            <div className="error-box page-error" role="alert">
              <span>{error}</span>
              <button
                className="button secondary"
                onClick={() => void load()}
                disabled={loading}
              >
                Try again
              </button>
            </div>
          )}
          <div className="section-toolbar">
            <h2>
              {view === "overview" ? "Financial summary" : "Expense history"}
            </h2>
            <div className="period-control">
              <Icon name="calendar" size={18} />
              <label className="sr-only" htmlFor="month-filter">
                Filter by month
              </label>
              <select
                id="month-filter"
                value={month}
                onChange={(event) => setMonth(event.target.value)}
              >
                <option value="">All time</option>
                {months.map((value) => (
                  <option key={value} value={value}>
                    {new Date(`${value}-01T12:00:00`).toLocaleDateString(
                      "en-IN",
                      { month: "long", year: "numeric" },
                    )}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {view === "overview" && (
            <>
              <section className="stats-grid" aria-label="Spending summary">
                <article className="stat-card stat-featured">
                  <div className="stat-label">
                    Total displayed
                    <Icon name="wallet" />
                  </div>
                  <strong className="stat-value">
                    {loading && !ready ? "—" : money(total)}
                  </strong>
                  <span>
                    {monthLabel} ·{" "}
                    {nextToken
                      ? "loaded expenses only"
                      : "matching your filters"}
                  </span>
                  <div className="stat-decoration" aria-hidden="true" />
                </article>
                <article className="stat-card">
                  <div className="stat-label">
                    Expense count
                    <span className="stat-icon">
                      <Icon name="list" />
                    </span>
                  </div>
                  <strong className="stat-value">
                    {loading && !ready
                      ? "—"
                      : filtered.length.toString().padStart(2, "0")}
                  </strong>
                  <span>Transactions in your current selection</span>
                </article>
                <article className="stat-card">
                  <div className="stat-label">
                    Average expense
                    <span className="stat-icon">
                      <Icon name="chart" />
                    </span>
                  </div>
                  <strong className="stat-value">
                    {loading && !ready
                      ? "—"
                      : money(
                          filtered.length
                            ? Math.round(total / filtered.length)
                            : 0,
                        )}
                  </strong>
                  <span>Per expense in your current selection</span>
                </article>
              </section>
              <section className="insights-grid" aria-label="Spending insights">
                <article className="panel trend-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Spending activity</h2>
                      <p>
                        Monthly spending · last 6 months
                        {nextToken ? " · loaded records" : ""}
                      </p>
                    </div>
                    <span className="legend">
                      <i />
                      Spending
                    </span>
                  </div>
                  <div
                    className="bar-chart"
                    role="img"
                    aria-label={bars
                      .map((bar) => `${bar.label}: ${money(bar.total)}`)
                      .join("; ")}
                  >
                    {bars.map((bar) => (
                      <div className="bar-column" key={bar.key}>
                        <span className="bar-value" title={money(bar.total)}>
                          {new Intl.NumberFormat("en-IN", {
                            style: "currency",
                            currency: "INR",
                            notation: "compact",
                            maximumFractionDigits: 1,
                          }).format(bar.total / 100)}
                        </span>
                        <div className="bar-track">
                          <div
                            className={`bar ${bar.key === month ? "selected" : ""}`}
                            style={{
                              height: `${bar.total ? Math.max(3, (bar.total / maxBar) * 100) : 0}%`,
                            }}
                          />
                        </div>
                        <span
                          className={
                            bar.key === month
                              ? "bar-label selected"
                              : "bar-label"
                          }
                        >
                          {bar.label}
                        </span>
                      </div>
                    ))}
                  </div>
                  <p className="chart-footnote">
                    Based on loaded expenses. Search and category filters apply.
                  </p>
                </article>
                <article className="panel category-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Category breakdown</h2>
                      <p>Share of your selected spending</p>
                    </div>
                  </div>
                  <div className="category-content">
                    <div
                      className="donut"
                      style={{
                        background: total
                          ? `conic-gradient(${gradient})`
                          : "#e8edef",
                      }}
                      role="img"
                      aria-label={
                        breakdown.length
                          ? breakdown
                              .map(
                                (item) => `${item.name}: ${money(item.total)}`,
                              )
                              .join("; ")
                          : "No spending to display"
                      }
                    >
                      <div>
                        <span>{breakdown.length}</span>
                        <small>categories</small>
                      </div>
                    </div>
                    <ul className="category-legend">
                      {breakdown.length ? (
                        breakdown.map((item) => (
                          <li key={item.name}>
                            <span>
                              <i style={{ background: item.color }} />
                              {item.name}
                            </span>
                            <strong>
                              {Math.round((item.total / total) * 100)}%
                            </strong>
                          </li>
                        ))
                      ) : (
                        <li className="muted">
                          Add an expense to see your breakdown.
                        </li>
                      )}
                    </ul>
                  </div>
                </article>
              </section>
            </>
          )}
          <section
            className="panel expenses-panel"
            aria-labelledby="expenses-heading"
            aria-busy={loading}
          >
            <div className="panel-heading expense-heading">
              <div>
                <h2 id="expenses-heading">
                  Expense activity{" "}
                  <span className="count-chip">{filtered.length}</span>
                </h2>
                <p>Review and manage your recorded expenses.</p>
              </div>
              <button
                className="icon-button"
                title="Refresh expenses"
                aria-label="Refresh expenses"
                disabled={loading || !!form || !!deleting}
                onClick={() => void load()}
              >
                <Icon name="refresh" />
              </button>
            </div>
            <div className="filters">
              <div className="search-input">
                <Icon name="search" size={18} />
                <label className="sr-only" htmlFor="search">
                  Search expenses
                </label>
                <input
                  id="search"
                  type="search"
                  placeholder="Search by name or category…"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <label className="sr-only" htmlFor="category-filter">
                Filter by category
              </label>
              <select
                id="category-filter"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option value="">All categories</option>
                {categories.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
              {(search || category || month) && (
                <button
                  className="text-button"
                  onClick={() => {
                    setSearch("");
                    setCategory("");
                    setMonth("");
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
            {loading && !ready ? (
              <div className="empty-state" role="status">
                <span className="spinner" />
                <h3>Gathering your expenses…</h3>
                <p>Just a moment.</p>
              </div>
            ) : !ready ? (
              <div className="empty-state">
                <Icon name="wallet" size={32} />
                <h3>Let’s get you connected</h3>
                <p>Resolve the error above, then try again.</p>
              </div>
            ) : !filtered.length ? (
              <div className="empty-state">
                <span className="empty-icon">
                  <Icon name="wallet" size={28} />
                </span>
                <h3>
                  {items.length
                    ? "No expenses match just yet."
                    : "A fresh start for your spending."}
                </h3>
                <p>
                  {items.length
                    ? "Try another month, search, or category."
                    : "Add your first expense and start seeing the bigger picture."}
                </p>
                <button
                  className="button secondary"
                  onClick={() =>
                    items.length
                      ? (setSearch(""), setCategory(""), setMonth(""))
                      : setForm({ expense: null })
                  }
                >
                  {items.length
                    ? "Show all expenses"
                    : "Add your first expense"}
                </button>
              </div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">EXPENSE</th>
                      <th scope="col">CATEGORY</th>
                      <th scope="col">DATE</th>
                      <th scope="col" className="amount-cell">
                        AMOUNT
                      </th>
                      <th scope="col">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((item) => {
                      const index = categories.indexOf(item.category);
                      return (
                        <tr key={item.id}>
                          <td>
                            <div className="expense-name">
                              <span
                                className="category-icon"
                                style={{
                                  color: colors[index],
                                  background: `${colors[index]}16`,
                                }}
                              >
                                <Icon name={categoryIcons[index]} />
                              </span>
                              <strong>{item.title}</strong>
                            </div>
                          </td>
                          <td>
                            <span className="category-pill">
                              {item.category}
                            </span>
                          </td>
                          <td className="date-cell">{dateLabel(item.date)}</td>
                          <td className="amount-cell">
                            {money(item.amountMinor)}
                          </td>
                          <td>
                            <div className="row-actions">
                              <button
                                className="icon-button"
                                disabled={loading}
                                aria-label={`Edit ${item.title}`}
                                onClick={() => setForm({ expense: item })}
                              >
                                <Icon name="edit" size={17} />
                              </button>
                              <button
                                className="icon-button delete-button"
                                disabled={loading}
                                aria-label={`Delete ${item.title}`}
                                onClick={() => setDeleting(item)}
                              >
                                <Icon name="trash" size={17} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="table-footer">
              <span>
                {filtered.length} matching expense
                {filtered.length === 1 ? "" : "s"} · {items.length} loaded
                {loading && ready ? " · Refreshing…" : ""}
              </span>
              {nextToken ? (
                <button
                  className="button secondary"
                  disabled={loading}
                  onClick={() => void load(true)}
                >
                  {loading ? "Loading…" : "Load more expenses"}
                </button>
              ) : (
                <span className="footer-note">
                  <Icon name="check" size={14} />
                  All available records loaded
                </span>
              )}
            </div>
          </section>
          <footer className="page-footer">
            <span>
              <strong>PennyWise</strong> · Personal expense tracker
            </span>
            <span>All amounts in INR</span>
          </footer>
        </main>
      </div>
      <div
        className={notice ? "toast visible" : "toast"}
        role="status"
        aria-live="polite"
      >
        {notice && (
          <>
            <Icon name="check" />
            {notice}
          </>
        )}
      </div>
      {form && (
        <ExpenseDialog
          expense={form.expense}
          onClose={() => setForm(null)}
          onSave={(saved) => {
            setItems((previous) =>
              previous.some((item) => item.id === saved.id)
                ? previous.map((item) => (item.id === saved.id ? saved : item))
                : [saved, ...previous],
            );
            setMonth(saved.date.slice(0, 7));
            setSearch("");
            setCategory("");
            setNotice(
              form.expense ? "Expense updated." : "Expense added successfully.",
            );
            setForm(null);
          }}
        />
      )}
      {deleting && (
        <DeleteDialog
          expense={deleting}
          onClose={() => setDeleting(null)}
          onDelete={() => {
            setItems((previous) =>
              previous.filter((item) => item.id !== deleting.id),
            );
            setDeleting(null);
            setNotice("Expense deleted.");
            requestAnimationFrame(() => addButton.current?.focus());
          }}
        />
      )}
    </div>
  );
}
