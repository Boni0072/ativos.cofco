import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import { registerPushToken } from "@/lib/pushNotifications";
import { Button } from "@/components/ui/button";

function isInstalledPwa() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export default function PushNotificationPrompt() {
  const { user } = useAuth();
  const [installed, setInstalled] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const storageKey = user?.uid ? `push-enabled:${user.uid}` : "";

  useEffect(() => {
    const updateInstalledState = () => setInstalled(isInstalledPwa());
    const mediaQuery = window.matchMedia("(display-mode: standalone)");
    updateInstalledState();
    mediaQuery.addEventListener("change", updateInstalledState);
    window.addEventListener("appinstalled", updateInstalledState);
    return () => {
      mediaQuery.removeEventListener("change", updateInstalledState);
      window.removeEventListener("appinstalled", updateInstalledState);
    };
  }, []);

  useEffect(() => {
    setEnabled(Boolean(storageKey && localStorage.getItem(storageKey) === "true"));
  }, [storageKey]);

  if (
    import.meta.env.DEV ||
    !installed ||
    !storageKey ||
    enabled ||
    typeof Notification === "undefined"
  ) {
    return null;
  }

  const permission = Notification.permission;
  if (permission === "granted" && enabled) return null;

  const handleEnable = async () => {
    setBusy(true);
    try {
      const result = await Notification.requestPermission();
      if (result !== "granted") {
        toast.info(
          result === "denied"
            ? "Permita notificações nas configurações do navegador."
            : "A permissão para notificações não foi concedida.",
        );
        return;
      }

      await registerPushToken();
      localStorage.setItem(storageKey, "true");
      setEnabled(true);
      toast.success("Notificações ativadas neste dispositivo.");
    } catch (error) {
      console.error("Falha ao ativar notificações push.", error);
      toast.error(
        error instanceof Error
          ? error.message
          : "Não foi possível ativar as notificações.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="mx-6 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-orange-200 bg-orange-50 p-4">
      <div className="flex items-start gap-3">
        <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-orange-600" />
        <div>
          <p className="font-semibold text-slate-800">
            Receba notificações mesmo com o aplicativo fechado
          </p>
          <p className="text-sm text-slate-600">
            Autorize as notificações para receber atualizações de aprovações e
            inventários neste dispositivo.
          </p>
        </div>
      </div>
      <Button onClick={handleEnable} disabled={busy || permission === "denied"}>
        {busy ? "Ativando..." : "Ativar notificações"}
      </Button>
    </aside>
  );
}
