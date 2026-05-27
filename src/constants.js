export const WINDOW_MS = 3 * 60 * 60 * 1000;
export const LIMIT = 160;
export const STORAGE_KEYS = {
  counterState: "counterState",
  databaseUrl: "databaseUrl",
  pendingIncrements: "pendingIncrements",
  recentPromptIds: "recentPromptIds"
};

export const DEFAULT_COUNTER_STATE = {
  windowStartedAt: null,
  count: 0,
  updatedAt: null,
  syncStatus: "local",
  syncError: null
};

export const REMOTE_REFRESH_MS = 60 * 1000;
export const RECENT_MESSAGE_LIMIT = 250;
export const RESET_ALARM_NAME = "chatgpt-prompt-counter-reset";
export const SCHEMA_VERSION = 1;
