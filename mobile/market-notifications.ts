import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { alertSoundFor, type MarketAlert } from "./alert-policy";

const BUY_CHANNEL = "market-buy-v1";
const SELL_CHANNEL = "market-sell-v1";
const BUY_SOUND = "buy_alert.wav";
const SELL_SOUND = "sell_alert.wav";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Creates separate Android channels. Android channel sound is immutable after creation. */
export async function configureMarketNotificationChannels(): Promise<void> {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(BUY_CHANNEL, {
    name: "فرصت‌های خرید",
    description: "هشدارهای تأییدشده فرصت خرید",
    importance: Notifications.AndroidImportance.HIGH,
    sound: BUY_SOUND,
    vibrationPattern: [0, 180, 90, 180],
    lightColor: "#16A34A",
  });
  await Notifications.setNotificationChannelAsync(SELL_CHANNEL, {
    name: "هشدارهای فروش",
    description: "هشدارهای خروج یا افزایش ریسک",
    importance: Notifications.AndroidImportance.HIGH,
    sound: SELL_SOUND,
    vibrationPattern: [0, 350, 120, 350],
    lightColor: "#DC2626",
  });
}

/** Ask permission only after the user enables alerts in Settings. */
export async function requestMarketNotificationPermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.granted;
}

/** Local notification delivery; server push for terminated/background operation is a later phase. */
export async function notifyMarketAlert(alert: MarketAlert): Promise<string | null> {
  const permissions = await Notifications.getPermissionsAsync();
  if (!permissions.granted) return null;
  await configureMarketNotificationChannels();
  const isBuy = alert.kind === "buy";
  const channelId = isBuy ? BUY_CHANNEL : SELL_CHANNEL;
  const sound = alertSoundFor(alert.kind) === "buy-opportunity" ? BUY_SOUND : SELL_SOUND;
  return Notifications.scheduleNotificationAsync({
    content: {
      title: alert.title,
      body: alert.body,
      sound,
      data: {
        alertId: alert.id,
        symbol: alert.symbol,
        kind: alert.kind,
        evidenceKey: alert.evidenceKey,
        sourceTimestamp: alert.sourceTimestamp,
      },
    },
    trigger: Platform.OS === "android"
      ? { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 1, channelId }
      : null,
  });
}
