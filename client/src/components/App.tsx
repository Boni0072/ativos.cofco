import { Switch, Route, Redirect } from "wouter";
import DashboardLayoutCustom from "./DashboardLayoutCustom";
import Home from "../pages/Home";
import Login from "../pages/Login";
import Dashboard from "../pages/Dashboard";
import AssetsPage from "../pages/AssetsPage";
import AssetExpensesPage from "../pages/AssetExpensesPage";
import AssetMovementsPage from "../pages/AssetMovementsPage";
import AssetInventoryPage from "../pages/AssetInventoryPage";
import PlantaBaixaPage from "../pages/planta-baixa";
import ReportsPage from "../pages/ReportsPage";
import AccountingStructurePage from "../pages/AccountingStructurePage";
import UserPage from "../pages/UserPage";
import NotificationsPage from "../pages/NotificationsPage";
import NotFound from "../pages/NotFound";
import { useAuth } from "../_core/hooks/useAuth";
import { CurrencyProvider } from "../contexts/CurrencyContext";

function App() {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return <div>Carregando...</div>;
  }

  const isInventoryMapEmbed =
    typeof window !== "undefined" &&
    window.location.pathname === "/planta-baixa" &&
    new URLSearchParams(window.location.search).get("embed") === "inventory-map";

  if (isAuthenticated && isInventoryMapEmbed) {
    return (
      <CurrencyProvider>
        <PlantaBaixaPage />
      </CurrencyProvider>
    );
  }

  return (
    isAuthenticated ? (
      <CurrencyProvider>
        <DashboardLayoutCustom>
          <Switch>
            <Route path="/login"><Redirect to="/dashboard" /></Route>
            <Route path="/"><Redirect to="/dashboard" /></Route>
            <Route path="/dashboard" component={Dashboard} />
            <Route path="/notifications" component={NotificationsPage} />
            <Route path="/assets" component={AssetsPage} />
            <Route path="/asset-expenses" component={AssetExpensesPage} />
            <Route path="/asset-movements" component={AssetMovementsPage} />
            <Route path="/inventory" component={AssetInventoryPage} />
            <Route path="/planta-baixa" component={PlantaBaixaPage} />
            <Route path="/reports" component={ReportsPage} />
            <Route path="/accounting" component={AccountingStructurePage} />
            <Route path="/users" component={UserPage} />
            <Route component={NotFound} />
          </Switch>
        </DashboardLayoutCustom>
      </CurrencyProvider>
    ) : (
      <Switch>
        <Route path="/login" component={Login} />
        <Route path="/" component={Home} />
        <Route><Redirect to="/" /></Route>
      </Switch>
    )
  );
}

export default App;