import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { toast } from "sonner";

export type CurrencyCode = "BRL" | "EUR" | "USD" | "CNY";

export interface CurrencySettings {
  displayCurrency: CurrencyCode;
  exchangeRates: Record<Exclude<CurrencyCode, "BRL">, number>;
  bcbUrl: string;
  ratesUpdatedAt: string;
}

const DEFAULT_CURRENCY_SETTINGS: CurrencySettings = {
  displayCurrency: "BRL",
  exchangeRates: { EUR: 0, USD: 0, CNY: 0 },
  bcbUrl: "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/",
  ratesUpdatedAt: "",
};

interface CurrencyContextValue {
  settings: CurrencySettings;
  formatCurrency: (value: number, compact?: boolean) => string;
  updateDisplayCurrency: (currency: CurrencyCode) => Promise<void>;
}

const CurrencyContext = createContext<CurrencyContextValue | undefined>(undefined);

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState(DEFAULT_CURRENCY_SETTINGS);

  useEffect(() => {
    const settingsRef = doc(db, "system_settings", "currency");
    const unsubscribe = onSnapshot(
      settingsRef,
      snapshot => {
        if (!snapshot.exists()) {
          setSettings(DEFAULT_CURRENCY_SETTINGS);
          return;
        }

        const data = snapshot.data();
        const exchangeRates = {
          EUR: Number(data.exchangeRates?.EUR) > 0 ? Number(data.exchangeRates.EUR) : 0,
          USD: Number(data.exchangeRates?.USD) > 0 ? Number(data.exchangeRates.USD) : 0,
          CNY: Number(data.exchangeRates?.CNY) > 0 ? Number(data.exchangeRates.CNY) : 0,
        };
        const requestedCurrency = data.displayCurrency as CurrencyCode;
        const displayCurrency = requestedCurrency === "BRL"
          || (requestedCurrency in exchangeRates && exchangeRates[requestedCurrency as keyof typeof exchangeRates] > 0)
          ? requestedCurrency
          : "BRL";

        setSettings({
          displayCurrency,
          exchangeRates,
          bcbUrl: typeof data.bcbUrl === "string" ? data.bcbUrl : DEFAULT_CURRENCY_SETTINGS.bcbUrl,
          ratesUpdatedAt: typeof data.ratesUpdatedAt === "string" ? data.ratesUpdatedAt : "",
        });
      },
      error => {
        console.error("Erro ao carregar configuração de moedas:", error);
        toast.error("Não foi possível carregar a configuração de moedas. Os valores serão exibidos em reais.");
      }
    );

    return () => unsubscribe();
  }, []);

  const formatCurrency = useCallback((value: number, compact = false) => {
    const rate = settings.displayCurrency === "BRL"
      ? 1
      : settings.exchangeRates[settings.displayCurrency];
    const convertedValue = Number(value) / rate;

    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: settings.displayCurrency,
      ...(compact ? { notation: "compact" as const } : {}),
    }).format(convertedValue);
  }, [settings]);

  const updateDisplayCurrency = useCallback(async (currency: CurrencyCode) => {
    if (currency !== "BRL" && settings.exchangeRates[currency] <= 0) {
      throw new Error("Cadastre a taxa de conversão dessa moeda antes de selecioná-la.");
    }
    if (currency === settings.displayCurrency) return;

    await setDoc(doc(db, "system_settings", "currency"), {
      displayCurrency: currency,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
  }, [settings]);

  const contextValue = useMemo(
    () => ({ settings, formatCurrency, updateDisplayCurrency }),
    [settings, formatCurrency, updateDisplayCurrency]
  );

  return (
    <CurrencyContext.Provider value={contextValue}>
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency() {
  const context = useContext(CurrencyContext);
  if (!context) {
    throw new Error("useCurrency must be used within CurrencyProvider");
  }
  return context;
}
