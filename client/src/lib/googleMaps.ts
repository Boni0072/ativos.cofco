import { importLibrary, setOptions } from "@googlemaps/js-api-loader";

let configuredApiKey: string | null = null;
let mapsLibraryPromise: Promise<google.maps.MapsLibrary> | null = null;
let routesLibraryPromise: Promise<google.maps.RoutesLibrary> | null = null;

const configureLoader = () => {
  const apiKey = import.meta.env.VITE_FRONTEND_FORGE_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "Google Maps não configurado. Defina VITE_FRONTEND_FORGE_API_KEY nas variáveis do Vercel antes do build."
    );
  }

  if (configuredApiKey && configuredApiKey !== apiKey) {
    throw new Error(
      "O Google Maps já foi inicializado com outra chave nesta página."
    );
  }

  if (!configuredApiKey) {
    setOptions({ key: apiKey, v: "weekly" });
    configuredApiKey = apiKey;
  }
};

export const loadGoogleMapsMapsLibrary = () => {
  configureLoader();
  if (!mapsLibraryPromise) {
    mapsLibraryPromise = importLibrary("maps");
  }
  return mapsLibraryPromise;
};

export const loadGoogleMapsRoutesLibrary = () => {
  configureLoader();
  if (!routesLibraryPromise) {
    routesLibraryPromise = importLibrary("routes");
  }
  return routesLibraryPromise;
};
