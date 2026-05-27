import assert from "node:assert/strict";
import test from "node:test";
import { WINDOW_MS } from "../src/constants.js";
import {
  addRecentPromptId,
  filterActiveIncrements,
  incrementCounterState,
  isDuplicatePromptId,
  normalizeCounterState
} from "../src/background/counter-state.js";
import { createCounterController } from "../src/background/controller.js";
import { createPromiseQueue } from "../src/background/queue.js";

test("first prompt starts a fixed three-hour window", () => {
  const now = 1_000;
  const state = incrementCounterState(null, now, { syncStatus: "local" });

  assert.equal(state.windowStartedAt, now);
  assert.equal(state.count, 1);
  assert.equal(state.windowMs, WINDOW_MS);
});

test("expired windows normalize back to zero", () => {
  const now = 10_000 + WINDOW_MS + 1;
  const state = normalizeCounterState({ windowStartedAt: 10_000, count: 8 }, now);

  assert.equal(state.windowStartedAt, null);
  assert.equal(state.count, 0);
});

test("duplicate message ids are ignored within the active window", () => {
  const now = 50_000;
  const recent = addRecentPromptId([], "message-1", now);

  assert.equal(isDuplicatePromptId(recent, "message-1", now + 100), true);
  assert.equal(isDuplicatePromptId(recent, "message-2", now + 100), false);
});

test("pending increments keep only active-window events", () => {
  const now = 1_000_000;
  const active = filterActiveIncrements(
    [
      { messageId: "old", timeStamp: now - WINDOW_MS - 1 },
      { messageId: "current", timeStamp: now - 10 }
    ],
    now
  );

  assert.deepEqual(active, [{ messageId: "current", timeStamp: now - 10 }]);
});

test("pending increments are replayed together with the current successful remote prompt", async () => {
  const prompt = { tabId: 1, messageId: "current", timeStamp: 10_000 };
  const storage = createFakeStorage({
    pendingIncrements: [
      { messageId: "p1", timeStamp: 9_000 },
      { messageId: "p2", timeStamp: 9_500 }
    ],
    databaseUrl: "postgres://user:pass@test.neon.tech/db",
    now: () => 10_000
  });
  let replayed = [];

  const controller = createCounterController({
    storage,
    enqueue: createPromiseQueue(),
    notifyTab: async () => {},
    broadcastState: async () => {},
    scheduleResetAlarm: async () => {},
    now: () => 10_000,
    sync: {
      syncRemoteIncrements: async (databaseUrl, increments) => {
        replayed = increments;
        return { windowStartedAt: 9_000, count: increments.length, updatedAt: 10_000 };
      },
      setCache: (state) => state,
      readFreshCache: () => null,
      readRemoteCounter: async () => ({ windowStartedAt: 9_000, count: 3, updatedAt: 10_000 }),
      validateDatabaseUrl: () => {},
      ensureRemoteSchema: async () => {},
      clearCache: () => {}
    }
  });

  const state = await controller.recordPrompt(prompt);

  assert.equal(state.count, 3);
  assert.equal(replayed.length, 3);
  assert.equal(storage.pendingIncrements.length, 0);
});

test("serialized local fallback does not lose concurrent counts", async () => {
  const storage = createFakeStorage({
    databaseUrl: "postgres://user:pass@test.neon.tech/db",
    now: () => 10_000
  });
  const controller = createCounterController({
    storage,
    enqueue: createPromiseQueue(),
    notifyTab: async () => {},
    broadcastState: async () => {},
    scheduleResetAlarm: async () => {},
    now: () => 10_000,
    sync: {
      syncRemoteIncrements: async () => {
        throw new Error("network down");
      },
      setCache: (state) => state,
      readFreshCache: () => null,
      readRemoteCounter: async () => null,
      validateDatabaseUrl: () => {},
      ensureRemoteSchema: async () => {},
      clearCache: () => {}
    }
  });

  await Promise.all([
    controller.recordPrompt({ messageId: "a", timeStamp: 10_000 }),
    controller.recordPrompt({ messageId: "b", timeStamp: 10_100 }),
    controller.recordPrompt({ messageId: "c", timeStamp: 10_200 })
  ]);

  assert.equal(storage.state.count, 3);
  assert.equal(storage.pendingIncrements.length, 3);
});

function createFakeStorage({ pendingIncrements = [], databaseUrl = "", now = () => Date.now() } = {}) {
  const storage = {
    state: normalizeCounterState(null, now()),
    pendingIncrements: [...pendingIncrements],
    recentPromptIds: [],
    databaseUrl,
    async getState() {
      return normalizeCounterState(this.state, now());
    },
    async saveState(state) {
      this.state = normalizeCounterState(state, now());
      return this.state;
    },
    async incrementLocal(now, syncPatch) {
      this.state = incrementCounterState(this.state, now, syncPatch);
      return this.state;
    },
    async getDatabaseUrl() {
      return this.databaseUrl;
    },
    async saveDatabaseUrl(databaseUrl) {
      this.databaseUrl = databaseUrl;
    },
    async clearDatabaseUrl() {
      this.databaseUrl = "";
    },
    async isDuplicatePrompt(messageId, now) {
      if (isDuplicatePromptId(this.recentPromptIds, messageId, now)) return true;
      this.recentPromptIds = addRecentPromptId(this.recentPromptIds, messageId, now);
      return false;
    },
    async addPendingIncrement(prompt) {
      this.pendingIncrements.push({ messageId: prompt.messageId, timeStamp: prompt.timeStamp });
    },
    async getPendingIncrements() {
      return [...this.pendingIncrements];
    },
    async clearPendingIncrements() {
      this.pendingIncrements = [];
    }
  };
  return storage;
}
