import { NotificationsService } from "../services/misc.service";
import { unbase64 } from "./mls/encoding";

export const pushSupported = () =>
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  "PushManager" in window;

async function subscription() {
  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  return {
    registration,
    current: await registration.pushManager.getSubscription(),
  };
}

export async function pushEnabled() {
  if (!pushSupported()) return false;
  return !!(await subscription()).current;
}

export async function enablePush() {
  const { publicKey } = await NotificationsService.vapidKey();
  if (!publicKey) {
    throw new Error("Push notifications are not configured on the server");
  }
  if ((await Notification.requestPermission()) !== "granted") {
    throw new Error("Notification permission was not granted");
  }
  const { registration } = await subscription();
  const base64 = publicKey.replace(/-/g, "+").replace(/_/g, "/");
  const created = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: unbase64(
      base64.padEnd(Math.ceil(base64.length / 4) * 4, "="),
    ),
  });
  const { endpoint, keys } = created.toJSON();
  await NotificationsService.subscribe({
    endpoint: endpoint!,
    p256dh: keys!.p256dh,
    auth: keys!.auth,
  });
}

export async function disablePush() {
  const { current } = await subscription();
  if (!current) return;
  await NotificationsService.unsubscribe(current.endpoint);
  await current.unsubscribe();
}
