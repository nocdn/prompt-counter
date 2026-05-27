const form = document.getElementById("settings-form");
const input = document.getElementById("database-url");
const saveStatus = document.getElementById("save-status");
const testRow = document.getElementById("test-row");
const testButton = document.getElementById("test");
const clearButton = document.getElementById("clear");
const testStatus = document.getElementById("test-status");
const debugCount = document.getElementById("debug-count");
const debugReset = document.getElementById("debug-reset");
const debugSync = document.getElementById("debug-sync");
const debugPending = document.getElementById("debug-pending");
const debugError = document.getElementById("debug-error");

let saveTimer = null;

init();

async function init() {
  const response = await chrome.runtime.sendMessage({ type: "pc:get-database-status" });
  renderDatabaseStatus(Boolean(response?.status?.isSet));
  await refreshDebug();
  window.setInterval(refreshDebug, 3000);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearSaveTimer();
  testStatus.textContent = "";

  const databaseUrl = input.value.trim();
  if (!databaseUrl) {
    saveStatus.textContent = "Enter a URL";
    return;
  }

  const response = await chrome.runtime.sendMessage({
    type: "pc:save-database-url",
    databaseUrl
  });

  if (!response?.ok) {
    saveStatus.textContent = response?.error || "Error";
    renderTestRow(false);
    return;
  }

  saveStatus.textContent = "Saved successfully";
  input.value = "";
  renderTestRow(Boolean(databaseUrl));
  await refreshDebug();

  saveTimer = window.setTimeout(() => {
    renderDatabaseStatus(Boolean(databaseUrl));
  }, 3000);
});

testButton.addEventListener("click", async () => {
  testButton.disabled = true;
  clearButton.disabled = true;
  testStatus.textContent = "Testing";

  const response = await chrome.runtime.sendMessage({ type: "pc:test-database" });
  testButton.disabled = false;
  clearButton.disabled = false;

  if (response?.ok) {
    testStatus.textContent = "Success";
    await refreshDebug();
    return;
  }

  const error = response?.error || "Unknown database test error";
  await navigator.clipboard.writeText(error).catch(() => {});
  testStatus.textContent = "Error - copied";
});

clearButton.addEventListener("click", async () => {
  clearSaveTimer();
  testStatus.textContent = "";
  const response = await chrome.runtime.sendMessage({ type: "pc:clear-database-url" });
  if (!response?.ok) {
    saveStatus.textContent = response?.error || "Error";
    return;
  }
  input.value = "";
  renderDatabaseStatus(false);
  await refreshDebug();
});

async function refreshDebug() {
  const response = await chrome.runtime.sendMessage({ type: "pc:get-debug-info" });
  if (!response?.ok || !response.debug) return;

  const { state, resetAt, syncMode, pendingIncrements, lastSyncError } = response.debug;
  debugCount.textContent = `${state.count}/${state.limit}`;
  debugReset.textContent = resetAt
    ? new Date(resetAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "None";
  debugSync.textContent = syncMode || "local";
  debugPending.textContent = String(pendingIncrements || 0);
  debugError.textContent = lastSyncError || "None";
}

function renderDatabaseStatus(isSet) {
  clearSaveTimer();
  saveStatus.textContent = isSet ? "Set" : "Not set";
  renderTestRow(isSet);
}

function renderTestRow(isSet) {
  testRow.hidden = !isSet;
}

function clearSaveTimer() {
  if (saveTimer) {
    window.clearTimeout(saveTimer);
    saveTimer = null;
  }
}
