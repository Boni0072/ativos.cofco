import { Fragment, useState, useMemo, useEffect } from "react";
import { db } from "@/lib/firebase";
import { collection, onSnapshot, updateDoc, doc } from "firebase/firestore";
import { ResponsiveContainer, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar, Tooltip as RechartsTooltip, PieChart, Pie, Cell, Legend, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, LabelList, Mail } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, TrendingUp, DollarSign, Package, Activity, BarChart3, ArrowUpRight, AlertTriangle, TrendingDown, Target, Wallet, X, ChevronDown, ChevronRight, Calendar, Clock, FileText, ChevronLeft, Bell, Check, Eye, ArrowRightLeft, Maximize, Minimize } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useLocation } from "wouter";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { useAuth } from "@/_core/hooks/useAuth";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";

const formatCurrency = (value: number) =>
  new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value);

const formatCurrencyCompact = (value: number) =>
  new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
  }).format(value);

const sendEmailNotification = (to: string, subject: string, body: string) => {
  const mailtoLink = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  window.location.href = mailtoLink;
  toast.info(`Abrindo cliente de e-mail para notificar ${to}`);
};

const getAssetValue = (asset: any, allExpenses: any[]) => {
    if (!asset) return 0;
    const assetExpenses = allExpenses.filter(e => String(e.assetId) === String(asset.id));
    const expensesTotal = assetExpenses.reduce((acc, curr) => acc + Number(curr.amount || 0), 0);
    return Number(asset.value || 0) + expensesTotal;
};

const normalize = (str: string) => str?.toLowerCase().trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "") || "";

const MOVEMENT_TYPES = [
    { value: "transfer_project", label: "Transferência entre Obras", type: "transfer" },
    { value: "transfer_cost_center", label: "Transferência de Centro de Custo", type: "transfer" },
    { value: "write_off_sale", label: "Baixa por Venda", type: "write_off" },
    { value: "write_off_obsolescence", label: "Baixa por Obsolescência", type: "write_off" },
    { value: "write_off_theft", label: "Baixa por Roubo/Furto", type: "write_off" },
    { value: "write_off_damage", label: "Baixa por Danos", type: "write_off" },
    { value: "write_off_partial", label: "Baixa Parcial", type: "partial_write_off" },
];

const statusLabels: { [key: string]: string } = {
    pending_approval: "Pendente",
    completed: "Concluído",
    rejected: "Rejeitado",
    em_transito: "Em Trânsito"
};

const SCHEDULE_STATUS_LABELS = {
  pending: "Pendente",
  completed: "Concluído",
  waiting_approval: "Em Aprovação"
} as const;

const ASSET_SCHEDULE_STATUS_CHART = [
  { status: 'pending', label: 'Agendado', color: '#3b82f6' },
  { status: 'completed', label: 'Realizado', color: '#22c55e' },
  { status: 'waiting_approval', label: 'Pendente', color: '#f97316' }
] as const;

const MOVEMENT_PERIOD_OPTIONS = [
  { value: 'all', label: 'Todo o histórico' },
  { value: 'today', label: 'Hoje' },
  { value: 'last_7_days', label: 'Últimos 7 dias' },
  { value: 'last_30_days', label: 'Últimos 30 dias' },
  { value: 'current_month', label: 'Mês atual' },
  { value: 'current_year', label: 'Ano atual' },
  { value: 'custom', label: 'Período personalizado' }
] as const;

const INVENTORY_SUGGESTION_PERIODS = [1, 2, 3, 6, 12, 24] as const;

// Helper para processar datas do Firestore (Timestamp) ou Strings ISO
const parseDate = (value: any): Date => {
  if (!value) return new Date();
  if (typeof value.toDate === 'function') return value.toDate(); // Firestore Timestamp
  if (value instanceof Date) return value;
  return new Date(value);
};

const getDateMonthsAgo = (months: number): Date => {
  const date = new Date();
  const dayOfMonth = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() - months);
  const lastDayOfTargetMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(dayOfMonth, lastDayOfTargetMonth));
  return date;
};

const getDateDaysAgo = (days: number): Date => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date;
};

const getInventoryCompletionDate = (schedule: any): Date | null => {
  const value = schedule?.completedAt || schedule?.approvedAt || schedule?.date;
  if (!value) return null;

  const date = parseDate(value);
  return Number.isFinite(date.getTime()) ? date : null;
};

const getScheduleAssetIds = (schedule: any): string[] => {
  const assetIds = Array.isArray(schedule?.assetIds) ? schedule.assetIds : [];
  const resultAssetIds = Array.isArray(schedule?.results)
    ? schedule.results.map((result: any) => result.assetId)
    : [];
  return [...new Set([...assetIds, ...resultAssetIds].filter(Boolean).map(String))];
};

const getMovementDayKey = (value: any): string | null => {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;

  const date = parseDate(value);
  if (!Number.isFinite(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export default function Dashboard() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const [viewMode, setViewMode] = useState<'assets'>('assets');
  const [depreciationType, setDepreciationType] = useState<'fiscal' | 'corporate'>('fiscal');
  const [showBurnRateDetails, setShowBurnRateDetails] = useState(false);
  const [showAssetsModal, setShowAssetsModal] = useState(false);
  const [scheduleStatusFilter, setScheduleStatusFilter] = useState<'all' | keyof typeof SCHEDULE_STATUS_LABELS>('all');
  const [inventorySuggestionPeriod, setInventorySuggestionPeriod] = useState('12');
  const [customInventorySuggestionDays, setCustomInventorySuggestionDays] = useState('30');
  const [inventorySuggestionAssetClass, setInventorySuggestionAssetClass] = useState('all');
  const [dailyMovementPeriod, setDailyMovementPeriod] = useState<typeof MOVEMENT_PERIOD_OPTIONS[number]['value']>('all');
  const [customMovementStart, setCustomMovementStart] = useState('');
  const [customMovementEnd, setCustomMovementEnd] = useState('');
  const [isTablesExpanded, setIsTablesExpanded] = useState(false);
  const [isDailyMovementExpanded, setIsDailyMovementExpanded] = useState(false);
  const [isAssetsExpanded, setIsAssetsExpanded] = useState(false);
  const [isScheduleAnalysisExpanded, setIsScheduleAnalysisExpanded] = useState(false);
  const [isMovementsExpanded, setIsMovementsExpanded] = useState(false);
  const [expandedRecentMovementTypes, setExpandedRecentMovementTypes] = useState<Record<string, boolean>>({});
  const [depreciationModalData, setDepreciationModalData] = useState<any | null>(null);
  const [selectedMonthDrilldown, setSelectedMonthDrilldown] = useState<{ monthIndex: number, year: number, schedules: any[] } | null>(null);
  const [selectedDayDrilldown, setSelectedDayDrilldown] = useState<{ day: number, schedules: any[] } | null>(null);
  const [selectedStatusDrilldown, setSelectedStatusDrilldown] = useState<{ status: string, scheduleStatus: string, assets: any[] } | null>(null);

  const [projects, setProjects] = useState<any[]>([]);
  const [costCenters, setCostCenters] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [assets, setAssets] = useState<any[]>([]);
  const [allBudgets, setAllBudgets] = useState<any[]>([]);
  const [assetClasses, setAssetClasses] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const customInventorySuggestionDaysValue = Number(customInventorySuggestionDays);
  const isInventorySuggestionPeriodValid = inventorySuggestionPeriod === 'custom'
    ? Number.isInteger(customInventorySuggestionDaysValue) && customInventorySuggestionDaysValue > 0
    : Number.isInteger(Number(inventorySuggestionPeriod)) && Number(inventorySuggestionPeriod) > 0;

  useEffect(() => {
    const unsubProjects = onSnapshot(collection(db, "projects"), (snapshot) => {
      setProjects(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    const unsubCostCenters = onSnapshot(collection(db, "cost_centers"), (snapshot) => {
      setCostCenters(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    const unsubExpenses = onSnapshot(collection(db, "expenses"), (snapshot) => {
      setExpenses(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    const unsubAssets = onSnapshot(collection(db, "assets"), (snapshot) => {
      setAssets(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    const unsubBudgets = onSnapshot(collection(db, "budgets"), (snapshot) => {
      setAllBudgets(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    const unsubAssetClasses = onSnapshot(collection(db, "asset_classes"), (snapshot) => {
      setAssetClasses(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    const unsubSchedules = onSnapshot(collection(db, "inventory_schedules"), (snapshot) => {
      setSchedules(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    const unsubMovements = onSnapshot(collection(db, "asset_movements"), (snapshot) => {
      setMovements(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    const unsubUsers = onSnapshot(collection(db, "users"), (snapshot) => {
      setUsers(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });

    // Pequeno delay para garantir que o loading não pisque muito rápido ou fique preso
    const timer = setTimeout(() => setIsLoading(false), 800);

    return () => {
      unsubProjects();
      unsubCostCenters();
      unsubExpenses();
      unsubAssets();
      unsubBudgets();
      unsubAssetClasses();
      unsubSchedules();
      unsubMovements();
      unsubUsers();
      clearTimeout(timer);
    };
  }, []);

  const getProjectName = (id: string) => projects.find(p => String(p.id) === String(id))?.name || "—";
  const getCostCenterName = (code: string) => {
      const cc = costCenters?.find((c: any) => c.code === code);
      return cc ? `${cc.code} - ${cc.name}` : code || "—";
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

  // Capex Metrics
  const totalCapex = expenses?.filter(e => e.type === 'capex').reduce((acc, curr) => acc + Number(curr.amount), 0) || 0;
  const totalOpex = expenses?.filter(e => e.type === 'opex').reduce((acc, curr) => acc + Number(curr.amount), 0) || 0;
  const totalExpenses = totalCapex + totalOpex;
  const capexPercentage = totalExpenses > 0 ? (totalCapex / totalExpenses) * 100 : 0;
  
  // Assets Metrics
  const totalAssetsValue = useMemo(() => {
    if (!assets) return 0;
    return assets.reduce((acc, asset) => {
      const assetExpenses = expenses?.filter(e => String(e.assetId) === String(asset.id)) || [];
      const cost = assetExpenses.reduce((sum, curr) => sum + Number(curr.amount), Number(asset.value || 0));
      return acc + cost;
    }, 0);
  }, [assets, expenses]);

  const totalAssets = assets?.length || 0;

  // Inventory Metrics
  const totalSchedules = schedules?.length || 0;
  const completedSchedules = schedules?.filter(s => s.status === 'completed').length || 0;
  const pendingSchedules = schedules?.filter(s => s.status === 'pending').length || 0;
  const waitingApprovalSchedules = schedules?.filter(s => s.status === 'waiting_approval').length || 0;
  const scheduleStatusCounts = {
    pending: pendingSchedules,
    completed: completedSchedules,
    waiting_approval: waitingApprovalSchedules,
    total: totalSchedules
  };
  const scheduledAssetRows = useMemo(() => {
    const rows: { asset: any; schedule: any; result: any }[] = [];
    schedules.forEach(schedule => {
      getScheduleAssetIds(schedule).forEach(assetId => {
        const asset = assets.find(item => String(item.id) === assetId);
        if (!asset) return;
        const result = (schedule.results || []).find((item: any) => String(item.assetId) === assetId);
        rows.push({ asset, schedule, result });
      });
    });
    return rows.sort((a, b) => parseDate(b.schedule.date).getTime() - parseDate(a.schedule.date).getTime());
  }, [assets, schedules]);

  // Asset Classes Metrics (Calculated)
  const assetClassesData = useMemo(() => {
    if (!assets || !expenses || !assetClasses) return [];
    
    const normalize = (str: string) => str?.toLowerCase().trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "") || "";

    const classMap: Record<string, { cost: number; depreciation: number; residual: number; count: number }> = {};

    assets.forEach((asset: any) => {
      // Calculate Cost (Asset Value + Linked Expenses)
      const assetExpenses = expenses.filter(e => String(e.assetId) === String(asset.id));
      const cost = assetExpenses.reduce((acc, curr) => acc + Number(curr.amount), Number(asset.value || 0));

      // Calculate Depreciation dynamically based on Last Run Date to match Depreciation Page
      let depreciation = Number(asset.accumulatedDepreciation || 0);
      
      const assetClassDef = assetClasses.find(c => normalize(c.name) === normalize(asset.assetClass));
      const usefulLifeYears = depreciationType === 'corporate' 
        ? (Number(asset.corporateUsefulLife) || Number(assetClassDef?.corporateUsefulLife) || 0)
        : (Number(asset.usefulLife) || Number(assetClassDef?.usefulLife) || 0);
      const lastDepreciationDateStr = asset.lastDepreciationDate;
      const dateToUse = asset.startDate;

      if (usefulLifeYears > 0 && dateToUse && asset.depreciationStatus !== 'paused' && lastDepreciationDateStr) {
          const depStart = getLocalDateFromISO(dateToUse);
          depStart.setMonth(depStart.getMonth() + 1, 1); // Standard rule: next month
          
          const lastRunDate = getLocalDateFromISO(lastDepreciationDateStr);
          const depStartMonth = depStart.getFullYear() * 12 + depStart.getMonth();
          const lastRunMonth = lastRunDate.getFullYear() * 12 + lastRunDate.getMonth();
          const assetEndMonth = depStartMonth + (usefulLifeYears * 12) - 1;
          
          const effectiveEndMonth = Math.min(lastRunMonth, assetEndMonth);
          
          if (effectiveEndMonth >= depStartMonth) {
              const residualValue = Number(asset.residualValue || 0);
              const depreciableAmount = Math.max(0, cost - residualValue);
              const monthlyDepreciation = depreciableAmount / (usefulLifeYears * 12);
              const monthsCount = effectiveEndMonth - depStartMonth + 1;
              depreciation = monthsCount * monthlyDepreciation;
          }
      }

      const residual = cost - depreciation;
      let className = asset.assetClass || "Não Classificado";

      if (asset.status === 'planejamento' || asset.status === 'em_desenvolvimento') {
        className = "Imobilizado em andamento";
      }

      if (!classMap[className]) {
        classMap[className] = { cost: 0, depreciation: 0, residual: 0, count: 0 };
      }

      classMap[className].cost += cost;
      classMap[className].depreciation += depreciation;
      classMap[className].residual += residual;
      classMap[className].count += 1;
    });

    return Object.entries(classMap)
      .map(([name, data]) => ({ name, ...data }))
      .sort((a, b) => b.cost - a.cost);
  }, [assets, expenses, assetClasses, depreciationType]);

  const assetClassesTotals = useMemo(() => {
    if (!assetClassesData) return null;
    return assetClassesData.reduce((acc, curr) => ({
      count: acc.count + curr.count,
      cost: acc.cost + curr.cost,
      depreciation: acc.depreciation + curr.depreciation,
      residual: acc.residual + curr.residual
    }), {
      count: 0,
      cost: 0,
      depreciation: 0,
      residual: 0
    });
  }, [assetClassesData]);

  // Monthly Depreciation Chart Data (Current Year)
  const monthlyDepreciationData = useMemo(() => {
    if (!assets || !expenses || !assetClasses) return [];

    const currentYear = new Date().getFullYear();
    const months = Array.from({ length: 12 }, (_, i) => i);
    
    return months.map(monthIndex => {
      const monthStart = new Date(currentYear, monthIndex, 1);
      const monthEnd = new Date(currentYear, monthIndex + 1, 0);
      
      let total = 0;
      
      const normalize = (str: string) => str?.toLowerCase().trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "") || "";

      assets.forEach((asset: any) => {
        const assetExpenses = expenses.filter(e => String(e.assetId) === String(asset.id));
        const cost = assetExpenses.reduce((acc, curr) => acc + Number(curr.amount), Number(asset.value || 0));
        
        const assetClassDef = assetClasses.find(c => normalize(c.name) === normalize(asset.assetClass));
        const usefulLifeYears = depreciationType === 'corporate' 
            ? (Number(asset.corporateUsefulLife) || Number(assetClassDef?.corporateUsefulLife) || 0)
            : (Number(asset.usefulLife) || Number(assetClassDef?.usefulLife) || 0);
        
        const lastDepreciationDateStr = asset.lastDepreciationDate;
        const dateToUse = asset.startDate;

        if (usefulLifeYears > 0 && dateToUse && asset.depreciationStatus !== 'paused') {
          const assetStart = getLocalDateFromISO(dateToUse);
          assetStart.setMonth(assetStart.getMonth() + 1, 1);

          const assetEnd = new Date(assetStart);
          assetEnd.setMonth(assetStart.getMonth() + (usefulLifeYears * 12));
          
          // Check if this month is realized (calculated)
          let isRealized = false;
          if (lastDepreciationDateStr) {
             const lastRunDate = getLocalDateFromISO(lastDepreciationDateStr);
             const lastRunStr = `${lastRunDate.getFullYear()}-${String(lastRunDate.getMonth() + 1).padStart(2, '0')}`;
             const currentMonthStr = `${currentYear}-${String(monthIndex + 1).padStart(2, '0')}`;
             if (lastRunStr >= currentMonthStr) isRealized = true;
          }

          if (isRealized && assetStart <= monthEnd && assetEnd > monthStart) {
             const residual = Number(asset.residualValue || 0);
             const depreciable = Math.max(0, cost - residual);
             const monthly = depreciable / (usefulLifeYears * 12);
             total += monthly;
          }
        }
      });

      const monthName = monthStart.toLocaleString('pt-BR', { month: 'short' });
      return { 
        name: monthName.charAt(0).toUpperCase() + monthName.slice(1), 
        value: total 
      };
    });
  }, [assets, expenses, assetClasses, depreciationType]);

  // Budget Control Metrics (FP&A)
  const budgetMetrics = useMemo(() => {
    if (!projects || !expenses || !allBudgets) return null;

    // Helper para obter o orçamento de um projeto, replicando a lógica da página de Budgets
    const getProjectBudget = (project: any) => {
      let plannedValue = Number(project.plannedValue || 0);
      if (plannedValue === 0) {
        const projectBudgets = allBudgets.filter((b: any) => String(b.projectId) === String(project.id));
        plannedValue = projectBudgets.reduce((sum, b) => sum + Number(b.plannedAmount || 0), 0);
      }
      return plannedValue;
    };

    // Considera TODOS os projetos para alinhar com a página de Budgets (que lista tudo)
    const allProjects = projects;
    const allProjectIds = new Set(allProjects.map(p => String(p.id)));
    
    // Garante que apenas despesas de projetos existentes sejam somadas
    const validExpenses = expenses.filter(e => allProjectIds.has(String(e.projectId)));

    const totalBudget = allProjects.reduce((acc, p) => acc + getProjectBudget(p), 0);
    const totalRealized = validExpenses.reduce((acc, e) => acc + Number(e.amount || 0), 0);
    const deviation = totalBudget - totalRealized;
    const consumptionPct = totalBudget > 0 ? (totalRealized / totalBudget) * 100 : 0;
    
    // Burn Rate (Average monthly expense of current year)
    const currentYear = new Date().getFullYear();
    const currentYearExpenses = validExpenses.filter(e => parseDate(e.date).getFullYear() === currentYear);
    const monthsElapsed = new Date().getMonth() + 1;
    const burnRate = currentYearExpenses.reduce((acc, e) => acc + Number(e.amount || 0), 0) / monthsElapsed;
    const runRate = burnRate * 12;

    // Cost Center Analysis
    const ccMap: Record<string, { budget: number; realized: number }> = {};
    
    allProjects.forEach(p => {
        const cc = p.costCenter || "Sem CC";
        if (!ccMap[cc]) ccMap[cc] = { budget: 0, realized: 0 };
        ccMap[cc].budget += getProjectBudget(p);
    });

    validExpenses.forEach(e => {
        // Find project for expense to get CC
        const project = allProjects.find(p => String(p.id) === String(e.projectId));
        const cc = project?.costCenter || "Sem CC";
        if (!ccMap[cc]) ccMap[cc] = { budget: 0, realized: 0 };
        ccMap[cc].realized += Number(e.amount || 0);
    });

    const costCenterMetrics = Object.entries(ccMap).map(([name, data]) => {
        const pct = data.budget > 0 ? (data.realized / data.budget) * 100 : 0;
        let status: 'verde' | 'amarelo' | 'vermelho' = 'verde';
        if (pct > 95) status = 'vermelho';
        else if (pct > 80) status = 'amarelo';

        return { name, ...data, pct, status, deviation: data.budget - data.realized };
    }).sort((a, b) => b.realized - a.realized);

    // Monthly Evolution (Budget vs Realized)
    const months = Array.from({ length: 12 }, (_, i) => i);
    
    // Distribuição do orçamento
    const monthlyBudgetMap = new Array(12).fill(0);
    
    allProjects.forEach(p => {
        // Prioriza a distribuição mensal manual se existir
        if (p.monthlyDistribution && Array.isArray(p.monthlyDistribution)) {
             p.monthlyDistribution.forEach((val: any, index: number) => {
                if (index < 12) {
                    monthlyBudgetMap[index] += Number(val || 0);
                }
            });
            return;
        }

        // Fallback: Distribuição linear baseada na duração dos projetos
        const planned = getProjectBudget(p);
        if (planned <= 0) return;

        const start = p.startDate ? parseDate(p.startDate) : new Date();
        // Se não houver data fim, assume fim do ano atual ou +1 ano para projeção
        const end = p.estimatedEndDate ? parseDate(p.estimatedEndDate) : new Date(start.getFullYear() + 1, start.getMonth(), 0);
        
        const currentYearStart = new Date(currentYear, 0, 1);
        const currentYearEnd = new Date(currentYear, 11, 31);

        // Interseção entre a duração do projeto e o ano atual
        const effectiveStart = start < currentYearStart ? currentYearStart : start;
        const effectiveEnd = end > currentYearEnd ? currentYearEnd : end;

        if (effectiveStart > effectiveEnd) return;

        // Calcula valor mensal (distribuição linear durante a vida do projeto)
        const totalMonthsDuration = Math.max(1, (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()) + 1);
        const monthlyAmount = planned / totalMonthsDuration;

        const startMonthIndex = effectiveStart.getFullYear() === currentYear ? effectiveStart.getMonth() : 0;
        const endMonthIndex = effectiveEnd.getFullYear() === currentYear ? effectiveEnd.getMonth() : 11;

        for (let i = startMonthIndex; i <= endMonthIndex; i++) {
            monthlyBudgetMap[i] += monthlyAmount;
        }
    });

    const monthlyEvolution = months.map(monthIndex => {
        const monthName = new Date(currentYear, monthIndex, 1).toLocaleString('pt-BR', { month: 'short' });
        const monthRealized = currentYearExpenses
            .filter(e => parseDate(e.date).getMonth() === monthIndex)
            .reduce((acc, e) => acc + Number(e.amount || 0), 0);
        
        return { name: monthName, realized: monthRealized, budget: monthlyBudgetMap[monthIndex] };
    });

    // Projects by Status (Count)
    const statusMap: Record<string, number> = {};
    allProjects.forEach(p => {
        const status = p.status || 'sem_status';
        statusMap[status] = (statusMap[status] || 0) + 1;
    });

    const projectsByStatus = Object.entries(statusMap)
      .map(([name, value]) => ({ name, displayName: name.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()), value }))
      .filter(item => item.value > 0)
      .sort((a, b) => b.value - a.value);

    return {
        totalBudget, totalRealized, deviation, consumptionPct, burnRate, runRate, costCenters: costCenterMetrics, monthlyEvolution, projectsByStatus
    };
  }, [projects, expenses, allBudgets]);

  // Análise de Movimentações
  const movementAnalysis = useMemo(() => {
    if (!movements.length || !costCenters.length || !assets.length) return null;

    const stats = {
      totalValueMoved: 0,
      transfersCount: 0,
      writeOffsCount: 0,
      pendingApproval: movements.filter(m => m.status === 'pending_approval').length,
      totalMovements: movements.length,
      completed: movements.filter(m => m.status === 'completed').length,
      rejected: movements.filter(m => m.status === 'rejected').length
    };
    
    const getCode = (val: any) => typeof val === 'object' && val ? val.code : val;

    const ccDataMap: Record<string, { 
        name: string, 
        balance: number, // For Saldo Líquido
        inMovements: any[],
        outMovements: any[],
        inCount: number,
        outCount: number,
        entradas: number,
        saidas: number,
        completed: number, // For Volume
        pending: number, // For Volume
        rejected: number, // For Volume
        total: number // For Volume
    }> = {};

    const initCC = (code: string) => {
        if (!code) return;
        if (!ccDataMap[code]) {
            const ccObj = costCenters.find(c => c.code === code);
            ccDataMap[code] = { 
                name: ccObj ? ccObj.name : code, 
                balance: 0,
                inMovements: [],
                outMovements: [],
                inCount: 0,
                outCount: 0,
                entradas: 0,
                saidas: 0,
                completed: 0,
                pending: 0,
                rejected: 0,
                total: 0
            };
        }
    };

    movements.forEach(m => {
      let val = Number(m.value || 0);

      if (val === 0 && m.assetId && assets.length > 0) {
        const asset = assets.find(a => a.id === m.assetId);
        if (asset) {
            const assetExpenses = expenses.filter(e => String(e.assetId) === String(asset.id));
            val = assetExpenses.reduce((acc, curr) => acc + Number(curr.amount), Number(asset.value || 0));
        }
      }

      stats.totalValueMoved += val;
      if (m.movementCategory === 'transfer') stats.transfersCount++;
      if (m.movementCategory === 'write_off' || m.movementCategory === 'partial_write_off') stats.writeOffsCount++;

      const origin = getCode(m.originCostCenter);
      const dest = getCode(m.destinationCostCenter);
      const status = m.status; // pending_approval, completed, rejected
      
      // For financial balance (Saldo Líquido)
      if (status !== 'rejected') {
          if (m.type === 'transfer_cost_center') {
            if (dest) {
                initCC(dest);
                ccDataMap[dest].balance += val;
                ccDataMap[dest].entradas += val;
                ccDataMap[dest].inMovements.push(m);
                ccDataMap[dest].inCount++;
            }
            if (origin) {
                initCC(origin);
                ccDataMap[origin].balance -= val;
                ccDataMap[origin].saidas += val;
                ccDataMap[origin].outMovements.push(m);
                ccDataMap[origin].outCount++;
            }
          } else if (m.movementCategory === 'write_off' || m.movementCategory === 'partial_write_off') {
            if (origin) {
                initCC(origin);
                ccDataMap[origin].balance -= val;
                ccDataMap[origin].saidas += val;
                ccDataMap[origin].outMovements.push(m);
                ccDataMap[origin].outCount++;
            }
          }
      }

      // For volume chart (by status)
      const targetCC = (m.movementCategory === 'transfer' && (status === 'completed' || status === 'pending_approval') && dest) ? dest : origin;
      if (targetCC) {
        initCC(targetCC);
        if (status === 'completed') ccDataMap[targetCC].completed++;
        else if (status === 'pending_approval') ccDataMap[targetCC].pending++;
        else if (status === 'rejected') ccDataMap[targetCC].rejected++;
        ccDataMap[targetCC].total++;
      }
    });

    const performanceData = Object.values(ccDataMap)
      .sort((a, b) => (b.inCount + b.outCount) - (a.inCount + a.outCount))
      .slice(0, 10);

    const recentMovements = [...movements]
        .sort((a, b) => parseDate(b.date).getTime() - parseDate(a.date).getTime())
        .slice(0, 5);

    return { stats, performanceData, recentMovements };
  }, [movements, costCenters, assets, expenses]);

  const recentMovementGroups = useMemo(() => {
    const groups = new Map<string, { label: string; movements: any[] }>();

    movementAnalysis?.recentMovements.forEach(movement => {
      const key = String(movement.type || "unknown");
      const label = MOVEMENT_TYPES.find(type => type.value === key)?.label || "Outros";
      const group = groups.get(key);

      if (group) {
        group.movements.push(movement);
      } else {
        groups.set(key, { label, movements: [movement] });
      }
    });

    return Array.from(groups.entries()).map(([key, group]) => ({ key, ...group }));
  }, [movementAnalysis]);

  const dailyMovementData = useMemo(() => {
    const dailyData = new Map<string, {
      dateKey: string;
      name: string;
      movementCount: number;
      inCount: number;
      outCount: number;
      entradas: number;
      saidas: number;
      inMovements: any[];
      outMovements: any[];
    }>();

    movements.forEach(movement => {
      if (movement.status === 'rejected') return;
      const dayKey = getMovementDayKey(movement.date);
      if (!dayKey) return;

      const dateParts = dayKey.split('-').map(Number);
      const name = new Date(dateParts[0], dateParts[1] - 1, dateParts[2])
        .toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
      if (!dailyData.has(dayKey)) {
        dailyData.set(dayKey, {
          dateKey: dayKey,
          name,
          movementCount: 0,
          inCount: 0,
          outCount: 0,
          entradas: 0,
          saidas: 0,
          inMovements: [],
          outMovements: []
        });
      }

      const day = dailyData.get(dayKey)!;
      day.movementCount++;
      let value = Number(movement.value || 0);
      if (value === 0 && movement.assetId) {
        const asset = assets.find(item => String(item.id) === String(movement.assetId));
        if (asset) value = getAssetValue(asset, expenses);
      }

      if (movement.movementCategory === 'transfer') {
        day.inCount++;
        day.outCount++;
        day.entradas += value;
        day.saidas += value;
        day.inMovements.push({ ...movement, id: `${movement.id}-in` });
        day.outMovements.push({ ...movement, id: `${movement.id}-out` });
      } else if (movement.movementCategory === 'write_off' || movement.movementCategory === 'partial_write_off') {
        day.outCount++;
        day.saidas += value;
        day.outMovements.push({ ...movement, id: `${movement.id}-out` });
      }
    });

    return Array.from(dailyData.entries())
      .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
      .map(([, data]) => data);
  }, [movements, assets, expenses]);

  const filteredDailyMovementData = useMemo(() => {
    const today = new Date();
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const formatDateKey = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    let startDate: Date;
    let endDate: Date;

    if (dailyMovementPeriod === 'all') {
      if (!dailyMovementData.length) return [];
      const firstDate = dailyMovementData[0].dateKey.split('-').map(Number);
      const lastDate = dailyMovementData[dailyMovementData.length - 1].dateKey.split('-').map(Number);
      startDate = new Date(firstDate[0], firstDate[1] - 1, firstDate[2]);
      endDate = new Date(lastDate[0], lastDate[1] - 1, lastDate[2]);
    } else if (dailyMovementPeriod === 'custom') {
      if (!customMovementStart && !customMovementEnd) return [];
      const firstDate = dailyMovementData[0]?.dateKey.split('-').map(Number);
      const lastDate = dailyMovementData[dailyMovementData.length - 1]?.dateKey.split('-').map(Number);
      const startKey = customMovementStart || (firstDate ? formatDateKey(new Date(firstDate[0], firstDate[1] - 1, firstDate[2])) : '');
      const endKey = customMovementEnd || (lastDate
        ? formatDateKey(new Date(lastDate[0], lastDate[1] - 1, lastDate[2]))
        : formatDateKey(todayStart));
      if (!startKey || !endKey) return [];
      const startParts = startKey.split('-').map(Number);
      const endParts = endKey.split('-').map(Number);
      startDate = new Date(startParts[0], startParts[1] - 1, startParts[2]);
      endDate = new Date(endParts[0], endParts[1] - 1, endParts[2]);
    } else {
      startDate = new Date(todayStart);
      endDate = new Date(todayStart);
      if (dailyMovementPeriod === 'last_7_days') startDate.setDate(startDate.getDate() - 6);
      if (dailyMovementPeriod === 'last_30_days') startDate.setDate(startDate.getDate() - 29);
      if (dailyMovementPeriod === 'current_month') {
        startDate = new Date(today.getFullYear(), today.getMonth(), 1);
        endDate = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      }
      if (dailyMovementPeriod === 'current_year') {
        startDate = new Date(today.getFullYear(), 0, 1);
        endDate = new Date(today.getFullYear(), 11, 31);
      }
    }

    if (startDate > endDate) return [];
    const movementsByDate = new Map(dailyMovementData.map(item => [item.dateKey, item]));
    const rangeData = [];
    const date = new Date(startDate);
    while (date <= endDate) {
      const dateKey = formatDateKey(date);
      const existing = movementsByDate.get(dateKey);
      rangeData.push(existing || {
        dateKey,
        name: date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }),
        movementCount: 0,
        inCount: 0,
        outCount: 0,
        entradas: 0,
        saidas: 0,
        inMovements: [],
        outMovements: []
      });
      date.setDate(date.getDate() + 1);
    }
    return rangeData;
  }, [dailyMovementData, dailyMovementPeriod, customMovementStart, customMovementEnd]);

  // Asset Movement Data (Current Year)
  const assetMovementData = useMemo(() => {
    if (!assets || !expenses || !assetClasses) return [];

    const currentYear = new Date().getFullYear();
    const startOfYear = new Date(currentYear, 0, 1);
    const now = new Date();

    const movementMap: Record<string, { 
      initialCost: number; 
      additions: number; 
      transfers: number;
      writeOffs: number;
      initialDepreciation: number; 
      periodDepreciation: number; 
    }> = {};
    
    const normalize = (str: string) => str?.toLowerCase().trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "") || "";

    assets.forEach((asset: any) => {
      // Cost Calculation
      const assetExpenses = expenses.filter(e => String(e.assetId) === String(asset.id));
      const totalCost = assetExpenses.reduce((acc, curr) => acc + Number(curr.amount), Number(asset.value || 0));
      
      // Date determination
      const acquisitionDateStr = asset.startDate; 
      const acquisitionDate = getLocalDateFromISO(acquisitionDateStr);
      
      const availabilityDateStr = asset.availabilityDate;
      const availabilityDate = availabilityDateStr ? getLocalDateFromISO(availabilityDateStr) : null;

      const writeOffDateStr = asset.writeOffDate;
      const writeOffDate = writeOffDateStr ? getLocalDateFromISO(writeOffDateStr) : null;

      // Determine if it's a transfer this year (CIP -> Class)
      let isTransfer = false;
      if (asset.status?.toLowerCase() === 'concluido') {
          if (availabilityDate && availabilityDate.getFullYear() === currentYear) {
              isTransfer = true;
          } else if (acquisitionDate >= startOfYear) {
              isTransfer = true;
          }
      }

      // Determine if it's a write-off this year
      let isWriteOff = false;
      if (asset.status?.toLowerCase() === 'baixado' && writeOffDate && writeOffDate.getFullYear() === currentYear) {
          isWriteOff = true;
      }

      let className = asset.assetClass || "Não Classificado";
      if (asset.status === 'planejamento' || asset.status === 'em_desenvolvimento' || isTransfer) {
        className = "Imobilizado em andamento";
      }

      if (!movementMap[className]) {
        movementMap[className] = { initialCost: 0, additions: 0, transfers: 0, writeOffs: 0, initialDepreciation: 0, periodDepreciation: 0 };
      }
      
      // Cost Movement
      if (acquisitionDate < startOfYear) {
        movementMap[className].initialCost += totalCost;
      } else {
        movementMap[className].additions += totalCost;
      }

      // Handle Transfer
      if (isTransfer) {
          movementMap[className].transfers -= totalCost;
          
          const destClass = asset.assetClass || "Não Classificado";
          if (!movementMap[destClass]) {
             movementMap[destClass] = { initialCost: 0, additions: 0, transfers: 0, writeOffs: 0, initialDepreciation: 0, periodDepreciation: 0 };
          }
          movementMap[destClass].transfers += totalCost;
      }

      // Handle Write-Off
      if (isWriteOff) {
          movementMap[className].writeOffs += totalCost;
      }

      // Depreciation Calculation
      const assetClassDef = assetClasses.find(c => normalize(c.name) === normalize(asset.assetClass));
      const usefulLifeYears = depreciationType === 'corporate' 
        ? (Number(asset.corporateUsefulLife) || Number(assetClassDef?.corporateUsefulLife) || 0)
        : (Number(asset.usefulLife) || Number(assetClassDef?.usefulLife) || 0);
      
      let calculatedAccumulated = Number(asset.accumulatedDepreciation || 0);
      const depreciationStartStr = asset.startDate;
      const lastDepreciationDateStr = asset.lastDepreciationDate;
      
      if (depreciationStartStr) {
        const depStart = getLocalDateFromISO(depreciationStartStr);
        depStart.setMonth(depStart.getMonth() + 1, 1);

        const residualValue = Number(asset.residualValue || 0);
        const depreciableAmount = Math.max(0, totalCost - residualValue);
        
        let initialDep = 0;
        let periodDep = 0;
        
        if (usefulLifeYears > 0) {
            const monthlyDepreciation = depreciableAmount / (usefulLifeYears * 12);

            // Calculate Period Depreciation based on Last Run Date (Realized)
            if (lastDepreciationDateStr) {
                const lastRunDate = getLocalDateFromISO(lastDepreciationDateStr);
                
                const depStartMonthIndex = depStart.getFullYear() * 12 + depStart.getMonth();
                const lastRunMonthIndex = lastRunDate.getFullYear() * 12 + lastRunDate.getMonth();
                const assetEndMonthIndex = depStartMonthIndex + (usefulLifeYears * 12) - 1;
                
                const effectiveEndIndex = Math.min(lastRunMonthIndex, assetEndMonthIndex);
                
                if (effectiveEndIndex >= depStartMonthIndex) {
                    // Recalculate Total Accumulated based on dates to ensure consistency
                    const totalMonthsCount = effectiveEndIndex - depStartMonthIndex + 1;
                    calculatedAccumulated = totalMonthsCount * monthlyDepreciation;

                    // Now split this calculated total into Period and Initial
                    
                    const now = new Date();
                    const currentSystemMonthIndex = now.getFullYear() * 12 + now.getMonth();
                    
                    // Logic: Use System Period, or Previous (Last Run) if System not run
                    let targetMonthIndex = currentSystemMonthIndex;
                    if (lastRunMonthIndex < currentSystemMonthIndex) {
                        targetMonthIndex = lastRunMonthIndex;
                    }

                    if (totalMonthsCount > 0) {
                        // If the asset was depreciated in the target month
                        if (targetMonthIndex >= depStartMonthIndex && targetMonthIndex <= effectiveEndIndex) {
                            // Period is the single month amount (calculated theoretically to ensure consistency)
                            periodDep = monthlyDepreciation;
                            
                            // Safety check: cannot exceed what is in DB
                            if (periodDep > calculatedAccumulated) periodDep = calculatedAccumulated;

                            // Initial is the rest
                            initialDep = calculatedAccumulated - periodDep;
                        } else {
                            // If asset finished depreciating before target month, or hasn't started in target month
                            // Everything is Initial (Prior)
                            initialDep = calculatedAccumulated;
                            periodDep = 0;
                        }
                    }
                }
            } else if (calculatedAccumulated > 0) {
                 // Fallback if no last run date but has accumulated value (e.g. imported legacy data)
                 if (depStart < startOfYear) initialDep = calculatedAccumulated;
                 else periodDep = calculatedAccumulated;
            }

        } else {
             // Fallback if no useful life: allocate based on start date
             if (depStart < startOfYear) initialDep = calculatedAccumulated;
             else periodDep = calculatedAccumulated;
        }

        if (className === "Imobilizado em andamento") {
            if (isTransfer) {
                const destClass = asset.assetClass || "Não Classificado";
                if (movementMap[destClass]) {
                    movementMap[destClass].initialDepreciation += initialDep;
                    movementMap[destClass].periodDepreciation += periodDep;
                }
            }
        } else {
            movementMap[className].initialDepreciation += initialDep;
            movementMap[className].periodDepreciation += periodDep;
        }
      }
    });

    return Object.entries(movementMap).map(([name, data]) => ({
      name,
      ...data,
      finalCost: data.initialCost + data.additions + data.transfers - data.writeOffs,
      finalDepreciation: data.initialDepreciation + data.periodDepreciation,
      netValue: (data.initialCost + data.additions + data.transfers - data.writeOffs) - (data.initialDepreciation + data.periodDepreciation)
    })).sort((a, b) => b.finalCost - a.finalCost);
  }, [assets, expenses, assetClasses, depreciationType]);

  const assetMovementTotals = useMemo(() => {
    if (!assetMovementData) return null;
    return assetMovementData.reduce((acc, curr) => ({
      initialCost: acc.initialCost + curr.initialCost,
      additions: acc.additions + curr.additions,
      transfers: acc.transfers + curr.transfers,
      writeOffs: acc.writeOffs + curr.writeOffs,
      finalCost: acc.finalCost + curr.finalCost,
      initialDepreciation: acc.initialDepreciation + curr.initialDepreciation,
      periodDepreciation: acc.periodDepreciation + curr.periodDepreciation,
      finalDepreciation: acc.finalDepreciation + curr.finalDepreciation,
      netValue: acc.netValue + curr.netValue
    }), {
      initialCost: 0,
      additions: 0,
      transfers: 0,
      writeOffs: 0,
      finalCost: 0,
      initialDepreciation: 0,
      periodDepreciation: 0,
      finalDepreciation: 0,
      netValue: 0
    });
  }, [assetMovementData]);

  const movementTotals = useMemo(() => {
    if (!depreciationModalData || !assets || !expenses || !assetClasses) return null;

    let inMonthly = 0;
    let outMonthly = 0;

    const process = (movements: any[], isIn: boolean) => {
        if (!movements) return;
        movements.forEach(m => {
            const asset = assets.find(a => a.id === m.assetId);
            if (asset) {
                // Monthly Calculation
                const cost = getAssetValue(asset, expenses);
                const normalize = (str: string) => str?.toLowerCase().trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "") || "";
                const assetClassDef = assetClasses.find(c => normalize(c.name) === normalize(asset.assetClass));
                const usefulLifeYears = depreciationType === 'corporate' 
                    ? (Number(asset.corporateUsefulLife) || Number(assetClassDef?.corporateUsefulLife) || 0)
                    : (Number(asset.usefulLife) || Number(assetClassDef?.usefulLife) || 0);
                const residualValue = Number(asset.residualValue || 0);
                const depreciableValue = Math.max(0, cost - residualValue);
                const monthly = (usefulLifeYears > 0 && depreciableValue > 0) ? depreciableValue / (usefulLifeYears * 12) : 0;
                
                if (isIn) {
                    inMonthly += monthly;
                } else {
                    outMonthly += monthly;
                }
            }
        });
    };

    process(depreciationModalData.inMovements, true);
    process(depreciationModalData.outMovements, false);

    return { inMonthly, outMonthly };
  }, [depreciationModalData, assets, expenses, assetClasses, depreciationType]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader2 className="animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-4">
        <Button 
          variant="outline" 
          onClick={() => setViewMode(prev => (prev === 'budget' ? 'assets' : 'budget'))}
          className="p-2 h-auto rounded-full transition-all duration-300 hover:shadow-md group border-slate-200 hover:border-blue-300 hover:bg-blue-50/30"
          title="Alternar Visão (Budget -> Ativos)"
        >
          <div className="animate-bounce">
            <img 
              src="/cofco.png" 
              alt="Alternar Visão" 
              className={`w-24 h-24 transition-all duration-700 ease-in-out group-hover:scale-110 drop-shadow-lg object-contain ${viewMode !== 'assets' ? 'rotate-[360deg]' : 'rotate-0'}`} 
            />
          </div>
        </Button>
        <h1 className="text-3xl font-bold text-slate-700">
          Dashboard: Gestão de Ativos
        </h1>
      </div>


      {/* Seção Imobilizado */}
      {viewMode === 'assets' && (
      <div className="space-y-4 animate-in fade-in duration-500">
        <div className="flex items-center justify-between">
            <div 
                className="flex items-center gap-2 cursor-pointer select-none"
                onClick={() => setIsAssetsExpanded(!isAssetsExpanded)}
            >
                {isAssetsExpanded ? <ChevronDown className="h-6 w-6 text-slate-600" /> : <ChevronRight className="h-6 w-6 text-slate-600" />}
                <div className="p-2 bg-orange-100 rounded-lg">
                    <Package className="w-6 h-6 text-orange-600" />
                </div>
                <h2 className="text-xl font-semibold text-slate-700">Gestão do Imobilizado (Ativos)</h2>
            </div>
            <Button 
                variant="ghost" 
                size="sm" 
                onClick={() => setDepreciationType(prev => prev === 'fiscal' ? 'corporate' : 'fiscal')}
                className="text-xs text-slate-400 hover:text-slate-600"
            >
                {depreciationType === 'fiscal' ? 'Visão Fiscal' : 'Visão Societária'}
            </Button>
        </div>

        {isAssetsExpanded && (
        <>
        <div className="grid md:grid-cols-2 gap-6">
            <div className="md:col-span-1 space-y-6">
                <div className="grid grid-cols-1 gap-6">
                    <Card className="bg-gradient-to-br from-white to-slate-50 py-3 gap-1 shadow-sm">
                        <CardHeader className="pb-0">
                            <CardTitle className="text-base font-medium text-slate-500">Valor Total em Ativos</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="text-3xl font-bold text-slate-800">{formatCurrency(totalAssetsValue)}</div>
                            <div className="flex items-center gap-2 mt-1">
                                <span className="text-sm px-2 py-1 bg-green-100 text-green-700 rounded-full font-medium flex items-center">
                                    <ArrowUpRight className="w-3 h-3 mr-1" /> {totalAssets} {totalAssets === 1 ? 'ativo' : 'ativos'}
                                </span>
                            </div>
                        </CardContent>
                    </Card>

                    <Card 
                        className="py-3 gap-1 shadow-sm cursor-pointer hover:bg-slate-50 transition-colors"
                        onClick={() => setShowAssetsModal(true)}
                    >
                        <CardHeader className="pb-0">
                            <CardTitle className="text-base font-medium text-slate-500">Status dos Ativos</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="flex justify-between items-end mb-2">
                                <div>
                                    <span className="text-3xl font-bold text-slate-700">{scheduleStatusCounts.total}</span>
                                    <span className="text-sm text-muted-foreground ml-2">Total</span>
                                </div>
                            </div>
                            <div className="space-y-3">
                                {ASSET_SCHEDULE_STATUS_CHART.map(({ status, label, color }) => {
                                    const count = scheduleStatusCounts[status];
                                    const percentage = scheduleStatusCounts.total > 0
                                        ? (count / scheduleStatusCounts.total) * 100
                                        : 0;
                                    return (
                                        <div key={status}>
                                            <div className="flex justify-between text-base">
                                                <span className="text-slate-600">{label}</span>
                                                <span className="font-medium">
                                                    {count} <span className="text-muted-foreground">({percentage.toFixed(1)}%)</span>
                                                </span>
                                            </div>
                                            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                                                <div className="h-full" style={{ width: `${percentage}%`, backgroundColor: color }} />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>

            <div className="md:col-span-1">
            <Card className="h-full flex flex-col">
                <CardHeader className="pb-2">
                    <CardTitle className="text-lg font-semibold text-slate-700">Distribuição por Classe (Custo)</CardTitle>
                </CardHeader>
                <CardContent className="flex-1 min-h-[350px]">
                    <div className="h-full w-full">
                        <ResponsiveContainer width="100%" height="100%">
                            <RadarChart cx="50%" cy="50%" outerRadius="80%" data={assetClassesData.slice(0, 6)}>
                                <PolarGrid stroke="#cbd5e1" />
                                <PolarAngleAxis
                                    dataKey="name"
                                    tick={{ fill: '#475569', fontSize: 13, fontWeight: 500 }}
                                    tickFormatter={(val, index) => {
                                        const label = val.toLowerCase() === 'imobilizado em andamento' ? 'Andamento' : val.split(' ')[0];
                                        return `${label} (${assetClassesData[index]?.count ?? 0})`;
                                    }}
                                />
                                <PolarRadiusAxis angle={30} domain={[0, 'auto']} tick={{ fill: '#64748b', fontSize: 12 }} tickFormatter={(value) => new Intl.NumberFormat('pt-BR', { notation: "compact" }).format(value)} />
                                <Radar name="Custo" dataKey="cost" stroke="#09c357" fill="#09c357" fillOpacity={0.7} />
                                <RechartsTooltip 
                                    formatter={(value: number, _name: string, item: any) => [
                                        formatCurrency(value),
                                        `Custo - ${item.payload.count} ${item.payload.count === 1 ? 'ativo' : 'ativos'}`
                                    ]}
                                    contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e2e8f0', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                                    itemStyle={{ color: '#ea580c', fontWeight: 600 }}
                                />
                            </RadarChart>
                        </ResponsiveContainer>
                    </div>
                </CardContent>
            </Card>
            </div>
        </div>
        </>
        )}

        {/* Seção de Movimentações e Desempenho */}
        <div className="space-y-6">
            <div 
                className="flex items-center gap-2 cursor-pointer select-none"
                onClick={() => setIsMovementsExpanded(!isMovementsExpanded)}
            >
                {isMovementsExpanded ? <ChevronDown className="h-6 w-6 text-slate-600" /> : <ChevronRight className="h-6 w-6 text-slate-600" />}
                <div className="flex items-center gap-2">
                    <div className="p-2 bg-indigo-100 rounded-lg">
                        <ArrowRightLeft className="w-6 h-6 text-indigo-600" />
                    </div>
                    <h2 className="text-xl font-semibold text-slate-700">Análise de Movimentações e Desempenho</h2>
                </div>
            </div>

            {isMovementsExpanded && movementAnalysis && (
            <div className="space-y-6 animate-in fade-in slide-in-from-top-4 duration-300">
                <div className="grid md:grid-cols-4 gap-4">
                    <Card className="border-l-4 border-l-indigo-500 shadow-sm py-3">
                        <CardHeader className="pb-0"><CardTitle className="text-sm font-medium text-slate-500 uppercase tracking-wider">Valor Total Movimentado</CardTitle></CardHeader>
                        <CardContent><div className="text-2xl font-bold text-slate-800">{formatCurrency(movementAnalysis.stats.totalValueMoved)}</div></CardContent>
                    </Card>
                    <Card className="border-l-4 border-l-blue-500 shadow-sm py-3">
                        <CardHeader className="pb-0"><CardTitle className="text-sm font-medium text-slate-500 uppercase tracking-wider">Transferências</CardTitle></CardHeader>
                        <CardContent><div className="text-2xl font-bold text-slate-800">{movementAnalysis.stats.transfersCount}</div></CardContent>
                    </Card>
                    <Card className="border-l-4 border-l-red-500 shadow-sm py-3">
                        <CardHeader className="pb-0"><CardTitle className="text-sm font-medium text-slate-500 uppercase tracking-wider">Baixas Realizadas</CardTitle></CardHeader>
                        <CardContent><div className="text-2xl font-bold text-slate-800">{movementAnalysis.stats.writeOffsCount}</div></CardContent>
                    </Card>
                    <Card className={`border-l-4 shadow-sm py-3 ${movementAnalysis.stats.pendingApproval > 0 ? 'border-l-orange-500 bg-orange-50' : 'border-l-green-500'}`}>
                        <CardHeader className="pb-0"><CardTitle className="text-sm font-medium text-slate-500 uppercase tracking-wider">Aprovações Pendentes</CardTitle></CardHeader>
                        <CardContent><div className={`text-2xl font-bold ${movementAnalysis.stats.pendingApproval > 0 ? 'text-orange-600' : 'text-green-600'}`}>{movementAnalysis.stats.pendingApproval}</div></CardContent>
                    </Card>
                </div>

                <div className="grid md:grid-cols-2 gap-6">
                    <Card>
                        <CardHeader className="flex flex-col gap-3 pb-2 sm:flex-row sm:items-start sm:justify-between">
                            <CardTitle className="text-lg font-semibold text-slate-700">Movimentação de Ativos por Dia (Quantidade)</CardTitle>
                            <div className="flex w-full flex-col gap-2 sm:w-auto">
                                <div className="flex flex-wrap items-center gap-1 sm:justify-end">
                                    <span id="daily-movement-period-label" className="text-sm text-slate-500">Período</span>
                                    <Select
                                        value={dailyMovementPeriod}
                                        onValueChange={(value) => {
                                            if (
                                                value === 'all'
                                                || value === 'today'
                                                || value === 'last_7_days'
                                                || value === 'last_30_days'
                                                || value === 'current_month'
                                                || value === 'current_year'
                                                || value === 'custom'
                                            ) {
                                                setDailyMovementPeriod(value);
                                            }
                                        }}
                                    >
                                        <SelectTrigger aria-labelledby="daily-movement-period-label" className="w-[190px]">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {MOVEMENT_PERIOD_OPTIONS.map(option => (
                                                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    <Button
                                        size="icon"
                                        variant="outline"
                                        onClick={() => setIsDailyMovementExpanded(!isDailyMovementExpanded)}
                                        aria-label={isDailyMovementExpanded ? "Minimizar gráfico" : "Expandir gráfico"}
                                    >
                                        {isDailyMovementExpanded ? <Minimize size={14} /> : <Maximize size={14} />}
                                    </Button>
                                </div>
                                {dailyMovementPeriod === 'custom' && (
                                    <div className="grid grid-cols-2 gap-2">
                                        <div className="space-y-1">
                                            <label htmlFor="daily-movement-start" className="text-xs text-slate-500">De</label>
                                            <Input
                                                id="daily-movement-start"
                                                type="date"
                                                value={customMovementStart}
                                                max={customMovementEnd || undefined}
                                                onChange={(event) => {
                                                    const value = event.target.value;
                                                    setCustomMovementStart(value);
                                                    if (value && customMovementEnd && value > customMovementEnd) {
                                                        setCustomMovementEnd(value);
                                                    }
                                                }}
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <label htmlFor="daily-movement-end" className="text-xs text-slate-500">Até</label>
                                            <Input
                                                id="daily-movement-end"
                                                type="date"
                                                value={customMovementEnd}
                                                min={customMovementStart || undefined}
                                                onChange={(event) => {
                                                    const value = event.target.value;
                                                    setCustomMovementEnd(value);
                                                    if (value && customMovementStart && value < customMovementStart) {
                                                        setCustomMovementStart(value);
                                                    }
                                                }}
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="h-[350px] w-full">
                                <ResponsiveContainer width="100%" height="100%">
                                    <LineChart 
                                        data={filteredDailyMovementData}
                                        margin={{ top: 20, right: 25, left: 0, bottom: 55 }}
                                        onClick={(e) => {
                                            const selectedDay = e?.activePayload?.[0]?.payload;
                                            if (selectedDay?.movementCount > 0) {
                                                setDepreciationModalData(selectedDay);
                                            }
                                        }}
                                    >
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                        <XAxis
                                            dataKey="name"
                                            angle={-45}
                                            textAnchor="end"
                                            interval="preserveStartEnd"
                                            tick={{ fill: '#64748b', fontSize: 10 }}
                                            height={70}
                                        />
                                        <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} allowDecimals={false} />
                                        <RechartsTooltip formatter={(val: number) => `${val} movimentações`} />
                                        <Line
                                            type="monotone"
                                            dataKey="movementCount"
                                            name="Movimentações"
                                            stroke="#6366f1"
                                            strokeWidth={3}
                                            dot={{ r: 3, fill: '#6366f1', strokeWidth: 0 }}
                                            activeDot={{ r: 6, cursor: 'pointer' }}
                                        >
                                            <LabelList dataKey="movementCount" position="top" offset={8} formatter={(val: number) => val > 0 ? val : ''} style={{ fontSize: 11, fontWeight: 600, fill: '#4338ca' }} />
                                        </Line>
                                    </LineChart>
                                </ResponsiveContainer>
                            </div>
                            <p className="text-[10px] text-muted-foreground mt-4 italic text-center">
                                {dailyMovementPeriod === 'custom' && !customMovementStart && !customMovementEnd
                                    ? '* Selecione uma data inicial e/ou final para aplicar o período.'
                                    : '* Quantidade de movimentações não rejeitadas por dia no período selecionado.'}
                            </p>
                        </CardContent>
                    </Card>

                    {isDailyMovementExpanded && (
                        <Dialog open={isDailyMovementExpanded} onOpenChange={setIsDailyMovementExpanded}>
                            <DialogContent className="sm:max-w-[900px] md:max-w-[1100px] lg:max-w-[1400px] p-0">
                                <DialogHeader className="p-4 bg-slate-50 border-b">
                                    <div className="flex flex-row items-center justify-between gap-2">
                                        <DialogTitle className="text-lg font-semibold text-slate-700">
                                            Movimentação de Ativos por Dia (Quantidade)
                                        </DialogTitle>
                                        <Button
                                            size="icon"
                                            variant="outline"
                                            onClick={() => setIsDailyMovementExpanded(false)}
                                            aria-label="Fechar visualização expandida"
                                        >
                                            <X size={16} />
                                        </Button>
                                    </div>
                                </DialogHeader>
                                <div className="p-4">
                                    <div className="h-[500px] w-full">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <LineChart
                                                data={filteredDailyMovementData}
                                                margin={{ top: 20, right: 25, left: 0, bottom: 55 }}
                                            >
                                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                                <XAxis
                                                    dataKey="name"
                                                    angle={-45}
                                                    textAnchor="end"
                                                    interval="preserveStartEnd"
                                                    tick={{ fill: '#64748b', fontSize: 10 }}
                                                    height={70}
                                                />
                                                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} allowDecimals={false} />
                                                <RechartsTooltip formatter={(val: number) => `${val} movimentações`} />
                                                <Line
                                                    type="monotone"
                                                    dataKey="movementCount"
                                                    name="Movimentações"
                                                    stroke="#6366f1"
                                                    strokeWidth={3}
                                                    dot={{ r: 3, fill: '#6366f1', strokeWidth: 0 }}
                                                    activeDot={{ r: 6, cursor: 'pointer' }}
                                                >
                                                    <LabelList dataKey="movementCount" position="top" offset={8} formatter={(val: number) => val > 0 ? val : ''} style={{ fontSize: 11, fontWeight: 600, fill: '#4338ca' }} />
                                                </Line>
                                            </LineChart>
                                        </ResponsiveContainer>
                                    </div>
                                </div>
                            </DialogContent>
                        </Dialog>
                    )}

                    <Card>
                        <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                            <CardTitle className="text-lg font-semibold text-slate-700">Volume de Movimentações por Status (Top 10 CCs)</CardTitle>
                            <div className="relative h-20 w-20">
                                <ResponsiveContainer width="100%" height="100%">
                                    <PieChart>
                                        <Pie
                                            data={[
                                                { name: 'Concluídas', value: movementAnalysis.stats.completed, fill: '#22c55e' },
                                                { name: 'Pendentes', value: movementAnalysis.stats.pending, fill: '#f97316' },
                                                { name: 'Rejeitadas', value: movementAnalysis.stats.rejected, fill: '#ef4444' }
                                            ].filter(d => d.value > 0)}
                                            innerRadius={25}
                                            outerRadius={35}
                                            paddingAngle={2}
                                            dataKey="value"
                                            stroke="none"
                                        />
                                    </PieChart>
                                </ResponsiveContainer>
                                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                                    <span className="text-sm font-bold text-slate-700 leading-none">{movementAnalysis.stats.totalMovements}</span>
                                    <span className="text-[8px] text-slate-400 font-medium uppercase">Total</span>
                                </div>
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="h-[350px] w-full">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart
                                        data={movementAnalysis.performanceData}
                                        margin={{ top: 20, right: 30, left: 20, bottom: 60 }}
                                    >
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                        <XAxis 
                                            dataKey="name" 
                                            angle={-45} 
                                            textAnchor="end" 
                                            interval={0} 
                                            tick={{ fill: '#64748b', fontSize: 11 }} 
                                            height={80}
                                        />
                                        <YAxis axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} allowDecimals={false} />
                                        <RechartsTooltip cursor={{ fill: '#f1f5f9' }} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }} />
                                        <Legend wrapperStyle={{ fontSize: 12, paddingTop: 10 }} />
                                        <Bar dataKey="completed" name="Concluídas" stackId="a" fill="#22c55e" />
                                        <Bar dataKey="pending" name="Pendentes" stackId="a" fill="#f97316" />
                                        <Bar dataKey="rejected" name="Rejeitadas" stackId="a" fill="#ef4444" radius={[4, 4, 0, 0]}>
                                            <LabelList dataKey="total" position="top" style={{ fill: '#64748b', fontSize: 12 }} />
                                        </Bar>
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            
            <Card className="mt-6">
                <CardHeader>
                        <CardTitle className="text-lg font-semibold text-slate-700">Movimentações Recentes</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Data</TableHead>
                                    <TableHead>Ativo</TableHead>
                                    <TableHead>Origem</TableHead>
                                    <TableHead>Destino</TableHead>
                                    <TableHead>Status</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {recentMovementGroups.map(group => {
                                    const isExpanded = Boolean(expandedRecentMovementTypes[group.key]);

                                    return (
                                        <Fragment key={group.key}>
                                            <TableRow className="bg-slate-100 hover:bg-slate-200">
                                                <TableCell colSpan={5} className="py-2">
                                                    <button
                                                        type="button"
                                                        className="flex w-full items-center gap-2 text-left font-semibold"
                                                        aria-expanded={isExpanded}
                                                        onClick={() => setExpandedRecentMovementTypes(previous => ({
                                                            ...previous,
                                                            [group.key]: !previous[group.key]
                                                        }))}
                                                    >
                                                        {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                                        <span>{group.label}</span>
                                                        <span className="text-sm font-normal text-muted-foreground">
                                                            ({group.movements.length} {group.movements.length === 1 ? "movimentação" : "movimentações"})
                                                        </span>
                                                    </button>
                                                </TableCell>
                                            </TableRow>
                                            {isExpanded && group.movements.map(m => {
                                                const origin = m.originProjectId ? `Obra: ${getProjectName(m.originProjectId)}` : m.originCostCenter ? `CC: ${getCostCenterName(m.originCostCenter)}` : "-";
                                                let destination = "-";
                                                if (m.type === "transfer_project") destination = `Obra: ${getProjectName(m.destinationProjectId)}`;
                                                else if (m.type === "transfer_cost_center") destination = `CC: ${getCostCenterName(m.destinationCostCenter)}`;
                                                else if (m.movementCategory?.includes("write_off")) destination = "Baixa";

                                                return (
                                                    <TableRow key={m.id}>
                                                        <TableCell>{parseDate(m.date).toLocaleDateString('pt-BR')}</TableCell>
                                                        <TableCell>
                                                            <div className="font-medium">{m.assetName}</div>
                                                            <div className="text-xs text-muted-foreground">{m.assetNumber}</div>
                                                        </TableCell>
                                                        <TableCell>{origin}</TableCell>
                                                        <TableCell>{destination}</TableCell>
                                                        <TableCell>
                                                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                                                                m.status === 'completed' ? 'bg-green-100 text-green-800' :
                                                                m.status === 'pending_approval' ? 'bg-yellow-100 text-yellow-800' :
                                                                m.status === 'rejected' ? 'bg-red-100 text-red-800' :
                                                                'bg-gray-100 text-gray-800'
                                                            }`}>
                                                                {statusLabels[m.status] || m.status}
                                                            </span>
                                                        </TableCell>
                                                    </TableRow>
                                                );
                                            })}
                                        </Fragment>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>
            </div>
            )}
        </div>

      <Dialog open={!!depreciationModalData} onOpenChange={() => setDepreciationModalData(null)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>Análise de Movimentação - {depreciationModalData?.name}</DialogTitle>
            <DialogDescription>Detalhes de depreciação e valores para os ativos movimentados nesta data.</DialogDescription>
          </DialogHeader>
          {depreciationModalData && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-4">
              <div className="col-span-1">
                <h4 className="font-semibold mb-2">Fluxo de Valor (R$)</h4>
                <div className="h-[250px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={[{ name: 'Fluxo', Entradas: depreciationModalData.entradas, Saídas: depreciationModalData.saidas }]}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="name" />
                      <YAxis tickFormatter={(val) => new Intl.NumberFormat('pt-BR', { notation: "compact" }).format(val)} />
                      <RechartsTooltip formatter={(val: number) => formatCurrency(val)} />
                      <Legend />
                      <Bar dataKey="Entradas" fill="#22c55e" radius={[4, 4, 0, 0]}>
                        <LabelList dataKey="Entradas" position="top" formatter={(val: number) => val > 0 ? formatCurrencyCompact(val) : ''} style={{ fontSize: 11, fill: '#166534' }} />
                      </Bar>
                      <Bar dataKey="Saídas" fill="#ef4444" radius={[4, 4, 0, 0]}>
                        <LabelList dataKey="Saídas" position="top" formatter={(val: number) => val > 0 ? formatCurrencyCompact(val) : ''} style={{ fontSize: 11, fill: '#991b1b' }} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="col-span-1 md:col-span-2">
                <div className="flex items-center justify-between mb-2">
                    <h4 className="font-semibold">Ativos Movimentados</h4>
                </div>
                
                {movementTotals && (
                    <div className="grid grid-cols-2 gap-4 mb-3">
                        <div className="bg-green-50 p-3 rounded-md border border-green-100">
                            <p className="text-xs font-semibold text-green-800 uppercase mb-1">Entradas</p>
                            <div className="text-sm">
                                <span className="text-green-700/70 block text-[10px]">Deprec. Mensal</span>
                                <span className="font-bold text-green-700">{formatCurrency(movementTotals.inMonthly)}</span>
                            </div>
                        </div>
                        <div className="bg-red-50 p-3 rounded-md border border-red-100">
                            <p className="text-xs font-semibold text-red-800 uppercase mb-1">Saídas</p>
                            <div className="text-sm">
                                <span className="text-red-700/70 block text-[10px]">Deprec. Mensal</span>
                                <span className="font-bold text-red-700">{formatCurrency(movementTotals.outMonthly)}</span>
                            </div>
                        </div>
                    </div>
                )}

                <div className="h-[250px] overflow-y-auto border rounded-md">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Ativo</TableHead>
                        <TableHead className="text-right">Deprec. Mensal</TableHead>
                        <TableHead>Tipo</TableHead>
                        <TableHead>Aprovador</TableHead>
                        <TableHead className="text-right">Data</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {[...(depreciationModalData.inMovements || []), ...(depreciationModalData.outMovements || [])]
                        .sort((a, b) => parseDate(b.createdAt).getTime() - parseDate(a.createdAt).getTime())
                        .map((movement: any, index: number) => {
                        const asset = assets.find(a => a.id === movement.assetId);
                        const isEntrada = depreciationModalData.inMovements.some((m: any) => m.id === movement.id);
                        
                        let monthlyDepreciation = 0;
                        if (asset) {
                            const cost = getAssetValue(asset, expenses);
                            const assetClassDef = assetClasses.find(c => normalize(c.name) === normalize(asset.assetClass));
                            const usefulLifeYears = depreciationType === 'corporate' 
                                ? (Number(asset.corporateUsefulLife) || Number(assetClassDef?.corporateUsefulLife) || 0)
                                : (Number(asset.usefulLife) || Number(assetClassDef?.usefulLife) || 0);
                            const residualValue = Number(asset.residualValue || 0);
                            const depreciableValue = Math.max(0, cost - residualValue);
                            monthlyDepreciation = (usefulLifeYears > 0 && depreciableValue > 0) ? depreciableValue / (usefulLifeYears * 12) : 0;
                        }

                        return (
                          <TableRow key={movement.id || index}>
                            <TableCell>
                              <div className="font-medium">{asset?.name || movement.assetName}</div>
                              <div className="text-xs text-muted-foreground">{asset?.assetNumber || movement.assetNumber}</div>
                            </TableCell>
                            <TableCell className="text-right font-mono">{formatCurrency(monthlyDepreciation)}</TableCell>
                            <TableCell>
                                <span className={`text-xs font-semibold px-2 py-1 rounded-full ${isEntrada ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                                    {isEntrada ? 'Entrada' : 'Saída'}
                                </span>
                            </TableCell>
                            <TableCell className="text-sm text-muted-foreground">{movement.approvedBy || movement.rejectedBy || 'N/A'}</TableCell>
                            <TableCell className="text-right text-sm text-muted-foreground">{parseDate(movement.approvedAt || movement.rejectedAt || movement.createdAt).toLocaleDateString('pt-BR')}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

        {/* Seção de Análise de Cronograma e Agendamentos */}
        <div className="space-y-6">
            <div 
                className="flex items-center gap-2 cursor-pointer select-none"
                onClick={() => setIsScheduleAnalysisExpanded(!isScheduleAnalysisExpanded)}
            >
                {isScheduleAnalysisExpanded ? <ChevronDown className="h-6 w-6 text-slate-600" /> : <ChevronRight className="h-6 w-6 text-slate-600" />}
                <div className="flex items-center gap-2">
                    <div className="p-2 bg-purple-100 rounded-lg">
                        <Calendar className="w-6 h-6 text-purple-600" />
                    </div>
                    <h2 className="text-xl font-semibold text-slate-700">Análise de Cronograma e Agendamentos</h2>
                </div>
            </div>

            {isScheduleAnalysisExpanded && (
            <div className="space-y-6 animate-in fade-in slide-in-from-top-4 duration-300">
                <div className="grid md:grid-cols-2 gap-6">
                {/* Gráfico de Agendamentos por Mês */}
                <Card>
                    <CardHeader className="flex flex-col items-start gap-3 pb-2 xl:flex-row xl:items-center xl:justify-between">
                        <CardTitle className="text-lg font-semibold text-slate-700">Agendamentos por Mês ({new Date().getFullYear()})</CardTitle>
                        <div className="flex w-full items-center justify-between gap-2 xl:w-auto">
                            <span id="schedule-status-filter-label" className="text-sm text-slate-500">Status</span>
                            <Select
                                value={scheduleStatusFilter}
                                onValueChange={(value) => {
                                    if (value === 'all') setScheduleStatusFilter(value);
                                    else if (value === 'pending' || value === 'completed' || value === 'waiting_approval') {
                                        setScheduleStatusFilter(value);
                                    }
                                }}
                            >
                                <SelectTrigger aria-labelledby="schedule-status-filter-label" className="w-[160px]">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Todos</SelectItem>
                                    <SelectItem value="pending">Pendente</SelectItem>
                                    <SelectItem value="completed">Concluído</SelectItem>
                                    <SelectItem value="waiting_approval">Em Aprovação</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </CardHeader>
                    <CardContent>
                        <div className="h-[300px] w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart
                                    data={(() => {
                                        const currentYear = new Date().getFullYear();
                                        const months = Array.from({ length: 12 }, (_, i) => i);
                                        return months.map(monthIndex => {
                                            const monthName = new Date(currentYear, monthIndex, 1).toLocaleString('pt-BR', { month: 'short' });
                                            const count = schedules.filter(s => {
                                                const d = parseDate(s.date);
                                                return d.getFullYear() === currentYear && d.getMonth() === monthIndex;
                                            }).length;
                                            const pendingCount = schedules.filter(s => {
                                                const d = parseDate(s.date);
                                                return d.getFullYear() === currentYear
                                                    && d.getMonth() === monthIndex
                                                    && s.status === 'pending';
                                            }).length;
                                            const filteredCount = scheduleStatusFilter === 'all'
                                                ? count
                                                : schedules.filter(s => {
                                                    const d = parseDate(s.date);
                                                    return d.getFullYear() === currentYear
                                                        && d.getMonth() === monthIndex
                                                        && s.status === scheduleStatusFilter;
                                                }).length;
                                            return { name: monthName.charAt(0).toUpperCase() + monthName.slice(1), value: count, pending: pendingCount, filtered: filteredCount, monthIndex };
                                        });
                                    })()}
                                    margin={{ top: 20, right: 30, left: 0, bottom: 5 }}
                                >
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} />
                                    <YAxis axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} allowDecimals={false} />
                                    <Legend wrapperStyle={{ fontSize: 12, paddingTop: 10 }} />
                                    <RechartsTooltip 
                                        cursor={{ fill: '#f1f5f9' }}
                                        contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                                    />
                                    {scheduleStatusFilter === 'all' && (
                                    <Bar 
                                        dataKey="value" 
                                        name="Agendamentos" 
                                        fill="#8b5cf6" 
                                        radius={[4, 4, 0, 0]}
                                        cursor="pointer"
                                        onClick={(data) => {
                                            const currentYear = new Date().getFullYear();
                                            const monthSchedules = schedules.filter(s => {
                                                const d = parseDate(s.date);
                                                return d.getFullYear() === currentYear && d.getMonth() === data.monthIndex;
                                            });
                                            setSelectedMonthDrilldown({ monthIndex: data.monthIndex, year: currentYear, schedules: monthSchedules });
                                        }}
                                    >
                                        <LabelList dataKey="value" position="top" style={{ fill: '#64748b', fontSize: 12 }} formatter={(val: number) => val > 0 ? val : ''} />
                                    </Bar>
                                    )}
                                    {scheduleStatusFilter === 'all' ? (
                                    <Bar
                                        dataKey="pending"
                                        name="Agendamentos Pendentes"
                                        fill="#f97316"
                                        radius={[4, 4, 0, 0]}
                                        cursor="pointer"
                                        onClick={(data) => {
                                            const currentYear = new Date().getFullYear();
                                            const pendingMonthSchedules = schedules.filter(s => {
                                                const d = parseDate(s.date);
                                                return d.getFullYear() === currentYear
                                                    && d.getMonth() === data.monthIndex
                                                    && s.status === 'pending';
                                            });
                                            setSelectedMonthDrilldown({ monthIndex: data.monthIndex, year: currentYear, schedules: pendingMonthSchedules });
                                        }}
                                    >
                                        <LabelList dataKey="pending" position="top" style={{ fill: '#64748b', fontSize: 12 }} formatter={(val: number) => val > 0 ? val : ''} />
                                    </Bar>
                                    ) : (
                                    <Bar
                                        dataKey="filtered"
                                        name={SCHEDULE_STATUS_LABELS[scheduleStatusFilter]}
                                        fill={scheduleStatusFilter === 'pending' ? '#f97316' : scheduleStatusFilter === 'completed' ? '#22c55e' : '#a855f7'}
                                        radius={[4, 4, 0, 0]}
                                        cursor="pointer"
                                        onClick={(data) => {
                                            const currentYear = new Date().getFullYear();
                                            const monthSchedules = schedules.filter(s => {
                                                const d = parseDate(s.date);
                                                return d.getFullYear() === currentYear
                                                    && d.getMonth() === data.monthIndex
                                                    && s.status === scheduleStatusFilter;
                                            });
                                            setSelectedMonthDrilldown({ monthIndex: data.monthIndex, year: currentYear, schedules: monthSchedules });
                                        }}
                                    >
                                        <LabelList dataKey="filtered" position="top" style={{ fill: '#64748b', fontSize: 12 }} formatter={(val: number) => val > 0 ? val : ''} />
                                    </Bar>
                                    )}
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </CardContent>
                </Card>

                {/* Gráfico de Status dos Agendamentos */}
                <Card>
                    <CardHeader className="pb-2">
                        <CardTitle className="text-lg font-semibold text-slate-700">Status dos Agendamentos</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="h-[300px] w-full relative">
                            <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                    <Pie
                                        data={[
                                            { name: 'Concluído', value: completedSchedules, color: '#22c55e' },
                                            { name: 'Pendente', value: pendingSchedules, color: '#f97316' },
                                            { name: 'Em Aprovação', value: waitingApprovalSchedules, color: '#a855f7' }
                                        ].filter(d => d.value > 0)}
                                        cx="50%"
                                        cy="50%"
                                        innerRadius={60}
                                        outerRadius={80}
                                        paddingAngle={5}
                                        dataKey="value"
                                        label={({ value }) => value}
                                    >
                                        {([
                                            { name: 'Concluído', value: completedSchedules, color: '#22c55e' },
                                            { name: 'Pendente', value: pendingSchedules, color: '#f97316' },
                                            { name: 'Em Aprovação', value: waitingApprovalSchedules, color: '#a855f7' }
                                        ].filter(d => d.value > 0)).map((entry, index) => (
                                            <Cell key={`cell-${index}`} fill={entry.color} />
                                        ))}
                                    </Pie>
                                    <RechartsTooltip />
                                    <Legend verticalAlign="bottom" height={36}/>
                                </PieChart>
                            </ResponsiveContainer>
                            <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 text-center pointer-events-none">
                                <span className="text-3xl font-bold text-slate-700">{totalSchedules}</span>
                                <span className="block text-xs text-slate-500 uppercase font-medium">Total</span>
                            </div>
                        </div>
                    </CardContent>
                </Card>

            </div>

            {/* Propostas de Cronograma */}
            <Card className="bg-slate-50 border-slate-200">
                <CardHeader className="flex flex-col gap-3 pb-2 sm:flex-row sm:items-center sm:justify-between">
                    <CardTitle className="text-lg font-semibold text-slate-700 flex items-center gap-2">
                        <Clock className="h-5 w-5 text-slate-500" />
                        Sugestões de Cronograma
                    </CardTitle>
                    <div className="flex flex-wrap items-center gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                            <span id="inventory-suggestion-period-label" className="text-sm text-slate-600">
                                Sem inventário há mais de
                            </span>
                            <Select
                                value={inventorySuggestionPeriod}
                                onValueChange={setInventorySuggestionPeriod}
                            >
                                <SelectTrigger
                                    aria-labelledby="inventory-suggestion-period-label"
                                    className="w-[130px]"
                                >
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {INVENTORY_SUGGESTION_PERIODS.map(months => (
                                        <SelectItem key={months} value={String(months)}>
                                            {months === 12 ? "1 ano" : months === 24 ? "2 anos" : `${months} ${months === 1 ? "mês" : "meses"}`}
                                        </SelectItem>
                                    ))}
                                    <SelectItem value="custom">Personalizado</SelectItem>
                                </SelectContent>
                            </Select>
                            {inventorySuggestionPeriod === 'custom' && (
                                <div className="flex items-center gap-2">
                                    <Input
                                        type="number"
                                        min={1}
                                        step={1}
                                        aria-label="Período personalizado em dias"
                                        className="w-24"
                                        value={customInventorySuggestionDays}
                                        onChange={(event) => {
                                            const value = event.target.value;
                                            if (value === '' || /^\d+$/.test(value)) {
                                                setCustomInventorySuggestionDays(value);
                                            }
                                        }}
                                    />
                                    <span className="text-sm text-slate-600">dias</span>
                                </div>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <span id="inventory-suggestion-class-label" className="text-sm text-slate-600">
                                Classe do ativo
                            </span>
                            <Select
                                value={inventorySuggestionAssetClass}
                                onValueChange={setInventorySuggestionAssetClass}
                            >
                                <SelectTrigger
                                    aria-labelledby="inventory-suggestion-class-label"
                                    className="w-[160px]"
                                >
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Todas as classes</SelectItem>
                                    {assetClasses.map(assetClass => (
                                        <SelectItem key={assetClass.id} value={assetClass.name}>
                                            {assetClass.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                </CardHeader>
                <CardContent>
                    <div className="space-y-2">
                        {(() => {
                            if (!isInventorySuggestionPeriodValid) {
                                return <p className="text-sm text-red-600">Informe um período personalizado válido em dias.</p>;
                            }

                            const cutoffDate = inventorySuggestionPeriod === 'custom'
                                ? getDateDaysAgo(customInventorySuggestionDaysValue)
                                : getDateMonthsAgo(Number(inventorySuggestionPeriod));
                            
                            const outdatedAssets = assets?.filter(a => {
                                if (a.status === 'baixado') return false;
                                if (inventorySuggestionAssetClass !== 'all' && a.assetClass !== inventorySuggestionAssetClass) return false;
                                const assetId = String(a.id);

                                const lastInventory = schedules
                                    .filter(s =>
                                        s.status === 'completed' && getScheduleAssetIds(s).includes(assetId)
                                    )
                                    .sort((a, b) =>
                                        (getInventoryCompletionDate(b)?.getTime() ?? 0)
                                        - (getInventoryCompletionDate(a)?.getTime() ?? 0)
                                    )[0];
                                
                                if (!lastInventory) return true;
                                const lastInventoryDate = getInventoryCompletionDate(lastInventory);
                                return !lastInventoryDate || lastInventoryDate < cutoffDate;
                            }) || [];

                            if (outdatedAssets.length === 0) {
                                return <p className="text-sm text-slate-500 italic">Nenhum ativo requer atenção imediata.</p>;
                            }

                            // Agrupa os ativos pendentes por Centro de Custo
                            const suggestions = Object.entries(outdatedAssets.reduce((acc, asset) => {
                                const costCenter = asset.costCenter;
                                const cc = typeof costCenter === 'object' && costCenter
                                    ? costCenter.code || "Sem CC"
                                    : costCenter || "Sem CC";
                                if (!acc[cc]) acc[cc] = [];
                                acc[cc].push(asset);
                                return acc;
                            }, {} as Record<string, any[]>))
                            .sort((a, b) => b[1].length - a[1].length);

                            return (
                                <div className="grid md:grid-cols-3 gap-4">
                                    {suggestions.map(([cc, groupAssets]) => {
                                        const availableAssets = groupAssets.filter(asset =>
                                            !schedules.some(schedule =>
                                                (schedule.status === 'pending' || schedule.status === 'waiting_approval')
                                                && getScheduleAssetIds(schedule).includes(String(asset.id))
                                            )
                                        );

                                        return (
                                            <div key={cc} className="bg-white p-3 rounded border border-slate-200 shadow-sm">
                                                <div className="flex justify-between items-center gap-2">
                                                    <div>
                                                        <p className="font-medium text-slate-700">{cc}</p>
                                                        <p className="text-xs text-slate-500">{groupAssets.length} ativos para inventariar</p>
                                                    </div>
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        className="h-8 text-xs shrink-0"
                                                        disabled={availableAssets.length === 0}
                                                        onClick={() => {
                                                            const params = new URLSearchParams({ openSchedule: '1' });
                                                            availableAssets.forEach(asset => params.append('assetId', String(asset.id)));
                                                            setLocation(`/inventory?${params.toString()}`);
                                                        }}
                                                    >
                                                        Agendar
                                                    </Button>
                                                </div>
                                                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto border-t pt-2 text-sm text-slate-600">
                                                    {groupAssets.map(asset => (
                                                        <li key={asset.id} className="truncate">
                                                            {asset.name || "Ativo sem nome"}
                                                            {asset.assetNumber ? ` (${asset.assetNumber})` : ""}
                                                        </li>
                                                    ))}
                                                </ul>
                                            </div>
                                        );
                                    })}
                                </div>
                            );
                        })()}
                    </div>
                </CardContent>
            </Card>
            </div>
            )}
        </div>

        {/* Modal de ativos vinculados a agendamentos de inventário */}
        {showAssetsModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-in fade-in duration-200">
                <div className="bg-white rounded-lg shadow-xl w-full max-w-6xl max-h-[80vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
                    <div className="p-4 border-b flex items-center justify-between bg-slate-50">
                        <h3 className="text-lg font-semibold text-slate-700 flex items-center gap-2">
                            <Activity className="w-5 h-5 text-yellow-600" />
                            Ativos por Agendamento e Inventário
                        </h3>
                        <Button variant="ghost" size="sm" onClick={() => setShowAssetsModal(false)} className="h-8 w-8 p-0 rounded-full">
                            <X className="w-5 h-5 text-slate-500" />
                        </Button>
                    </div>
                    <div className="flex-1 overflow-auto p-0">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Nome do Ativo</TableHead>
                                    <TableHead>Obra</TableHead>
                                    <TableHead>Classe</TableHead>
                                    <TableHead>Data do Agendamento</TableHead>
                                    <TableHead>Status do Agendamento</TableHead>
                                    <TableHead>Status do Inventário</TableHead>
                                    <TableHead className="text-right">Valor Atual (Custo)</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {scheduledAssetRows.map(({ asset, schedule, result }) => {
                                    const assetExpenses = expenses.filter(e => String(e.assetId) === String(asset.id));
                                    const currentCost = assetExpenses.reduce((sum, curr) => sum + Number(curr.amount), Number(asset.value || 0));
                                    const projectName = asset.projectId
                                        ? getProjectName(asset.projectId)
                                        : assetExpenses.length > 0 ? getProjectName(assetExpenses[0].projectId) : '-';
                                    const scheduleStatus = ASSET_SCHEDULE_STATUS_CHART.find(item => item.status === schedule.status);
                                    const inventoryStatus = result?.verified === true
                                        ? 'Verificado'
                                        : result?.verified === false
                                            ? 'Não verificado'
                                            : schedule.status === 'pending' ? 'Aguardando execução' : 'Sem resultado';

                                    return (
                                        <TableRow key={`${schedule.id}-${asset.id}`}>
                                            <TableCell className="font-medium">{asset.name}</TableCell>
                                            <TableCell className="text-slate-600">{projectName}</TableCell>
                                            <TableCell>{asset.assetClass || '-'}</TableCell>
                                            <TableCell>{parseDate(schedule.date).toLocaleDateString('pt-BR')}</TableCell>
                                            <TableCell>
                                                <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                                                    schedule.status === 'pending' ? 'bg-blue-100 text-blue-800' :
                                                    schedule.status === 'completed' ? 'bg-green-100 text-green-800' :
                                                    schedule.status === 'waiting_approval' ? 'bg-orange-100 text-orange-800' :
                                                    'bg-slate-100 text-slate-700'
                                                }`}>
                                                    {scheduleStatus?.label || schedule.status || 'Sem status'}
                                                </span>
                                            </TableCell>
                                            <TableCell>{inventoryStatus}</TableCell>
                                            <TableCell className="text-right font-semibold text-slate-700">{formatCurrency(currentCost)}</TableCell>
                                        </TableRow>
                                    );
                                })}
                                {scheduledAssetRows.length === 0 && (
                                    <TableRow>
                                        <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                                            Nenhum ativo vinculado a agendamentos de inventário.
                                        </TableCell>
                                    </TableRow>
                                )}
                            </TableBody>
                        </Table>
                    </div>
                    <div className="p-4 border-t bg-slate-50 flex justify-end">
                        <Button onClick={() => setShowAssetsModal(false)}>Fechar</Button>
                    </div>
                </div>
            </div>
        )}

      {/* Modal de Drill-down (Detalhes do Mês e Dia) */}
      <Dialog open={!!selectedMonthDrilldown} onOpenChange={(open) => {
        if (!open) {
            setSelectedMonthDrilldown(null);
            setSelectedDayDrilldown(null);
            setSelectedStatusDrilldown(null);
        }
      }}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                    {selectedDayDrilldown && (
                        <Button variant="ghost" size="icon" onClick={() => setSelectedDayDrilldown(null)} className="h-8 w-8">
                            <ChevronLeft className="h-5 w-5" />
                        </Button>
                    )}
                    {selectedStatusDrilldown
                        ? `Ativos com Status: ${selectedStatusDrilldown.status.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}`
                        : selectedDayDrilldown 
                        ? `Ativos por Status - ${selectedDayDrilldown.day}/${selectedMonthDrilldown?.monthIndex! + 1}/${selectedMonthDrilldown?.year}`
                        : `Agendamentos de ${new Date(selectedMonthDrilldown?.year || 0, selectedMonthDrilldown?.monthIndex || 0, 1).toLocaleString('pt-BR', { month: 'long', year: 'numeric' })}`
                    }
                </DialogTitle>
            </DialogHeader>
            
            <div className="w-full mt-4">
                {selectedStatusDrilldown ? (
                    <div className="h-full overflow-y-auto border rounded-md">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Nome do Ativo</TableHead>
                                    <TableHead>Nº Ativo</TableHead>
                                    <TableHead>Nº Plaqueta</TableHead>
                                    <TableHead>Responsável</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {selectedStatusDrilldown.assets.map(asset => (
                                    <TableRow key={asset.id}>
                                        <TableCell>{asset.name}</TableCell>
                                        <TableCell>{asset.assetNumber || '-'}</TableCell>
                                        <TableCell>{asset.tagNumber || '-'}</TableCell>
                                        <TableCell>
                                            {(() => {
                                                const schedule = selectedDayDrilldown?.schedules.find(s =>
                                                    s.status === selectedStatusDrilldown.scheduleStatus
                                                    && getScheduleAssetIds(s).includes(String(asset.id))
                                                );
                                                if (!schedule) return '-';
                                                return schedule.userIds.map((uid: string) => users.find(u => u.id === uid)?.name).filter(Boolean).join(', ');
                                            })()}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                ) : selectedDayDrilldown ? (
                    <div className="space-y-8">
                        <div className="h-[400px] w-full">
                        <h4 className="text-sm font-semibold text-slate-700 mb-4">Status dos Ativos</h4>
                        <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                            data={(() => {
                                return ASSET_SCHEDULE_STATUS_CHART.map(({ status, label, color }) => {
                                    const scheduledAssetIds = new Set(
                                        selectedDayDrilldown.schedules
                                            .filter(schedule => schedule.status === status)
                                            .flatMap(schedule => getScheduleAssetIds(schedule))
                                    );
                                    const statusAssets = assets.filter(asset => scheduledAssetIds.has(String(asset.id)));
                                    return { status, displayName: label, value: statusAssets.length, fill: color };
                                });
                            })()}
                            layout="vertical"
                            margin={{ top: 5, right: 30, left: 100, bottom: 5 }}
                        >
                            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                            <XAxis type="number" hide />
                            <YAxis dataKey="displayName" type="category" width={150} tick={{ fill: '#64748b', fontSize: 12 }} />
                            <RechartsTooltip cursor={{ fill: '#f1f5f9' }} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }} />
                            <Bar 
                                dataKey="value" 
                                name="Ativos" 
                                radius={[0, 4, 4, 0]}
                                cursor="pointer"
                                onClick={(data) => {
                                    const scheduledAssetIds = new Set(
                                        selectedDayDrilldown.schedules
                                            .filter(schedule => schedule.status === data.status)
                                            .flatMap(schedule => getScheduleAssetIds(schedule))
                                    );
                                    const statusAssets = assets.filter(asset => scheduledAssetIds.has(String(asset.id)));
                                    setSelectedStatusDrilldown({
                                        status: data.displayName,
                                        scheduleStatus: data.status,
                                        assets: statusAssets
                                    });
                                }}
                            >
                                <LabelList dataKey="value" position="right" style={{ fill: '#64748b', fontSize: 12 }} />
                                {ASSET_SCHEDULE_STATUS_CHART.map(({ status, color }) => (
                                    <Cell key={status} fill={color} />
                                ))}
                            </Bar>
                        </BarChart>
                        </ResponsiveContainer>
                        </div>
                    </div>
                ) : (
                    <div className="h-[400px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                            data={(() => {
                                if (!selectedMonthDrilldown) return [];
                                const daysInMonth = new Date(selectedMonthDrilldown.year, selectedMonthDrilldown.monthIndex + 1, 0).getDate();
                                return Array.from({ length: daysInMonth }, (_, i) => {
                                    const day = i + 1;
                                    const daySchedules = selectedMonthDrilldown.schedules.filter(s => parseDate(s.date).getDate() === day);
                                    return { name: day.toString(), value: daySchedules.length, day, schedules: daySchedules };
                                });
                            })()}
                            margin={{ top: 20, right: 30, left: 0, bottom: 5 }}
                        >
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                            <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} />
                            <YAxis axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} allowDecimals={false} />
                            <RechartsTooltip cursor={{ fill: '#f1f5f9' }} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }} />
                            <Bar 
                                dataKey="value" 
                                name="Agendamentos" 
                                fill="#3b82f6" 
                                radius={[4, 4, 0, 0]}
                                cursor="pointer"
                                onClick={(data) => {
                                    if (data && data.value > 0) {
                                        setSelectedDayDrilldown({ day: data.day, schedules: data.schedules });
                                    }
                                }}
                            >
                                <LabelList dataKey="value" position="top" style={{ fill: '#64748b', fontSize: 12 }} formatter={(val: number) => val > 0 ? val : ''} />
                            </Bar>
                        </BarChart>
                    </ResponsiveContainer>
                    </div>
                )}
            </div>
        </DialogContent>
      </Dialog>
      </div>
      )}

    </div>
  );
}
