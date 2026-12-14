import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider } from './context/AuthContext';
import { WorkspaceProvider } from './context/WorkspaceContext';
import { LandingPage } from './pages/LandingPage';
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

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <WorkspaceProvider>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/login" element={<Navigate to="/dashboard" replace />} />
              <Route path="/feedback-portal/:portalId" element={<ClientFeedbackPortalPage />} />

              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/new-project" element={<NewProjectPage />} />
              <Route path="/projects" element={<ProjectsListPage />} />
              <Route path="/projects/:projectId" element={<ProjectDetailsPage />} />
              <Route path="/projects/:projectId/workflow" element={<ProjectWorkflowPage />} />
              <Route path="/projects/:projectId/feedback" element={<FeedbackManagementPage />} />
              <Route path="/projects/:projectId/history" element={<ScopeHistoryPage />} />
              <Route path="/projects/:projectId/export" element={<PdfExportPage />} />
              <Route path="/assistant" element={<AssistantPage />} />
              <Route path="/settings" element={<SettingsPage />} />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </WorkspaceProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
