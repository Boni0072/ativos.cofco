import { useEffect, useState } from "react";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/firebase";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { CurrencyCode, CurrencySettings } from "@/contexts/CurrencyContext";

const CURRENCY_OPTIONS: { code: CurrencyCode; label: string }[] = [
  { code: "BRL", label: "Real (BRL)" },
  { code: "EUR", label: "Euro (EUR)" },
  { code: "USD", label: "Dólar (USD)" },
  { code: "CNY", label: "Renminbi (RMB/CNY)" },
];

const DEFAULT_BCB_URL = "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/";
const SETTINGS_REF = doc(db, "system_settings", "currency");

type ExchangeRateInputs = Record<Exclude<CurrencyCode, "BRL">, string>;

function parseExchangeRate(value: string): number | undefined {
  const trimmed = value.trim().replace(/\s/g, "");
  const normalized = trimmed.includes(",") ? trimmed.replace(/\./g, "").replace(",", ".") : trimmed;
  if (!normalized) return 0;
  const rate = Number(normalized);
  return Number.isFinite(rate) && rate > 0 ? rate : undefined;
}

function parseRateInputs(rates: ExchangeRateInputs) {
  const parsed = {
    EUR: parseExchangeRate(rates.EUR),
    USD: parseExchangeRate(rates.USD),
    CNY: parseExchangeRate(rates.CNY),
  };
  if (Object.values(parsed).some(rate => rate === undefined)) {
    throw new Error("Informe taxas válidas maiores que zero ou deixe o campo vazio.");
  }
  if (parsed.EUR === undefined || parsed.USD === undefined || parsed.CNY === undefined) {
    throw new Error("Informe taxas válidas maiores que zero ou deixe o campo vazio.");
  }
  return { EUR: parsed.EUR, USD: parsed.USD, CNY: parsed.CNY };
}

function formatRateInput(rate: unknown): string {
  const value = Number(rate);
  return Number.isFinite(value) && value > 0 ? String(value) : "";
}

async function fetchBcbSellRate(bcbUrl: string, currency: "EUR" | "USD") {
  const baseUrl = new URL(bcbUrl);
  if (baseUrl.protocol !== "https:" && baseUrl.protocol !== "http:") {
    throw new Error("A URL da API do Banco Central deve usar HTTP ou HTTPS.");
  }

  const base = baseUrl.toString().replace(/\/+$/, "");
  for (let daysAgo = 0; daysAgo < 8; daysAgo += 1) {
    const date = new Date();
    date.setDate(date.getDate() - daysAgo);
    const dateParam = `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}-${date.getFullYear()}`;
    const endpoint = new URL(`${base}/CotacaoMoedaDia(moeda=@moeda,dataCotacao=@dataCotacao)`);
    endpoint.searchParams.set("@moeda", `'${currency}'`);
    endpoint.searchParams.set("@dataCotacao", `'${dateParam}'`);
    endpoint.searchParams.set("$top", "1");
    endpoint.searchParams.set("$orderby", "dataHoraCotacao desc");
    endpoint.searchParams.set("$format", "json");

    const response = await fetch(endpoint.toString());
    if (!response.ok) {
      throw new Error(`O Banco Central respondeu com erro HTTP ${response.status}.`);
    }

    const result = await response.json() as { value?: Array<{ cotacaoVenda?: number; dataHoraCotacao?: string }> };
    const quote = result.value?.[0];
    if (quote && Number(quote.cotacaoVenda) > 0) {
      return {
        rate: Number(quote.cotacaoVenda),
        updatedAt: quote.dataHoraCotacao || dateParam,
      };
    }
  }

  throw new Error(`Não foi encontrada uma cotação recente de ${currency} no Banco Central.`);
}

export default function CurrencySettingsTab() {
  const [displayCurrency, setDisplayCurrency] = useState<CurrencyCode>("BRL");
  const [exchangeRates, setExchangeRates] = useState<ExchangeRateInputs>({ EUR: "", USD: "", CNY: "" });
  const [bcbUrl, setBcbUrl] = useState(DEFAULT_BCB_URL);
  const [ratesUpdatedAt, setRatesUpdatedAt] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isFetching, setIsFetching] = useState(false);

  useEffect(() => onSnapshot(
    SETTINGS_REF,
    snapshot => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        const rates = data.exchangeRates || {};
        const requestedCurrency = CURRENCY_OPTIONS.find(option => option.code === data.displayCurrency)?.code || "BRL";
        const hasRequestedRate = requestedCurrency === "BRL" || Number(rates[requestedCurrency]) > 0;
        setDisplayCurrency(hasRequestedRate ? requestedCurrency : "BRL");
        setExchangeRates({
          EUR: formatRateInput(rates.EUR),
          USD: formatRateInput(rates.USD),
          CNY: formatRateInput(rates.CNY),
        });
        setBcbUrl(typeof data.bcbUrl === "string" ? data.bcbUrl : DEFAULT_BCB_URL);
        setRatesUpdatedAt(typeof data.ratesUpdatedAt === "string" ? data.ratesUpdatedAt : "");
      }
      setIsLoading(false);
    },
    error => {
      console.error("Erro ao carregar configuração de moedas:", error);
      toast.error("Não foi possível carregar a configuração de moedas.");
      setIsLoading(false);
    }
  ), []);

  const saveSettings = async (
    rates: CurrencySettings["exchangeRates"],
    updatedAt = ratesUpdatedAt
  ) => {
    const settings: CurrencySettings = {
      displayCurrency,
      exchangeRates: rates,
      bcbUrl: bcbUrl.trim(),
      ratesUpdatedAt: updatedAt,
    };
    await setDoc(SETTINGS_REF, {
      ...settings,
      baseCurrency: "BRL",
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    setRatesUpdatedAt(updatedAt);
  };

  const handleSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    try {
      const rates = parseRateInputs(exchangeRates);
      if (displayCurrency !== "BRL" && rates[displayCurrency] <= 0) {
        toast.error("Informe a taxa da moeda selecionada antes de salvar.");
        return;
      }
      await saveSettings(rates);
      toast.success("Configuração de moedas salva!");
    } catch (error) {
      console.error("Erro ao salvar configuração de moedas:", error);
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar a configuração de moedas.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleFetchRates = async () => {
    setIsFetching(true);
    try {
      const [eur, usd] = await Promise.all([
        fetchBcbSellRate(bcbUrl.trim(), "EUR"),
        fetchBcbSellRate(bcbUrl.trim(), "USD"),
      ]);
      const rates = {
        ...parseRateInputs(exchangeRates),
        EUR: eur.rate,
        USD: usd.rate,
      };
      setExchangeRates(current => ({
        ...current,
        EUR: String(eur.rate),
        USD: String(usd.rate),
      }));
      const updatedAt = [eur.updatedAt, usd.updatedAt].sort().reverse()[0];
      await saveSettings(rates, updatedAt);
      toast.success("Cotações de EUR e USD atualizadas pelo Banco Central.");
    } catch (error) {
      console.error("Erro ao buscar taxas no Banco Central:", error);
      toast.error(error instanceof Error ? error.message : "Não foi possível buscar as taxas no Banco Central.");
    } finally {
      setIsFetching(false);
    }
  };

  const rateExists = (currency: CurrencyCode) =>
    currency === "BRL" || Boolean(parseExchangeRate(exchangeRates[currency]));

  if (isLoading) {
    return <Card><CardContent className="flex justify-center p-8"><Loader2 className="h-5 w-5 animate-spin" /></CardContent></Card>;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Configuração de Moedas</CardTitle>
        <CardDescription>
          Os valores existentes são considerados em reais. A conversão altera apenas a exibição, sem modificar os dados gravados.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSave} className="space-y-6">
          <div className="grid gap-5 md:grid-cols-2">
            <div className="space-y-2">
              <label className="text-sm font-medium">Moeda-base</label>
              <Input value="Real (BRL)" readOnly />
              <p className="text-xs text-muted-foreground">As taxas são informadas como valor em BRL para 1 unidade da moeda estrangeira.</p>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Moeda para exibição no sistema</label>
              <Select value={displayCurrency} onValueChange={value => setDisplayCurrency(value as CurrencyCode)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CURRENCY_OPTIONS.map(option => (
                    <SelectItem key={option.code} value={option.code} disabled={!rateExists(option.code)}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-4 rounded-md border p-4">
            <div>
              <h3 className="font-semibold">Taxas de conversão</h3>
              <p className="text-sm text-muted-foreground">Informe quanto vale 1 unidade da moeda em reais.</p>
            </div>
            {([
              ["EUR", "Euro (EUR)"],
              ["USD", "Dólar (USD)"],
              ["CNY", "Renminbi (RMB/CNY)"],
            ] as const).map(([currency, label]) => (
              <div key={currency} className="grid gap-2 sm:grid-cols-[180px_1fr] sm:items-center">
                <label htmlFor={`exchange-rate-${currency}`} className="text-sm font-medium">{label}</label>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-muted-foreground">1 {currency} = R$</span>
                  <Input
                    id={`exchange-rate-${currency}`}
                    type="text"
                    inputMode="decimal"
                    placeholder="0,00000"
                    value={exchangeRates[currency]}
                    onChange={event => setExchangeRates(current => ({ ...current, [currency]: event.target.value }))}
                    aria-label={`Taxa de conversão para ${label} em reais`}
                  />
                </div>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">
              A PTAX do Banco Central fornece EUR e USD. A taxa RMB/CNY deve ser informada manualmente.
            </p>
          </div>

          <div className="space-y-2">
            <label htmlFor="bcb-currency-url" className="text-sm font-medium">Link da API PTAX do Banco Central</label>
            <Input
              id="bcb-currency-url"
              type="url"
              value={bcbUrl}
              onChange={event => setBcbUrl(event.target.value)}
              placeholder={DEFAULT_BCB_URL}
              required
            />
            <p className="text-xs text-muted-foreground">
              Informe a URL base do serviço OData/PTAX. A atualização busca as cotações de venda mais recentes de EUR e USD; fins de semana e feriados são tratados automaticamente.
            </p>
          </div>

          {ratesUpdatedAt && (
            <p className="text-sm text-muted-foreground">
              Última cotação recebida do Banco Central: {new Date(ratesUpdatedAt.replace(" ", "T")).toLocaleString("pt-BR")}
            </p>
          )}

          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={isSaving || isFetching}>
              {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Salvar configuração
            </Button>
            <Button type="button" variant="outline" onClick={handleFetchRates} disabled={isSaving || isFetching}>
              {isFetching && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Buscar taxas no Banco Central
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
