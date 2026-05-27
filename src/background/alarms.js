import { RESET_ALARM_NAME } from "../constants.js";
import { getResetAt, normalizeCounterState } from "./counter-state.js";

export async function scheduleResetAlarm(chromeApi, state) {
  if (!chromeApi.alarms) return;

  const resetAt = getResetAt(state);
  if (!resetAt) {
    await chromeApi.alarms.clear(RESET_ALARM_NAME);
    return;
  }

  await chromeApi.alarms.create(RESET_ALARM_NAME, { when: resetAt + 250 });
}

export function registerResetAlarm(chromeApi, { getState, saveState, broadcastState }) {
  if (!chromeApi.alarms) return;

  chromeApi.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== RESET_ALARM_NAME) return;

    (async () => {
      const state = normalizeCounterState(await getState());
      await saveState(state);
      await scheduleResetAlarm(chromeApi, state);
      await broadcastState(state);
    })().catch(() => {});
  });
}
