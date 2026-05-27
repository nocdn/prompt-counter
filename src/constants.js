export const WINDOW_MS = 3 * 60 * 60 * 1000;
export const LIMIT = 160;
export const STORAGE_KEYS = {
  counterState: "counterState",
  databaseUrl: "databaseUrl"
};

export const DEFAULT_COUNTER_STATE = {
  windowStartedAt: null,
  count: 0,
  updatedAt: null,
  syncStatus: "local",
  syncError: null
};
