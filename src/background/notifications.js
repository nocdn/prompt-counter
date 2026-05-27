export async function notifyTab(chromeApi, tabId, state) {
  if (!Number.isInteger(tabId) || tabId < 0) return;
  await chromeApi.tabs.sendMessage(tabId, { type: "pc:state", state }).catch(() => {});
}

export async function broadcastState(chromeApi, state) {
  const tabs = await chromeApi.tabs
    .query({ url: ["https://chatgpt.com/*", "https://chat.openai.com/*"] })
    .catch(() => []);

  await Promise.all(tabs.map((tab) => notifyTab(chromeApi, tab.id, state)));
}
