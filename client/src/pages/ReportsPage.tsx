import React, { useState, useEffect, useMemo } from "react";
import { db } from "@/lib/firebase";
import { collection, updateDoc, doc, onSnapshot, query, orderBy, limit } from "firebase/firestore";
import { useAuth } from "@/_core/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Calendar as CalendarIcon, CheckCircle2, FileText, User, Download, ChevronDown, ChevronRight, History } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";

interface InventoryResult {
  assetId: string;
  newCostCenter: string;
  verified: boolean;
}

interface InventorySchedule {
  id: string;
  requesterId?: string; // Opcional para suportar agendamentos antigos
  assetIds: string[];
  costCenterCodes?: string[];
  userIds: string[];
  date: string;
  notes: string;
  status: 'pending' | 'waiting_approval' | 'completed';
  results?: InventoryResult[];
  approvedBy?: string;
  approvedAt?: string;
  completedAt?: string;
  createdAt?: string;
}

const getBase64ImageFromURL = (url: string): Promise<string> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.setAttribute("crossOrigin", "anonymous");
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        const dataURL = canvas.toDataURL("image/png");
        resolve(dataURL);
      } else {
        reject(new Error("Canvas context is null"));
      }
    };
    img.onerror = (error) => reject(error);
    img.src = url;
  });
};

const getLocalDateFromISO = (value: any) => {
  if (!value) return new Date();

  if (typeof value.toDate === 'function') {
      const date = value.toDate();
      return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  if (value instanceof Date) {
      return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }

  const isoString = String(value);
  if (isoString.length === 10 && isoString.includes('-')) {
      const [y, m, d] = isoString.split('-').map(Number);
      return new Date(y, m - 1, d);
  }
  const date = new Date(isoString);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
};

export default function ReportsPage() {
  const { user: authUser } = useAuth();
  const [user, setUser] = useState<any>(authUser);

  useEffect(() => {
    if (authUser) {
      setUser(authUser);
    } else {
      const storedUser = localStorage.getItem("obras_user");
      if (storedUser) {
        try {
          setUser(JSON.parse(storedUser));
        } catch (e) {
          console.error("Erro ao recuperar usuário do storage", e);
        }
      }
    }
  }, [authUser]);

  const [schedules, setSchedules] = useState<InventorySchedule[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [statusHistory, setStatusHistory] = useState<any[]>([]);
  const [assets, setAssets] = useState<any[]>([]);

  useEffect(() => {
    const unsubscribe = onSnapshot(query(collection(db, "inventory_schedules"), limit(50)), (snapshot) => {
      const loadedSchedules = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as InventorySchedule[];
      setSchedules(loadedSchedules);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const unsubscribe = onSnapshot(query(collection(db, "users"), limit(50)), (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setUsers(data);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const q = query(collection(db, "asset_status_history"), orderBy("changedAt", "desc"), limit(50));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setStatusHistory(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const unsubscribe = onSnapshot(query(collection(db, "assets"), limit(50)), (snapshot) => {
      setAssets(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    return () => unsubscribe();
  }, []);

  // Garante a leitura do ID independente do formato do objeto user
  const currentUserId = (user as any)?.id || (user as any)?.openId || (user as any)?.uid || (user as any)?.sub;
  const userRole = (user as any)?.role;

  const handleApproveInventory = async (schedule: InventorySchedule) => {
    if (!schedule.results) return;

    try {
      // Atualiza os ativos com os novos centros de custo
      for (const result of schedule.results) {
        if (result.verified && result.newCostCenter) {
          await updateDoc(doc(db, "assets", result.assetId), {
            costCenter: result.newCostCenter
          });
        }
      }

      const scheduleRef = doc(db, "inventory_schedules", schedule.id);
      await updateDoc(scheduleRef, { status: 'completed' });

      toast.success("Inventário aprovado e ativos atualizados com sucesso!");
    } catch (error) {
      toast.error("Erro ao atualizar ativos. Tente novamente.");
    }
  };

  // Filtra agendamentos que precisam de aprovação do usuário atual (solicitante)
  // Adicionado String() para garantir comparação correta e fallback (!s.requesterId) para itens legados
  const pendingApprovals = schedules.filter(s => 
    s.status === 'waiting_approval' && (!s.requesterId || String(s.requesterId) === String(currentUserId))
  );

  // Filtra agendamentos concluídos para histórico
  const completedSchedules = schedules.filter(s => 
    s.status === 'completed' && (
      userRole === 'admin' || 
      userRole === 'diretoria' || 
      !s.requesterId || 
      String(s.requesterId) === String(currentUserId)
    )
  );

  const schedulesByDate = useMemo(() => {
    const groups: Record<string, InventorySchedule[]> = {};
    completedSchedules.forEach(schedule => {
      let dateKey = "";
      const val = schedule.date as any;
      if (val?.toDate) {
         const d = val.toDate();
         dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      } else if (val instanceof Date) {
         dateKey = `${val.getFullYear()}-${String(val.getMonth() + 1).padStart(2, '0')}-${String(val.getDate()).padStart(2, '0')}`;
      } else {
         const str = String(val);
         dateKey = str.includes('T') ? str.split('T')[0] : str;
      }
      if (!groups[dateKey]) {
        groups[dateKey] = [];
      }
      groups[dateKey].push(schedule);
    });
    return Object.entries(groups).sort((a, b) => b[0].localeCompare(a[0]));
  }, [completedSchedules]);

  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({});
  const [expandedUsers, setExpandedUsers] = useState<Record<string, boolean>>({});

  const toggleDate = (date: string) => {
    setExpandedDates(prev => ({
      ...prev,
      [date]: !prev[date]
    }));
  };

  const toggleUser = (date: string, userKey: string) => {
    setExpandedUsers(prev => ({
      ...prev,
      [`${date}__${userKey}`]: !prev[`${date}__${userKey}`]
    }));
  };

  useEffect(() => {
    if (schedulesByDate.length > 0 && Object.keys(expandedDates).length === 0) {
      setExpandedDates({ [schedulesByDate[0][0]]: true });
    }
  }, [schedulesByDate]);

  // Subagrupa os schedules concluídos de cada dia pelo responsável (userIds)
  const schedulesByDateAndUser = useMemo(() => {
    return schedulesByDate.map(([date, daySchedules]) => {
      const groups: Record<string, InventorySchedule[]> = {};
      daySchedules.forEach(schedule => {
        const userKey = [...schedule.userIds].sort().join(',');
        if (!groups[userKey]) {
          groups[userKey] = [];
        }
        groups[userKey].push(schedule);
      });
      return [date, Object.entries(groups)] as [string, [string, InventorySchedule[]][]];
    });
  }, [schedulesByDate]);

  const handleExportStatusHistory = () => {
    if (!statusHistory || statusHistory.length === 0) {
      toast.error("Não há dados de histórico para exportar.");
      return;
    }

    const dataToExport = statusHistory.map(log => ({
      "Data/Hora": new Date(log.changedAt).toLocaleString('pt-BR'),
      "Ativo": log.assetName,
      "Nº Ativo": log.assetNumber,
      "Status Anterior": log.oldStatus?.replace('_', ' ') || '-',
      "Novo Status": log.newStatus?.replace('_', ' ') || '-',
      "Alterado Por": log.changedBy,
      "Observações": log.notes || "-"
    }));

    const ws = XLSX.utils.json_to_sheet(dataToExport);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Histórico_Status_Ativos");

    // Auto-size columns
    const wscols = [
      { wch: 20 }, { wch: 30 }, { wch: 15 }, { wch: 20 }, { wch: 20 }, { wch: 25 }, { wch: 40 }
    ];
    ws['!cols'] = wscols;

    XLSX.writeFile(wb, `historico_status_ativos_${new Date().toISOString().split('T')[0]}.xlsx`);
    toast.success("Histórico de status exportado para Excel com sucesso!");
  };

  const handleExportReport = async (clickedSchedule: InventorySchedule) => {
    if (!assets) return;

    // 1. Encontra todos os agendamentos relacionados para agrupar no relatório
    const dateToMatch = getLocalDateFromISO(clickedSchedule.date).toLocaleDateString('pt-BR');
    
    const relatedSchedules = completedSchedules.filter(s => {
        if (getLocalDateFromISO(s.date).toLocaleDateString('pt-BR') !== dateToMatch) {
            return false;
        }

        // Agrupa por centro de custo, se o agendamento clicado foi por CC
        if (clickedSchedule.costCenterCodes && clickedSchedule.costCenterCodes.length > 0) {
            const clickedCCs = [...clickedSchedule.costCenterCodes].sort().join(',');
            const currentCCs = s.costCenterCodes ? [...s.costCenterCodes].sort().join(',') : '';
            if (!currentCCs) return false;
            return clickedCCs === currentCCs;
        }

        // Senão, agrupa por responsáveis (apenas para agendamentos que não foram por CC)
        if (s.costCenterCodes && s.costCenterCodes.length > 0) return false;
        const clickedUsers = [...clickedSchedule.userIds].sort().join(',');
        const currentUsers = [...s.userIds].sort().join(',');
        return clickedUsers === currentUsers;
    });

    if (!relatedSchedules.find(s => s.id === clickedSchedule.id)) {
        relatedSchedules.push(clickedSchedule); // Garante que pelo menos o clicado seja processado
    }

    // 2. Agrega os dados de todos os agendamentos em uma única lista
    const mainSchedule = relatedSchedules[0];

    // Define o schedule a ser usado como base para assinaturas e cabeçalho
    const scheduleForMetadata = mainSchedule;

    try {
      const doc = new jsPDF({ orientation: "landscape" });
      let logoData: string | null = null;
      try {
        logoData = await getBase64ImageFromURL("/cofco.png");
      } catch (error) {
        console.warn("Logo não carregado:", error);
      }

      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();

      const formatDate = (value: any) => {
        if (!value) return "-";
        const dateObj = typeof value.toDate === 'function' ? value.toDate() : new Date(value);
        return dateObj.toLocaleString('pt-BR');
      };

      const costCenterHeader = scheduleForMetadata.costCenterCodes?.length
        ? `Centros de Custo: ${scheduleForMetadata.costCenterCodes.join(', ')}`
        : "";
      doc.setFontSize(9);
      const costCenterHeaderLines = costCenterHeader
        ? doc.splitTextToSize(costCenterHeader, pageWidth - 80)
        : [];
      const headerDetailsY = 30;
      const headerDividerY = Math.max(35, headerDetailsY + (costCenterHeaderLines.length - 1) * 4.5 + 5);
      const tableStartY = headerDividerY + 5;

      const addHeaderAndWatermark = (data: any) => {
        // Watermark
        if (logoData) {
          doc.saveGraphicsState();
          doc.setGState(new (doc as any).GState({ opacity: 0.4 }));
          const wmWidth = 120;
          const wmHeight = 60;
          const wmX = (pageWidth - wmWidth) / 2;
          const wmY = (pageHeight - wmHeight) / 2;
          doc.addImage(logoData, 'PNG', wmX, wmY, wmWidth, wmHeight);
          doc.restoreGraphicsState();

          // Header
          doc.addImage(logoData, 'PNG', 14, 10, 40, 24);
        }
        doc.setFontSize(16);
        doc.setTextColor(40);
        doc.text("Relatório de Inventário", pageWidth - 14, 24, { align: 'right' });
        doc.setFontSize(9);
        doc.setTextColor(100);

        if (costCenterHeaderLines.length > 0) {
          doc.text(costCenterHeaderLines, pageWidth - 14, headerDetailsY, { align: 'right' });
        }
        
        doc.setDrawColor(200);
        doc.line(14, headerDividerY, pageWidth - 14, headerDividerY);
      };

      const tableData = relatedSchedules.flatMap(schedule => (schedule.results || []).map(result => {
        const asset = assets.find(a => a.id === result.assetId);
        
        const currentCC = typeof asset?.costCenter === 'object' && asset.costCenter ? (asset.costCenter as any).code : asset?.costCenter;
        const newCC = result?.newCostCenter || currentCC;

        return [
          asset?.assetNumber || "-",
          asset?.tagNumber || "-",
          asset?.name || "-",
          currentCC || "-",
          newCC || "-",
          result?.verified ? "Verificado" : "Não Verificado",
          // @ts-ignore - observations might not be in interface but exists in data
          result?.observations || "",
          getLocalDateFromISO(schedule.date).toLocaleDateString('pt-BR'),
          formatDate(schedule.completedAt)
        ];
      }));

      autoTable(doc, {
        head: [["Nº Ativo", "Plaqueta", "Nome", "CC Anterior", "Novo CC", "Status", "Obs", "Data agendada", "Data realizada"]],
        body: tableData,
        startY: tableStartY,
        didDrawPage: addHeaderAndWatermark,
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [22, 163, 74], textColor: 255, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [240, 253, 244] },
        columnStyles: {
          0: { cellWidth: 23 },
          1: { cellWidth: 22 },
          2: { cellWidth: 72 },
          3: { cellWidth: 22 },
          4: { cellWidth: 22 },
          5: { cellWidth: 25 },
          6: { cellWidth: 28 },
          7: { cellWidth: 23 },
          8: { cellWidth: 32 },
        },
        margin: { top: tableStartY }
      });

      // Signatures
      let finalY = (doc as any).lastAutoTable.finalY + 40;
      if (finalY + 18 > pageHeight) {
        doc.addPage();
        addHeaderAndWatermark({});
        finalY = 65;
      }
      
      doc.setDrawColor(0);
      // Linhas de assinatura (3 colunas)
      doc.line(17, finalY, 82, finalY);    // Solicitante
      doc.line(116, finalY, 181, finalY);  // Responsável
      doc.line(215, finalY, 280, finalY);  // Aprovador

      // Assinatura do Solicitante
      // O solicitante no PDF será sempre o usuário logado que está gerando o relatório
      const requester = users.find(u => String(u.id) === String(currentUserId)) || user;

      if (requester?.signature && requester.signature.startsWith('data:image')) {
        try {
          doc.addImage(requester.signature, 'PNG', 29.5, finalY - 25, 40, 20);
        } catch (e) { console.warn("Erro ao adicionar assinatura do solicitante", e); }
      }

      // Assinatura do Responsável (pega o primeiro se houver múltiplos)
      const responsibleId = scheduleForMetadata.userIds[0];
      const responsible = users.find(u => String(u.id) === String(responsibleId));
      if (responsible?.signature && responsible.signature.startsWith('data:image')) {
        try {
          doc.addImage(responsible.signature, 'PNG', 128.5, finalY - 25, 40, 20);
        } catch (e) { console.warn("Erro ao adicionar assinatura do responsável", e); }
      }
      
      // Assinatura do Aprovador
      const approver = users.find(u => u.name === scheduleForMetadata.approvedBy);
      if (approver?.signature && approver.signature.startsWith('data:image')) {
        try {
          doc.addImage(approver.signature, 'PNG', 227.5, finalY - 25, 40, 20);
        } catch (e) { console.warn("Erro ao adicionar assinatura do aprovador", e); }
      }
      
      doc.setFontSize(9);
      doc.setTextColor(0);
      doc.text("Solicitante", 49.5, finalY + 5, { align: 'center' });
      doc.text("Responsável", 148.5, finalY + 5, { align: 'center' });
      doc.text("Aprovador", 247.5, finalY + 5, { align: 'center' });
      doc.text(requester?.name || "N/A", 49.5, finalY + 10, { align: 'center' });
      doc.text(responsible?.name || "N/A", 148.5, finalY + 10, { align: 'center' });
      doc.text(scheduleForMetadata.approvedBy || "N/A", 247.5, finalY + 10, { align: 'center' });

      doc.setFontSize(7);
      doc.setTextColor(100);
      
      doc.text(formatDate(scheduleForMetadata.createdAt || scheduleForMetadata.date), 49.5, finalY + 15, { align: 'center' });
      doc.text(formatDate(scheduleForMetadata.approvedAt), 148.5, finalY + 15, { align: 'center' });
      doc.text(formatDate(scheduleForMetadata.approvedAt), 247.5, finalY + 15, { align: 'center' });

      doc.save(`relatorio_inventario_${getLocalDateFromISO(scheduleForMetadata.date).toISOString().split('T')[0]}.pdf`);
      toast.success("Relatório PDF gerado com sucesso!");
    } catch (error) {
      console.error("Erro ao gerar PDF:", error);
      toast.error("Erro ao gerar PDF.");
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold text-slate-700 flex items-center gap-2">
        <FileText className="h-8 w-8" />
        Relatórios
      </h1>

      <Tabs defaultValue="status-history" className="w-full">
        <TabsList className="grid w-full grid-cols-2 h-auto p-1 gap-1">
          <TabsTrigger 
            value="status-history" 
            className="data-[state=active]:bg-blue-600 data-[state=active]:text-white text-slate-600 text-[144%] py-1 font-bold transition-all border border-blue-600 shadow-md rounded-md"
          >
            Rastreabilidade
          </TabsTrigger>
          <TabsTrigger 
            value="inventory-history" 
            className="data-[state=active]:bg-orange-600 data-[state=active]:text-white text-slate-600 text-[144%] py-1 font-bold transition-all border border-orange-600 shadow-md rounded-md"
          >
            Histórico de Inventários
          </TabsTrigger>
        </TabsList>

      {/* Seção de Rastreabilidade de Status */}
      <TabsContent value="status-history">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-slate-700 text-xl">
              <History className="h-6 w-6" />
              Rastreabilidade de Status dos Ativos
            </CardTitle>
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={handleExportStatusHistory} className="bg-green-600 hover:bg-green-700 text-white">
                <Download className="h-4 w-4 mr-2" />
                Exportar Excel
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data/Hora</TableHead>
                  <TableHead>Ativo</TableHead>
                  <TableHead>Status Anterior</TableHead>
                  <TableHead>Novo Status</TableHead>
                  <TableHead>Alterado Por</TableHead>
                  <TableHead>Observações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {statusHistory.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                      Nenhum histórico registrado.
                    </TableCell>
                  </TableRow>
                ) : (
                  statusHistory.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell>{new Date(log.changedAt).toLocaleString('pt-BR')}</TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-medium">{log.assetName}</span>
                          <span className="text-xs text-muted-foreground">{log.assetNumber}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-800 capitalize">
                          {log.oldStatus?.replace('_', ' ') || '-'}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-800 capitalize">
                          {log.newStatus?.replace('_', ' ') || '-'}
                        </span>
                      </TableCell>
                      <TableCell>{log.changedBy}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{log.notes || "-"}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      </TabsContent>

      {/* Seção de Histórico de Inventários Concluídos */}
      <TabsContent value="inventory-history">
      <div className="space-y-6">
      {/* Seção de Aprovações Pendentes */}
      <Card className="border-blue-200 bg-blue-50">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-blue-800 text-2xl">
            <CheckCircle2 className="h-5 w-5" />
            Aprovações de Inventário Pendentes ({pendingApprovals.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {pendingApprovals.length > 0 ? (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {pendingApprovals.map(schedule => (
                <div key={schedule.id} className="bg-white p-4 rounded-lg border border-blue-100 shadow-sm flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 mb-2">
                      <CalendarIcon className="h-5 w-5 text-blue-600" />
                      <span className="font-medium text-slate-800 text-lg">
                        Realizado em: {getLocalDateFromISO(schedule.date).toLocaleDateString('pt-BR')}
                      </span>
                    </div>
                    <div className="text-lg text-slate-600 mb-2">
                      <p><strong>{schedule.assetIds.length}</strong> ativos verificados.</p>
                      <div className="flex items-center gap-1 mt-1 text-base text-slate-500">
                        <User className="h-4 w-4" />
                        Responsáveis: {schedule.userIds.map(uid => users?.find(u => u.id === uid)?.name).filter(Boolean).join(", ") || "N/A"}
                      </div>
                    </div>
                  </div>
                  <Button onClick={() => handleApproveInventory(schedule)} className="w-full bg-blue-600 hover:bg-blue-700 text-white text-lg h-12">
                    Aceitar Contagem e Atualizar
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-lg text-blue-600/80">Nenhuma aprovação pendente no momento.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-slate-700 text-xl">
              <FileText className="h-6 w-6" />
              Histórico de Inventários Concluídos
            </CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          {schedulesByDate.length === 0 ? (
            <div className="text-center text-muted-foreground py-8 text-lg">
              Nenhum inventário concluído.
            </div>
          ) : (
            <div className="space-y-4">
              {schedulesByDateAndUser.map(([date, userGroups]) => {
                const daySchedules = userGroups.flatMap(([, schedules]) => schedules);
                return (
                  <div key={date} className="border rounded-md overflow-hidden">
                    <div 
                      className="bg-slate-100 p-3 flex items-center justify-between cursor-pointer hover:bg-slate-200 transition-colors"
                      onClick={() => toggleDate(date)}
                    >
                      <div className="flex items-center gap-2 font-medium text-slate-700 text-lg">
                        {expandedDates[date] ? <ChevronDown className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
                        <CalendarIcon className="h-5 w-5 text-slate-500" />
                        <span className="capitalize">
                          {new Date(date + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}
                        </span>
                        <span className="text-sm font-normal text-muted-foreground ml-2 bg-white px-2 py-0.5 rounded-full border">
                          {daySchedules.length} {daySchedules.length === 1 ? 'inventário' : 'inventários'}
                        </span>
                      </div>
                    </div>
                    
                    {expandedDates[date] && (
                    <div className="border-t space-y-2">
                      {userGroups.map(([userKey, userSchedules]) => {
                        const responsavelNames = userSchedules[0]?.userIds
                          .map(uid => users?.find(u => u.id === uid)?.name)
                          .filter(Boolean)
                          .join(", ") || "Sem responsável";
                        const userGroupKey = `${date}__${userKey}`;
                        const seenAssetIds = new Set<string>();
                        const groupedAssets = userSchedules.flatMap(schedule =>
                          schedule.assetIds.map(id => ({ id, schedule }))
                        ).filter(({ id }) => {
                          if (seenAssetIds.has(String(id))) return false;
                          seenAssetIds.add(String(id));
                          return true;
                        });
                        return (
                          <div key={userKey} className="border border-slate-200 rounded-lg overflow-hidden">
                            <div 
                              className="bg-slate-50 p-2 flex items-center justify-between cursor-pointer hover:bg-slate-100 transition-colors"
                              onClick={() => toggleUser(date, userKey)}
                            >
                              <div className="flex items-center gap-2">
                                <div className="flex flex-col items-start gap-1">
                                  <span className="font-medium text-slate-700 text-sm">{responsavelNames}</span>
                                  <span className="text-xs font-normal text-muted-foreground">
                                    {userSchedules.length} {userSchedules.length === 1 ? 'inventário' : 'inventários'}
                                  </span>
                                </div>
                                <Button variant="outline" size="sm" onClick={() => handleExportReport(userSchedules[0])} className="h-9 text-sm bg-white border-slate-300 hover:bg-slate-50 text-slate-700">
                                  <Download className="w-4 h-4 mr-2" />
                                  Exportar PDF
                                </Button>
                              </div>
                              <User className="w-4 h-4 text-slate-500 ml-3" />
                              {expandedUsers[userGroupKey] ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                            </div>
                            {expandedUsers[userGroupKey] && (
                              <div className="border-t">
                                <Table className="text-sm">
                                  <TableHeader>
                                    <TableRow>
                                      <TableHead className="text-sm">Ativo</TableHead>
                                      <TableHead className="text-sm">Nome</TableHead>
                                      <TableHead className="text-sm">CC Anterior</TableHead>
                                      <TableHead className="text-sm">Novo CC</TableHead>
                                      <TableHead className="text-right text-sm">Status</TableHead>
                                    </TableRow>
                                  </TableHeader>
                                  <TableBody>
                                    {groupedAssets.map(({ id, schedule }) => {
                                      const asset = assets?.find(a => a.id === id);
                                      const result = schedule.results?.find(r => r.assetId === id);
                                      const currentCC = typeof asset?.costCenter === 'object' && asset.costCenter ? (asset.costCenter as any).code : asset?.costCenter;
                                      return (
                                        <TableRow key={String(id)} className="hover:bg-slate-50/50">
                                          <TableCell className="font-mono text-base pl-6">{asset?.assetNumber}</TableCell>
                                          <TableCell className="text-lg">{asset?.name}</TableCell>
                                          <TableCell className="text-muted-foreground text-lg">{currentCC || "-"}</TableCell>
                                          <TableCell className={`text-lg ${result?.newCostCenter !== currentCC ? "text-orange-600 font-bold" : ""}`}>
                                            {result?.newCostCenter || currentCC || "-"}
                                          </TableCell>
                                          <TableCell className="text-right">
                                            {result?.verified ? (
                                              <span className="inline-flex items-center px-2 py-0.5 rounded text-sm font-medium bg-green-100 text-green-800">
                                                Verificado
                                              </span>
                                            ) : (
                                              <span className="text-muted-foreground text-sm">Pendente</span>
                                            )}
                                          </TableCell>
                                        </TableRow>
                                      );
                                    })}
                                </TableBody>
                              </Table>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    </div>
                  )}
            </div>
          )}
        )}
      </div>
        )}
        </CardContent>
      </Card>
      </div>
      </TabsContent>
      </Tabs>
    </div>
  );
}