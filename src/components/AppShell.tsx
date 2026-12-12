import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FilePlus2,
  FolderKanban,
  MessageSquareText,
  Settings,
  FileText,
  GitBranch,
  History,
  Download,
  ListChecks,
  Menu,
  X,
  LogOut,
  PanelRightOpen,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { AssistantPanel } from './AssistantPanel';

interface AppShellProps {
  breadcrumb: string;
  children: React.ReactNode;
  primaryAction?: React.ReactNode;
}

export function AppShell({ breadcrumb, children, primaryAction }: AppShellProps) {
  const { user, profile, logout } = useAuth();
  const { activeProject, assistantOpen, setAssistantOpen } = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const isActivePath = (path: string) => location.pathname === path;

  const primaryNav = [
    { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
    { label: 'Analyse Project', to: '/new-project', icon: FilePlus2 },
    { label: 'Projects', to: '/projects', icon: FolderKanban },
    { label: 'AI Assistant', to: '/assistant', icon: MessageSquareText },
    { label: 'Settings', to: '/settings', icon: Settings },
  ];

  const projectNav = activeProject
    ? [
        { label: 'Requirements Brief', to: `/projects/${activeProject.id}`, icon: FileText },
        { label: 'Workflow & Tasks', to: `/projects/${activeProject.id}/workflow`, icon: ListChecks },
        { label: 'Feedback & Scope', to: `/projects/${activeProject.id}/feedback`, icon: GitBranch },
        { label: 'Scope History', to: `/projects/${activeProject.id}/history`, icon: History },
        { label: 'Export PDF', to: `/projects/${activeProject.id}/export`, icon: Download },
      ]
    : [];

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      <div className="px-5 h-16 flex items-center justify-between border-b border-slate-200">
        <Link
          to="/dashboard"
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          BriefReady
        </Link>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        <div className="space-y-1">
          <div className="px-3 pb-1 text-xs font-medium text-slate-400">
            Workspace
          </div>
          {primaryNav.map((item) => {
            const Icon = item.icon;
            const active = isActivePath(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileNavOpen(false)}
                className={`flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>

        {activeProject && (
          <div className="space-y-1 pt-4 border-t border-slate-200">
            <div className="px-3 pb-1">
              <div className="text-xs font-medium text-slate-400">Active Project</div>
              <div className="text-xs font-semibold text-slate-900 truncate mt-0.5">
                {activeProject.title}
              </div>
            </div>
            {projectNav.map((item) => {
              const Icon = item.icon;
              const active = isActivePath(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileNavOpen(false)}
                  className={`flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#1E40AF]/10 text-[#1E40AF]'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>
        )}
      </nav>

      <div className="p-4 border-t border-slate-200">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-900 truncate">
              {profile?.displayName || user?.displayName || 'Freelancer'}
            </p>
            <p className="text-xs text-slate-500 truncate">
              {profile?.email || user?.email}
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative w-64 max-w-[85vw] h-full z-10">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg shrink-0"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-medium text-slate-600 truncate">
              {breadcrumb}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {primaryAction}
            <button
              type="button"
              onClick={() => setAssistantOpen(!assistantOpen)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <PanelRightOpen className="w-4 h-4 text-[#1E40AF]" />
              <span>AI Assistant</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Non-Obstructive Slide-Over AI Assistant Drawer */}
      {assistantOpen && (
        <div className="fixed inset-y-0 right-0 z-40 w-full sm:w-[420px] bg-white border-l border-slate-200 shadow-xl flex flex-col">
          <div className="px-5 h-14 border-b border-slate-200 flex items-center justify-between bg-[#0F172A] text-white">
            <span className="text-sm font-semibold">BriefReady AI Assistant</span>
            <button
              type="button"
              onClick={() => setAssistantOpen(false)}
              className="p-1.5 text-slate-300 hover:text-white rounded-md"
              aria-label="Close AI Assistant"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 min-h-0">
            <AssistantPanel compact />
          </div>
        </div>
      )}
    </div>
  );
}
