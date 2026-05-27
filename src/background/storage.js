import { DEFAULT_COUNTER_STATE, RECENT_MESSAGE_LIMIT, STORAGE_KEYS } from "../constants.js";
import {
  addRecentPromptId,
  filterActiveIncrements,
  incrementCounterState,
  isDuplicatePromptId,
  normalizeCounterState,
  toPendingIncrement
} from "./counter-state.js";

export function createStorageAdapter(chromeApi, { onStateSaved } = {}) {
  async function ensureAccess() {
    const access = { accessLevel: "TRUSTED_CONTEXTS" };
    if (chromeApi.storage.local.setAccessLevel) await chromeApi.storage.local.setAccessLevel(access);
    if (chromeApi.storage.session?.setAccessLevel) await chromeApi.storage.session.setAccessLevel(access);
  }

  async function ensureCounterState() {
    const { counterState } = await chromeApi.storage.local.get(STORAGE_KEYS.counterState);
    if (!counterState) {
      await saveState(DEFAULT_COUNTER_STATE);
    }
  }

  async function getState() {
    const { counterState } = await chromeApi.storage.local.get(STORAGE_KEYS.counterState);
    return normalizeCounterState(counterState || DEFAULT_COUNTER_STATE);
  }

  async function saveState(state) {
    const normalized = normalizeCounterState(state);
    await chromeApi.storage.local.set({ [STORAGE_KEYS.counterState]: normalized });
    await onStateSaved?.(normalized);
    return normalized;
  }

  async function incrementLocal(now, syncPatch) {
    return saveState(incrementCounterState(await getState(), now, syncPatch));
  }

  async function getDatabaseUrl() {
    const { databaseUrl } = await chromeApi.storage.local.get(STORAGE_KEYS.databaseUrl);
    return typeof databaseUrl === "string" && databaseUrl.trim() ? databaseUrl.trim() : "";
  }

  async function saveDatabaseUrl(databaseUrl) {
    await chromeApi.storage.local.set({ [STORAGE_KEYS.databaseUrl]: databaseUrl });
  }

  async function clearDatabaseUrl() {
    await chromeApi.storage.local.remove(STORAGE_KEYS.databaseUrl);
  }

  async function isDuplicatePrompt(messageId, now) {
    if (!messageId) return false;

    const recent = await getRecentPromptIds();
    if (isDuplicatePromptId(recent, messageId, now)) return true;

    await chromeApi.storage.local.set({
      [STORAGE_KEYS.recentPromptIds]: addRecentPromptId(recent, messageId, now, RECENT_MESSAGE_LIMIT)
    });
    return false;
  }

  async function getRecentPromptIds() {
    const { recentPromptIds } = await chromeApi.storage.local.get(STORAGE_KEYS.recentPromptIds);
    return Array.isArray(recentPromptIds) ? recentPromptIds : [];
  }

  async function addPendingIncrement(prompt) {
    const pending = await getPendingIncrements();
    pending.push(toPendingIncrement(prompt));
    await chromeApi.storage.local.set({
      [STORAGE_KEYS.pendingIncrements]: pending.slice(-RECENT_MESSAGE_LIMIT)
    });
  }

  async function getPendingIncrements() {
    const { pendingIncrements } = await chromeApi.storage.local.get(STORAGE_KEYS.pendingIncrements);
    return filterActiveIncrements(Array.isArray(pendingIncrements) ? pendingIncrements : []);
  }

  async function clearPendingIncrements() {
    await chromeApi.storage.local.remove(STORAGE_KEYS.pendingIncrements);
  }

  return {
    ensureAccess,
    ensureCounterState,
    getState,
    saveState,
    incrementLocal,
    getDatabaseUrl,
    saveDatabaseUrl,
    clearDatabaseUrl,
    isDuplicatePrompt,
    addPendingIncrement,
    getPendingIncrements,
    clearPendingIncrements
  };
}
