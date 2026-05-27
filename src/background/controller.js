import { RESET_ALARM_NAME } from "../constants.js";
import { normalizeCounterState, toPendingIncrement } from "./counter-state.js";
import { describeError } from "./errors.js";

export function createCounterController({
  storage,
  sync,
  enqueue,
  notifyTab,
  broadcastState,
  scheduleResetAlarm,
  now = () => Date.now()
}) {
  async function recordPrompt(prompt) {
    return enqueue(async () => {
      const timestamp = prompt.timeStamp || now();
      if (await storage.isDuplicatePrompt(prompt.messageId, timestamp)) {
        const state = await storage.getState();
        await notifyTab(prompt.tabId, state);
        return state;
      }

      const databaseUrl = await storage.getDatabaseUrl();
      if (databaseUrl) {
        try {
          const remoteState = await sync.syncRemoteIncrements(databaseUrl, [
            ...(await storage.getPendingIncrements()),
            toPendingIncrement(prompt)
          ]);
          await storage.clearPendingIncrements();
          const state = await storage.saveState({
            ...remoteState,
            syncStatus: "synced",
            syncError: null
          });
          sync.setCache(state);
          await notifyTab(prompt.tabId, state);
          return state;
        } catch (error) {
          await storage.addPendingIncrement(prompt);
          const localState = await storage.incrementLocal(timestamp, {
            syncStatus: "sync-error",
            syncError: describeError(error)
          });
          await notifyTab(prompt.tabId, localState);
          return localState;
        }
      }

      const state = await storage.incrementLocal(timestamp, { syncStatus: "local", syncError: null });
      await notifyTab(prompt.tabId, state);
      return state;
    });
  }

  async function getDisplayState({ refreshRemote = false } = {}) {
    return enqueue(async () => {
      const databaseUrl = await storage.getDatabaseUrl();
      if (databaseUrl && refreshRemote) {
        const cached = sync.readFreshCache();
        if (cached) return cached;

        try {
          await replayPendingIncrements(databaseUrl);
          const remoteState = await sync.readRemoteCounter(databaseUrl);
          const state = await storage.saveState({
            ...remoteState,
            syncStatus: "synced",
            syncError: null
          });
          sync.setCache(state);
          return state;
        } catch (error) {
          return storage.saveState({
            ...(await storage.getState()),
            syncStatus: "sync-error",
            syncError: describeError(error)
          });
        }
      }

      return storage.saveState(await storage.getState());
    });
  }

  async function saveDatabaseUrl(databaseUrl) {
    const trimmed = String(databaseUrl || "").trim();
    if (!trimmed) throw new Error("Enter a DATABASE_URL, or use Clear to remove the current one.");

    sync.validateDatabaseUrl(trimmed);
    await storage.saveDatabaseUrl(trimmed);
    sync.clearCache();
  }

  async function clearDatabaseUrl() {
    await storage.clearDatabaseUrl();
    await storage.clearPendingIncrements();
    sync.clearCache();
    return storage.saveState({ ...(await storage.getState()), syncStatus: "local", syncError: null });
  }

  async function getDatabaseStatus() {
    return { isSet: Boolean(await storage.getDatabaseUrl()) };
  }

  async function getDebugInfo() {
    const state = normalizeCounterState(await storage.getState(), now());
    return {
      state,
      resetAt: state.windowStartedAt ? state.windowStartedAt + state.windowMs : null,
      databaseUrlSet: Boolean(await storage.getDatabaseUrl()),
      pendingIncrements: (await storage.getPendingIncrements()).length,
      lastSyncError: state.syncError,
      syncMode: state.syncStatus
    };
  }

  async function testDatabase() {
    return enqueue(async () => {
      const databaseUrl = await storage.getDatabaseUrl();
      if (!databaseUrl) throw new Error("DATABASE_URL is not set.");

      sync.validateDatabaseUrl(databaseUrl);
      await sync.ensureRemoteSchema(databaseUrl, { force: true });
      await replayPendingIncrements(databaseUrl);
      const state = await storage.saveState({
        ...(await sync.readRemoteCounter(databaseUrl)),
        syncStatus: "synced",
        syncError: null
      });
      sync.setCache(state);
      return { state };
    });
  }

  async function replayPendingIncrements(databaseUrl) {
    const pending = await storage.getPendingIncrements();
    if (!pending.length) {
      await storage.clearPendingIncrements();
      return null;
    }

    const remoteState = await sync.syncRemoteIncrements(databaseUrl, pending);
    await storage.clearPendingIncrements();
    sync.setCache({ ...remoteState, syncStatus: "synced" });
    return remoteState;
  }

  async function handleResetAlarm(alarm) {
    if (alarm.name !== RESET_ALARM_NAME) return;

    const state = await storage.saveState(await storage.getState());
    await scheduleResetAlarm(state);
    await broadcastState(state);
  }

  return {
    recordPrompt,
    getDisplayState,
    saveDatabaseUrl,
    clearDatabaseUrl,
    getDatabaseStatus,
    getDebugInfo,
    testDatabase,
    handleResetAlarm
  };
}
