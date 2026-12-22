import React, { Suspense, lazy } from "react";
import {
  BrowserRouter,
  type Location,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { ConfirmProvider } from "./components/ConfirmDialog";
import { ErrorBoundary, NotFoundPage } from "./components/ErrorBoundary";
import { Layout } from "./components/Layout";
import { InternDetailModal } from "./features/interns/InternDetailModal";
import { LoginPage } from "./features/auth/LoginPage";
import { AuthProvider, useAuth } from "./lib/auth";
import { BatchProvider } from "./lib/batch";
import type { UserRole } from "./lib/types";

const DashboardPage = lazy(() =>
  import("./features/dashboard/DashboardPage").then((m) => ({ default: m.DashboardPage }))
);
const InternsPage = lazy(() =>
  import("./features/interns/InternsPage").then((m) => ({ default: m.InternsPage }))
);
const AttendancePage = lazy(() =>
  import("./features/attendance/AttendancePage").then((m) => ({ default: m.AttendancePage }))
);
const ScoringPage = lazy(() =>
  import("./features/scoring/ScoringPage").then((m) => ({ default: m.ScoringPage }))
);
const UsersPage = lazy(() =>
  import("./features/users/UsersPage").then((m) => ({ default: m.UsersPage }))
);
const LearningCommunicationsPage = lazy(() =>
  import("./features/learning/LearningCommunicationsPage").then((m) => ({
    default: m.LearningCommunicationsPage,
  }))
);
const WeekEmailConfigurePage = lazy(() =>
  import("./features/learning/WeekEmailConfigurePage").then((m) => ({
    default: m.WeekEmailConfigurePage,
  }))
);

function RouteFallback() {
  return (
    <div className="flex min-h-60 flex-col items-center justify-center gap-2 p-8 text-xs text-ink-muted">
      <div className="h-5 w-5 animate-spin rounded-full border-2 border-ice-border border-t-sapphire" />
      <span>Loading view...</span>
    </div>
  );
}

function RequireRoles({
  allowed,
  children,
}: {
  allowed: UserRole[];
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  if (!user || !allowed.includes(user.role)) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

/** Modal route rendered above backgroundLocation (or navigates to /interns when opened directly). */
export function InternModalRoute() {
  const { internId } = useParams<{ internId: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const state = location.state as { backgroundLocation?: Location } | null;

  const parsedId = internId ? Number(internId) : NaN;
  const validId = Number.isFinite(parsedId) && parsedId > 0 ? parsedId : null;

  return (
    <InternDetailModal
      internId={validId}
      initialTab={searchParams.get("tab")}
      onTabChange={(nextTab) => {
        const next = new URLSearchParams(searchParams);
        next.set("tab", nextTab);
        setSearchParams(next, { replace: true, state: location.state });
      }}
      onClose={() => {
        if (state?.backgroundLocation) {
          navigate(-1);
        } else {
          navigate("/interns", { replace: true });
        }
      }}
      onUpdated={() => {
        // Trigger background refresh signal without reloading origin scroll
        window.dispatchEvent(new CustomEvent("interntrack:intern-updated"));
      }}
    />
  );
}

export function AppRoutes() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const state = location.state as { backgroundLocation?: Location } | null;
  const backgroundLocation = state?.backgroundLocation;

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-page p-12 text-sm text-ink-muted">
        Loading InternTrack...
      </div>
    );
  }

  if (!user) {
    return (
      <ConfirmProvider>
        <LoginPage />
      </ConfirmProvider>
    );
  }

  return (
    <BatchProvider>
      <ConfirmProvider>
        <Suspense fallback={<RouteFallback />}>
          <Routes location={backgroundLocation || location}>
            <Route element={<Layout />}>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/interns" element={<InternsPage />} />
              <Route path="/interns/:internId" element={<InternsPage />} />
              <Route path="/people" element={<Navigate to="/interns" replace />} />
              <Route path="/attendance" element={<AttendancePage />} />
              <Route
                path="/scoring"
                element={
                  <RequireRoles allowed={["head", "manager", "mentor"]}>
                    <ScoringPage />
                  </RequireRoles>
                }
              />
              <Route
                path="/users"
                element={
                  <RequireRoles allowed={["head", "manager"]}>
                    <UsersPage />
                  </RequireRoles>
                }
              />
              <Route
                path="/learning"
                element={
                  <RequireRoles allowed={["head", "manager"]}>
                    <LearningCommunicationsPage />
                  </RequireRoles>
                }
              />
              <Route
                path="/learning/weeks/:weekNumber"
                element={
                  <RequireRoles allowed={["head", "manager"]}>
                    <WeekEmailConfigurePage />
                  </RequireRoles>
                }
              />
              <Route path="/learning-plan" element={<Navigate to="/learning" replace />} />
              <Route path="/emails" element={<Navigate to="/learning" replace />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>

          {backgroundLocation && (
            <Routes>
              <Route path="/interns/:internId" element={<InternModalRoute />} />
            </Routes>
          )}
        </Suspense>
      </ConfirmProvider>
    </BatchProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
