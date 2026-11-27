import { useEffect, useMemo, useState } from "react";
import { addDoc, collection, limit, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Package, Plus, Receipt } from "lucide-react";
import { toast } from "sonner";

const formatCurrency = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);

const toDate = (value: any): Date | null => {
  if (!value) return null;
  const date = typeof value?.toDate === "function" ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

export default function AssetExpensesPage() {
  const [assets, setAssets] = useState<any[]>([]);
  const [isLoadingAssets, setIsLoadingAssets] = useState(true);
  const [selectedAssetId, setSelectedAssetId] = useState("");
  const [expenses, setExpenses] = useState<any[]>([]);
  const [isLoadingExpenses, setIsLoadingExpenses] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "assets"),
      snapshot => {
        setAssets(snapshot.docs.map(assetDoc => ({ id: assetDoc.id, ...assetDoc.data() })));
        setIsLoadingAssets(false);
      },
      error => {
        console.error("Erro ao carregar ativos para despesas:", error);
        toast.error("Não foi possível carregar os ativos.");
        setIsLoadingAssets(false);
      }
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!selectedAssetId) {
      setExpenses([]);
      setIsLoadingExpenses(false);
      return;
    }

    setIsLoadingExpenses(true);
    const expensesQuery = query(
      collection(db, "expenses"),
      where("assetId", "==", selectedAssetId),
      limit(100)
    );
    const unsubscribe = onSnapshot(
      expensesQuery,
      snapshot => {
        setExpenses(snapshot.docs.map(expenseDoc => ({ id: expenseDoc.id, ...expenseDoc.data() })));
        setIsLoadingExpenses(false);
      },
      error => {
        console.error("Erro ao carregar despesas do ativo:", error);
        toast.error("Não foi possível carregar as despesas deste ativo.");
        setIsLoadingExpenses(false);
      }
    );
    return () => unsubscribe();
  }, [selectedAssetId]);

  const selectedAsset = assets.find(asset => String(asset.id) === selectedAssetId);
  const sortedExpenses = useMemo(
    () => [...expenses].sort((a, b) => (toDate(b.date)?.getTime() || 0) - (toDate(a.date)?.getTime() || 0)),
    [expenses]
  );
  const totalExpenses = expenses.reduce((total, expense) => total + (Number(expense.amount) || 0), 0);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const normalizedDescription = description.trim();
    const numericAmount = Number(amount);

    if (!selectedAsset) {
      toast.error("Selecione um ativo.");
      return;
    }
    if (!normalizedDescription) {
      toast.error("Informe a descrição da despesa.");
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      toast.error("Informe um valor maior que zero.");
      return;
    }

    setIsSaving(true);
    try {
      await addDoc(collection(db, "expenses"), {
        assetId: String(selectedAsset.id),
        projectId: selectedAsset.projectId ? String(selectedAsset.projectId) : null,
        description: normalizedDescription,
        amount: numericAmount,
        quantity: 1,
        type: "capex",
        category: "Despesa de Ativo",
        date: new Date(`${date}T12:00:00`).toISOString(),
        notes: notes.trim(),
        createdAt: new Date().toISOString(),
      });

      toast.success("Despesa vinculada ao ativo com sucesso.");
      setDescription("");
      setAmount("");
      setNotes("");
    } catch (error) {
      console.error("Erro ao registrar despesa do ativo:", error);
      toast.error("Não foi possível salvar a despesa. Tente novamente.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-slate-700">Despesas de Ativos</h1>
        <p className="mt-1 text-muted-foreground">
          Registre despesas de capital vinculadas a um ativo. O valor será considerado na composição do custo do ativo.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Plus className="h-5 w-5" />
              Inserir despesa
            </CardTitle>
            <CardDescription>Selecione o ativo e informe o valor e a descrição.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="asset-expense-asset">Ativo</Label>
                <Select value={selectedAssetId} onValueChange={setSelectedAssetId} disabled={isLoadingAssets}>
                  <SelectTrigger id="asset-expense-asset">
                    <SelectValue placeholder={isLoadingAssets ? "Carregando ativos..." : "Selecione um ativo"} />
                  </SelectTrigger>
                  <SelectContent>
                    {assets.map(asset => (
                      <SelectItem key={asset.id} value={String(asset.id)}>
                        {[asset.assetNumber, asset.tagNumber, asset.name].filter(Boolean).join(" - ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {selectedAsset && (
                <div className="flex items-center gap-3 rounded-md border bg-slate-50 p-3">
                  <Package className="h-5 w-5 shrink-0 text-blue-600" />
                  <div className="min-w-0">
                    <p className="truncate font-medium">{selectedAsset.name}</p>
                    <p className="text-sm text-muted-foreground">
                      Valor cadastrado: {formatCurrency(Number(selectedAsset.value) || 0)}
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="asset-expense-description">Descrição</Label>
                <Input
                  id="asset-expense-description"
                  value={description}
                  onChange={event => setDescription(event.target.value)}
                  placeholder="Ex.: instalação, melhoria ou peça"
                  required
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="asset-expense-amount">Valor (R$)</Label>
                  <Input
                    id="asset-expense-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={amount}
                    onChange={event => setAmount(event.target.value)}
                    placeholder="0,00"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="asset-expense-date">Data</Label>
                  <Input
                    id="asset-expense-date"
                    type="date"
                    value={date}
                    onChange={event => setDate(event.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="asset-expense-notes">Observações (opcional)</Label>
                <Input
                  id="asset-expense-notes"
                  value={notes}
                  onChange={event => setNotes(event.target.value)}
                  placeholder="Informações adicionais"
                />
              </div>

              <Button type="submit" className="w-full" disabled={isSaving || isLoadingAssets || !selectedAssetId}>
                {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Receipt className="mr-2 h-4 w-4" />}
                {isSaving ? "Salvando..." : "Salvar despesa"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Despesas vinculadas</CardTitle>
            <CardDescription>
              {selectedAsset ? `Registros de ${selectedAsset.name}` : "Selecione um ativo para consultar seus registros."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!selectedAssetId ? (
              <div className="flex min-h-40 flex-col items-center justify-center gap-2 text-center text-muted-foreground">
                <Package className="h-8 w-8" />
                <p>As despesas do ativo selecionado aparecerão aqui.</p>
              </div>
            ) : isLoadingExpenses ? (
              <div className="flex min-h-40 items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              </div>
            ) : sortedExpenses.length === 0 ? (
              <div className="flex min-h-40 items-center justify-center text-center text-muted-foreground">
                Nenhuma despesa vinculada a este ativo.
              </div>
            ) : (
              <>
                <div className="mb-3 flex items-center justify-between rounded-md bg-blue-50 p-3">
                  <span className="text-sm font-medium text-blue-800">Total dos registros carregados</span>
                  <span className="font-bold text-blue-800">{formatCurrency(totalExpenses)}</span>
                </div>
                <div className="max-h-[520px] overflow-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Data</TableHead>
                        <TableHead>Descrição</TableHead>
                        <TableHead className="text-right">Valor</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sortedExpenses.map(expense => (
                        <TableRow key={expense.id}>
                          <TableCell className="whitespace-nowrap">
                            {toDate(expense.date)?.toLocaleDateString("pt-BR") || "-"}
                          </TableCell>
                          <TableCell>
                            <div className="font-medium">{expense.description || "Despesa sem descrição"}</div>
                            {expense.notes && <div className="text-xs text-muted-foreground">{expense.notes}</div>}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right font-medium">
                            {formatCurrency(Number(expense.amount) || 0)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
