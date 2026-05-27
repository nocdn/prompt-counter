import { DEFAULT_COUNTER_STATE, LIMIT, WINDOW_MS } from "../constants.js";

export function normalizeCounterState(state, now = Date.now()) {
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

export function incrementCounterState(current, now = Date.now(), syncPatch = {}) {
  const normalized = normalizeCounterState(current || DEFAULT_COUNTER_STATE, now);
  const active = isActiveWindow(normalized, now);

  return normalizeCounterState(
    {
      windowStartedAt: active ? normalized.windowStartedAt : now,
      count: active ? normalized.count + 1 : 1,
      updatedAt: now,
      ...syncPatch
    },
    now
  );
}

export function isActiveWindow(state, now = Date.now()) {
  return Number.isFinite(state?.windowStartedAt) && now - state.windowStartedAt < WINDOW_MS;
}

export function getResetAt(state) {
  const normalized = normalizeCounterState(state);
  return normalized.windowStartedAt ? normalized.windowStartedAt + WINDOW_MS : null;
}

export function filterActiveIncrements(increments, now = Date.now()) {
  return (Array.isArray(increments) ? increments : []).filter((increment) => {
    return Number.isFinite(increment?.timeStamp) && now - increment.timeStamp < WINDOW_MS;
  });
}

export function isDuplicatePromptId(recentPromptIds, messageId, now = Date.now()) {
  if (!messageId) return false;
  return filterRecentPromptIds(recentPromptIds, now).some((entry) => entry.messageId === messageId);
}

export function addRecentPromptId(recentPromptIds, messageId, now = Date.now(), limit = 250) {
  const active = filterRecentPromptIds(recentPromptIds, now);
  if (!messageId || active.some((entry) => entry.messageId === messageId)) return active;
  active.push({ messageId, timeStamp: now });
  return active.slice(-limit);
}

export function filterRecentPromptIds(recentPromptIds, now = Date.now()) {
  return (Array.isArray(recentPromptIds) ? recentPromptIds : []).filter((entry) => {
    return (
      typeof entry?.messageId === "string" && Number.isFinite(entry?.timeStamp) && now - entry.timeStamp < WINDOW_MS
    );
  });
}

export function toPendingIncrement(prompt) {
  return {
    messageId: prompt?.messageId || null,
    timeStamp: Number.isFinite(prompt?.timeStamp) ? prompt.timeStamp : Date.now()
  };
}
