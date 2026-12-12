import React from 'react';
import { AppShell } from '../components/AppShell';
import { AssistantPanel } from '../components/AssistantPanel';
import { useWorkspace } from '../context/WorkspaceContext';

export function AssistantPage() {
  const { projects, activeProject, loadProjectDetail } = useWorkspace();

  return (
    <AppShell breadcrumb="AI Project Assistant">
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900">
              AI Project Assistant
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Ask project-specific questions, run scope comparisons, export PDFs, draft tasks, or navigate the app using natural language.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="ctx-project" className="text-xs font-medium text-slate-600">
              Active Context
            </label>
            <select
              id="ctx-project"
              value={activeProject?.id || ''}
              onChange={(e) => {
                if (e.target.value) loadProjectDetail(e.target.value);
              }}
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800 max-w-[240px]"
            >
              <option value="">All Projects Overview</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 h-[640px] border border-slate-200 rounded-xl overflow-hidden bg-white">
            <AssistantPanel />
          </div>

          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Supported Commands
              </h2>
              <div className="space-y-2.5 text-xs text-slate-600">
                <div>
                  <div className="font-medium text-slate-900">Project Understanding</div>
                  <p>&ldquo;What information is missing?&rdquo;, &ldquo;Why is the deadline marked unclear?&rdquo;, &ldquo;Summarise the project.&rdquo;</p>
                </div>
                <div>
                  <div className="font-medium text-slate-900">Navigation</div>
                  <p>&ldquo;Open dashboard&rdquo;, &ldquo;Show my projects&rdquo;, &ldquo;Open feedback&rdquo;, &ldquo;Open the bakery project&rdquo;</p>
                </div>
                <div>
                  <div className="font-medium text-slate-900">Actions &amp; Scope</div>
                  <p>&ldquo;Generate project PDF&rdquo;, &ldquo;Show pending questions&rdquo;, &ldquo;Create a task for adding payment integration&rdquo;</p>
                </div>
              </div>
            </div>

            <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-5 space-y-2 text-xs text-slate-600">
              <div className="font-semibold text-slate-900">Controlled Execution</div>
              <p className="leading-relaxed">
                Commands are verified against an explicit action allowlist and your project ownership. Creating or modifying tasks always pauses for your confirmation before saving.
              </p>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
