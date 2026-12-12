import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './context/AuthContext';
import { WorkspaceProvider } from './context/WorkspaceContext';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { NewProjectPage } from './pages/NewProjectPage';
import { ProjectsListPage } from './pages/ProjectsListPage';
import { ProjectDetailsPage } from './pages/ProjectDetailsPage';
import { ProjectWorkflowPage } from './pages/ProjectWorkflowPage';
import { FeedbackManagementPage } from './pages/FeedbackManagementPage';
import { ScopeHistoryPage } from './pages/ScopeHistoryPage';
import { PdfExportPage } from './pages/PdfExportPage';
import { AssistantPage } from './pages/AssistantPage';
import { SettingsPage } from './pages/SettingsPage';
import { ClientFeedbackPortalPage } from './pages/ClientFeedbackPortalPage';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useAuth();

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-sm text-slate-500">
        Loading workspace...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <WorkspaceProvider>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/feedback-portal/:portalId" element={<ClientFeedbackPortalPage />} />

              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute>
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/new-project"
                element={
                  <ProtectedRoute>
                    <NewProjectPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/projects"
                element={
                  <ProtectedRoute>
                    <ProjectsListPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/projects/:projectId"
                element={
                  <ProtectedRoute>
                    <ProjectDetailsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/projects/:projectId/workflow"
                element={
                  <ProtectedRoute>
                    <ProjectWorkflowPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/projects/:projectId/feedback"
                element={
                  <ProtectedRoute>
                    <FeedbackManagementPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/projects/:projectId/history"
                element={
                  <ProtectedRoute>
                    <ScopeHistoryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/projects/:projectId/export"
                element={
                  <ProtectedRoute>
                    <PdfExportPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/assistant"
                element={
                  <ProtectedRoute>
                    <AssistantPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings"
                element={
                  <ProtectedRoute>
                    <SettingsPage />
                  </ProtectedRoute>
                }
              />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </WorkspaceProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
