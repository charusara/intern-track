import React, { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ConfirmProvider } from "./components/ConfirmDialog";
import { ErrorBoundary, NotFoundPage } from "./components/ErrorBoundary";
import { Layout } from "./components/Layout";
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

function RouteFallback() {
  return (
    <div className="flex min-h-[240px] flex-col items-center justify-center gap-2 p-8 text-xs text-ink-muted">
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

function AppRoutes() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-page p-12 text-sm text-ink-muted">
        Loading InternTrack...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <BatchProvider>
      <ConfirmProvider>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/interns" element={<InternsPage />} />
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
              <Route path="/learning-plan" element={<Navigate to="/learning" replace />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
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
