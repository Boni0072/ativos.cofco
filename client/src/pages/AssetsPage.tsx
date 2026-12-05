import React, { useState, useEffect, useRef, useMemo } from "react";
import { db } from "@/lib/firebase";
import { collection, onSnapshot, addDoc, updateDoc, deleteDoc, doc, query, orderBy, limit, getDoc, getDocs, where } from "firebase/firestore";
import { useAuth } from "@/_core/hooks/useAuth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Plus, Trash2, CheckCircle, AlertTriangle, Pencil, Eye, ChevronDown, ChevronUp, ChevronRight, Download, Upload, ArrowRightLeft, Filter } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "sonner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import AssetCalculations from "./AssetCalculations";
import * as XLSX from "xlsx";
import { useLocation, Link } from "wouter";
import { useCurrency } from "@/contexts/CurrencyContext";
import { convertImageToBase64 } from "@/lib/image";

interface AssetPhotoEvidence {
  id: string;
  scheduleId: string;
  capturedAt?: string;
  scheduleDate?: any;
  physicalStatus?: string;
  location?: {
    latitude?: number;
    longitude?: number;
    accuracy?: number;
  } | null;
  photo?: string;
  photo2?: string;
}

export default function AssetsPage() {
  const { formatCurrency } = useCurrency();
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const [projects, setProjects] = useState<any[]>([]);

  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "projects"), (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setProjects(data);
    });
    return () => unsubscribe();
  }, []);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isImporting, setIsImporting] = useState(false);

  // Estado para visualização de detalhes (movido para cima para permitir uso nas queries)
  const [viewOpen, setViewOpen] = useState(false);
  const [viewingAsset, setViewingAsset] = useState<any>(null);
  const [viewItemsExpense, setViewItemsExpense] = useState<any | null>(null);

  const [filters, setFilters] = useState({
    assetNumber: "",
    tagNumber: "",
    description: "",
    costCenter: "",
    projectId: "all",
    assetClass: "all",
    status: "all",
  });

  const [assets, setAssets] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [assetClasses, setAssetClasses] = useState<any[]>([]);
  const [costCenters, setCostCenters] = useState<any[]>([]);
  const [inventorySchedules, setInventorySchedules] = useState<any[]>([]);
  const [photoEvidence, setPhotoEvidence] = useState<AssetPhotoEvidence[]>([]);
  const [isLoadingPhotoEvidence, setIsLoadingPhotoEvidence] = useState(false);
  const [photoEvidenceError, setPhotoEvidenceError] = useState("");
  const [selectedEvidencePhoto, setSelectedEvidencePhoto] = useState<{ src: string; title: string } | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "assets"), (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setAssets(data);
      setIsLoading(false);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "expenses"), (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setExpenses(data);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "asset_classes"), (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setAssetClasses(data);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "cost_centers"), (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setCostCenters(data);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const schedulesQuery = query(collection(db, "inventory_schedules"), orderBy("completedAt", "desc"), limit(100));
    const unsubscribe = onSnapshot(schedulesQuery, (snapshot) => {
      setInventorySchedules(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const assetId = viewingAsset?.id;
    if (!viewOpen || !assetId) {
      setPhotoEvidence([]);
      setPhotoEvidenceError("");
      setIsLoadingPhotoEvidence(false);
      return;
    }

    let isActive = true;
    setPhotoEvidence([]);
    setPhotoEvidenceError("");
    setIsLoadingPhotoEvidence(true);

    const loadPhotoEvidence = async () => {
      try {
        const scheduleSnapshot = await getDocs(query(
          collection(db, "inventory_schedules"),
          where("assetIds", "array-contains", assetId)
        ));
        const photoReferences = scheduleSnapshot.docs.flatMap(scheduleDoc => {
          const scheduleData = scheduleDoc.data();
          const result = scheduleData.results?.find((item: any) => item.assetId === assetId);
          const historyIds = Array.isArray(result?.photoHistoryIds) ? result.photoHistoryIds : [];
          const location = result?.location || result?.gpsLocation ||
            (result?.latitude !== undefined && result?.longitude !== undefined ? result : null);
          return historyIds.map((historyId: string) => ({
            scheduleId: scheduleDoc.id,
            scheduleDate: scheduleData.date,
            physicalStatus: result.physicalStatus,
            location,
            historyId,
          }));
        });

        const records = await Promise.all(photoReferences.map(async reference => {
          const evidenceDoc = await getDoc(doc(
            db,
            "inventory_schedules",
            reference.scheduleId,
            "photo_history",
            reference.historyId
          ));
          return evidenceDoc.exists()
            ? {
                id: evidenceDoc.id,
                scheduleId: reference.scheduleId,
                scheduleDate: reference.scheduleDate,
                physicalStatus: reference.physicalStatus,
                location: reference.location,
                ...evidenceDoc.data(),
              } as AssetPhotoEvidence
            : null;
        }));

        const getCaptureTime = (evidence: AssetPhotoEvidence) => {
          const value = evidence.capturedAt || evidence.scheduleDate;
          if (!value) return 0;
          const date = typeof value.toDate === "function" ? value.toDate() : new Date(value);
          return Number.isFinite(date.getTime()) ? date.getTime() : 0;
        };

        if (isActive) {
          setPhotoEvidence(records.filter((record): record is AssetPhotoEvidence => !!record)
            .sort((a, b) => getCaptureTime(a) - getCaptureTime(b)));
        }
      } catch (error) {
        console.error("Erro ao carregar histórico de fotos do ativo:", error);
        if (isActive) setPhotoEvidenceError("Não foi possível carregar as evidências fotográficas.");
      } finally {
        if (isActive) setIsLoadingPhotoEvidence(false);
      }
    };

    void loadPhotoEvidence();
    return () => {
      isActive = false;
    };
  }, [viewOpen, viewingAsset?.id]);

  // Sync viewingAsset with real-time assets data to reflect depreciation updates
  useEffect(() => {
    if (viewOpen && viewingAsset) {
      const currentAsset = assets.find(a => a.id === viewingAsset.id);
      if (currentAsset && JSON.stringify(currentAsset) !== JSON.stringify(viewingAsset)) {
        setViewingAsset(currentAsset);
      }
    }
  }, [assets, viewOpen, viewingAsset]);

  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [assetPhoto, setAssetPhoto] = useState("");
  const [formData, setFormData] = useState({
    projectId: "",
    assetNumber: "",
    name: "",
    description: "",
    tagNumber: "",
    value: "",
    quantity: "1",
    startDate: new Date().toISOString().split("T")[0],
    notes: "",
    accountingAccount: "",
    assetClass: "",
    usefulLife: "",
    corporateUsefulLife: "",
    depreciationAccountCode: "",
    amortizationAccountCode: "",
    resultAccountCode: "",
    costCenter: "",
  });

  // Estado para o processo de Ativação (Transferência CIP -> Imobilizado)
  const [activationOpen, setActivationOpen] = useState(false);
  const [assetToActivate, setAssetToActivate] = useState<any>(null);
  const [activationData, setActivationData] = useState({
    availabilityDate: new Date().toISOString().split("T")[0],
    residualValue: "0",
  });

  const [expandedSections, setExpandedSections] = useState({
    details: true,
    photoEvidence: true,
    composition: true,
  });

  const toggleSection = (section: keyof typeof expandedSections) => {
    setExpandedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  const getLocalDateFromISO = (value: any) => {
    if (!value) return null;
    if (typeof value.toDate === 'function') return value.toDate();
    if (value instanceof Date) return value;
    const isoString = String(value);
    if (isoString.length === 10 && isoString.includes('-')) {
        const [y, m, d] = isoString.split('-').map(Number);
        return new Date(y, m - 1, d);
    }
    return new Date(isoString);
  };

  const getLatestInventoryLocation = (asset: any) => {
    const inventoryLocations = inventorySchedules.flatMap(schedule =>
      (schedule.results || [])
        .filter((result: any) => result.assetId === asset.id)
        .map((result: any) => {
          const location = result.location || result.gpsLocation ||
            (result.latitude !== undefined && result.longitude !== undefined ? result : null);
          return location ? {
            ...location,
            capturedAt: location.capturedAt || location.timestamp || schedule.completedAt || schedule.createdAt || schedule.date,
          } : null;
        })
        .filter(Boolean)
    );
    const locations = [asset.gpsLocation, ...inventoryLocations].filter(location =>
      Number.isFinite(Number(location?.latitude)) && Number.isFinite(Number(location?.longitude))
    );
    const captureTime = (location: any) => {
      const date = location?.capturedAt ? getLocalDateFromISO(location.capturedAt) : null;
      return date && Number.isFinite(date.getTime()) ? date.getTime() : 0;
    };
    return locations.sort((a, b) => captureTime(b) - captureTime(a))[0];
  };

  const handleView = (asset: any) => {
    setViewingAsset(asset);
    setViewOpen(true);
  };

  const nextAssetNumber = useMemo(() => {
    if (!assets || assets.length === 0) return "ATV-000001";
    const numbers = assets
      .map(a => a.assetNumber)
      .filter(n => typeof n === 'string' && n.startsWith("ATV-"))
      .map(n => parseInt(n.replace("ATV-", ""), 10))
      .filter(n => !isNaN(n));
    
    const max = numbers.length > 0 ? Math.max(...numbers) : 0;
    return `ATV-${String(max + 1).padStart(6, '0')}`;
  }, [assets]);

  useEffect(() => {
    if (open && !formData.assetNumber && nextAssetNumber) {
      setFormData(prev => ({ ...prev, assetNumber: nextAssetNumber }));
    }
  }, [open, formData.assetNumber, nextAssetNumber]);

  const handleEdit = (asset: any) => {
    let formattedDate = "";
    try {
      const date = getLocalDateFromISO(asset.startDate);
      formattedDate = date ? date.toISOString().split("T")[0] : new Date().toISOString().split("T")[0];
    } catch (e) {
      formattedDate = new Date().toISOString().split("T")[0];
    }
    setFormData({
      projectId: asset.projectId || "",
      assetNumber: asset.assetNumber || "",
      name: asset.name,
      description: asset.description || "",
      tagNumber: asset.tagNumber || "",
      value: asset.value ? String(asset.value) : "",
      quantity: asset.quantity ? String(asset.quantity) : "1",
      startDate: formattedDate,
      notes: asset.notes || "",
      accountingAccount: asset.accountingAccount || "",
      assetClass: asset.assetClass || "",
      usefulLife: asset.usefulLife ? String(asset.usefulLife) : "",
      corporateUsefulLife: asset.corporateUsefulLife ? String(asset.corporateUsefulLife) : "",
      depreciationAccountCode: asset.depreciationAccountCode || "",
      amortizationAccountCode: asset.amortizationAccountCode || "",
      resultAccountCode: asset.resultAccountCode || "",
      costCenter: (typeof asset.costCenter === 'object' ? asset.costCenter?.code : asset.costCenter) || "",
    });
    setAssetPhoto(asset.photo || "");
    setEditingId(asset.id);
    setOpen(true);
  };

  const handlePhotoChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Selecione um arquivo de imagem válido.");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error("A imagem deve ter no máximo 15 MB.");
      return;
    }

    try {
      setAssetPhoto(await convertImageToBase64(file));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao processar a imagem.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const payload = {
      projectId: formData.projectId || null,
      assetNumber: formData.assetNumber,
      name: formData.name,
      description: formData.description || "",
      tagNumber: formData.tagNumber || "",
      value: formData.value ? Number(formData.value) : 0,
      quantity: formData.quantity ? Number(formData.quantity) : 1,
      startDate: new Date(formData.startDate).toISOString(),
      notes: formData.notes || "",
      accountingAccount: formData.accountingAccount || "",
      assetClass: formData.assetClass || "",
      usefulLife: formData.usefulLife ? Number(formData.usefulLife) : 0,
      corporateUsefulLife: formData.corporateUsefulLife ? Number(formData.corporateUsefulLife) : 0,
      depreciationAccountCode: formData.depreciationAccountCode || "",
      amortizationAccountCode: formData.amortizationAccountCode || "",
      resultAccountCode: formData.resultAccountCode || "",
      costCenter: formData.costCenter || "",
      photo: assetPhoto,
    };

    try {
      if (editingId) {
        await updateDoc(doc(db, "assets", editingId), payload);
        toast.success("Ativo atualizado com sucesso!");
      } else {
        await addDoc(collection(db, "assets"), {
          ...payload,
          createdAt: new Date().toISOString()
        });
        toast.success("Ativo criado com sucesso!");
      }
      setFormData({ projectId: "", assetNumber: "", name: "", description: "", tagNumber: "", value: "", quantity: "1", startDate: new Date().toISOString().split("T")[0], notes: "", accountingAccount: "", assetClass: "", usefulLife: "", corporateUsefulLife: "", depreciationAccountCode: "", amortizationAccountCode: "", resultAccountCode: "", costCenter: "" });
      setAssetPhoto("");
      setEditingId(null);
      setOpen(false);
      setViewItemsExpense(null);
      
      // If an asset was being viewed and it was the one just edited, update viewingAsset
      if (editingId && viewingAsset && viewingAsset.id === editingId) {
        const updatedViewingAsset = {
          ...viewingAsset,
          ...payload,
          status: viewingAsset.status
        };
        if (updatedViewingAsset) {
          setViewingAsset(updatedViewingAsset);
        }
      }
    } catch (error) {
      toast.error(editingId ? "Erro ao atualizar ativo" : "Erro ao criar ativo");
    }
  };

  const handleStatusChange = async (asset: any, newStatus: string) => {
    // Intercepta a conclusão para realizar o processo de Ativação (CPC 27)
    if (newStatus === "concluido" && asset.status !== "concluido") {
      setAssetToActivate(asset);
      setActivationOpen(true);
      return;
    }

    try {
      const updateData: any = {
        status: newStatus,
      };
      if (newStatus === 'baixado') {
        updateData.writeOffDate = new Date().toISOString();
      }
      await updateDoc(doc(db, "assets", asset.id), updateData);

      // Registro de Histórico de Status
      await addDoc(collection(db, "asset_status_history"), {
        assetId: asset.id,
        assetName: asset.name,
        assetNumber: asset.assetNumber || "N/A",
        oldStatus: asset.status,
        newStatus: newStatus,
        changedBy: user?.name || "Sistema",
        changedAt: new Date().toISOString(),
        projectId: asset.projectId || null
      });

      toast.success("Status atualizado!");
    } catch (error) {
      toast.error("Erro ao atualizar status");
    }
  };

  const handleActivationSubmit = async () => {
    if (!assetToActivate) return;

    try {
      // Aqui é chamada a rota de ativação que define a data de início de depreciação (CPC 27)
      await updateDoc(doc(db, "assets", assetToActivate.id), {
        status: "concluido",
        availabilityDate: new Date(activationData.availabilityDate).toISOString(),
        residualValue: activationData.residualValue,
      });

      // Registro de Histórico de Ativação
      await addDoc(collection(db, "asset_status_history"), {
        assetId: assetToActivate.id,
        assetName: assetToActivate.name,
        assetNumber: assetToActivate.assetNumber || "N/A",
        oldStatus: assetToActivate.status,
        newStatus: "concluido",
        changedBy: user?.name || "Sistema",
        changedAt: new Date().toISOString(),
        projectId: assetToActivate.projectId || null,
        notes: "Ativação de Imobilizado (CPC 27)"
      });

      toast.success("Ativo ativado e transferido para o Imobilizado Definitivo!");
      setActivationOpen(false);
      setAssetToActivate(null);
    } catch (error) {
      toast.error("Erro ao ativar o ativo.");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, "assets", id));
      toast.success("Ativo deletado com sucesso!");
    } catch (error) {
      toast.error("Erro ao deletar ativo");
    }
  };

  const handleUnlinkItem = async (itemId: string) => {
    try {
      await updateDoc(doc(db, "expenses", itemId), { assetId: null });
      toast.success("Despesa desvinculada do ativo!");
    } catch (error) {
      toast.error("Erro ao desvincular despesa.");
    }
  };

  const handleAssetClassChange = (className: string) => {
    const selectedClass = assetClasses?.find(c => c.name === className);
    setFormData(prev => ({
      ...prev,
      assetClass: className,
      usefulLife: selectedClass ? String(selectedClass.usefulLife) : "",
      corporateUsefulLife: selectedClass ? String(selectedClass.corporateUsefulLife) : "",
      accountingAccount: selectedClass ? selectedClass.assetAccountCode || "" : "",
      depreciationAccountCode: selectedClass ? selectedClass.depreciationAccountCode || "" : "",
      amortizationAccountCode: selectedClass ? selectedClass.amortizationAccountCode || "" : "",
      resultAccountCode: selectedClass ? selectedClass.resultAccountCode || "" : "",
    }));
  };

  const getAssetExpenses = (asset: any) => {
    if (!expenses) return [];
    return expenses.filter((expense: any) => String(expense.assetId) === String(asset.id));
  };

  const getAssetValue = (asset: any) => {
    const items = getAssetExpenses(asset);
    return items.reduce((acc: number, curr: any) => acc + Number(curr.amount || 0), Number(asset.value || 0));
  };

  const getEffectiveUsefulLives = (asset: any) => {
    const normalize = (str: string) => str?.toLowerCase().trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "") || "";
    const assetClassDef = assetClasses?.find(c => normalize(c.name) === normalize(asset.assetClass));
    return {
      fiscal: Number(asset.usefulLife) || Number(assetClassDef?.usefulLife) || 0,
      corporate: Number(asset.corporateUsefulLife) || Number(assetClassDef?.corporateUsefulLife) || 0,
    };
  };

  const calculateDepreciation = (asset: any, life: number) => {
    const totalAssetValue = getAssetValue(asset);
    const years = Number(life || 0);
    const activationDateValue = asset.availabilityDate || asset.startDate;
    const activationDate = typeof activationDateValue === "string"
      ? getLocalDateFromISO(activationDateValue.slice(0, 10))
      : getLocalDateFromISO(activationDateValue);

    if (years <= 0 || !activationDate || !Number.isFinite(activationDate.getTime())) {
      return { monthly: 0, accumulated: 0, residual: totalAssetValue, monthsAccumulated: 0, totalMonths: 0 };
    }

    const totalMonths = years * 12;
    const monthly = totalAssetValue / totalMonths;
    const now = new Date();
    const hasActivated = activationDate.getTime() <= now.getTime();
    const monthsSinceActivation = (now.getFullYear() - activationDate.getFullYear()) * 12
      + now.getMonth() - activationDate.getMonth();
    const monthsAccumulated = hasActivated
      ? Math.min(totalMonths, Math.max(0, monthsSinceActivation))
      : 0;
    const accumulated = Math.min(monthsAccumulated * monthly, totalAssetValue);
    return {
      monthly,
      accumulated,
      residual: totalAssetValue - accumulated,
      monthsAccumulated,
      totalMonths,
    };
  };

  const zeroDepreciation = { monthly: 0, accumulated: 0, residual: 0, monthsAccumulated: 0, totalMonths: 0 };
  const viewingAssetUsefulLives = viewingAsset
    ? getEffectiveUsefulLives(viewingAsset)
    : { fiscal: 0, corporate: 0 };
  const viewingAssetDepreciation = viewingAsset
    ? {
        fiscal: calculateDepreciation(viewingAsset, viewingAssetUsefulLives.fiscal),
        corporate: calculateDepreciation(viewingAsset, viewingAssetUsefulLives.corporate),
      }
    : { fiscal: zeroDepreciation, corporate: zeroDepreciation };

  const handleDownloadTemplate = () => {
    const headers = [
      "Número do Ativo",
      "Plaqueta",
      "Nome",
      "Descrição",
      "Valor",
      "Quantidade",
      "Data Início (DD/MM/AAAA)",
      "Centro de Custo (Código)",
      "Código da Classe",
      "Nome da Obra"
    ];
    const example = [
      "AT-001",
      "PAT-1001",
      "Betoneira 400L",
      "Betoneira para obra",
      "2500.00",
      "1",
      "04/03/2026",
      "CC-001",
      "3.01.01",
      "Obra Residencial"
    ];
    
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([headers, example]);
    ws['!cols'] = [{ wch: 15 }, { wch: 15 }, { wch: 30 }, { wch: 40 }, { wch: 15 }, { wch: 10 }, { wch: 15 }, { wch: 20 }, { wch: 25 }, { wch: 25 }];
    
    XLSX.utils.book_append_sheet(wb, ws, "Template Ativos");
    XLSX.writeFile(wb, "template_importacao_ativos.xlsx");
  };

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setIsImporting(true);
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = e.target?.result;
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const json = XLSX.utils.sheet_to_json(worksheet);

        if (json.length === 0) {
          toast.error("Arquivo vazio.");
          setIsImporting(false);
          return;
        }

        let successCount = 0;
        const promises = json.map(async (row: any) => {
             const projectName = row["Nome da Obra"];
             const project = projects.find(p => p.name?.toLowerCase() === projectName?.toLowerCase());
             const projectId = project ? project.id : (filters.projectId !== "all" ? filters.projectId : "");

             if (!projectId) return;

             const assetClassCode = row["Código da Classe"];
             let assetClass = "";
             if (assetClassCode) {
                 const found = assetClasses.find(c => c.code == assetClassCode);
                 assetClass = found ? found.name : String(assetClassCode);
             }

             const parseDate = (val: any) => {
                 if (!val) return new Date().toISOString();
                 if (val instanceof Date) return val.toISOString();
                 if (typeof val === 'string') {
                     if (val.includes('/')) {
                         const [day, month, year] = val.split('/');
                         const d = new Date(`${year}-${month}-${day}`);
                         if (!isNaN(d.getTime())) return d.toISOString();
                     }
                     const d = new Date(val);
                     if (!isNaN(d.getTime())) return d.toISOString();
                 }
                 return new Date().toISOString();
             };

             const payload = {
                projectId,
                assetNumber: row["Número do Ativo"] ? String(row["Número do Ativo"]) : "",
                tagNumber: row["Plaqueta"] ? String(row["Plaqueta"]) : "",
                name: row["Nome"] || "Ativo Importado",
                description: row["Descrição"] || "",
                value: row["Valor"] ? Number(row["Valor"]) : 0,
                quantity: row["Quantidade"] ? Number(row["Quantidade"]) : 1,
                startDate: parseDate(row["Data Início (DD/MM/AAAA)"]),
                costCenter: row["Centro de Custo (Código)"] || "",
                assetClass: assetClass,
                status: "planejamento",
                createdAt: new Date().toISOString()
             };

             await addDoc(collection(db, "assets"), payload);
             successCount++;
        });

        await Promise.all(promises);
        toast.success(`${successCount} ativos importados com sucesso!`);
      } catch (error) {
        console.error(error);
        toast.error("Erro ao processar arquivo.");
      } finally {
        setIsImporting(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const filteredAssets = assets?.filter(asset => {
    const matchesAssetNumber = !filters.assetNumber || (asset.assetNumber || "").toLowerCase().includes(filters.assetNumber.toLowerCase());
    const matchesTagNumber = !filters.tagNumber || (asset.tagNumber || "").toLowerCase().includes(filters.tagNumber.toLowerCase());
    const matchesDescription = !filters.description || (asset.description || "").toLowerCase().includes(filters.description.toLowerCase());
    const costCenterValue = typeof asset.costCenter === 'object' ? asset.costCenter?.code : asset.costCenter;
    const matchesCostCenter = !filters.costCenter || (costCenterValue || "").toLowerCase().includes(filters.costCenter.toLowerCase());
    const matchesProject = filters.projectId === "all" || String(asset.projectId) === filters.projectId;
    const matchesAssetClass = filters.assetClass === "all" || asset.assetClass === filters.assetClass;
    const matchesStatus = filters.status === "all" || asset.status === filters.status;
    return matchesAssetNumber && matchesTagNumber && matchesDescription && matchesCostCenter && matchesProject && matchesAssetClass && matchesStatus;
  });

  const groupedAssets = useMemo(() => {
    if (!filteredAssets) return {};
    const groups: Record<string, any[]> = {};
    filteredAssets.forEach(asset => {
      let cls = asset.assetClass || "Sem Classe";

      if (asset.status === 'planejamento' || asset.status === 'em_desenvolvimento') {
        cls = "Imobilizado em andamento";
      }

      if (!groups[cls]) groups[cls] = [];
      groups[cls].push(asset);
    });
    return Object.keys(groups).sort().reduce((acc, key) => {
        acc[key] = groups[key];
        return acc;
    }, {} as Record<string, any[]>);
  }, [filteredAssets]);

  const [collapsedClasses, setCollapsedClasses] = useState<Record<string, boolean>>({});

  const toggleClass = (cls: string) => {
    setCollapsedClasses(prev => ({ ...prev, [cls]: !prev[cls] }));
  };

  const toggleAllClasses = () => {
    const allKeys = Object.keys(groupedAssets);
    const allCollapsed = allKeys.length > 0 && allKeys.every(cls => collapsedClasses[cls]);
    
    if (allCollapsed) {
      setCollapsedClasses({});
    } else {
      const newCollapsed: Record<string, boolean> = {};
      allKeys.forEach(cls => {
        newCollapsed[cls] = true;
      });
      setCollapsedClasses(newCollapsed);
    }
  };

  const totalAssetsValue = filteredAssets?.reduce((acc, asset) => acc + getAssetValue(asset), 0) || 0;

  const handleExportExcel = () => {
    if (!filteredAssets || filteredAssets.length === 0) {
      toast.error("Não há ativos para exportar.");
      return;
    }

    const data = filteredAssets.map(asset => {
      const project = projects?.find(p => String(p.id) === String(asset.projectId));
      const ccCode = typeof asset.costCenter === 'object' ? (asset.costCenter as any)?.code : asset.costCenter;
      const cc = costCenters?.find((c: any) => c.code === ccCode);
      const ccDisplay = cc ? `${cc.code} - ${cc.name}` : (ccCode || "");

      let effectiveClass = asset.assetClass || "";
      if (asset.status === 'planejamento' || asset.status === 'em_desenvolvimento') {
        effectiveClass = "Imobilizado em andamento";
      }

      return {
        "Número do Ativo": asset.assetNumber || "",
        "Plaqueta": asset.tagNumber || "",
        "Nome": asset.name || "",
        "Descrição": asset.description || "",
        "Valor Original": asset.value ? Number(asset.value) : 0,
        "Quantidade": asset.quantity ? Number(asset.quantity) : 1,
        "Data Início": asset.startDate ? new Date(asset.startDate).toLocaleDateString('pt-BR') : "",
        "Status": asset.status ? asset.status.replace('_', ' ') : "",
        "Obra": project?.name || "",
        "Centro de Custo": ccDisplay,
        "Classe do Ativo": effectiveClass,
        "Vida Útil (Fiscal)": asset.usefulLife || "",
        "Vida Útil (Societária)": asset.corporateUsefulLife || "",
        "Conta Contábil": asset.accountingAccount || "",
        "Conta Depreciação": asset.depreciationAccountCode || "",
        "Conta Amortização": asset.amortizationAccountCode || "",
        "Conta Resultado": asset.resultAccountCode || "",
        "Notas": asset.notes || ""
      };
    });

    const ws = XLSX.utils.json_to_sheet(data);
    const wscols = Object.keys(data[0]).map(key => ({ wch: Math.max(key.length, 15) }));
    ws['!cols'] = wscols;

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Ativos");
    XLSX.writeFile(wb, `ativos_em_andamento_${new Date().toISOString().split('T')[0]}.xlsx`);
    toast.success("Relatório exportado com sucesso!");
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-slate-700">Cadastro de Ativos</h1>
        
        <div className="flex gap-2">
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline">
                  <Filter className="mr-2 h-4 w-4" />
                  Filtros
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80 p-4" align="end">
                <div className="space-y-4">
                  <h4 className="font-medium leading-none">Filtros de Ativos</h4>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Obra</label>
                    <Select value={filters.projectId} onValueChange={(v) => setFilters(prev => ({ ...prev, projectId: v }))}>
                      <SelectTrigger>
                        <SelectValue placeholder="Todas as obras" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas as Obras</SelectItem>
                        {projects?.map((p) => (
                          <SelectItem key={p.id} value={p.id.toString()}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Classe do Ativo</label>
                    <Select value={filters.assetClass} onValueChange={(v) => setFilters(prev => ({ ...prev, assetClass: v }))}>
                      <SelectTrigger>
                        <SelectValue placeholder="Todas as classes" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas as Classes</SelectItem>
                        {assetClasses?.map((c) => (
                          <SelectItem key={c.id} value={c.name}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Status</label>
                    <Select value={filters.status} onValueChange={(v) => setFilters(prev => ({ ...prev, status: v }))}>
                      <SelectTrigger>
                        <SelectValue placeholder="Todos os status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todos</SelectItem>
                        <SelectItem value="planejamento">Planejamento</SelectItem>
                        <SelectItem value="em_desenvolvimento">Em Desenvolvimento</SelectItem>
                        <SelectItem value="concluido">Concluído</SelectItem>
                        <SelectItem value="parado">Parado</SelectItem>
                        <SelectItem value="baixado">Baixado</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Número do Ativo</label>
                    <Input 
                      placeholder="Filtrar..." 
                      value={filters.assetNumber}
                      onChange={(e) => setFilters(prev => ({ ...prev, assetNumber: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Nº Plaqueta</label>
                    <Input 
                      placeholder="Filtrar..." 
                      value={filters.tagNumber}
                      onChange={(e) => setFilters(prev => ({ ...prev, tagNumber: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Descrição</label>
                    <Input 
                      placeholder="Filtrar..." 
                      value={filters.description}
                      onChange={(e) => setFilters(prev => ({ ...prev, description: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Centro de Custo</label>
                    <Input 
                      placeholder="Filtrar..." 
                      value={filters.costCenter}
                      onChange={(e) => setFilters(prev => ({ ...prev, costCenter: e.target.value }))}
                    />
                  </div>
                  <Button 
                      variant="ghost" 
                      className="w-full text-red-600 hover:text-red-700 hover:bg-red-50"
                      onClick={() => setFilters({
                          assetNumber: "",
                          tagNumber: "",
                          description: "",
                          costCenter: "",
                          projectId: "all",
                          assetClass: "all",
                          status: "all",
                      })}
                  >
                      Limpar Filtros
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
            <Link href="/asset-movements">
              <Button variant="outline">
                <ArrowRightLeft className="mr-2 h-4 w-4" />
                Movimentações
              </Button>
            </Link>
            <Button variant="outline" onClick={toggleAllClasses}>
                {Object.keys(groupedAssets).length > 0 && Object.keys(groupedAssets).every(cls => collapsedClasses[cls]) ? (
                  <>
                    <ChevronDown className="mr-2 h-4 w-4" /> Expandir Tudo
                  </>
                ) : (
                  <>
                    <ChevronRight className="mr-2 h-4 w-4" /> Recolher Tudo
                  </>
                )}
            </Button>
            <Button variant="outline" onClick={handleExportExcel}>
                <Download className="mr-2 h-4 w-4" />
                Exportar Excel
            </Button>
            <Button variant="outline" onClick={handleDownloadTemplate}>
                <Download className="mr-2 h-4 w-4" />
                Template
            </Button>
            <Button variant="outline" onClick={() => fileInputRef.current?.click()} disabled={isImporting}>
                {isImporting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                Importar
            </Button>
            <Input
                type="file"
                ref={fileInputRef}
                className="hidden"
                onChange={handleFileUpload}
                accept=".xlsx, .xls"
            />

        {/* Diálogo de Ativação (CPC 27) */}
        <Dialog open={activationOpen} onOpenChange={setActivationOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <CheckCircle className="text-green-600" />
                Ativação de Imobilizado
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="bg-yellow-50 p-3 rounded-md border border-yellow-200 text-sm text-yellow-800">
                <strong>Atenção (CPC 27):</strong> Ao ativar este ativo, a depreciação será iniciada com base na data de disponibilidade informada abaixo. Custos posteriores serão considerados despesas do período.
              </div>
              <div>
                <label className="text-sm font-medium">Data de Disponibilidade para Uso</label>
                <Input 
                  type="date" 
                  value={activationData.availabilityDate}
                  onChange={(e) => setActivationData({...activationData, availabilityDate: e.target.value})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">Valor Residual Estimado (R$)</label>
                <Input 
                  type="number" 
                  value={activationData.residualValue}
                  onChange={(e) => setActivationData({...activationData, residualValue: e.target.value})}
                />
              </div>
              <Button onClick={handleActivationSubmit} className="w-full bg-green-600 hover:bg-green-700">Confirmar Ativação</Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Diálogo de Visualização de Detalhes */}
        <Dialog
          open={viewOpen}
          onOpenChange={isOpen => {
            setViewOpen(isOpen);
            if (!isOpen) setSelectedEvidencePhoto(null);
          }}
        >
          <DialogContent className="w-[98vw] max-w-[98vw] h-[98vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Detalhes do Ativo</DialogTitle>
            </DialogHeader>
            {viewingAsset && (
              <div className="w-full mt-4 space-y-6">
                <div className="bg-slate-50 rounded-lg border">
                  <div 
                    className={`bg-slate-200 px-6 py-3 rounded-t-lg flex justify-between items-center cursor-pointer ${expandedSections.details ? 'border-b' : ''}`}
                    onClick={() => toggleSection('details')}
                  >
                    <h3 className="text-xl font-semibold">Detalhes Gerais</h3>
                    {expandedSections.details ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                  </div>
                  {expandedSections.details && (
                  (() => {
                    const totalAssetValue = getAssetValue(viewingAsset);
                    const gpsLocation = getLatestInventoryLocation(viewingAsset);
                    const gpsLatitude = Number(gpsLocation?.latitude);
                    const gpsLongitude = Number(gpsLocation?.longitude);
                    const hasGpsCoordinates = Number.isFinite(gpsLatitude) && Number.isFinite(gpsLongitude);
                    const gpsCapturedAt = gpsLocation?.capturedAt ? getLocalDateFromISO(gpsLocation.capturedAt) : null;
                    const effectiveUsefulLife = viewingAssetUsefulLives.fiscal;
                    const effectiveCorporateLife = viewingAssetUsefulLives.corporate;
                    const fiscal = viewingAssetDepreciation.fiscal;
                    const corporate = viewingAssetDepreciation.corporate;
                    return (
                  <div className="p-6 grid grid-cols-9 gap-6">
                <div className="col-span-9 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Foto principal do Ativo</label>
                    {viewingAsset.photo ? (
                      <img
                        src={viewingAsset.photo}
                        alt={`Foto do ativo ${viewingAsset.name || ""}`}
                        className="h-64 w-full rounded-md border object-contain"
                      />
                    ) : (
                      <p className="flex h-64 items-center justify-center rounded-md border text-sm text-muted-foreground">Nenhuma foto cadastrada.</p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Segunda Foto do Ativo</label>
                    {viewingAsset.photo2 ? (
                      <img
                        src={viewingAsset.photo2}
                        alt={`Segunda foto do ativo ${viewingAsset.name || ""}`}
                        className="h-64 w-full rounded-md border object-contain"
                      />
                    ) : (
                      <p className="flex h-64 items-center justify-center rounded-md border text-sm text-muted-foreground">Nenhuma segunda foto cadastrada.</p>
                    )}
                  </div>
                </div>
                <div className="col-span-1 space-y-1">
                  <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Número do Ativo</label>
                  <p className="text-base font-medium">{viewingAsset.assetNumber || "-"}</p>
                </div>
                <div className="col-span-1 space-y-1">
                  <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Nº de Plaqueta</label>
                  <p className="text-base font-medium">{viewingAsset.tagNumber || "-"}</p>
                </div>
                <div className="col-span-1 space-y-1">
                  <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Data Início</label>
                  <p className="text-base">
                    {(() => {
                        const d = getLocalDateFromISO(viewingAsset.startDate);
                        return d ? d.toLocaleDateString("pt-BR") : "-";
                    })()}
                  </p>
                </div>
                <div className="col-span-1 space-y-1">
                  <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Status</label>
                  <div className="inline-flex items-center px-2.5 py-0.5 rounded-full text-sm font-medium bg-blue-100 text-blue-800 capitalize">
                    {viewingAsset.status?.replace(/_/g, ' ') || "Sem status"}
                  </div>
                </div>
                <div className="col-span-1 space-y-1">
                  <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Classe</label>
                  <p className="text-base">
                    {(viewingAsset.status === 'planejamento' || viewingAsset.status === 'em_desenvolvimento') 
                      ? "Imobilizado em andamento" 
                      : (viewingAsset.assetClass || "-")}
                  </p>
                </div>
                <div className="col-span-1 space-y-1">
                  <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Conta Contábil</label>
                  <p className="text-base">{viewingAsset.accountingAccount || "-"}</p>
                </div>
                <div className="col-span-1 space-y-1">
                  <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Vida Útil</label>
                  <p className="text-base">{effectiveUsefulLife ? `${effectiveUsefulLife} anos` : "-"}</p>
                </div>
                <div className="col-span-1 space-y-1">
                  <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Vida Societária</label>
                  <p className="text-base">{effectiveCorporateLife ? `${effectiveCorporateLife} anos` : "-"}</p>
                </div>
                <div className="col-span-1 space-y-1">
                  <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Centro de Custo</label>
                  <p className="text-base">
                    {(() => {
                      const ccCode = typeof viewingAsset.costCenter === 'object' ? viewingAsset.costCenter?.code : viewingAsset.costCenter;
                      if (!ccCode) return "-";
                      const cc = costCenters?.find((c: any) => c.code === ccCode);
                      return cc ? `${cc.code} - ${cc.name}` : ccCode;
                    })()}
                  </p>
                </div>
                <div className="col-span-7 space-y-1">
                  <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Descrição</label>
                  <p className="text-base text-gray-700">{viewingAsset.description || "-"}</p>
                </div>
                <div className="col-span-2 space-y-1 text-right">
                  <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Total Acumulado (Composição)</label>
                  <p className="text-base font-medium">
                    {totalAssetValue ? formatCurrency(totalAssetValue) : "-"}
                  </p>
                </div>
                <div className="col-span-9 space-y-1">
                  <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Localização GPS</label>
                  {hasGpsCoordinates ? (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-base">
                        <span>{gpsLatitude.toFixed(6)}, {gpsLongitude.toFixed(6)}</span>
                        <a
                          href={`https://www.google.com/maps?q=${gpsLatitude},${gpsLongitude}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 hover:underline"
                        >
                          Abrir no mapa
                        </a>
                        {gpsLocation.accuracy !== undefined && (
                          <span className="text-sm text-muted-foreground">Precisão: ±{Math.round(Number(gpsLocation.accuracy))} m</span>
                        )}
                        {gpsCapturedAt && (
                          <span className="text-sm text-muted-foreground">
                            Capturado em {gpsCapturedAt.toLocaleString("pt-BR")}
                          </span>
                        )}
                      </div>
                  ) : (
                      <p className="text-base text-muted-foreground">Nenhuma localização GPS registrada.</p>
                  )}
                </div>

                <div className="col-span-9 grid grid-cols-2 gap-6">
                {/* Cenário Fiscal */}
                <div className="mt-2 bg-white p-4 rounded border">
                    <h4 className="font-medium text-base text-gray-900 border-b pb-2 mb-3 flex justify-between items-center">
                        <span>Cenário Fiscal ({effectiveUsefulLife} anos)</span>
                        <span className="text-xs text-muted-foreground font-normal">
                            {effectiveUsefulLife > 0 ? (
                                `${effectiveUsefulLife} * 12 = ${effectiveUsefulLife * 12} meses | ${formatCurrency(totalAssetValue)} / ${effectiveUsefulLife * 12} = ${formatCurrency(fiscal.monthly)}`
                            ) : (
                                "Vida útil não definida"
                            )}
                        </span>
                    </h4>
                    <div className="grid grid-cols-3 gap-4">
                        <div className="space-y-1">
                            <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Deprec. Mês</label>
                            <p className="text-base font-medium">{formatCurrency(fiscal.monthly)}</p>
                        </div>
                        <div className="space-y-1">
                            <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
                              Deprec. Acum. <span className="normal-case text-xs ml-1">({fiscal.monthsAccumulated}/{fiscal.totalMonths})</span>
                            </label>
                            <p className="text-base font-medium">
                              {formatCurrency(fiscal.accumulated)}
                            </p>
                        </div>
                        <div className="space-y-1">
                            <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Valor Residual</label>
                            <p className="text-lg font-bold text-blue-700">{formatCurrency(fiscal.residual)}</p>
                        </div>
                    </div>
                </div>

                {/* Cenário Societário */}
                <div className="mt-2 bg-white p-4 rounded border">
                    <h4 className="font-medium text-base text-gray-900 border-b pb-2 mb-3 flex justify-between items-center">
                        <span>Cenário Societário ({effectiveCorporateLife} anos)</span>
                        <span className="text-xs text-muted-foreground font-normal">
                            {effectiveCorporateLife > 0 ? (
                                `${effectiveCorporateLife} * 12 = ${effectiveCorporateLife * 12} meses | ${formatCurrency(totalAssetValue)} / ${effectiveCorporateLife * 12} = ${formatCurrency(corporate.monthly)}`
                            ) : (
                                "Vida útil não definida"
                            )}
                        </span>
                    </h4>
                    <div className="grid grid-cols-3 gap-4">
                        <div className="space-y-1">
                            <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Deprec. Mês</label>
                            <p className="text-base font-medium">{formatCurrency(corporate.monthly)}</p>
                        </div>
                        <div className="space-y-1">
                            <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
                              Deprec. Acum. <span className="normal-case text-xs ml-1">({corporate.monthsAccumulated}/{corporate.totalMonths})</span>
                            </label>
                            <p className="text-base font-medium">
                              {formatCurrency(corporate.accumulated)}
                            </p>
                        </div>
                        <div className="space-y-1">
                            <label className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Valor Residual</label>
                            <p className="text-lg font-bold text-green-700">{formatCurrency(corporate.residual)}</p>
                        </div>
                    </div>
                </div>
                </div>

                  </div>
                    );
                  })()
                  )}
                </div>
                <div className="bg-slate-50 rounded-lg border">
                  <div
                    className={`bg-slate-200 px-6 py-3 rounded-t-lg flex justify-between items-center cursor-pointer ${expandedSections.photoEvidence ? "border-b" : ""}`}
                    onClick={() => toggleSection("photoEvidence")}
                  >
                    <h3 className="text-xl font-semibold">Evidências Fotográficas</h3>
                    {expandedSections.photoEvidence ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                  </div>
                  {expandedSections.photoEvidence && (
                    <div className="p-6 space-y-4">
                      {isLoadingPhotoEvidence ? (
                        <div className="flex items-center justify-center gap-2 py-8 text-muted-foreground">
                          <Loader2 className="h-5 w-5 animate-spin" />
                          <span>Carregando histórico de fotos...</span>
                        </div>
                      ) : photoEvidenceError ? (
                        <p className="py-6 text-center text-sm text-red-600">{photoEvidenceError}</p>
                      ) : photoEvidence.length === 0 ? (
                        <p className="py-6 text-center text-sm text-muted-foreground">
                          Ainda não há evidências fotográficas de inventário para este ativo.
                        </p>
                      ) : (
                        photoEvidence.map((evidence, index) => {
                          const capturedAt = getLocalDateFromISO(evidence.capturedAt || evidence.scheduleDate);
                          const photo = evidence.photo;
                          const photo2 = evidence.photo2;
                          const latitude = Number(evidence.location?.latitude);
                          const longitude = Number(evidence.location?.longitude);
                          const accuracy = Number(evidence.location?.accuracy);
                          const hasGpsCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude);
                          const hasGpsAccuracy = evidence.location?.accuracy !== undefined &&
                            evidence.location.accuracy !== null && Number.isFinite(accuracy);
                          return (
                            <article key={evidence.id} className="rounded-lg border bg-white p-4 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <h4 className="font-semibold">Registro {index + 1}</h4>
                                  <p className="text-sm text-muted-foreground">
                                    Capturada em: {capturedAt ? capturedAt.toLocaleString("pt-BR") : "Data não disponível"}
                                  </p>
                                </div>
                                {evidence.physicalStatus && (
                                  <span className="text-sm text-muted-foreground">
                                    Estado físico: {evidence.physicalStatus}
                                  </span>
                                )}
                              </div>
                              {hasGpsCoordinates && (
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                                  <span>
                                    Localização GPS: {latitude.toFixed(6)}, {longitude.toFixed(6)}
                                  </span>
                                  <a
                                    href={`https://www.google.com/maps?q=${latitude},${longitude}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-blue-600 hover:underline"
                                  >
                                    Abrir no mapa
                                  </a>
                                  {hasGpsAccuracy && (
                                    <span className="text-muted-foreground">
                                      Precisão: ±{Math.round(accuracy)} m
                                    </span>
                                  )}
                                </div>
                              )}
                              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
                                {photo && (
                                  <figure className="space-y-2">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedEvidencePhoto({
                                        src: photo,
                                        title: `Foto principal — Registro ${index + 1}`,
                                      })}
                                      className="block w-full overflow-hidden rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                      aria-label={`Ampliar foto principal do registro ${index + 1}`}
                                    >
                                      <img
                                        src={photo}
                                        alt={`Miniatura da evidência fotográfica ${index + 1} do ativo`}
                                        className="h-28 w-full object-cover transition-transform hover:scale-105"
                                      />
                                    </button>
                                    <figcaption className="text-sm font-medium">Foto principal</figcaption>
                                  </figure>
                                )}
                                {photo2 && (
                                  <figure className="space-y-2">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedEvidencePhoto({
                                        src: photo2,
                                        title: `Segunda foto — Registro ${index + 1}`,
                                      })}
                                      className="block w-full overflow-hidden rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                      aria-label={`Ampliar segunda foto do registro ${index + 1}`}
                                    >
                                      <img
                                        src={photo2}
                                        alt={`Miniatura da segunda evidência fotográfica ${index + 1} do ativo`}
                                        className="h-28 w-full object-cover transition-transform hover:scale-105"
                                      />
                                    </button>
                                    <figcaption className="text-sm font-medium">Segunda foto</figcaption>
                                  </figure>
                                )}
                              </div>
                            </article>
                          );
                        })
                      )}
                    </div>
                  )}
                  <Dialog
                    open={!!selectedEvidencePhoto}
                    onOpenChange={isOpen => {
                      if (!isOpen) setSelectedEvidencePhoto(null);
                    }}
                  >
                    <DialogContent className="max-w-5xl">
                      <DialogHeader>
                        <DialogTitle>{selectedEvidencePhoto?.title || "Foto do inventário"}</DialogTitle>
                      </DialogHeader>
                      {selectedEvidencePhoto && (
                        <img
                          src={selectedEvidencePhoto.src}
                          alt={selectedEvidencePhoto.title}
                          className="max-h-[80vh] w-full rounded-md object-contain"
                        />
                      )}
                    </DialogContent>
                  </Dialog>
                </div>
                <div className="bg-slate-50 rounded-lg border">
                  <div 
                    className={`bg-slate-200 px-6 py-3 rounded-t-lg flex justify-between items-center cursor-pointer ${expandedSections.composition ? 'border-b' : ''}`}
                    onClick={() => toggleSection('composition')}
                  >
                    <h3 className="text-xl font-semibold">Composição (Despesas)</h3>
                    {expandedSections.composition ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                  </div>
                  {expandedSections.composition && (
                  <div className="p-6 space-y-4">
                    <div className="rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="text-base">Descrição da Despesa</TableHead>
                            <TableHead className="text-base">Obra</TableHead>
                            <TableHead className="text-base">Nota Fiscal</TableHead>
                            <TableHead className="text-base text-center">Itens</TableHead>
                            <TableHead className="text-right text-base">Valor</TableHead>
                            <TableHead className="text-right text-base">Ações</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {Number(viewingAsset.value) > 0 && (
                            <TableRow className="bg-slate-50/50">
                              <TableCell className="text-base font-medium text-slate-700">Valor Original (Cadastro)</TableCell>
                              <TableCell className="text-base text-muted-foreground">-</TableCell>
                              <TableCell className="text-base text-muted-foreground">-</TableCell>
                              <TableCell className="text-base text-center">-</TableCell>
                              <TableCell className="text-right text-base font-medium">
                                {formatCurrency(Number(viewingAsset.value))}
                              </TableCell>
                              <TableCell className="text-right">
                                <span className="text-xs text-muted-foreground bg-slate-100 px-2 py-1 rounded border">Saldo Inicial</span>
                              </TableCell>
                            </TableRow>
                          )}
                          {getAssetExpenses(viewingAsset).map((item: any) => (
                            <TableRow key={item.id}>
                              <TableCell className="text-base">{item.description || "Sem descrição"}</TableCell>
                              <TableCell className="text-base">{projects?.find(p => String(p.id) === String(item.projectId))?.name || "-"}</TableCell>
                              <TableCell className="text-base font-mono text-muted-foreground">
                                {
                                  item.notes?.match(/NF-e:\s*(\d{44})/)?.[1] || 
                                  "-"
                                }
                              </TableCell>
                              <TableCell className="text-base text-center">
                                {(item.items && item.items.length > 0) || (item.notes && item.notes.includes("Itens da Nota:")) ? (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 w-6 p-0"
                                    onClick={() => setViewItemsExpense(item)}
                                  >
                                    <Eye size={14} className="text-blue-600" />
                                  </Button>
                                ) : "-"}
                              </TableCell>
                              <TableCell className="text-right text-base">
                                {formatCurrency(Number(item.amount || 0))}
                              </TableCell>
                              <TableCell className="text-right">
                                <Button 
                                  variant="ghost" 
                                  size="icon" 
                                  className="h-8 w-8 text-red-500 hover:text-red-700 hover:bg-red-50"
                                  onClick={() => handleUnlinkItem(item.id)}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                          {Number(viewingAsset.value) <= 0 && getAssetExpenses(viewingAsset).length === 0 && (
                            <TableRow>
                              <TableCell colSpan={6} className="text-center text-base text-muted-foreground py-6">
                                Nenhuma despesa vinculada a este ativo.
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                        <tfoot className="bg-slate-50 font-medium">
                          <TableRow>
                            <TableCell colSpan={4} className="text-base">Total Bruto Acumulado</TableCell>
                            <TableCell className="text-right text-base" colSpan={2}>
                              {formatCurrency(getAssetValue(viewingAsset))}
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell colSpan={4} className="text-base">(-) Depreciação Acumulada (Fiscal)</TableCell>
                            <TableCell className="text-right text-base text-red-600" colSpan={2}>
                              {formatCurrency(viewingAssetDepreciation.fiscal.accumulated > 0
                                ? -viewingAssetDepreciation.fiscal.accumulated
                                : 0)}
                            </TableCell>
                          </TableRow>
                          <TableRow className="font-bold">
                            <TableCell colSpan={4} className="text-base">Valor Líquido após Depreciação</TableCell>
                            <TableCell className="text-right text-base" colSpan={2}>
                              {formatCurrency(viewingAssetDepreciation.fiscal.residual)}
                            </TableCell>
                          </TableRow>
                        </tfoot>
                      </Table>
                    </div>
                  </div>
                  )}
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* Modal de Visualização de Itens */}
        <Dialog open={!!viewItemsExpense} onOpenChange={(open) => !open && setViewItemsExpense(null)}>
          <DialogContent className="max-w-4xl">
            <DialogHeader>
              <DialogTitle>Itens da Despesa: {viewItemsExpense?.description}</DialogTitle>
              {viewItemsExpense?.invoiceNumber && (
                <DialogDescription>
                  Nota Fiscal: <span className="font-mono font-medium text-slate-700">{viewItemsExpense.invoiceNumber}</span>
                </DialogDescription>
              )}
            </DialogHeader>
            <div className="mt-4 max-h-[60vh] overflow-y-auto">
              {viewItemsExpense?.items && viewItemsExpense.items.length > 0 ? (
                <div className="border rounded-md overflow-x-auto bg-white">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-100 font-medium text-slate-600 border-b">
                      <tr>
                        <th className="px-2 py-1 whitespace-nowrap">CÓDIGO PRODUTO</th>
                        <th className="px-2 py-1">DESCRIÇÃO DO PRODUTO / SERVIÇO</th>
                        <th className="px-2 py-1 whitespace-nowrap">NCM/SH</th>
                        <th className="px-2 py-1 whitespace-nowrap">O/CST</th>
                        <th className="px-2 py-1 whitespace-nowrap">CFOP</th>
                        <th className="px-2 py-1 whitespace-nowrap">UN</th>
                        <th className="px-2 py-1 text-right whitespace-nowrap">QUANT</th>
                        <th className="px-2 py-1 text-right whitespace-nowrap">VALOR UNIT</th>
                        <th className="px-2 py-1 text-right whitespace-nowrap">VALOR TOTAL</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {viewItemsExpense.items.map((prod: any, idx: number) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="px-2 py-1 font-mono">{prod.code}</td>
                          <td className="px-2 py-1">{prod.description}</td>
                          <td className="px-2 py-1">{prod.ncm}</td>
                          <td className="px-2 py-1">{prod.orig}/{prod.cst}</td>
                          <td className="px-2 py-1">{prod.cfop}</td>
                          <td className="px-2 py-1">{prod.unit}</td>
                          <td className="px-2 py-1 text-right">{prod.quantity}</td>
                          <td className="px-2 py-1 text-right">{Number(prod.unitPrice).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2 py-1 text-right font-medium">{Number(prod.totalPrice).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="bg-slate-50 p-4 rounded-md text-sm whitespace-pre-wrap font-mono text-slate-600 border">
                  {viewItemsExpense?.notes?.split("Itens da Nota:")[1]?.trim() || "Nenhum item detalhado encontrado."}
                </div>
              )}
            </div>
            <DialogFooter>
              <Button onClick={() => setViewItemsExpense(null)}>Fechar</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        </div>
        <Sheet open={open} onOpenChange={(isOpen) => {
          setOpen(isOpen);
          if (!isOpen) {
            setFormData({ projectId: selectedProjectId || "", assetNumber: "", name: "", description: "", tagNumber: "", value: "", quantity: "1", startDate: new Date().toISOString().split("T")[0], notes: "", accountingAccount: "", assetClass: "", usefulLife: "", corporateUsefulLife: "", depreciationAccountCode: "", amortizationAccountCode: "", resultAccountCode: "", costCenter: "" });
            setAssetPhoto("");
            setEditingId(null);
          }
        }}>
          <SheetTrigger asChild>
            <Button className="gap-2">
              <Plus size={20} />
              Novo Ativo
            </Button>
          </SheetTrigger>
          <SheetContent className="min-w-[60vw] overflow-y-auto">
            <SheetHeader>
              <SheetTitle>{editingId ? "Editar Ativo" : "Registrar Novo Ativo"}</SheetTitle>
            </SheetHeader>
            <form onSubmit={handleSubmit} className="space-y-4 pl-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-sm font-medium">Número do Ativo</label>
                  <Input
                    value={formData.assetNumber}
                    readOnly
                    className="bg-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium">Nº de plaqueta</label>
                  <Input
                    value={formData.tagNumber}
                    onChange={(e) => setFormData({ ...formData, tagNumber: e.target.value })}
                    placeholder="Ex: PAT-00123"
                  />
                </div>
              </div>
              {editingId && (
                <div>
                  <label className="text-sm font-medium">Obra</label>
                  <Select value={formData.projectId} onValueChange={(v) => setFormData({ ...formData, projectId: v })}>
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione uma obra" />
                    </SelectTrigger>
                    <SelectContent>
                      {projects?.map((p) => (
                        <SelectItem key={p.id} value={p.id.toString()}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div>
                <label className="text-sm font-medium">Nome do Ativo</label>
                <Input
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Ex: Equipamento de Escavação"
                />
              </div>
              <div>
                <label className="text-sm font-medium">Descrição</label>
                <Textarea
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Descrição do ativo..."
                />
              </div>
              <div className="space-y-2">
                <label htmlFor="asset-photo" className="text-sm font-medium">Foto do Ativo</label>
                <Input
                  id="asset-photo"
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoChange}
                />
                {assetPhoto && (
                  <div className="flex items-start gap-3">
                    <img
                      src={assetPhoto}
                      alt="Pré-visualização da foto do ativo"
                      className="max-h-40 max-w-full rounded-md border object-contain"
                    />
                    <Button type="button" variant="outline" onClick={() => setAssetPhoto("")}>
                      Remover foto
                    </Button>
                  </div>
                )}
                <p className="text-xs text-muted-foreground">A imagem será compactada e salva no Firestore em Base64. Tamanho máximo do arquivo: 15 MB.</p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-sm font-medium">Valor (R$)</label>
                  <Input
                    type="number"
                    step="0.01"
                    value={formData.value}
                    onChange={(e) => setFormData({ ...formData, value: e.target.value })}
                    placeholder="0,00"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium">Quantidade</label>
                  <Input
                    type="number"
                    step="any"
                    min="0"
                    value={formData.quantity}
                    onChange={(e) => setFormData({ ...formData, quantity: e.target.value })}
                    placeholder="1"
                  />
                </div>
              </div>
              <div>
                <label className="text-sm font-medium">Centro de Custo</label>
                <Select value={formData.costCenter} onValueChange={(v) => setFormData({ ...formData, costCenter: v })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione o centro de custo" />
                  </SelectTrigger>
                  <SelectContent>
                    {costCenters?.map((cc: any) => (
                      <SelectItem key={cc.id} value={cc.code}>
                        {cc.code} - {cc.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="border rounded-md p-4 bg-slate-50 space-y-4">
                <h4 className="font-medium text-sm text-gray-700 border-b pb-2">Dados Contábeis</h4>
                <div className="grid grid-cols-8 gap-4">
                  <div className="col-span-2">
                    <label className="text-sm font-medium">Classe do Imobilizado</label>
                    <Select value={formData.assetClass} onValueChange={handleAssetClassChange}>
                      <SelectTrigger><SelectValue placeholder="Selecione a classe..." /></SelectTrigger>
                      <SelectContent>{assetClasses?.map(c => <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-1">
                    <label className="text-sm font-medium">Vida Físcal</label>
                    <Input
                      type="number"
                      value={formData.usefulLife}
                      readOnly
                      className="bg-slate-100"
                    />
                  </div>
                  <div className="col-span-1">
                    <label className="text-sm font-medium">Vida Societária</label>
                    <Input
                      type="number"
                      value={formData.corporateUsefulLife}
                      readOnly
                      className="bg-slate-100"
                    />
                  </div>
                  <div className="col-span-1">
                    <label className="text-sm font-medium">Conta Custo</label>
                      <Input
                        value={formData.accountingAccount}
                        readOnly
                        className="bg-slate-100"
                      />
                  </div>
                  <div className="col-span-1">
                    <label className="text-sm font-medium">Conta Deprec.</label>
                      <Input
                        value={formData.depreciationAccountCode}
                        readOnly
                        className="bg-slate-100"
                      />
                  </div>
                  <div className="col-span-1">
                    <label className="text-sm font-medium">Conta Amort.</label>
                      <Input
                        value={formData.amortizationAccountCode}
                        readOnly
                        className="bg-slate-100"
                      />
                  </div>
                  <div className="col-span-1">
                    <label className="text-sm font-medium">Conta Result.</label>
                      <Input
                        value={formData.resultAccountCode}
                        readOnly
                        className="bg-slate-100"
                      />
                </div>
              </div>
              </div>

              <div>
                <label className="text-sm font-medium">Data de Início</label>
                <Input
                  type="date"
                  required
                  value={formData.startDate}
                  onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                />
              </div>
              <div>
                <label className="text-sm font-medium">Notas</label>
                <Textarea
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Observações adicionais..."
                />
              </div>
              <Button type="submit" className="w-full">
                {editingId ? "Salvar Alterações" : "Registrar Ativo"}
              </Button>
            </form>
          </SheetContent>
        </Sheet>
      </div>

      <div className="space-y-4 mt-4">
            {isLoading ? (
              <div className="flex items-center justify-center h-96">
                <Loader2 className="animate-spin" />
              </div>
            ) : filteredAssets && filteredAssets.length > 0 ? (
              <div className="border rounded-lg overflow-hidden bg-white">
                <Table className="text-base">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-base">Nº Ativo</TableHead>
                      <TableHead className="text-base">Nº Plaqueta</TableHead>
                      <TableHead className="text-base">Obra</TableHead>
                      <TableHead className="text-base">Nome</TableHead>
                      <TableHead className="text-right text-base">Total Acumulado (Composição)</TableHead>
                      <TableHead className="text-base">Data Início</TableHead>
                      <TableHead className="text-base">Status</TableHead>
                      <TableHead className="text-right text-base">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {Object.entries(groupedAssets).map(([className, groupAssets]) => {
                      const groupTotal = groupAssets.reduce((acc, asset) => acc + getAssetValue(asset), 0);
                      return (
                      <React.Fragment key={className}>
                        <TableRow className="bg-slate-100 hover:bg-slate-200 cursor-pointer" onClick={() => toggleClass(className)}>
                            <TableCell colSpan={4} className="font-semibold py-2 text-base">
                                <div className="flex items-center gap-2">
                                    {collapsedClasses[className] ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                                    <span>{className}</span>
                                    <span className="text-sm font-normal text-muted-foreground ml-2">({groupAssets.length} ativos)</span>
                                </div>
                            </TableCell>
                            <TableCell className="text-right font-bold text-base py-2">
                                {formatCurrency(groupTotal)}
                            </TableCell>
                            <TableCell colSpan={3} className="py-2"></TableCell>
                        </TableRow>
                        {!collapsedClasses[className] && groupAssets.map((asset) => (
                      <TableRow 
                        key={asset.id} 
                        className="cursor-pointer hover:bg-slate-50"
                        onClick={() => handleView(asset)}
                      >
                        <TableCell className="font-mono text-base">{(asset as any).assetNumber || "-"}</TableCell>
                        <TableCell className="text-base">{(asset as any).tagNumber || "-"}</TableCell>
                        <TableCell className="text-base text-muted-foreground">
                          {projects?.find(p => String(p.id) === String((asset as any).projectId))?.name || "—"}
                        </TableCell>
                        <TableCell>
                          <div className="font-medium text-base">{asset.name}</div>
                          <div className="text-sm text-muted-foreground">{asset.description}</div>
                          {(asset as any).hasImpairment && (
                            <div className="flex items-center gap-1 text-sm text-red-600 mt-1">
                              <AlertTriangle size={14} />
                              <span>Impairment</span>
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-base text-right font-medium">
                          {formatCurrency(getAssetValue(asset))}
                        </TableCell>
                        <TableCell className="text-base">
                          {(() => {
                              const d = getLocalDateFromISO(asset.startDate);
                              return d ? d.toLocaleDateString("pt-BR") : "-";
                          })()}
                        </TableCell>
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <Select value={asset.status} onValueChange={(v) => handleStatusChange(asset, v)}>
                            <SelectTrigger className="w-[140px] h-9 text-sm">
                              <SelectValue placeholder="Sem status" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="planejamento">Planejamento</SelectItem>
                              <SelectItem value="em_desenvolvimento">Em Desenv.</SelectItem>
                              <SelectItem value="concluido">Concluído</SelectItem>
                              <SelectItem value="parado">Parado</SelectItem>
                              <SelectItem value="baixado">Baixado</SelectItem>
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => { e.stopPropagation(); handleView(asset); }}
                            className="h-8 w-8 mr-1"
                          >
                            <Eye className="w-4 h-4 text-gray-600" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => { e.stopPropagation(); handleEdit(asset); }}
                            className="h-8 w-8 mr-1"
                          >
                            <Pencil className="w-4 h-4 text-blue-600" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => { e.stopPropagation(); handleDelete(asset.id); }}
                            className="h-8 w-8"
                          >
                            <Trash2 className="w-4 h-4 text-red-600" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                      </React.Fragment>
                    );
                    })}
                  </TableBody>
                  <tfoot className="bg-slate-50 font-bold">
                    <TableRow>
                      <TableCell colSpan={4} className="text-right text-base">Total Acumulado</TableCell>
                      <TableCell className="text-base text-right">
                        {formatCurrency(totalAssetsValue)}
                      </TableCell>
                      <TableCell colSpan={3}></TableCell>
                    </TableRow>
                  </tfoot>
                </Table>
              </div>
            ) : (
              <Card className="p-12 text-center mt-4">
                <p className="text-gray-500">Nenhum ativo registrado para esta obra.</p>
              </Card>
            )}
          </div>
    </div>
  );
}
