const form = document.getElementById("settings-form");
const input = document.getElementById("database-url");
const saveStatus = document.getElementById("save-status");
const testRow = document.getElementById("test-row");
const testButton = document.getElementById("test");
const testStatus = document.getElementById("test-status");

let saveTimer = null;

init();

async function init() {
  const response = await chrome.runtime.sendMessage({ type: "pc:get-database-status" });
  renderDatabaseStatus(Boolean(response?.status?.isSet));
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearSaveTimer();
  testStatus.textContent = "";

  const databaseUrl = input.value.trim();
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

  saveTimer = window.setTimeout(() => {
    renderDatabaseStatus(Boolean(databaseUrl));
  }, 3000);
});

testButton.addEventListener("click", async () => {
  testButton.disabled = true;
  testStatus.textContent = "Testing";

  const response = await chrome.runtime.sendMessage({ type: "pc:test-database" });
  testButton.disabled = false;

  if (response?.ok) {
    testStatus.textContent = "Success";
    return;
  }

  const error = response?.error || "Unknown database test error";
  await navigator.clipboard.writeText(error).catch(() => {});
  testStatus.textContent = "Error - copied";
});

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
