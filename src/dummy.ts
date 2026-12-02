import type { Session } from "./auth";

type Account = Session & { salt: string; hash: string; version: string };
type LocalSession = { id: string; version: string; expiresAt: number };
export const accountsKey = "PennyWise.dummy.accounts.v1";
export const dummySessionKey = "PennyWise.dummy.session.v1";
const resetKey = "PennyWise.dummy.reset.v1";
export const sampleAccount = {
  email: "alex@PennyWise.test",
  password: "PennyWise123!",
};
let initializing: Promise<void> | undefined;

function normalizeEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new Error("Enter a valid email address.");
  return email;
}

function validatePassword(password: string): void {
  if (
    password.length < 8 ||
    password.length > 128 ||
    !/[a-z]/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/\d/.test(password)
  ) {
    throw new Error(
      "Use 8–128 characters with an uppercase letter, a lowercase letter, and a number.",
    );
  }
}

function readAccounts(): Account[] {
  const raw = localStorage.getItem(accountsKey);
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      !Array.isArray(parsed) ||
      !parsed.every(
        (account) =>
          account &&
          typeof account.id === "string" &&
          account.id.startsWith("local-") &&
          typeof account.name === "string" &&
          typeof account.email === "string" &&
          typeof account.version === "string" &&
          /^[a-f0-9]{32}$/.test(account.salt) &&
          /^[a-f0-9]{64}$/.test(account.hash),
      )
    )
      throw new Error();
    if (
      new Set(parsed.map((account) => account.id)).size !== parsed.length ||
      new Set(parsed.map((account) => account.email)).size !== parsed.length
    )
      throw new Error();
    return parsed;
  } catch {
    throw new Error(
      "Stored test accounts could not be read. Your saved data has been preserved.",
    );
  }
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

async function passwordHash(password: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: new TextEncoder().encode(salt),
      iterations: 100_000,
      hash: "SHA-256",
    },
    key,
    256,
  );
  return hex(new Uint8Array(bits));
}

async function credentials(password: string) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return {
    salt,
    hash: await passwordHash(password, salt),
    version: crypto.randomUUID(),
  };
}

function publicProfile(account: Account): Session {
  return { id: account.id, name: account.name, email: account.email };
}

function openSession(account: Account): Session {
  sessionStorage.setItem(
    dummySessionKey,
    JSON.stringify({
      id: account.id,
      version: account.version,
      expiresAt: Date.now() + 8 * 60 * 60 * 1000,
    } satisfies LocalSession),
  );
  return publicProfile(account);
}

export function initializeDummyAccounts(): Promise<void> {
  if (initializing) return initializing;
  initializing = (async () => {
    if (localStorage.getItem(accountsKey) !== null) {
      readAccounts();
      return;
    }
    const account: Account = {
      id: "local-alex",
      name: "Alex Morgan",
      email: sampleAccount.email,
      ...(await credentials(sampleAccount.password)),
    };
    if (localStorage.getItem(accountsKey) === null)
      localStorage.setItem(accountsKey, JSON.stringify([account]));
  })().catch((error) => {
    initializing = undefined;
    throw error;
  });
  return initializing;
}

export function getDummySession(): Session | null {
  const raw = sessionStorage.getItem(dummySessionKey);
  if (!raw) return null;
  let session: LocalSession;
  try {
    session = JSON.parse(raw);
  } catch {
    clearDummySession();
    return null;
  }
  if (
    !session ||
    typeof session.id !== "string" ||
    typeof session.expiresAt !== "number" ||
    !Number.isFinite(session.expiresAt) ||
    session.expiresAt <= Date.now()
  ) {
    clearDummySession();
    return null;
  }
  const account = readAccounts().find(
    (account) =>
      account.id === session.id && account.version === session.version,
  );
  if (!account) {
    clearDummySession();
    return null;
  }
  return publicProfile(account);
}

export function clearDummySession() {
  sessionStorage.removeItem(dummySessionKey);
}

export async function registerDummy(
  name: string,
  emailInput: string,
  password: string,
  confirmation: string,
): Promise<Session> {
  const email = normalizeEmail(emailInput);
  name = name.trim();
  if (!name || name.length > 80)
    throw new Error("Enter a name between 1 and 80 characters.");
  validatePassword(password);
  if (password !== confirmation) throw new Error("Passwords do not match.");
  await initializeDummyAccounts();
  const secret = await credentials(password);
  const accounts = readAccounts();
  if (accounts.some((account) => account.email === email))
    throw new Error(
      "An account with this email already exists. Please sign in.",
    );
  const account = {
    id: `local-${crypto.randomUUID()}`,
    name,
    email,
    ...secret,
  };
  // shortcut: browser storage simulates accounts; replace it with the API for real users.
  localStorage.setItem(accountsKey, JSON.stringify([...accounts, account]));
  return openSession(account);
}

export async function loginDummy(
  emailInput: string,
  password: string,
): Promise<Session> {
  const email = normalizeEmail(emailInput);
  if (!password || password.length > 128)
    throw new Error("Enter your password.");
  await initializeDummyAccounts();
  const account = readAccounts().find((account) => account.email === email);
  if (!account || (await passwordHash(password, account.salt)) !== account.hash)
    throw new Error("The email or password is incorrect.");
  const current = readAccounts().find(
    (item) => item.id === account.id && item.version === account.version,
  );
  if (!current) throw new Error("Your password changed. Please sign in again.");
  return openSession(current);
}

export async function requestDummyReset(emailInput: string): Promise<string> {
  const email = normalizeEmail(emailInput);
  await initializeDummyAccounts();
  const account = readAccounts().find((account) => account.email === email);
  if (!account)
    throw new Error(
      "No test account exists with that email. Create an account first.",
    );
  const code = String(
    crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000,
  ).padStart(6, "0");
  sessionStorage.setItem(
    resetKey,
    JSON.stringify({
      email,
      code,
      version: account.version,
      expiresAt: Date.now() + 10 * 60 * 1000,
    }),
  );
  return code;
}

export async function resetDummyPassword(
  emailInput: string,
  code: string,
  password: string,
  confirmation: string,
): Promise<void> {
  const email = normalizeEmail(emailInput);
  validatePassword(password);
  if (password !== confirmation) throw new Error("Passwords do not match.");
  let request;
  try {
    request = JSON.parse(sessionStorage.getItem(resetKey) || "null");
  } catch {
    throw new Error("Request a new reset code.");
  }
  if (
    !request ||
    request.email !== email ||
    request.code !== code.trim() ||
    !Number.isFinite(request.expiresAt) ||
    request.expiresAt <= Date.now()
  )
    throw new Error(
      "The reset code is incorrect or expired. Request a new code.",
    );
  const secret = await credentials(password);
  const accounts = readAccounts();
  const account = accounts.find(
    (account) => account.email === email && account.version === request.version,
  );
  if (!account) throw new Error("Request a new reset code.");
  localStorage.setItem(
    accountsKey,
    JSON.stringify(
      accounts.map((item) =>
        item.id === account.id ? { ...item, ...secret } : item,
      ),
    ),
  );
  sessionStorage.removeItem(resetKey);
  clearDummySession();
}
