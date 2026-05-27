import { createCounterController } from "./controller.js";
import { describeError } from "./errors.js";
import { broadcastState, notifyTab } from "./notifications.js";
import { createPromiseQueue } from "./queue.js";
import { promptRequestUrls, readPromptSignal } from "./request-detection.js";
import { createStorageAdapter } from "./storage.js";
import { createSyncAdapter } from "./sync.js";
import { registerMessageHandlers } from "./messages.js";
import { registerResetAlarm, scheduleResetAlarm } from "./alarms.js";

export function setupBackground(chromeApi = chrome) {
  const pendingPrompts = new Map();
  const enqueue = createPromiseQueue();
  const storage = createStorageAdapter(chromeApi, {
    onStateSaved: (state) => scheduleResetAlarm(chromeApi, state)
  });
  const sync = createSyncAdapter();
  const controller = createCounterController({
    storage,
    sync,
    enqueue,
    notifyTab: (tabId, state) => notifyTab(chromeApi, tabId, state),
    broadcastState: (state) => broadcastState(chromeApi, state),
    scheduleResetAlarm: (state) => scheduleResetAlarm(chromeApi, state)
  });

  storage.ensureAccess().catch(() => {});
  storage.ensureCounterState().catch(() => {});

  chromeApi.runtime.onInstalled.addListener(() => {
    storage.ensureAccess().catch(() => {});
    storage.ensureCounterState().catch(() => {});
  });

  chromeApi.runtime.onStartup.addListener(() => {
    storage.ensureAccess().catch(() => {});
    storage.ensureCounterState().catch(() => {});
  });

  chromeApi.webRequest.onBeforeRequest.addListener(
    (details) => {
      const prompt = readPromptSignal(details);
      if (!prompt) return;

      const pending = {
        tabId: details.tabId,
        timeStamp: details.timeStamp || Date.now(),
        messageId: prompt.messageId,
        model: prompt.model
      };

      pendingPrompts.set(details.requestId, pending);
      chromeApi.storage.session.set({ [pendingRequestKey(details.requestId)]: pending }).catch(() => {});
    },
    { urls: promptRequestUrls, types: ["xmlhttprequest"] },
    ["requestBody"]
  );

  chromeApi.webRequest.onCompleted.addListener(
    (details) => {
      handleCompletedRequest(chromeApi, pendingPrompts, controller, details).catch((error) => {
        console.warn("Failed to record ChatGPT prompt", describeError(error));
      });
    },
    { urls: promptRequestUrls, types: ["xmlhttprequest"] }
  );

  chromeApi.webRequest.onErrorOccurred.addListener(
    (details) => {
      pendingPrompts.delete(details.requestId);
      chromeApi.storage.session.remove(pendingRequestKey(details.requestId)).catch(() => {});
    },
    { urls: promptRequestUrls, types: ["xmlhttprequest"] }
  );

  registerMessageHandlers(chromeApi, controller);
  registerResetAlarm(chromeApi, {
    getState: storage.getState,
    saveState: storage.saveState,
    broadcastState: (state) => broadcastState(chromeApi, state)
  });
}

async function handleCompletedRequest(chromeApi, pendingPrompts, controller, details) {
  const pending = await takePendingPrompt(chromeApi, pendingPrompts, details.requestId);
  if (!pending) return;
  if (details.statusCode < 200 || details.statusCode >= 300) return;
  await controller.recordPrompt(pending);
}

async function takePendingPrompt(chromeApi, pendingPrompts, requestId) {
  const fromMemory = pendingPrompts.get(requestId);
  pendingPrompts.delete(requestId);

  const key = pendingRequestKey(requestId);
  const fromSession = fromMemory ? null : (await chromeApi.storage.session.get(key))[key];
  await chromeApi.storage.session.remove(key);
  return fromMemory || fromSession || null;
}

function pendingRequestKey(requestId) {
  return `pendingRequest:${requestId}`;
}
