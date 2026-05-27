(() => {
  // src/constants.js
  var WINDOW_MS = 3 * 60 * 60 * 1e3;
  var LIMIT = 160;

  // src/content.js
  var COUNTER_ID = "chatgpt-prompt-counter-inline";
  var counterEl = null;
  var latestState = null;
  var expiryTimer = null;
  install();
  function install() {
    ensureCounter();
    requestState();
    const observer = new MutationObserver(() => ensureCounter());
    observer.observe(document.documentElement, { childList: true, subtree: true });
    chrome.runtime.onMessage.addListener((message) => {
      if (message?.type === "pc:state") {
        renderState(message.state);
      }
    });
    window.setInterval(requestState, 3e4);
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
    return document.getElementById("conversation-header-actions");
  }
  async function requestState() {
    try {
      const response = await chrome.runtime.sendMessage({ type: "pc:get-state" });
      if (response?.ok) renderState(response.state);
    } catch {
      renderState(latestState);
    }
  }
  function renderState(state) {
    latestState = normalizeState(state);
    if (!counterEl) return;
    counterEl.textContent = `${latestState.count}/${latestState.limit}`;
    if (latestState.windowStartedAt) {
      const resetAt = new Date(latestState.windowStartedAt + latestState.windowMs);
      counterEl.title = `ChatGPT prompts used in this three hour window. Resets at ${resetAt.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
      })}.`;
    } else {
      counterEl.title = "No active three hour ChatGPT prompt window.";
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
