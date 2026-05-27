import { describeError } from "./errors.js";

export function registerMessageHandlers(chromeApi, controller) {
  chromeApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message.type !== "string") return false;

    const handler = getHandler(message, controller);
    if (!handler) return false;

    handler()
      .then((payload) => sendResponse({ ok: true, ...payload }))
      .catch((error) => sendResponse({ ok: false, error: describeError(error) }));
    return true;
  });
}

function getHandler(message, controller) {
  if (message.type === "pc:get-state") {
    return async () => ({ state: await controller.getDisplayState({ refreshRemote: Boolean(message.refreshRemote) }) });
  }

  if (message.type === "pc:save-database-url") {
    return async () => {
      await controller.saveDatabaseUrl(message.databaseUrl);
      return {};
    };
  }

  if (message.type === "pc:clear-database-url") {
    return async () => {
      await controller.clearDatabaseUrl();
      return {};
    };
  }

  if (message.type === "pc:get-database-status") {
    return async () => ({ status: await controller.getDatabaseStatus() });
  }

  if (message.type === "pc:get-debug-info") {
    return async () => ({ debug: await controller.getDebugInfo() });
  }

  if (message.type === "pc:test-database") {
    return async () => ({ result: await controller.testDatabase() });
  }

  return null;
}
