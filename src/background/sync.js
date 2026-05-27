import { neon } from "@neondatabase/serverless";
import { REMOTE_REFRESH_MS, SCHEMA_VERSION } from "../constants.js";
import { filterActiveIncrements, normalizeCounterState } from "./counter-state.js";

export function createSyncAdapter({ now = () => Date.now() } = {}) {
  const schemaReady = new Set();
  let remoteCache = null;

  function clearCache() {
    remoteCache = null;
  }

  function readFreshCache() {
    if (!remoteCache) return null;
    if (now() - remoteCache.fetchedAt > REMOTE_REFRESH_MS) return null;
    return normalizeCounterState(remoteCache.state, now());
  }

  function setCache(state) {
    const normalized = normalizeCounterState(state, now());
    remoteCache = { state: normalized, fetchedAt: now() };
    return normalized;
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

  async function ensureRemoteSchema(databaseUrl, { force = false } = {}) {
    if (!force && schemaReady.has(databaseUrl)) return;

    const sql = sqlClient(databaseUrl);
    await sql`
      CREATE TABLE IF NOT EXISTS chatgpt_prompt_counter_meta (
        id text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
        schema_version integer NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `;
    await sql`
      INSERT INTO chatgpt_prompt_counter_meta (id, schema_version)
      VALUES ('default', ${SCHEMA_VERSION})
      ON CONFLICT (id) DO UPDATE
      SET schema_version = EXCLUDED.schema_version, updated_at = now()
    `;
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
    schemaReady.add(databaseUrl);
  }

  async function syncRemoteIncrements(databaseUrl, increments) {
    const activeIncrements = filterActiveIncrements(increments, now());
    if (!activeIncrements.length) return readRemoteCounter(databaseUrl);

    const amount = activeIncrements.length;
    const firstEventAt = Math.min(...activeIncrements.map((increment) => increment.timeStamp));
    return incrementRemoteCounter(databaseUrl, { amount, eventAtMs: firstEventAt });
  }

  async function incrementRemoteCounter(databaseUrl, { amount = 1, eventAtMs = now() } = {}) {
    await ensureRemoteSchema(databaseUrl);
    const sql = sqlClient(databaseUrl);
    const rows = await sql`
      UPDATE chatgpt_prompt_counter_windows
      SET
        window_started_at = CASE
          WHEN window_started_at IS NULL OR window_started_at <= to_timestamp(${eventAtMs / 1000}) - interval '3 hours'
            THEN to_timestamp(${eventAtMs / 1000})
          ELSE window_started_at
        END,
        count = CASE
          WHEN window_started_at IS NULL OR window_started_at <= to_timestamp(${eventAtMs / 1000}) - interval '3 hours'
            THEN ${amount}
          ELSE count + ${amount}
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

  return {
    clearCache,
    readFreshCache,
    setCache,
    validateDatabaseUrl,
    ensureRemoteSchema,
    syncRemoteIncrements,
    readRemoteCounter
  };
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
