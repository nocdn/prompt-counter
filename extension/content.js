(() => {
  // src/constants.js
  var WINDOW_MS = 3 * 60 * 60 * 1e3;
  var LIMIT = 160;
  var REMOTE_REFRESH_MS = 60 * 1e3;

  // src/content.js
  var COUNTER_ID = "chatgpt-prompt-counter-inline";
  var counterEl = null;
  var latestState = null;
  var expiryTimer = null;
  var lastRenderedText = null;
  var lastRenderedTitle = null;
  var lastRemoteRefreshAt = 0;
  install();
  function install() {
    ensureCounter();
    requestState({ refreshRemote: true });
    chrome.runtime.onMessage.addListener((message) => {
      if (message?.type === "pc:state") {
        renderState(message.state);
      }
    });
    window.setInterval(ensureCounter, 1e3);
    window.setInterval(() => requestState({ refreshRemote: shouldRefreshRemote() }), 3e4);
    window.addEventListener("pageshow", () => {
      ensureCounter();
      requestState({ refreshRemote: true });
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        ensureCounter();
        requestState({ refreshRemote: true });
      }
    });
  }
  function ensureCounter() {
    const parent = findHeaderActions();
    if (!parent) return;
    const existing = document.getElementById(COUNTER_ID);
    if (existing) counterEl = existing;
    if (!counterEl) {
      counterEl = document.createElement("span");
      counterEl.id = COUNTER_ID;
      counterEl.setAttribute("aria-label", "ChatGPT prompts used in this three hour window");
      counterEl.title = "ChatGPT prompts used in this three hour window";
      counterEl.textContent = `0/${LIMIT}`;
    }
    if (counterEl.parentElement !== parent || parent.firstElementChild !== counterEl) {
      parent.insertBefore(counterEl, parent.firstElementChild);
    }
    renderState(latestState);
  }
  function findHeaderActions() {
    return document.getElementById("conversation-header-actions") || document.querySelector('[data-testid="thread-header-right-actions"]') || document.querySelector('[data-testid="thread-header-right-actions-container"]');
  }
  async function requestState({ refreshRemote = false } = {}) {
    if (refreshRemote) lastRemoteRefreshAt = Date.now();
    try {
      const response = await chrome.runtime.sendMessage({ type: "pc:get-state", refreshRemote });
      if (response?.ok) renderState(response.state);
    } catch {
      renderState(latestState);
    }
  }
  function shouldRefreshRemote() {
    const now = Date.now();
    if (now - lastRemoteRefreshAt < 6e4) return false;
    lastRemoteRefreshAt = now;
    return true;
  }
  function renderState(state) {
    latestState = normalizeState(state);
    if (!counterEl) return;
    const nextText = `${latestState.count}/${latestState.limit}`;
    if (lastRenderedText !== nextText || counterEl.textContent !== nextText) {
      counterEl.textContent = nextText;
      lastRenderedText = nextText;
    }
    let nextTitle;
    if (latestState.windowStartedAt) {
      const resetAt = new Date(latestState.windowStartedAt + latestState.windowMs);
      nextTitle = `ChatGPT prompts used in this three hour window. Resets at ${resetAt.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
      })}.`;
    } else {
      nextTitle = "No active three hour ChatGPT prompt window.";
    }
    if (lastRenderedTitle !== nextTitle || counterEl.title !== nextTitle) {
      counterEl.title = nextTitle;
      lastRenderedTitle = nextTitle;
    }
    scheduleExpiry(latestState);
  }
  function normalizeState(state) {
    const started = Number.isFinite(state?.windowStartedAt) ? state.windowStartedAt : null;
    const windowMs = Number.isFinite(state?.windowMs) ? state.windowMs : WINDOW_MS;
    const active = started && Date.now() - started < windowMs;
    return {
      windowStartedAt: active ? started : null,
      count: active ? Math.max(0, Number(state?.count || 0)) : 0,
      limit: Number(state?.limit || LIMIT),
      windowMs
    };
  }
  function scheduleExpiry(state) {
    if (expiryTimer) {
      window.clearTimeout(expiryTimer);
      expiryTimer = null;
    }
    if (!state.windowStartedAt) return;
    const msUntilReset = state.windowStartedAt + state.windowMs - Date.now();
    if (msUntilReset <= 0) {
      requestState();
      return;
    }
    expiryTimer = window.setTimeout(requestState, Math.min(msUntilReset + 250, 2147483647));
  }
})();
