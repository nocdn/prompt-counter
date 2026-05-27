import { neon } from "@neondatabase/serverless";
import { DEFAULT_COUNTER_STATE, LIMIT, STORAGE_KEYS, WINDOW_MS } from "./constants.js";

const pendingPrompts = new Map();
const promptRequestUrl = "*://chatgpt.com/backend-api/f/conversation";

chrome.runtime.onInstalled.addListener(() => {
  restrictStorageAccess().catch(() => {});
  ensureCounterState().catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  restrictStorageAccess().catch(() => {});
  ensureCounterState().catch(() => {});
});

chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    const prompt = readPromptSignal(details);
    if (!prompt) return;

    pendingPrompts.set(details.requestId, {
      tabId: details.tabId,
      timeStamp: details.timeStamp,
      messageId: prompt.messageId,
      model: prompt.model
    });
  },
  { urls: [promptRequestUrl], types: ["xmlhttprequest"] },
  ["requestBody"]
);

chrome.webRequest.onCompleted.addListener(
  (details) => {
    const pending = pendingPrompts.get(details.requestId);
    if (!pending) return;

    pendingPrompts.delete(details.requestId);
    if (details.statusCode < 200 || details.statusCode >= 300) return;

    recordPrompt(pending).catch((error) => {
      console.warn("Failed to record ChatGPT prompt", error);
    });
  },
  { urls: [promptRequestUrl], types: ["xmlhttprequest"] }
);

chrome.webRequest.onErrorOccurred.addListener(
  (details) => {
    pendingPrompts.delete(details.requestId);
  },
  { urls: [promptRequestUrl], types: ["xmlhttprequest"] }
);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== "string") return false;

  if (message.type === "pc:get-state") {
    getDisplayState({ refreshRemote: true })
      .then((state) => sendResponse({ ok: true, state }))
      .catch((error) => sendResponse({ ok: false, error: describeError(error) }));
    return true;
  }

  if (message.type === "pc:save-database-url") {
    saveDatabaseUrl(message.databaseUrl)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: describeError(error) }));
    return true;
  }

  if (message.type === "pc:get-database-status") {
    getDatabaseStatus()
      .then((status) => sendResponse({ ok: true, status }))
      .catch((error) => sendResponse({ ok: false, error: describeError(error) }));
    return true;
  }

  if (message.type === "pc:test-database") {
    testDatabase()
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({ ok: false, error: describeError(error) }));
    return true;
  }

  return false;
});

async function restrictStorageAccess() {
  if (chrome.storage.local.setAccessLevel) {
    await chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
  }
}

async function ensureCounterState() {
  const { counterState } = await chrome.storage.local.get(STORAGE_KEYS.counterState);
  if (!counterState) {
    await chrome.storage.local.set({ [STORAGE_KEYS.counterState]: DEFAULT_COUNTER_STATE });
  }
}

function readPromptSignal(details) {
  if (details.method !== "POST") return null;

  const bodyText = readRequestBody(details.requestBody);
  if (!bodyText) return null;

  let body;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return null;
  }

  if (body.action !== "next" || !Array.isArray(body.messages)) return null;

  const userMessage = body.messages.find((message) => {
    return message?.author?.role === "user" && message?.content?.content_type;
  });
  if (!userMessage) return null;

  return {
    messageId: userMessage.id || null,
    model: typeof body.model === "string" ? body.model : null
  };
}

function readRequestBody(requestBody) {
  const raw = requestBody?.raw;
  if (!raw || !raw.length) return "";

  const decoder = new TextDecoder("utf-8");
  let text = "";
  for (const part of raw) {
    if (part.bytes) text += decoder.decode(part.bytes, { stream: true });
  }
  text += decoder.decode();
  return text;
}

async function recordPrompt(prompt) {
  const now = prompt.timeStamp || Date.now();
  const { databaseUrl } = await chrome.storage.local.get(STORAGE_KEYS.databaseUrl);

  if (databaseUrl) {
    try {
      const remoteState = await incrementRemoteCounter(databaseUrl);
      const state = normalizeState({
        ...remoteState,
        syncStatus: "synced",
        syncError: null
      });
      await saveState(state);
      notifyTab(prompt.tabId, state);
      return state;
    } catch (error) {
      const localState = await incrementLocalCounter(now, {
        syncStatus: "sync-error",
        syncError: describeError(error)
      });
      notifyTab(prompt.tabId, localState);
      return localState;
    }
  }

  const state = await incrementLocalCounter(now, { syncStatus: "local", syncError: null });
  notifyTab(prompt.tabId, state);
  return state;
}

async function incrementLocalCounter(now, syncPatch) {
  const current = await getStoredState();
  const active = isActiveWindow(current, now);
  const next = normalizeState({
    windowStartedAt: active ? current.windowStartedAt : now,
    count: active ? current.count + 1 : 1,
    updatedAt: now,
    ...syncPatch
  }, now);
  await saveState(next);
  return next;
}

async function getDisplayState({ refreshRemote = false } = {}) {
  const { databaseUrl } = await chrome.storage.local.get(STORAGE_KEYS.databaseUrl);

  if (databaseUrl && refreshRemote) {
    try {
      const remoteState = await readRemoteCounter(databaseUrl);
      const state = normalizeState({
        ...remoteState,
        syncStatus: "synced",
        syncError: null
      });
      await saveState(state);
      return state;
    } catch (error) {
      const state = normalizeState({
        ...(await getStoredState()),
        syncStatus: "sync-error",
        syncError: describeError(error)
      });
      await saveState(state);
      return state;
    }
  }

  const state = normalizeState(await getStoredState());
  await saveState(state);
  return state;
}

async function getStoredState() {
  const { counterState } = await chrome.storage.local.get(STORAGE_KEYS.counterState);
  return normalizeState(counterState || DEFAULT_COUNTER_STATE);
}

async function saveState(state) {
  await chrome.storage.local.set({ [STORAGE_KEYS.counterState]: normalizeState(state) });
}

function normalizeState(state, now = Date.now()) {
  const started = Number.isFinite(state?.windowStartedAt) ? state.windowStartedAt : null;
  const active = started && now - started < WINDOW_MS;

  return {
    windowStartedAt: active ? started : null,
    count: active ? Math.max(0, Number(state?.count) || 0) : 0,
    updatedAt: Number.isFinite(state?.updatedAt) ? state.updatedAt : now,
    syncStatus: state?.syncStatus || "local",
    syncError: state?.syncError || null,
    limit: LIMIT,
    windowMs: WINDOW_MS
  };
}

function isActiveWindow(state, now = Date.now()) {
  return Number.isFinite(state?.windowStartedAt) && now - state.windowStartedAt < WINDOW_MS;
}

function notifyTab(tabId, state) {
  if (!Number.isInteger(tabId) || tabId < 0) return;
  chrome.tabs.sendMessage(tabId, { type: "pc:state", state }).catch(() => {});
}

async function saveDatabaseUrl(databaseUrl) {
  const trimmed = String(databaseUrl || "").trim();
  if (trimmed) validateDatabaseUrl(trimmed);
  await chrome.storage.local.set({ [STORAGE_KEYS.databaseUrl]: trimmed });
  if (!trimmed) {
    await saveState({ ...DEFAULT_COUNTER_STATE, syncStatus: "local" });
  }
}

async function getDatabaseStatus() {
  const { databaseUrl } = await chrome.storage.local.get(STORAGE_KEYS.databaseUrl);
  return { isSet: Boolean(databaseUrl) };
}

async function testDatabase() {
  const { databaseUrl } = await chrome.storage.local.get(STORAGE_KEYS.databaseUrl);
  if (!databaseUrl) throw new Error("DATABASE_URL is not set.");

  validateDatabaseUrl(databaseUrl);
  await ensureRemoteSchema(databaseUrl);
  const state = await readRemoteCounter(databaseUrl);
  const normalized = normalizeState({ ...state, syncStatus: "synced", syncError: null });
  await saveState(normalized);
  return { state: normalized };
}

function validateDatabaseUrl(databaseUrl) {
  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error("DATABASE_URL is not a valid URL.");
  }

  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("DATABASE_URL must start with postgres:// or postgresql://.");
  }

  if (!url.hostname.endsWith(".neon.tech")) {
    throw new Error(
      "This extension can sync directly only with Neon Postgres DATABASE_URL values. Chrome extensions cannot open generic TCP Postgres connections without a server bridge."
    );
  }
}

function sqlClient(databaseUrl) {
  validateDatabaseUrl(databaseUrl);
  return neon(databaseUrl, { fullResults: false });
}

async function ensureRemoteSchema(databaseUrl) {
  const sql = sqlClient(databaseUrl);
  await sql`
    CREATE TABLE IF NOT EXISTS chatgpt_prompt_counter_windows (
      id text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
      window_started_at timestamptz,
      count integer NOT NULL DEFAULT 0 CHECK (count >= 0),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`
    INSERT INTO chatgpt_prompt_counter_windows (id, window_started_at, count)
    VALUES ('default', NULL, 0)
    ON CONFLICT (id) DO NOTHING
  `;
}

async function incrementRemoteCounter(databaseUrl) {
  await ensureRemoteSchema(databaseUrl);
  const sql = sqlClient(databaseUrl);
  const rows = await sql`
    UPDATE chatgpt_prompt_counter_windows
    SET
      window_started_at = CASE
        WHEN window_started_at IS NULL OR window_started_at <= now() - interval '3 hours'
          THEN now()
        ELSE window_started_at
      END,
      count = CASE
        WHEN window_started_at IS NULL OR window_started_at <= now() - interval '3 hours'
          THEN 1
        ELSE count + 1
      END,
      updated_at = now()
    WHERE id = 'default'
    RETURNING
      count,
      floor(extract(epoch from window_started_at) * 1000)::bigint AS window_started_at_ms,
      floor(extract(epoch from updated_at) * 1000)::bigint AS updated_at_ms
  `;
  return rowToState(rows[0]);
}

async function readRemoteCounter(databaseUrl) {
  await ensureRemoteSchema(databaseUrl);
  const sql = sqlClient(databaseUrl);
  const rows = await sql`
    SELECT
      CASE
        WHEN window_started_at IS NULL OR window_started_at <= now() - interval '3 hours'
          THEN 0
        ELSE count
      END AS count,
      CASE
        WHEN window_started_at IS NULL OR window_started_at <= now() - interval '3 hours'
          THEN NULL
        ELSE floor(extract(epoch from window_started_at) * 1000)::bigint
      END AS window_started_at_ms,
      floor(extract(epoch from updated_at) * 1000)::bigint AS updated_at_ms
    FROM chatgpt_prompt_counter_windows
    WHERE id = 'default'
  `;
  return rowToState(rows[0]);
}

function rowToState(row) {
  return {
    windowStartedAt: toNumberOrNull(row?.window_started_at_ms),
    count: Number(row?.count || 0),
    updatedAt: toNumberOrNull(row?.updated_at_ms) || Date.now()
  };
}

function toNumberOrNull(value) {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function describeError(error) {
  if (!error) return "Unknown error";
  if (typeof error === "string") return error;
  return error.message || String(error);
}
