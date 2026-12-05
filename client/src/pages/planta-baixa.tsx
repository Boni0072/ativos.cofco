
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { db } from "@/lib/firebase";
import {
  collection,
  onSnapshot,
  addDoc,
  doc,
  getDoc,
  deleteDoc,
  updateDoc,
  limit,
  orderBy,
  query,
  setDoc,
  where,
} from "firebase/firestore";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LocateFixed, Loader2, MapPin, Route } from "lucide-react";
import { toast } from "sonner";

interface Asset {
  id: string;
  name?: string;
  nome?: string;
  description?: string;
  descricao?: string;
  latitude?: number | string | null;
  longitude?: number | string | null;
  planX?: number | string | null;
  planY?: number | string | null;
  status?: string;
  gpsLocation?: GPSLocation | null;
  [key: string]: any;
}

interface GPSLocation {
  latitude?: number | string | null;
  longitude?: number | string | null;
  accuracy?: number;
  capturedAt?: any;
  [key: string]: any;
}

interface GoogleMapArea {
  northEast: google.maps.LatLngLiteral;
  southWest: google.maps.LatLngLiteral;
  path: google.maps.LatLngLiteral[];
}

type LocationFilter = "all" | "positioned" | "gps" | "unpositioned" | "without-inventory";

type RouteComputeRequest = {
  origin: google.maps.LatLngLiteral;
  destination: google.maps.LatLngLiteral;
  intermediates?: Array<{ location: google.maps.LatLngLiteral }>;
  travelMode: "DRIVING";
  optimizeWaypointOrder?: boolean;
  fields: string[];
};

type RouteComputeLibrary = google.maps.RoutesLibrary & {
  Route?: {
    computeRoutes: (request: RouteComputeRequest) => Promise<{
      routes?: Array<{
        createPolylines: () => google.maps.Polyline[];
      }>;
    }>;
  };
};

const isGoogleMapPoint = (
  value: unknown
): value is google.maps.LatLngLiteral =>
  typeof value === "object" &&
  value !== null &&
  "lat" in value &&
  "lng" in value &&
  typeof value.lat === "number" &&
  typeof value.lng === "number";

declare global {
  interface Window {
    google?: typeof google;
    gm_authFailure?: () => void;
  }
}

const DEFAULT_PLAN =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='1200' height='800' viewBox='0 0 1200 800'><rect width='100%' height='100%' fill='#f8fafc'/><rect x='60' y='60' width='1080' height='680' fill='none' stroke='#94a3b8' stroke-width='4'/><rect x='140' y='140' width='320' height='220' fill='none' stroke='#64748b' stroke-width='2'/><rect x='500' y='140' width='500' height='220' fill='none' stroke='#64748b' stroke-width='2'/><rect x='140' y='400' width='320' height='300' fill='none' stroke='#64748b' stroke-width='2'/><rect x='500' y='400' width='250' height='300' fill='none' stroke='#64748b' stroke-width='2'/><rect x='790' y='400' width='210' height='300' fill='none' stroke='#64748b' stroke-width='2'/><text x='600' y='40' font-family='Arial' font-size='24' fill='#475569' text-anchor='middle'>Planta Baixa - Térreo</text></svg>";

const getGoogleMapArea = (
  points: google.maps.LatLngLiteral[]
): GoogleMapArea | null => {
  if (
    points.length < 3 ||
    points.some(
      (point) =>
        !Number.isFinite(point.lat) ||
        !Number.isFinite(point.lng) ||
        point.lat < -90 ||
        point.lat > 90 ||
        point.lng < -180 ||
        point.lng > 180
    )
  ) {
    return null;
  }

  const bounds = points.reduce(
    (current, point) => ({
      north: Math.max(current.north, point.lat),
      east: Math.max(current.east, point.lng),
      south: Math.min(current.south, point.lat),
      west: Math.min(current.west, point.lng),
    }),
    {
      north: -Infinity,
      east: -Infinity,
      south: Infinity,
      west: Infinity,
    }
  );

  return {
    northEast: {
      lat: bounds.north,
      lng: bounds.east,
    },
    southWest: {
      lat: bounds.south,
      lng: bounds.west,
    },
    path: points.map((point) => ({ ...point })),
  };
};

export default function PlantaBaixaPage() {
  const { user: authUser } = useAuth();
  const canRemoveSavedArea =
    authUser?.role === "admin" || authUser?.role === "diretoria";
  const pageParams = new URLSearchParams(window.location.search);
  const inventoryScheduleId = pageParams.get("inventorySchedule");
  const isEmbedMode = pageParams.get("embed") === "inventory-map";
  const imageRef = useRef<HTMLImageElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const planAreaRef = useRef<HTMLDivElement>(null);
  const selectionPointsRef = useRef<google.maps.LatLngLiteral[]>([]);
  const selectionPolygonRef = useRef<google.maps.Polygon | null>(null);
  const selectionIsDraftRef = useRef(false);

  const [assets, setAssets] = useState<Asset[]>([]);
  const [inventoryAssetIds, setInventoryAssetIds] = useState<Set<string> | null>(null);
  const [inventorySchedules, setInventorySchedules] = useState<any[]>([]);
  const [activeInventorySchedules, setActiveInventorySchedules] = useState<any[]>([]);
  const [activeInventorySchedulesLoaded, setActiveInventorySchedulesLoaded] = useState(false);
  const [inventoryUsers, setInventoryUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isInventoryScheduleOpen, setIsInventoryScheduleOpen] = useState(false);
  const [isSchedulingInventory, setIsSchedulingInventory] = useState(false);
  const [inventoryScheduleDate, setInventoryScheduleDate] = useState(() => {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  });
  const [inventoryResponsibleId, setInventoryResponsibleId] = useState("");
  const [search, setSearch] = useState("");
  const [locationFilter, setLocationFilter] = useState<LocationFilter>("all");
  const [saving, setSaving] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const googleMapRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const gpsMarkersRef = useRef<any[]>([]);
  const userLocationWatchIdRef = useRef<number | null>(null);
  const userLocationMarkerRef = useRef<google.maps.Marker | null>(null);
  const userLocationAccuracyCircleRef = useRef<google.maps.Circle | null>(null);
  const routePolylinesRef = useRef<google.maps.Polyline[]>([]);
  const hasCenteredOnUserLocationRef = useRef(false);
  const [googleMap, setGoogleMap] = useState<any>(null);
  const [googleMapError, setGoogleMapError] = useState<string | null>(null);
  const [isGoogleMapLoading, setIsGoogleMapLoading] = useState(false);
  const [isTrackingUserLocation, setIsTrackingUserLocation] = useState(false);
  const [currentUserLocation, setCurrentUserLocation] = useState<google.maps.LatLngLiteral | null>(null);
  const [currentUserLocationAccuracy, setCurrentUserLocationAccuracy] = useState<number | null>(null);
  const [isCreatingRoute, setIsCreatingRoute] = useState(false);
  const [isSavingArea, setIsSavingArea] = useState(false);
  const [isRemovingArea, setIsRemovingArea] = useState(false);
  const [isSelectedAreaVisible, setIsSelectedAreaVisible] = useState(false);

  // Modo do mapa: 'plant' (SVG/Imagem) ou 'google' (Google Maps)
  const [mapMode, setMapMode] = useState<"plant" | "google">(
    () => inventoryScheduleId ? "google" : "plant"
  );

  // Bounds da área selecionada no Google Maps
  const [googleMapBounds, setGoogleMapBounds] =
    useState<GoogleMapArea | null>(null);

  // Vértices selecionados no Google Maps
  const [selectionPoints, setSelectionPoints] = useState<
    google.maps.LatLngLiteral[]
  >([]);

  // Flag para modo de seleção de área no Google Maps
  const [isSelectingRange, setIsSelectingRange] = useState(false);
  const [isEditingArea, setIsEditingArea] = useState(false);

  // Dimensões originais da imagem
  const [imageSize, setImageSize] = useState({
    width: 0,
    height: 0,
  });

  // Dimensões da janela do navegador
  const [viewportSize, setViewportSize] = useState({
    width: typeof window !== "undefined" ? window.innerWidth : 1200,
    height: typeof window !== "undefined" ? window.innerHeight : 800,
  });

  const [planImageUrl, setPlanImageUrl] = useState(() => {
    try {
      return (
        localStorage.getItem("planta_baixa_plan_image") ||
        DEFAULT_PLAN
      );
    } catch {
      return DEFAULT_PLAN;
    }
  });

  const [form, setForm] = useState({
    latitude: "",
    longitude: "",
    planX: "",
    planY: "",
  });

  const selected = assets.find(
    (asset) => asset.id === selectedId
  );

  const getCaptureDate = (location: GPSLocation): Date | null => {
    const capturedAt = location.capturedAt;
    const date = typeof capturedAt === "number"
      ? new Date(capturedAt)
      : capturedAt?.toDate
        ? capturedAt.toDate()
        : capturedAt
          ? new Date(capturedAt)
          : null;
    return date && Number.isFinite(date.getTime()) ? date : null;
  };

  const getAssetGpsLocation = (asset: Asset): GPSLocation | null => {
    const inventoryLocations = inventorySchedules.flatMap(schedule =>
      (schedule.results || [])
        .filter((result: any) => result.assetId === asset.id)
        .map((result: any) => {
          const location = result.location || result.gpsLocation ||
            (result.latitude != null && result.longitude != null ? result : null);
          return location ? {
            ...location,
            capturedAt: location.capturedAt || location.timestamp || schedule.completedAt || schedule.createdAt || schedule.date,
          } : null;
        })
        .filter(Boolean)
    );
    const legacyLocation = asset.latitude != null && asset.longitude != null
      ? { latitude: asset.latitude, longitude: asset.longitude }
      : null;
    const locations = [asset.gpsLocation, legacyLocation, ...inventoryLocations].filter(location => {
      if (location?.latitude == null || location?.longitude == null) return false;
      if (String(location.latitude).trim() === "" || String(location.longitude).trim() === "") return false;
      const latitude = Number(location.latitude);
      const longitude = Number(location.longitude);
      return Number.isFinite(latitude) && Number.isFinite(longitude) &&
        latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
    }) as GPSLocation[];
    const captureTime = (location: GPSLocation) => {
      return getCaptureDate(location)?.getTime() ?? 0;
    };
    return locations.sort((a, b) => captureTime(b) - captureTime(a))[0] || null;
  };

  const getLastInventoryDate = (assetId: string): Date | null => {
    const inventoryDates = inventorySchedules
      .filter(
        (schedule) =>
          schedule.status === "completed" &&
          schedule.results?.some((result: any) => result.assetId === assetId)
      )
      .map((schedule) => {
        const value =
          schedule.completedAt || schedule.approvedAt || schedule.date;
        if (!value) return null;

        const date =
          typeof value?.toDate === "function"
            ? value.toDate()
            : new Date(value);
        return Number.isFinite(date.getTime()) ? date : null;
      })
      .filter((date): date is Date => date !== null)
      .sort((first, second) => second.getTime() - first.getTime());

    return inventoryDates[0] || null;
  };

  const gpsAssets = useMemo(
    () => assets.flatMap(asset => {
      const location = getAssetGpsLocation(asset);
      if (!location) return [];
      return [{
        asset,
        location,
        latitude: Number(location.latitude),
        longitude: Number(location.longitude),
      }];
    }),
    [assets, inventorySchedules]
  );
  const matchesInventorySchedule = useCallback(
    (asset: Asset) => !inventoryScheduleId || inventoryAssetIds?.has(asset.id) === true,
    [inventoryScheduleId, inventoryAssetIds]
  );
  const selectedGpsLocation = gpsAssets.find(item => item.asset.id === selectedId)?.location || null;

  const positioned = useMemo(
    () => assets.filter((asset) => {
      if (asset.planX == null || asset.planY == null) return false;
      const x = Number(asset.planX);
      const y = Number(asset.planY);
      return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 100 && y >= 0 && y <= 100;
    }),
    [assets]
  );
  const positionedAssetIds = useMemo(
    () => new Set(positioned.map((asset) => asset.id)),
    [positioned]
  );
  const gpsAssetIds = useMemo(
    () => new Set(gpsAssets.map(({ asset }) => asset.id)),
    [gpsAssets]
  );
  const inventoriedAssetIds = useMemo(
    () => new Set(
      inventorySchedules
        .filter((schedule) => schedule.status === "completed")
        .flatMap((schedule) =>
          (schedule.results || [])
            .map((result: any) => result.assetId)
            .filter(Boolean)
        )
    ),
    [inventorySchedules]
  );
  const matchesLocationFilter = useCallback((asset: Asset) => {
    if (locationFilter === "positioned") return positionedAssetIds.has(asset.id);
    if (locationFilter === "gps") return gpsAssetIds.has(asset.id);
    if (locationFilter === "unpositioned") return !positionedAssetIds.has(asset.id);
    if (locationFilter === "without-inventory") return !inventoriedAssetIds.has(asset.id);
    return true;
  }, [locationFilter, positionedAssetIds, gpsAssetIds, inventoriedAssetIds]);
  const positionedForMap = useMemo(
    () => positioned.filter(asset => matchesLocationFilter(asset) && matchesInventorySchedule(asset)),
    [positioned, matchesLocationFilter, matchesInventorySchedule]
  );
  const gpsAssetsForMap = useMemo(
    () => gpsAssets.filter(({ asset }) => matchesLocationFilter(asset) && matchesInventorySchedule(asset)),
    [gpsAssets, matchesLocationFilter, matchesInventorySchedule]
  );
  const filteredAssets = useMemo(
    () => assets.filter((asset) => {
      const name = String(asset.name || asset.nome || "");
      return matchesLocationFilter(asset) && matchesInventorySchedule(asset) && name
        .toLocaleLowerCase("pt-BR")
        .includes(search.trim().toLocaleLowerCase("pt-BR"));
    }),
    [assets, matchesLocationFilter, matchesInventorySchedule, search]
  );

  // Calcular tamanho da imagem para ocupar o máximo da tela
  const availableWidth = Math.max(1, viewportSize.width - 48);
  const availableHeight = Math.max(1, viewportSize.height - 48);

  const imageScale =
    imageSize.width > 0 && imageSize.height > 0
      ? Math.min(
          availableWidth / imageSize.width,
          availableHeight / imageSize.height
        )
      : 1;

  const fullscreenImageWidth =
    imageSize.width * imageScale;

  const fullscreenImageHeight =
    imageSize.height * imageScale;

  // Atualizar dimensões quando a janela mudar
  useEffect(() => {
    const handleResize = () => {
      setViewportSize({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  // Carregar ativos do Firestore
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "assets"),
      (snapshot) => {
        const loadedAssets = snapshot.docs.map((item) => ({
          ...item.data(),
          id: item.id,
        })) as Asset[];

        setAssets(loadedAssets);
        setLoading(false);
      },
      (error) => {
        console.error("Erro ao carregar ativos:", error);
        toast.error("Não foi possível carregar os ativos.");
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!inventoryScheduleId) {
      setInventoryAssetIds(null);
      return;
    }

    let isActive = true;
    setInventoryAssetIds(null);
    const loadInventoryAssets = async () => {
      try {
        const scheduleSnapshot = await getDoc(doc(db, "inventory_schedules", inventoryScheduleId));
        if (!scheduleSnapshot.exists()) {
          throw new Error(`Inventário ${inventoryScheduleId} não encontrado.`);
        }
        const assetIds = scheduleSnapshot.data().assetIds;
        if (!Array.isArray(assetIds)) {
          throw new Error(`O inventário ${inventoryScheduleId} não contém uma seleção válida de ativos.`);
        }
        if (isActive) setInventoryAssetIds(new Set(assetIds.filter((assetId): assetId is string => typeof assetId === "string")));
      } catch (error) {
        console.error("Erro ao carregar ativos selecionados para o mapa:", error);
        if (isActive) {
          setInventoryAssetIds(new Set());
          toast.error("Não foi possível carregar os ativos selecionados para o mapa.");
        }
      }
    };

    void loadInventoryAssets();
    return () => {
      isActive = false;
    };
  }, [inventoryScheduleId]);

  useEffect(() => {
    const schedulesQuery = query(
      collection(db, "inventory_schedules"),
      orderBy("completedAt", "desc"),
      limit(100)
    );
    const unsubscribe = onSnapshot(
      schedulesQuery,
      snapshot => setInventorySchedules(snapshot.docs.map(item => ({ id: item.id, ...item.data() }))),
      error => {
        console.error("Erro ao carregar localizações do inventário:", error);
        toast.error("Não foi possível carregar as localizações registradas no inventário.");
      }
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const activeSchedulesQuery = query(
      collection(db, "inventory_schedules"),
      where("status", "in", ["pending", "waiting_approval"]),
      limit(100)
    );
    const unsubscribe = onSnapshot(
      activeSchedulesQuery,
      snapshot => {
        setActiveInventorySchedules(snapshot.docs.map(item => ({ id: item.id, ...item.data() })));
        setActiveInventorySchedulesLoaded(true);
      },
      error => {
        console.error("Erro ao verificar agendamentos ativos de inventário:", error);
        toast.error("Não foi possível verificar os agendamentos ativos de inventário.");
      }
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const usersQuery = query(collection(db, "users"), limit(100));
    const unsubscribe = onSnapshot(
      usersQuery,
      snapshot => setInventoryUsers(snapshot.docs.map(item => ({ id: item.id, ...item.data() }))),
      error => {
        console.error("Erro ao carregar responsáveis pelo inventário:", error);
        toast.error("Não foi possível carregar os responsáveis pelo inventário.");
      }
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const areaRef = doc(db, "map_settings", "floor_plan_area");
    const unsubscribe = onSnapshot(
      areaRef,
      (snapshot) => {
        if (!snapshot.exists()) {
          setGoogleMapBounds(null);
          setIsSelectedAreaVisible(false);
          if (!selectionIsDraftRef.current) {
            selectionPolygonRef.current?.setMap(null);
            selectionPolygonRef.current = null;
            selectionPointsRef.current = [];
            setSelectionPoints([]);
          }
          return;
        }

        const path: unknown = snapshot.data().path;
        if (!Array.isArray(path) || !path.every(isGoogleMapPoint)) {
          console.error("A área salva da planta baixa possui coordenadas inválidas.");
          toast.error("Não foi possível carregar a área salva da planta baixa.");
          return;
        }

        const area = getGoogleMapArea(path);

        if (!area) {
          console.error("A área salva da planta baixa possui coordenadas inválidas.");
          toast.error("Não foi possível carregar a área salva da planta baixa.");
          return;
        }

        setGoogleMapBounds(area);
        if (!selectionIsDraftRef.current) {
          selectionPointsRef.current = area.path;
          setSelectionPoints(area.path);
          if (selectionPolygonRef.current) {
            selectionPolygonRef.current.setPath(area.path);
            selectionPolygonRef.current.setEditable(false);
          }
        }
      },
      (error) => {
        console.error("Erro ao carregar a área salva da planta baixa:", error);
        toast.error("Não foi possível carregar a área salva da planta baixa.");
      }
    );

    return () => unsubscribe();
  }, []);

  // Atualizar formulário quando selecionar um ativo
  useEffect(() => {
    if (!selected) {
      setForm({
        latitude: "",
        longitude: "",
        planX: "",
        planY: "",
      });
      return;
    }

    setForm({
      latitude: selectedGpsLocation?.latitude?.toString() ?? selected.latitude?.toString() ?? "",
      longitude: selectedGpsLocation?.longitude?.toString() ?? selected.longitude?.toString() ?? "",
      planX: selected.planX?.toString() ?? "",
      planY: selected.planY?.toString() ?? "",
    });
  }, [
    selectedId,
    selected?.latitude,
    selected?.longitude,
    selected?.planX,
    selected?.planY,
    selectedGpsLocation,
  ]);

  // Detectar entrada e saída da tela cheia
  useEffect(() => {
    const handleFullscreenChange = () => {
      const fullscreen =
        document.fullscreenElement === planAreaRef.current;

      setIsFullscreen(fullscreen);
    };

    document.addEventListener(
      "fullscreenchange",
      handleFullscreenChange
    );

    return () => {
      document.removeEventListener(
        "fullscreenchange",
        handleFullscreenChange
      );
    };
  }, []);

  // Expandir ou reduzir a planta
  const handleToggleFullscreen = async () => {
    const element = planAreaRef.current;

    if (!element) return;

    try {
      if (document.fullscreenElement === element) {
        await document.exitFullscreen();
        return;
      }

      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }

      if (!element.requestFullscreen) {
        toast.error(
          "Seu navegador não oferece suporte à tela cheia."
        );
        return;
      }

      await element.requestFullscreen();
    } catch (error) {
      console.error("Erro ao expandir a planta:", error);
      toast.error("Não foi possível expandir a planta.");
    }
  };

  const handleSelectAsset = (asset: Asset) => {
    setSelectedId(asset.id);
    setIsDetailModalOpen(true);
  };

  const selectedHasActiveInventory = selected
    ? activeInventorySchedules.some(schedule =>
        ["pending", "waiting_approval"].includes(schedule.status) &&
        Array.isArray(schedule.assetIds) &&
        schedule.assetIds.includes(selected.id)
      )
    : false;

  const handleScheduleInventory = async () => {
    if (!selected) {
      toast.error("Selecione um ativo antes de agendar o inventário.");
      return;
    }
    if (selectedHasActiveInventory) {
      toast.error("Este ativo já possui um inventário pendente.");
      return;
    }
    if (!inventoryScheduleDate) {
      toast.error("Informe a data do inventário.");
      return;
    }
    if (!inventoryResponsibleId) {
      toast.error("Selecione um responsável pelo inventário.");
      return;
    }

    const requesterId = authUser?.id || authUser?.openId || authUser?.uid || authUser?.sub;
    if (!requesterId) {
      toast.error("Não foi possível identificar o solicitante do inventário.");
      return;
    }

    setIsSchedulingInventory(true);
    try {
      await addDoc(collection(db, "inventory_schedules"), {
        requesterId: String(requesterId),
        assetIds: [selected.id],
        costCenterCodes: [],
        userIds: [inventoryResponsibleId],
        date: inventoryScheduleDate,
        notes: "",
        status: "pending",
        createdAt: new Date().toISOString(),
      });
      toast.success("Inventário agendado com sucesso.");
      setIsInventoryScheduleOpen(false);
      setInventoryResponsibleId("");
    } catch (error) {
      console.error("Erro ao agendar inventário do ativo:", error);
      toast.error("Não foi possível agendar o inventário.");
    } finally {
      setIsSchedulingInventory(false);
    }
  };

  // Carregar imagem da planta
  const handlePlanUpload = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];

    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Selecione um arquivo de imagem válido.");
      event.target.value = "";
      return;
    }

    const reader = new FileReader();

    reader.onload = () => {
      const result = reader.result;

      if (typeof result !== "string") return;

      try {
        localStorage.setItem(
          "planta_baixa_plan_image",
          result
        );

        setPlanImageUrl(result);

        // Limpar dimensões anteriores até carregar a nova imagem
        setImageSize({
          width: 0,
          height: 0,
        });

        toast.success("Planta baixa atualizada.");
      } catch (error) {
        console.error("Erro ao salvar imagem:", error);
        toast.error(
          "Não foi possível salvar a imagem. Ela pode ser muito grande."
        );
      }
    };

    reader.onerror = () => {
      toast.error("Erro ao carregar a imagem.");
    };

    reader.readAsDataURL(file);
    event.target.value = "";
  };

  // Registrar dimensões originais da imagem
  const handleImageLoad = (
    event: React.SyntheticEvent<HTMLImageElement>
  ) => {
    const image = event.currentTarget;

    setImageSize({
      width: image.naturalWidth,
      height: image.naturalHeight,
    });
  };

  // Calcular posição percentual baseada nos bounds do Google Maps
  const getPositionFromLatLng = (
    lat: number,
    lng: number
  ): { x: number; y: number } | null => {
    if (!googleMapBounds) return null;

    const { northEast, southWest } = googleMapBounds;

    const x = ((lng - southWest.lng) / (northEast.lng - southWest.lng)) * 100;
    const y =
      100 -
      ((lat - southWest.lat) / (northEast.lat - southWest.lat)) * 100;

    if (x < 0 || x > 100 || y < 0 || y > 100) return null;

    return { x, y };
  };

  // Calcular lat/lng da posição percentual
  const getLatLngFromPosition = (
    x: number,
    y: number
  ): { lat: number; lng: number } | null => {
    if (!googleMapBounds) return null;

    const { northEast, southWest } = googleMapBounds;

    const lng = southWest.lng + (x / 100) * (northEast.lng - southWest.lng);
    const lat =
      southWest.lat + ((100 - y) / 100) * (northEast.lat - southWest.lat);

    return { lat, lng };
  };

  // Marcar posição do ativo na planta
  const handleMapClick = (
    event: React.MouseEvent<HTMLDivElement>
  ) => {
    if (!selectedId) {
      toast.error("Selecione um ativo antes de posicioná-lo.");
      return;
    }

    // Se estiver no modo Google Maps, usar conversão de coordenadas
    if (mapMode === "google" && googleMapBounds) {
      if (!imageRef.current) return;

      const image = imageRef.current;
      const rect = image.getBoundingClientRect();

      if (!rect.width || !rect.height) return;

      const clickX = event.clientX - rect.left;
      const clickY = event.clientY - rect.top;

      if (
        clickX < 0 ||
        clickY < 0 ||
        clickX > rect.width ||
        clickY > rect.height
      ) {
        return;
      }

      const x = (clickX / rect.width) * 100;
      const y = (clickY / rect.height) * 100;

      const latLng = getLatLngFromPosition(x, y);
      if (latLng) {
        setForm((previous) => ({
          ...previous,
          planX: x.toFixed(2),
          planY: y.toFixed(2),
          latitude: latLng.lat.toFixed(6),
          longitude: latLng.lng.toFixed(6),
        }));
        return;
      }
    }

    // Modo planta SVG tradicional
    if (!imageRef.current) return;

    const image = imageRef.current;
    const rect = image.getBoundingClientRect();

    if (!rect.width || !rect.height) return;

    const clickX = event.clientX - rect.left;
    const clickY = event.clientY - rect.top;

    // Impedir marcação fora da imagem
    if (
      clickX < 0 ||
      clickY < 0 ||
      clickX > rect.width ||
      clickY > rect.height
    ) {
      return;
    }

    const x = (clickX / rect.width) * 100;
    const y = (clickY / rect.height) * 100;

    setForm((previous) => ({
      ...previous,
      planX: x.toFixed(2),
      planY: y.toFixed(2),
    }));
  };

  // Inicializar Google Maps sem tentar carregar a API com chave vazia.
  useEffect(() => {
    if (mapMode !== "google") {
      setGoogleMapError(null);
      setIsGoogleMapLoading(false);
      setGoogleMap(null);
      return;
    }

    setGoogleMapError(null);
    setIsGoogleMapLoading(true);
    setGoogleMap(null);

    const apiKey = import.meta.env.VITE_FRONTEND_FORGE_API_KEY?.trim();

    if (!apiKey) {
      const message =
        "Google Maps não configurado: defina VITE_FRONTEND_FORGE_API_KEY ou FRONTEND_FORGE_API_KEY no Vercel (produção) ou VITE_FRONTEND_FORGE_API_KEY no .env (local) e faça um novo deploy.";
      setGoogleMapError(message);
      setIsGoogleMapLoading(false);
      toast.error(message);
      return;
    }

    let cancelled = false;
    let timeoutId: number | undefined;
    let activeScript: HTMLScriptElement | null = null;
    const scriptUrl = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&loading=async&libraries=maps`;
    const clearLoadTimeout = () => {
      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
        timeoutId = undefined;
      }
    };
    const handleMapInitializationError = (error: unknown) => {
      if (cancelled) return;
      console.error("Erro ao inicializar a biblioteca do Google Maps:", error);
      if (activeScript) activeScript.dataset.googleMapsFailed = "true";
      const message =
        "Não foi possível inicializar a biblioteca de mapas. Tente novamente.";
      setGoogleMapError(message);
      setIsGoogleMapLoading(false);
      toast.error(message);
    };
    const initializeLoadedMap = async () => {
      clearLoadTimeout();
      const mapsApi = window.google?.maps;
      if (!mapsApi) {
        handleMapInitializationError(
          new Error("A API do Google Maps não está disponível.")
        );
        return;
      }

      try {
        let MapConstructor =
          typeof mapsApi.Map === "function" ? mapsApi.Map : undefined;
        if (!MapConstructor && mapsApi.importLibrary) {
          const mapsLibrary = await mapsApi.importLibrary("maps");
          if ("Map" in mapsLibrary && typeof mapsLibrary.Map === "function") {
            MapConstructor = mapsLibrary.Map;
          }
        }
        if (cancelled) return;
        if (!MapConstructor) {
          throw new Error("A biblioteca maps não forneceu o construtor Map.");
        }
        initGoogleMap(MapConstructor);
      } catch (error) {
        handleMapInitializationError(error);
      }
    };
    const previousAuthFailure = window.gm_authFailure;
    const handleAuthFailure = () => {
      if (cancelled) return;
      previousAuthFailure?.();
      const message =
        "O Google Maps recusou a chave. Verifique o faturamento, a Maps JavaScript API e as restrições de domínio da chave.";
      setGoogleMapError(message);
      setIsGoogleMapLoading(false);
      toast.error(message);
    };
    window.gm_authFailure = handleAuthFailure;

    const handleScriptLoad = () => void initializeLoadedMap();

    const handleScriptError = () => {
      clearLoadTimeout();
      if (cancelled) return;
      if (activeScript) activeScript.dataset.googleMapsFailed = "true";
      const message =
        "Não foi possível carregar a API do Google Maps. Verifique a conexão e as restrições da chave.";
      setGoogleMapError(message);
      setIsGoogleMapLoading(false);
      toast.error(message);
    };

    // O carregamento assíncrono exige importar a biblioteca antes de usar Map.
    if (
      typeof window.google?.maps?.Map === "function" ||
      typeof window.google?.maps?.importLibrary === "function"
    ) {
      handleScriptLoad();
      return () => {
        cancelled = true;
        clearLoadTimeout();
        if (window.gm_authFailure === handleAuthFailure) {
          window.gm_authFailure = previousAuthFailure;
        }
      };
    }

    // Evita carregar o mesmo script mais de uma vez.
    let existingScript = document.querySelector<HTMLScriptElement>(
      'script[data-google-maps-loader="true"]'
    );
    if (
      existingScript &&
      (existingScript.src !== scriptUrl ||
        existingScript.dataset.googleMapsFailed === "true")
    ) {
      existingScript.remove();
      existingScript = null;
    }

    if (existingScript) {
      activeScript = existingScript;
      if (existingScript.dataset.googleMapsLoaded === "true") {
        handleScriptLoad();
      } else {
        existingScript.addEventListener("load", handleScriptLoad, { once: true });
        existingScript.addEventListener("error", handleScriptError, { once: true });
        timeoutId = window.setTimeout(handleScriptError, 15000);
      }
      return () => {
        cancelled = true;
        clearLoadTimeout();
        existingScript.removeEventListener("load", handleScriptLoad);
        existingScript.removeEventListener("error", handleScriptError);
        if (window.gm_authFailure === handleAuthFailure) {
          window.gm_authFailure = previousAuthFailure;
        }
      };
    }

    const script = document.createElement("script");
    activeScript = script;
    script.dataset.googleMapsLoader = "true";
    script.src = scriptUrl;
    script.async = true;
    const handleScriptLoaded = () => {
      script.dataset.googleMapsLoaded = "true";
      handleScriptLoad();
    };
    script.addEventListener("load", handleScriptLoaded, { once: true });
    script.addEventListener("error", handleScriptError, { once: true });

    timeoutId = window.setTimeout(handleScriptError, 15000);
    document.head.appendChild(script);

    return () => {
    cancelled = true;
      clearLoadTimeout();
      script.removeEventListener("load", handleScriptLoaded);
      script.removeEventListener("error", handleScriptError);
      if (window.gm_authFailure === handleAuthFailure) {
        window.gm_authFailure = previousAuthFailure;
      }
      // Mantém o script global carregado; o Google Maps não deve ser
      // removido do document.head durante a troca de modo do componente.
    };
  }, [mapMode]);

  const initGoogleMap = (MapConstructor: typeof google.maps.Map) => {
    if (!googleMapRef.current) {
      const message =
        "O Google Maps não inicializou corretamente. Recarregue a página e tente novamente.";
      setGoogleMapError(message);
      setIsGoogleMapLoading(false);
      toast.error(message);
      return;
    }

    const center = { lat: -23.5505, lng: -46.6333 };

    const map = new MapConstructor(googleMapRef.current, {
      center,
      zoom: 16,
      mapTypeControl: true,
      fullscreenControl: true,
      zoomControl: true,
      streetViewControl: true,
      styles: [
        {
          featureType: "all",
          elementType: "labels.text.fill",
          stylers: [
            { saturation: 36 },
            { color: "#333333" },
            { lightness: 40 },
          ],
        },
        {
          featureType: "all",
          elementType: "labels.text.stroke",
          stylers: [
            { visibility: "on" },
            { color: "#ffffff" },
            { lightness: 16 },
          ],
        },
        {
          featureType: "all",
          elementType: "labels.icon",
          stylers: [{ visibility: "off" }],
        },
        {
          featureType: "administrative",
          elementType: "geometry.fill",
          stylers: [{ color: "#fefefe" }, { lightness: 20 }],
        },
        {
          featureType: "administrative",
          elementType: "geometry.stroke",
          stylers: [
            { color: "#fe9a8a" },
            { lightness: 17 },
            { weight: 1.2 },
          ],
        },
        {
          featureType: "landscape",
          elementType: "geometry",
          stylers: [{ color: "#f5f5f5" }, { lightness: 20 }],
        },
        {
          featureType: "poi",
          elementType: "geometry",
          stylers: [{ color: "#f5f5f5" }, { lightness: 21 }],
        },
        {
          featureType: "road.highway",
          elementType: "geometry.fill",
          stylers: [{ color: "#ffffff" }, { lightness: 17 }],
        },
        {
          featureType: "road.highway",
          elementType: "geometry.stroke",
          stylers: [
            { color: "#ffffff" },
            { lightness: 29 },
            { weight: 0.2 },
          ],
        },
        {
          featureType: "road.arterial",
          elementType: "geometry",
          stylers: [{ color: "#ffffff" }, { lightness: 18 }],
        },
        {
          featureType: "road.local",
          elementType: "geometry",
          stylers: [{ color: "#ffffff" }, { lightness: 16 }],
        },
        {
          featureType: "transit",
          elementType: "geometry",
          stylers: [{ color: "#f2f2f2" }, { lightness: 19 }],
        },
        {
          featureType: "water",
          elementType: "geometry",
          stylers: [{ color: "#e9e9e9" }, { lightness: 17 }],
        },
      ],
    });

    mapRef.current = map;
    setGoogleMap(map);
    setIsGoogleMapLoading(false);
  };

  useEffect(() => {
    if (mapMode !== "google" || !googleMap || !isSelectingRange || !window.google?.maps) {
      return;
    }

    selectionIsDraftRef.current = true;
    setIsSelectedAreaVisible(false);
    selectionPointsRef.current = [];
    setSelectionPoints([]);
    selectionPolygonRef.current?.setMap(null);
    selectionPolygonRef.current = null;
    googleMap.setOptions({ draggableCursor: "crosshair" });

    const clickListener = googleMap.addListener(
      "click",
      (event: google.maps.MapMouseEvent) => {
        if (!event.latLng) return;

        const points = [...selectionPointsRef.current, event.latLng.toJSON()];
        selectionPointsRef.current = points;
        setSelectionPoints(points);
        if (selectionPolygonRef.current) {
          selectionPolygonRef.current.setPath(points);
        } else {
          selectionPolygonRef.current = new window.google.maps.Polygon({
            map: googleMap,
            paths: points,
            fillColor: "#007bff",
            fillOpacity: 0.2,
            strokeColor: "#28a745",
            strokeWeight: 2,
            clickable: false,
            editable: true,
            zIndex: 1,
          });
        }
      }
    );

    return () => {
      clickListener.remove();
      googleMap.setOptions({ draggableCursor: null });
    };
  }, [googleMap, isSelectingRange, mapMode]);

  useEffect(() => {
    const polygon = selectionPolygonRef.current;
    if (!polygon) return;

    const path = polygon.getPath();
    const updateSelection = () => {
      const points = path.getArray().map((point) => point.toJSON());
      selectionPointsRef.current = points;
      setSelectionPoints(points);

      if (!isSelectingRange && !isEditingArea) {
        setGoogleMapBounds(getGoogleMapArea(points));
      }
    };
    const listeners = ["insert_at", "set_at", "remove_at"].map((eventName) =>
      window.google?.maps.event.addListener(path, eventName, updateSelection)
    );

    return () => listeners.forEach((listener) => listener?.remove());
  }, [googleMapBounds, isEditingArea, isSelectingRange, selectionPoints]);

  useEffect(() => {
    if (mapMode !== "google" || !googleMap || !window.google?.maps) return;

    gpsMarkersRef.current.forEach(marker => marker.setMap(null));
    gpsMarkersRef.current = [];

    const bounds = new window.google.maps.LatLngBounds();
    const infoWindow = new window.google.maps.InfoWindow();

    gpsAssetsForMap.forEach(({ asset, location, latitude, longitude }) => {
      const position = { lat: latitude, lng: longitude };
      const photo = inventoryScheduleId
        ? typeof asset.photo === "string" && asset.photo
          ? asset.photo
          : typeof asset.photo2 === "string"
            ? asset.photo2
            : ""
        : "";
      const marker = new window.google.maps.Marker({
        map: googleMap,
        position,
        title: getAssetName(asset),
        ...(photo ? {
          icon: {
            url: photo,
            scaledSize: new window.google.maps.Size(48, 48),
            anchor: new window.google.maps.Point(24, 24),
          },
        } : {}),
      });

      marker.addListener("click", () => {
        const content = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = getAssetName(asset);
        const identifiers = document.createElement("p");
        identifiers.textContent = [asset.assetNumber, asset.tagNumber].filter(Boolean).join(" · ");
        const coordinates = document.createElement("p");
        coordinates.textContent = `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
        const captureDate = getCaptureDate(location);
        const gpsRecord = document.createElement("p");
        gpsRecord.textContent = `GPS registrado em: ${
          captureDate && Number.isFinite(captureDate.getTime())
            ? captureDate.toLocaleString("pt-BR")
            : "Data/hora indisponível"
        }`;
        const lastInventory = document.createElement("p");
        const lastInventoryDate = getLastInventoryDate(asset.id);
        lastInventory.textContent = `Último inventário: ${
          lastInventoryDate
            ? lastInventoryDate.toLocaleDateString("pt-BR")
            : "Sem registro"
        }`;
        const accuracy = document.createElement("p");
        accuracy.textContent = location.accuracy != null
          ? `Precisão: ±${Math.round(Number(location.accuracy))} m`
          : "Precisão não disponível";
        content.append(title, identifiers, coordinates, gpsRecord, accuracy, lastInventory);
        if (photo) {
          const image = document.createElement("img");
          image.src = photo;
          image.alt = `Foto de ${getAssetName(asset)}`;
          image.style.width = "80px";
          image.style.height = "80px";
          image.style.objectFit = "cover";
          image.style.borderRadius = "6px";
          image.style.marginTop = "8px";
          content.append(image);
        }
        infoWindow.setContent(content);
        infoWindow.open({ map: googleMap, anchor: marker });
      });

      gpsMarkersRef.current.push(marker);
      bounds.extend(position);
    });

    if (gpsAssetsForMap.length === 1) {
      googleMap.setCenter({ lat: gpsAssetsForMap[0].latitude, lng: gpsAssetsForMap[0].longitude });
      googleMap.setZoom(16);
    } else if (gpsAssetsForMap.length > 1) {
      googleMap.fitBounds(bounds);
    }

    return () => {
      gpsMarkersRef.current.forEach(marker => marker.setMap(null));
      gpsMarkersRef.current = [];
      infoWindow.close();
    };
  }, [gpsAssetsForMap, googleMap, mapMode]);

  useEffect(() => {
    if (mapMode !== "google" || !googleMap || !currentUserLocation || !window.google?.maps) return;

    const position = currentUserLocation;
    if (!userLocationMarkerRef.current) {
      userLocationMarkerRef.current = new window.google.maps.Marker({
        map: googleMap,
        position,
        title: "Minha localização em tempo real",
        zIndex: window.google.maps.Marker.MAX_ZINDEX + 1,
        icon: {
          path: window.google.maps.SymbolPath.CIRCLE,
          scale: 9,
          fillColor: "#2563eb",
          fillOpacity: 1,
          strokeColor: "#ffffff",
          strokeWeight: 3,
        },
      });
    } else {
      userLocationMarkerRef.current.setMap(googleMap);
      userLocationMarkerRef.current.setPosition(position);
    }

    if (currentUserLocationAccuracy !== null && Number.isFinite(currentUserLocationAccuracy)) {
      if (!userLocationAccuracyCircleRef.current) {
        userLocationAccuracyCircleRef.current = new window.google.maps.Circle({
          map: googleMap,
          center: position,
          radius: currentUserLocationAccuracy,
          fillColor: "#2563eb",
          fillOpacity: 0.12,
          strokeColor: "#2563eb",
          strokeOpacity: 0.45,
          strokeWeight: 1,
          clickable: false,
        });
      } else {
        userLocationAccuracyCircleRef.current.setMap(googleMap);
        userLocationAccuracyCircleRef.current.setCenter(position);
        userLocationAccuracyCircleRef.current.setRadius(currentUserLocationAccuracy);
      }
    }

    if (!hasCenteredOnUserLocationRef.current) {
      googleMap.panTo(position);
      hasCenteredOnUserLocationRef.current = true;
    }
  }, [currentUserLocation, currentUserLocationAccuracy, googleMap, mapMode]);

  const stopUserLocationTracking = () => {
    if (userLocationWatchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(userLocationWatchIdRef.current);
    }
    userLocationWatchIdRef.current = null;
    setIsTrackingUserLocation(false);
  };

  const handleToggleUserLocationTracking = () => {
    if (userLocationWatchIdRef.current !== null) {
      stopUserLocationTracking();
      return;
    }
    if (!navigator.geolocation) {
      toast.error("Este navegador não oferece suporte à localização GPS.");
      return;
    }

    try {
      userLocationWatchIdRef.current = navigator.geolocation.watchPosition(
        ({ coords }) => {
          setCurrentUserLocation({ lat: coords.latitude, lng: coords.longitude });
          setCurrentUserLocationAccuracy(coords.accuracy);
          setIsTrackingUserLocation(true);
        },
        error => {
          console.error("Erro ao obter localização em tempo real:", error);
          stopUserLocationTracking();
          const message = error.code === 1
            ? "Permita o acesso à localização para mostrar sua posição no mapa."
            : error.code === 3
              ? "A busca da localização demorou. Tente novamente."
              : "Não foi possível obter sua localização GPS.";
          toast.error(message);
        },
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 }
      );
      setIsTrackingUserLocation(true);
    } catch (error) {
      console.error("Erro ao iniciar o rastreamento da localização:", error);
      stopUserLocationTracking();
      toast.error("Não foi possível iniciar o rastreamento da localização.");
    }
  };

  const handleCreateRoute = async () => {
    if (!googleMap || !currentUserLocation || !window.google?.maps?.importLibrary) {
      toast.error("Ative sua localização em tempo real antes de criar a rota.");
      return;
    }
    if (gpsAssetsForMap.length === 0) {
      toast.error("Nenhum ativo selecionado possui coordenadas GPS para a rota.");
      return;
    }
    if (gpsAssetsForMap.length > 26) {
      toast.error("A rota pode incluir no máximo 26 ativos com GPS.");
      return;
    }

    setIsCreatingRoute(true);
    try {
      const routesLibrary = await window.google.maps.importLibrary("routes") as RouteComputeLibrary;
      const routeApi = routesLibrary.Route;
      if (!routeApi || typeof routeApi.computeRoutes !== "function") {
        throw new Error("A API atual de rotas do Google Maps não está disponível.");
      }

      const lastAsset = gpsAssetsForMap[gpsAssetsForMap.length - 1];
      const intermediates = gpsAssetsForMap.slice(0, -1).map(({ latitude, longitude }) => ({
        location: { lat: latitude, lng: longitude },
      }));
      const shouldOptimizeWaypoints = intermediates.length > 1;
      const result = await routeApi.computeRoutes({
        origin: currentUserLocation,
        destination: { lat: lastAsset.latitude, lng: lastAsset.longitude },
        intermediates,
        travelMode: "DRIVING",
        ...(shouldOptimizeWaypoints ? { optimizeWaypointOrder: true } : {}),
        fields: shouldOptimizeWaypoints
          ? ["path", "optimizedIntermediateWaypointIndices"]
          : ["path"],
      });
      const route = result.routes?.[0];
      if (!route) {
        throw new Error("O Google Maps não encontrou um percurso entre esses pontos.");
      }

      const polylines = route.createPolylines();
      if (polylines.length === 0) {
        throw new Error("O Google Maps retornou uma rota sem traçado para exibir.");
      }

      polylines.forEach(polyline => {
        polyline.setOptions({
          strokeColor: "#2563eb",
          strokeOpacity: 0.85,
          strokeWeight: 5,
          zIndex: 1,
        });
        polyline.setMap(googleMap);
      });
      routePolylinesRef.current.forEach(polyline => polyline.setMap(null));
      routePolylinesRef.current = polylines;

      const routeBounds = new window.google.maps.LatLngBounds();
      routeBounds.extend(currentUserLocation);
      gpsAssetsForMap.forEach(({ latitude, longitude }) => {
        routeBounds.extend({ lat: latitude, lng: longitude });
      });
      googleMap.fitBounds(routeBounds);
      toast.success("Rota criada entre sua localização e os ativos selecionados.");
    } catch (error) {
      console.error("Erro ao criar rota para os ativos selecionados:", error);
      toast.error(error instanceof Error
        ? `Não foi possível criar a rota: ${error.message} Verifique se a Routes API está habilitada para a chave do Google Maps.`
        : "Não foi possível criar a rota. Verifique se a Routes API está habilitada para a chave do Google Maps.");
    } finally {
      setIsCreatingRoute(false);
    }
  };

  useEffect(() => () => {
    if (userLocationWatchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(userLocationWatchIdRef.current);
    }
    userLocationMarkerRef.current?.setMap(null);
    userLocationAccuracyCircleRef.current?.setMap(null);
    routePolylinesRef.current.forEach(polyline => polyline.setMap(null));
  }, []);

  // Aplicar bounds selecionados
  const handleApplyBounds = () => {
    if (!googleMapBounds) {
      toast.error("Nenhuma área selecionada.");
      return;
    }
    setMapMode("google");
    toast.success("Área do Google Maps definida como planta baixa.");
  };

  const handleShowSelectedArea = () => {
    if (!googleMap || !googleMapBounds || !window.google?.maps) {
      toast.error("Nenhuma área selecionada para exibir.");
      return;
    }

    const polygon =
      selectionPolygonRef.current ??
      new window.google.maps.Polygon({
        map: googleMap,
        paths: googleMapBounds.path,
        editable: false,
        clickable: false,
      });
    selectionPolygonRef.current = polygon;
    polygon.setMap(googleMap);
    polygon.setPath(googleMapBounds.path);
    polygon.setOptions({
      fillColor: "#f97316",
      fillOpacity: 0.4,
      strokeColor: "#c2410c",
      strokeWeight: 4,
      zIndex: 10,
    });
    const bounds = new window.google.maps.LatLngBounds(
      googleMapBounds.southWest,
      googleMapBounds.northEast
    );
    googleMap.fitBounds(bounds, 48);
    setIsSelectedAreaVisible(true);
    toast.success("Área destacada no mapa.");
  };

  const handleEditSavedArea = () => {
    if (!canRemoveSavedArea) {
      toast.error("Somente usuários da diretoria ou administradores podem editar a área salva.");
      return;
    }
    if (!googleMap || !googleMapBounds || !window.google?.maps) {
      toast.error("A área salva ainda não está disponível para edição.");
      return;
    }

    const points = googleMapBounds.path.map((point) => ({ ...point }));
    const polygon =
      selectionPolygonRef.current ??
      new window.google.maps.Polygon({
        map: googleMap,
        paths: points,
        clickable: false,
      });
    selectionPolygonRef.current = polygon;
    selectionIsDraftRef.current = true;
    selectionPointsRef.current = points;
    setSelectionPoints(points);
    polygon.setMap(googleMap);
    polygon.setPath(points);
    polygon.setEditable(true);
    polygon.setOptions({
      fillColor: "#f97316",
      fillOpacity: 0.4,
      strokeColor: "#c2410c",
      strokeWeight: 4,
      zIndex: 10,
    });
    googleMap.fitBounds(
      new window.google.maps.LatLngBounds(
        googleMapBounds.southWest,
        googleMapBounds.northEast
      ),
      48
    );
    setIsSelectedAreaVisible(true);
    setIsEditingArea(true);
    toast.success("Arraste os vértices para editar a área.");
  };

  const handleUndoRangePoint = () => {
    const points = selectionPointsRef.current.slice(0, -1);
    selectionPointsRef.current = points;
    setSelectionPoints(points);
    selectionPolygonRef.current?.setPath(points);
  };

  const handleFinishRangeSelection = async () => {
    const wasEditingArea = isEditingArea;
    const points = selectionPointsRef.current;
    const area = getGoogleMapArea(points);
    if (!area) {
      toast.error("Marque pelo menos três pontos para definir a área.");
      return;
    }

    setIsSavingArea(true);
    try {
      await setDoc(doc(db, "map_settings", "floor_plan_area"), {
        ...area,
        updatedAt: new Date().toISOString(),
      });
      selectionIsDraftRef.current = false;
      selectionPolygonRef.current?.setMap(null);
      selectionPolygonRef.current = null;
      setGoogleMapBounds(area);
      setIsSelectedAreaVisible(false);
      setIsSelectingRange(false);
      setIsEditingArea(false);
      toast.success(wasEditingArea ? "Alterações da área salvas." : "Área salva.");
    } catch (error) {
      console.error("Erro ao salvar a área da planta baixa:", error);
      toast.error("Não foi possível salvar a área da planta baixa.");
    } finally {
      setIsSavingArea(false);
    }
  };

  const handleCancelRangeSelection = () => {
    if (isEditingArea && googleMapBounds) {
      const points = googleMapBounds.path.map((point) => ({ ...point }));
      selectionIsDraftRef.current = false;
      selectionPointsRef.current = points;
      setSelectionPoints(points);
      selectionPolygonRef.current?.setPath(points);
      selectionPolygonRef.current?.setEditable(false);
      setIsEditingArea(false);
      setIsSelectedAreaVisible(true);
      return;
    }

    selectionPolygonRef.current?.setMap(null);
    selectionPolygonRef.current = null;
    selectionIsDraftRef.current = false;
    const savedPoints = googleMapBounds?.path ?? [];
    selectionPointsRef.current = savedPoints;
    setSelectionPoints(savedPoints);
    setIsSelectingRange(false);
  };

  const handleRemoveSavedArea = async () => {
    if (!canRemoveSavedArea) {
      toast.error("Somente usuários da diretoria ou administradores podem remover a área salva.");
      return;
    }

    setIsRemovingArea(true);
    try {
      await deleteDoc(doc(db, "map_settings", "floor_plan_area"));
      selectionIsDraftRef.current = false;
      selectionPolygonRef.current?.setMap(null);
      selectionPolygonRef.current = null;
      selectionPointsRef.current = [];
      setSelectionPoints([]);
      setGoogleMapBounds(null);
      setIsSelectedAreaVisible(false);
      setIsSelectingRange(false);
      setIsEditingArea(false);
      toast.success("Área salva removida.");
    } catch (error) {
      console.error("Erro ao remover a área salva da planta baixa:", error);
      toast.error("Não foi possível remover a área salva da planta baixa.");
    } finally {
      setIsRemovingArea(false);
    }
  };

  // Salvar posição no Firestore
  const handleSave = async () => {
    if (!selectedId) {
      toast.error("Selecione um ativo.");
      return;
    }

    const planX = Number(form.planX);
    const planY = Number(form.planY);

    if (
      form.planX.trim() === "" ||
      form.planY.trim() === "" ||
      !Number.isFinite(planX) ||
      !Number.isFinite(planY) ||
      planX < 0 ||
      planX > 100 ||
      planY < 0 ||
      planY > 100
    ) {
      toast.error("Informe posições válidas entre 0 e 100.");
      return;
    }

    const latitude =
      form.latitude.trim() === ""
        ? null
        : Number(form.latitude);

    const longitude =
      form.longitude.trim() === ""
        ? null
        : Number(form.longitude);

    if (
      (latitude !== null && !Number.isFinite(latitude)) ||
      (longitude !== null && !Number.isFinite(longitude))
    ) {
      toast.error("Informe latitude e longitude válidas.");
      return;
    }

    try {
      setSaving(true);

      await updateDoc(doc(db, "assets", selectedId), {
        planX,
        planY,
        latitude,
        longitude,
      });

      toast.success("Localização do ativo atualizada.");
    } catch (error) {
      console.error("Erro ao salvar localização:", error);
      toast.error("Não foi possível salvar a localização.");
    } finally {
      setSaving(false);
    }
  };

  const getAssetName = (asset: Asset) =>
    String(
      asset.name ||
      asset.nome ||
      "Ativo sem identificação"
    );
  const locationFilterCards: {
    filter: LocationFilter;
    label: string;
    count: number;
    countClassName: string;
  }[] = [
    { filter: "all", label: "Total de ativos", count: assets.length, countClassName: "text-slate-900" },
    { filter: "positioned", label: "Posicionados", count: positioned.length, countClassName: "text-emerald-600" },
    { filter: "gps", label: "Com GPS", count: gpsAssets.length, countClassName: "text-blue-600" },
    { filter: "unpositioned", label: "Sem posição", count: assets.length - positioned.length, countClassName: "text-orange-600" },
    { filter: "without-inventory", label: "Ativos sem inventário", count: assets.filter((asset) => !inventoriedAssetIds.has(asset.id)).length, countClassName: "text-rose-600" },
  ];

  return (
    <div className={isEmbedMode ? "h-full p-1" : "space-y-6 p-4 md:p-6"}>

      {/* Cabeçalho da página */}
      {!isEmbedMode && (
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Planta Baixa
          </h1>

          <p className="text-sm text-slate-500">
            Visualize e gerencie a localização física dos ativos.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => fileRef.current?.click()}
          >
            Carregar planta
          </Button>

          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handlePlanUpload}
          />

          {/* Toggle modo de mapa */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-600">
              Modo do mapa:
            </span>
            <div className="flex border rounded-lg overflow-hidden">
              <Button
                type="button"
                variant={
                  mapMode === "plant" ? "default" : "outline"
                }
                size="sm"
                onClick={() => setMapMode("plant")}
                className={`
                  px-3 py-1.5 text-xs font-medium border-r ${
                    mapMode === "plant"
                      ? "bg-blue-100 text-blue-700 border-blue-200"
                      : "text-slate-600 border-slate-200"
                  }
                `}
              >
                Planta SVG
              </Button>
              <Button
                type="button"
                variant={
                  mapMode === "google" ? "default" : "outline"
                }
                size="sm"
                onClick={() => setMapMode("google")}
                className={`
                  px-3 py-1.5 text-xs font-medium ${
                    mapMode === "google"
                      ? "bg-blue-100 text-blue-700 border-blue-200"
                      : "text-slate-600 border-slate-200"
                  }
                `}
              >
                Mapa GPS
              </Button>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleToggleFullscreen}
            disabled={mapMode === "google"}
          >
            <span className="mr-2 text-base">
              {isFullscreen ? "↩" : "⛶"}
            </span>
            {isFullscreen ? "Sair da tela cheia" : "Expandir planta"}
          </Button>
        </div>
      </div>
      )}

      {!inventoryScheduleId && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {locationFilterCards.map(({ filter, label, count, countClassName }) => (
            <button
              key={filter}
              type="button"
              aria-pressed={locationFilter === filter}
              onClick={() => setLocationFilter(filter)}
              className={`rounded-lg border p-3 text-left transition hover:border-slate-400 hover:shadow-sm ${
                locationFilter === filter
                  ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100"
                  : "bg-white"
              }`}
            >
              <p className="text-xs text-slate-500">{label}</p>
              <p className={`text-xl font-bold ${countClassName}`}>{count}</p>
            </button>
          ))}
        </div>
      )}

      {/* Conteúdo principal */}
      <div className={isEmbedMode ? "grid grid-cols-1" : "grid grid-cols-1 gap-6 xl:grid-cols-3"}>

        {/* Seção do mapa */}
        <div className={isEmbedMode ? "space-y-2" : "space-y-4 xl:col-span-2"}>

          <div className="relative overflow-hidden rounded-xl border bg-white shadow-sm">

            {/* Cabeçalho da seção */}
            <div className="flex items-center justify-between gap-3 border-b bg-slate-50 px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-slate-700">
                  {inventoryScheduleId ? "Mapa GPS da seleção do inventário" : "Mapa de localização dos ativos"}
                </p>

                <p className="text-xs text-slate-500">
                  {mapMode === "google"
                    ? isEditingArea
                      ? "Arraste os vértices para ajustar o contorno da área"
                      : isSelectingRange
                        ? "Clique nos vértices do contorno da área"
                        : inventoryScheduleId
                          ? inventoryAssetIds === null
                            ? "Carregando ativos selecionados..."
                            : `${gpsAssetsForMap.length} de ${inventoryAssetIds.size} ativos selecionados com GPS. Os marcadores exibem as fotos.`
                          : `${gpsAssetsForMap.length} ativos com GPS neste filtro. Clique nos marcadores para ver os detalhes.`
                    : inventoryScheduleId
                      ? "Use o modo Mapa GPS para ver as localizações da seleção."
                      : "Selecione um ativo e clique na planta para marcar sua posição."
                }
                </p>
                {isEmbedMode && currentUserLocation && (
                  <p className="mt-1 text-xs text-blue-700">
                    Minha localização: {currentUserLocation.lat.toFixed(6)}, {currentUserLocation.lng.toFixed(6)}
                    {currentUserLocationAccuracy !== null && ` (±${Math.round(currentUserLocationAccuracy)} m)`}
                    {isTrackingUserLocation ? " · Atualizando em tempo real" : ""}
                  </p>
                )}
              </div>

              {isEmbedMode ? (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleToggleUserLocationTracking}
                    disabled={!googleMap}
                  >
                    <LocateFixed className="mr-2 h-4 w-4" />
                    {isTrackingUserLocation ? "Parar rastreamento" : "Minha localização"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleCreateRoute}
                    disabled={!googleMap || !currentUserLocation || gpsAssetsForMap.length === 0 || isCreatingRoute}
                  >
                    {isCreatingRoute
                      ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      : <Route className="mr-2 h-4 w-4" />}
                    {isCreatingRoute ? "Gerando rota..." : "Criar rota"}
                  </Button>
                </div>
              ) : (
              <div className="flex flex-wrap items-center justify-end gap-2">
                {mapMode === "google" ? (
                  <>
                    {!googleMapBounds && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setIsSelectingRange(true)}
                        disabled={isSelectingRange || isSavingArea || isRemovingArea}
                      >
                        {isSelectingRange ? "Selecionando..." : "Selecionar Área"}
                      </Button>
                    )}
                    {googleMapBounds &&
                      !isSelectingRange &&
                      !isEditingArea && (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleShowSelectedArea}
                        >
                          Mostrar área
                        </Button>
                        {canRemoveSavedArea && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleEditSavedArea}
                            disabled={!googleMap || isSavingArea || isRemovingArea}
                          >
                            Editar área
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleApplyBounds}
                        >
                          Fixar como Planta
                        </Button>
                        {canRemoveSavedArea && isSelectedAreaVisible && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleRemoveSavedArea}
                            disabled={isRemovingArea || isSavingArea}
                            className="text-red-600 hover:bg-red-50"
                          >
                            {isRemovingArea ? "Removendo..." : "Remover área"}
                          </Button>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleToggleFullscreen}
                  >
                    <span className="mr-2 text-base">
                      {isFullscreen ? "↩" : "⛶"}
                    </span>
                    {isFullscreen
                      ? "Sair da tela cheia"
                      : "Expandir planta"}
                  </Button>
                )}
              </div>
              )}
            </div>

            {/* Área exclusiva da planta */}
            <div
              ref={planAreaRef}
              className={
                isFullscreen
                  ? "flex items-center justify-center overflow-hidden bg-slate-950"
                  : "relative overflow-auto bg-slate-100 p-2"
              }
              style={
                isFullscreen
                  ? {
                      position: "fixed",
                      inset: 0,
                      width: "100vw",
                      height: "100vh",
                      zIndex: 99999,
                      backgroundColor: "#020617",
                    }
                  : {
                      minHeight: "350px",
                    }
              }
            >
              {mapMode === "google" ? (
                <>
                  {/* Google Maps container */}
                  <div
                    ref={googleMapRef}
                    className={isEmbedMode ? "relative h-[70vh] min-h-[360px] w-full" : "relative h-[500px] w-full"}
                  />
                  {isGoogleMapLoading && !googleMap && !googleMapError && (
                    <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-100/90 text-sm text-slate-600" role="status">
                      Carregando Google Maps...
                    </div>
                  )}
                  {googleMapError && (
                    <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-100/95 p-6 text-center text-sm text-red-700" role="alert">
                      {googleMapError}
                    </div>
                  )}
                  {/* Indicador de seleção ativa */}
                  {(isSelectingRange || isEditingArea) && (
                    <div className="pointer-events-none absolute bottom-12 left-3 z-50 max-w-sm">
                      <div className="pointer-events-auto rounded-lg border bg-white/95 p-3 shadow-lg">
                        <h3 className="text-sm font-bold text-slate-900">
                          {isEditingArea ? "Editar área" : "Selecionar área"}
                        </h3>
                        <p className="my-1 text-xs text-slate-600">
                          {isEditingArea
                            ? "Arraste os vértices para ajustar o contorno."
                            : "Clique para adicionar vértices e arraste os pontos para ajustar o contorno."}
                        </p>
                        <p className="mb-2 text-xs font-medium text-slate-700">
                          {selectionPoints.length}{" "}
                          {selectionPoints.length === 1
                            ? "vértice marcado"
                            : "vértices marcados"}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {!isEditingArea && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={handleUndoRangePoint}
                              disabled={selectionPoints.length === 0}
                            >
                              Desfazer ponto
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            onClick={handleFinishRangeSelection}
                            disabled={selectionPoints.length < 3 || isSavingArea}
                          >
                            {isSavingArea
                              ? "Salvando..."
                              : isEditingArea
                                ? "Salvar alterações"
                                : "Concluir área"}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleCancelRangeSelection}
                          >
                            Cancelar
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                  {/* Exibir coordenadas dos bounds */}
                  {googleMapBounds && (
                    <div className="absolute bottom-4 left-4 z-40 bg-white/90 backdrop-blur p-3 rounded-lg shadow-md border border-slate-200">
                      <p className="text-xs font-semibold text-slate-700 mb-1">
                        Área selecionada ({googleMapBounds.path.length} pontos):
                      </p>
                      <div className="flex gap-4 text-xs text-slate-600">
                        <div>
                          <span className="block text-slate-400">NE:</span>
                          <span className="font-mono">
                            {googleMapBounds.northEast.lat.toFixed(6)},{" "}
                            {googleMapBounds.northEast.lng.toFixed(6)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-slate-400">SW:</span>
                          <span className="font-mono">
                            {googleMapBounds.southWest.lat.toFixed(6)},{" "}
                            {googleMapBounds.southWest.lng.toFixed(6)}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {/* Botão para reduzir a planta */}
                  {isFullscreen && (
                    <button
                      type="button"
                      onClick={handleToggleFullscreen}
                      className="absolute right-5 top-5 z-[100000] rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 shadow-xl transition hover:bg-slate-100"
                    >
                      ↩ Reduzir planta
                    </button>
                  )}

                  {/* Contêiner da imagem e dos marcadores */}
                  <div
                    className="relative"
                    style={
                      isFullscreen && imageSize.width > 0
                        ? {
                            width: `${fullscreenImageWidth}px`,
                            height: `${fullscreenImageHeight}px`,
                            flexShrink: 0,
                          }
                        : {
                            width: "100%",
                          }
                    }
                    onClick={handleMapClick}
                  >
                    <img
                      ref={imageRef}
                      src={planImageUrl}
                      alt="Planta baixa"
                      draggable={false}
                      onLoad={handleImageLoad}
                      className={
                        isFullscreen
                          ? "block h-full w-full select-none"
                          : "block h-auto w-full select-none"
                      }
                      style={
                        isFullscreen
                          ? {
                              objectFit: "fill",
                            }
                          : undefined
                      }
                    />

                    {/* Marcadores dos ativos posicionados */}
                    {positionedForMap.map((asset) => {
                      const x = Number(asset.planX);
                      const y = Number(asset.planY);

                      return (
                    <button
                      key={asset.id}
                      type="button"
                      title={getAssetName(asset)}
                      onClick={(event) => {
                        event.stopPropagation();
                        handleSelectAsset(asset);
                      }}
                      className={`absolute z-10 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white text-xs font-bold text-white shadow-lg ${
                        selectedId === asset.id
                          ? "bg-blue-700 ring-4 ring-blue-300"
                          : "bg-emerald-600 hover:bg-emerald-700"
                      }`}
                      style={{
                        left: `${x}%`,
                        top: `${y}%`,
                      }}
                    >
                      {asset.id.slice(0, 2).toUpperCase()}
                    </button>
                  );
                })}

                {/* Pré-visualização da nova posição */}
                {selectedId &&
                  form.planX !== "" &&
                  form.planY !== "" &&
                  Number.isFinite(Number(form.planX)) &&
                  Number.isFinite(Number(form.planY)) && (
                    <div
                      className="pointer-events-none absolute z-20 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-blue-600 text-xs font-bold text-white shadow-lg ring-4 ring-blue-200"
                      style={{
                        left: `${Number(form.planX)}%`,
                        top: `${Number(form.planY)}%`,
                      }}
                    >
                      +
                    </div>
                  )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Lista e formulário */}
        {!isFullscreen && !isEmbedMode && (
          <div className="space-y-4">

            {/* Lista de ativos */}
            <div className="rounded-xl border bg-white p-4 shadow-sm">
              <h2 className="mb-3 font-semibold text-slate-800">
                {inventoryScheduleId ? "Ativos selecionados para o inventário" : "Ativos cadastrados"}
              </h2>

              <Input
                placeholder="Pesquisar ativo..."
                value={search}
                onChange={(event) =>
                  setSearch(event.target.value)
                }
                className="mb-3"
              />

              <div className="max-h-72 space-y-2 overflow-y-auto">
                {loading ? (
                  <p className="text-sm text-slate-500">
                    Carregando ativos...
                  </p>
                ) : filteredAssets.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    Nenhum ativo encontrado.
                  </p>
                ) : (
                  filteredAssets.map((asset) => {
                    const gpsLocation = getAssetGpsLocation(asset);
                    return (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() =>
                        handleSelectAsset(asset)
                      }
                      className={`w-full rounded-lg border p-3 text-left transition ${
                        selectedId === asset.id
                          ? "border-blue-500 bg-blue-50"
                          : "border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <p className="text-sm font-medium text-slate-800">
                        {getAssetName(asset)}
                      </p>

                      <p className="mt-1 text-xs text-slate-500">
                        {asset.planX != null &&
                        asset.planY != null
                          ? "Localizado na planta"
                          : "Sem localização na planta"}
                      </p>
                      {gpsLocation && (
                        <p className="mt-1 text-xs text-blue-700">
                          GPS: {Number(gpsLocation.latitude).toFixed(6)}, {Number(gpsLocation.longitude).toFixed(6)}
                        </p>
                      )}
                    </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Formulário */}
            <div className="rounded-xl border bg-white p-4 shadow-sm">
              <h2 className="mb-3 font-semibold text-slate-800">
                Localização do ativo
              </h2>

              {!selected ? (
                <p className="text-sm text-slate-500">
                  Selecione um ativo na lista para editar sua localização.
                </p>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">
                      Ativo selecionado
                    </p>

                    <p className="font-semibold">
                      {getAssetName(selected)}
                    </p>

                    {selectedGpsLocation && (
                      <p className="mt-1 text-xs text-blue-700">
                        GPS: {Number(selectedGpsLocation.latitude).toFixed(6)}, {Number(selectedGpsLocation.longitude).toFixed(6)}
                        {selectedGpsLocation.accuracy !== undefined && ` (precisão ±${Math.round(Number(selectedGpsLocation.accuracy))} m)`}
                      </p>
                    )}

                    {mapMode === "google" && googleMapBounds && (
                      <div className="mt-2 p-2 bg-blue-50 rounded border border-blue-200">
                        <p className="text-xs text-blue-800 mb-1">
                          Modo Google Maps ativo
                        </p>
                        <p className="text-xs text-blue-600">
                          Clique no mapa para posicionar o ativo na área
                          selecionada.
                        </p>
                      </div>
                    )}

                    {mapMode === "plant" && (
                      <div className="mt-2 p-2 bg-emerald-50 rounded border border-emerald-200">
                        <p className="text-xs text-emerald-800 mb-1">
                          Modo Planta SVG ativo
                        </p>
                        <p className="text-xs text-emerald-600">
                          Clique na imagem para definir a posição percentual.
                        </p>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium">
                      Posição horizontal (%)
                    </label>

                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={form.planX}
                      onChange={(event) =>
                        setForm((previous) => ({
                          ...previous,
                          planX: event.target.value,
                        }))
                      }
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium">
                      Posição vertical (%)
                    </label>

                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={form.planY}
                      onChange={(event) =>
                        setForm((previous) => ({
                          ...previous,
                          planY: event.target.value,
                        }))
                      }
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium">
                      Latitude
                    </label>

                    <Input
                      value={form.latitude}
                      onChange={(event) =>
                        setForm((previous) => ({
                          ...previous,
                          latitude: event.target.value,
                        }))
                      }
                      placeholder="-23.000000"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium">
                      Longitude
                    </label>

                    <Input
                      value={form.longitude}
                      onChange={(event) =>
                        setForm((previous) => ({
                          ...previous,
                          longitude: event.target.value,
                        }))
                      }
                      placeholder="-46.000000"
                    />
                  </div>

                  <Button
                    type="button"
                    className="w-full"
                    onClick={handleSave}
                    disabled={saving}
                  >
                    {saving
                      ? "Salvando..."
                      : "Salvar localização"}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => setIsInventoryScheduleOpen(true)}
                    disabled={!activeInventorySchedulesLoaded || selectedHasActiveInventory}
                  >
                    {selectedHasActiveInventory
                      ? "Inventário já agendado"
                      : activeInventorySchedulesLoaded
                        ? "Agendar inventário"
                        : "Verificando agendamentos..."}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => setSelectedId(null)}
                  >
                    Cancelar seleção
                  </Button>

                  <Dialog
                    open={isInventoryScheduleOpen}
                    onOpenChange={setIsInventoryScheduleOpen}
                  >
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Agendar inventário</DialogTitle>
                        <DialogDescription>
                          Agendamento para {getAssetName(selected)}.
                        </DialogDescription>
                      </DialogHeader>

                      <div className="space-y-4 py-2">
                        <div className="space-y-2">
                          <Label htmlFor="inventory-schedule-date">Data do inventário</Label>
                          <Input
                            id="inventory-schedule-date"
                            type="date"
                            value={inventoryScheduleDate}
                            onChange={(event) => setInventoryScheduleDate(event.target.value)}
                          />
                        </div>

                        <div className="space-y-2">
                          <Label>Responsável</Label>
                          <Select
                            value={inventoryResponsibleId}
                            onValueChange={setInventoryResponsibleId}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Selecione o responsável" />
                            </SelectTrigger>
                            <SelectContent>
                              {inventoryUsers.map((user) => (
                                <SelectItem key={user.id} value={user.id}>
                                  {user.name || user.email || user.id}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {inventoryUsers.length === 0 && (
                            <p className="text-xs text-muted-foreground">
                              Nenhum responsável cadastrado.
                            </p>
                          )}
                        </div>
                      </div>

                      <DialogFooter>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setIsInventoryScheduleOpen(false)}
                        >
                          Cancelar
                        </Button>
                        <Button
                          type="button"
                          onClick={handleScheduleInventory}
                          disabled={isSchedulingInventory || inventoryUsers.length === 0}
                        >
                          {isSchedulingInventory ? "Agendando..." : "Confirmar agendamento"}
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {isDetailModalOpen && selected && (
        <AssetDetailModal
          asset={selected}
          onClose={() => setIsDetailModalOpen(false)}
          onEditPosition={() => {
            setSelectedId(selected.id);
            setIsDetailModalOpen(false);
          }}
        />
      )}
    </div>
  );
}

function AssetDetailModal({
  asset,
  onClose,
  onEditPosition,
}: {
  asset: Asset;
  onClose: () => void;
  onEditPosition: () => void;
}) {
  const assetName = String(
    asset.name || asset.nome || "Ativo sem identificação"
  );

  return (
    <div
      className="fixed inset-0 z-99 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl bg-white p-8 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-xl font-bold text-slate-900">
            {assetName}
          </h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar detalhes"
            className="rounded p-2 text-xl leading-none text-slate-500 hover:bg-slate-100"
          >
            ×
          </button>
        </div>

        <div className="space-y-4">
          {asset.planX == null || asset.planY == null ? (
            <div className="rounded border border-yellow-200 bg-yellow-50 p-4">
              <p className="text-sm text-yellow-800">
                Este ativo não possui posição definida na planta. Clique em
                "Editar posição" para marcar seu local.
              </p>
            </div>
          ) : (
            <div>
              <p className="text-sm text-slate-500">
                Posição na planta:
              </p>
              <div className="mt-1 flex items-center gap-2">
                <span className="text-xs text-emerald-600">
                  Horizontal: {asset.planX}%
                </span>
                <span className="text-xs text-emerald-600">
                  Vertical: {asset.planY}%
                </span>
              </div>
            </div>
          )}

          <div>
            <p className="text-sm text-slate-500">Descrição:</p>
            <p className="mt-1 break-all text-slate-700">
              {asset.descricao || asset.description || "—"}
            </p>
          </div>

          {asset.nome && asset.nome !== asset.name ? (
            <div>
              <p className="text-sm text-slate-500">Nome alternativo:</p>
              <p className="mt-1 font-medium text-emerald-600">
                {asset.nome}
              </p>
            </div>
          ) : null}

          {asset.status ? (
            <div>
              <p className="text-sm text-slate-500">Status:</p>
              <p className="mt-1">
                <span
                  className={
                    asset.status === "em_uso"
                      ? "text-green-600"
                      : "text-slate-500"
                  }
                >
                  {asset.status}
                </span>
              </p>
            </div>
          ) : null}

          <div className="mt-6 border-t border-slate-100 pt-6">
            <Button
              type="button"
              onClick={onEditPosition}
              className="w-full justify-center"
            >
              Editar posição <span className="ml-2">→</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

