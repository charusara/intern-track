import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ConfirmProvider } from "./components/ConfirmDialog";
import { Layout } from "./components/Layout";
import { AttendancePage } from "./features/attendance/AttendancePage";
import { LoginPage } from "./features/auth/LoginPage";
import { DashboardPage } from "./features/dashboard/DashboardPage";
import { InternsPage } from "./features/interns/InternsPage";
import { LearningCommunicationsPage } from "./features/learning/LearningCommunicationsPage";
import { ScoringPage } from "./features/scoring/ScoringPage";
import { UsersPage } from "./features/users/UsersPage";
import { AuthProvider, useAuth } from "./lib/auth";
import { BatchProvider } from "./lib/batch";
import type { UserRole } from "./lib/types";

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
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </ConfirmProvider>
    </BatchProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  );
}
