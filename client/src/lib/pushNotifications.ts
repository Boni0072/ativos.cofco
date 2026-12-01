import { getToken, isSupported, getMessaging, deleteToken } from "firebase/messaging";
import { httpsCallable } from "firebase/functions";
import { app, auth, functions } from "@/lib/firebase";

const registerToken = httpsCallable<{ token: string }, { registered: boolean }>(
  functions,
  "registerPushToken",
);
const unregisterToken = httpsCallable<
  { token: string },
  { unregistered: boolean }
>(functions, "unregisterPushToken");

async function getMessagingToken() {
  if (import.meta.env.DEV) {
    throw new Error("O envio de FCM real está desativado no ambiente de emuladores.");
  }
  if (!auth.currentUser) {
    throw new Error("Faça login antes de ativar as notificações.");
  }
  if (!("serviceWorker" in navigator) || !(await isSupported())) {
    throw new Error("Este navegador não oferece suporte a notificações push.");
  }

  const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
  if (!vapidKey) {
    throw new Error("A chave pública VAPID não está configurada.");
  }

  const serviceWorkerRegistration =
    (await navigator.serviceWorker.getRegistration("/")) ??
    (await navigator.serviceWorker.register("/sw.js"));
  const messaging = getMessaging(app);
  const token = await getToken(messaging, {
    vapidKey,
    serviceWorkerRegistration,
  });
  if (!token) {
    throw new Error("O Firebase não retornou um token para este dispositivo.");
  }

  return { messaging, token };
}

export async function registerPushToken() {
  const { token } = await getMessagingToken();
  await registerToken({ token });
}

export async function unregisterPushToken() {
  if (import.meta.env.DEV || !auth.currentUser) return;
  const uid = auth.currentUser.uid;
  if (
    !("serviceWorker" in navigator) ||
    typeof Notification === "undefined" ||
    Notification.permission !== "granted" ||
    !(await isSupported())
  ) {
    return;
  }

  const { messaging, token } = await getMessagingToken();
  await unregisterToken({ token });
  await deleteToken(messaging);
  localStorage.removeItem(`push-enabled:${uid}`);
}
