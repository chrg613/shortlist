import { QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { queryClient } from "./api/queries";
import { AppShell } from "./components/layout/AppShell";
import { ApplicationsPage } from "./pages/ApplicationsPage";
import { CompaniesPage } from "./pages/CompaniesPage";
import {CareerPage} from "./pages/CareerPage";
import { PreparePage,PrivateApplications } from "./pages/PreparePage";
import { ExplorePage } from "./pages/ExplorePage";
import { DiscoveryPage } from "./pages/DiscoveryPage";
import { OpportunitiesPage } from "./pages/OpportunitiesPage";
import { ProfilePage } from "./pages/ProfilePage";
import { OverviewPage } from "./pages/OverviewPage";

const demo=import.meta.env.VITE_DEMO_MODE==="true"&&!document.querySelector("meta[name=shortlist-hosted]");
export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppShell>
          <Routes>
            <Route path="/" element={demo?<OverviewPage />:<CareerPage />} />
            <Route path="/career" element={<CareerPage/>}/>
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/prepare/:id" element={<PreparePage />} />
            <Route path="/explore" element={<ExplorePage />} />
            <Route path="/discovery" element={<DiscoveryPage />} />
            <Route path="/opportunities" element={demo?<OpportunitiesPage />:<Navigate to="/discovery" replace/>} />
            <Route path="/applications" element={demo?<ApplicationsPage />:<PrivateApplications/>} />
            <Route path="/companies" element={demo?<CompaniesPage />:<Navigate to="/explore" replace/>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AppShell>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
