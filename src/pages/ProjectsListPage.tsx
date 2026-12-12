import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Search, Trash2 } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useWorkspace } from '../context/WorkspaceContext';
import { deleteProject } from '../lib/firestoreService';
import { getEffectiveProjectTaskStats } from '../lib/workflowUtils';

export function ProjectsListPage() {
  const { projects, loadingProjects, refreshProjects } = useWorkspace();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return projects.filter((p) => {
      const matchesStatus = statusFilter === 'All' || p.status === statusFilter;
      const q = query.trim().toLowerCase();
      const matchesQ =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.clientName.toLowerCase().includes(q);
      return matchesStatus && matchesQ;
    });
  }, [projects, query, statusFilter]);

  const handleDelete = async (id: string) => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteProject(id);
      setConfirmDeleteId(null);
      await refreshProjects();
    } catch (err: any) {
      setDeleteError(err?.message || 'Could not delete project.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AppShell
      breadcrumb="Projects"
      primaryAction={
        <Link
          to="/new-project"
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <span>Analyse New Project</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      }
    >
      <div className="space-y-6">
        {deleteError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
            {deleteError}
          </div>
        )}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900">
              All Projects
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Select a project to inspect requirements, approve workflows, manage client feedback, or export PDFs.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by title or client..."
                className="pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#1E40AF]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800"
            >
              <option value="All">All Statuses</option>
              <option value="In Review">In Review</option>
              <option value="Approved">Approved</option>
              <option value="Active">Active</option>
              <option value="Scope Change Pending">Scope Change Pending</option>
              <option value="Completed">Completed</option>
            </select>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {loadingProjects ? (
            <div className="p-8 text-sm text-slate-500">Loading saved projects...</div>
          ) : filtered.length === 0 ? (
            <div className="p-12 text-center">
              <p className="text-sm font-medium text-slate-900">No projects found</p>
              <p className="mt-1 text-xs text-slate-500">
                Create a project by pasting a client request in the Requirement Analyzer.
              </p>
              <Link
                to="/new-project"
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1E40AF] rounded-lg hover:bg-[#1D4ED8]"
              >
                Analyse New Project
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F8FAFC] text-xs font-medium text-slate-500">
                    <th className="py-3 px-5">Project</th>
                    <th className="py-3 px-4">Client &amp; Deadline</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Requirements</th>
                    <th className="py-3 px-4 text-right">Deliverables</th>
                    <th className="py-3 px-4 text-right">Tasks</th>
                    <th className="py-3 px-4 text-right">Scope</th>
                    <th className="py-3 px-4 text-right">Open Qs</th>
                    <th className="py-3 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filtered.map((p) => {
                    const ts = getEffectiveProjectTaskStats(p);
                    return (
                    <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-5">
                        <Link to={`/projects/${p.id}`} className="font-medium text-slate-900 hover:text-[#1E40AF]">
                          {p.title}
                        </Link>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {p.sourceChannel} · Budget: {p.budgetSummary}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600">
                        <div className="font-medium text-slate-800">{p.clientName}</div>
                        <div className="text-slate-500 mt-0.5">Deadline: {p.timelineSummary}</div>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold">
                        <span
                          className={
                            p.status === 'Scope Change Pending'
                              ? 'text-[#DC2626]'
                              : p.status === 'In Review'
                              ? 'text-[#D97706]'
                              : 'text-[#16A34A]'
                          }
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                        {p.confirmedRequirements.length}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                        {p.deliverables.length}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                        {ts.total > 0 ? (
                          <div>
                            <span className="font-semibold text-slate-900">
                              {ts.done}/{ts.total}
                            </span>
                            {(ts.waitingForClient > 0 || ts.blocked > 0) && (
                              <div className="text-[11px] text-[#D97706]">
                                {ts.waitingForClient + ts.blocked} blocked/wait
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                        v{p.currentScopeVersion}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                        {p.pendingQuestionsCount}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        {confirmDeleteId === p.id ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={deleting}
                              onClick={() => handleDelete(p.id)}
                              className="px-2.5 py-1 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-3">
                            <Link
                              to={`/projects/${p.id}`}
                              className="text-xs font-medium text-[#1E40AF] hover:underline whitespace-nowrap"
                            >
                              Open
                            </Link>
                            <Link
                              to={`/projects/${p.id}/workflow`}
                              className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
                            >
                              Plan
                            </Link>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(p.id)}
                              className="p-1 text-slate-400 hover:text-red-600 transition-colors"
                              title="Delete project"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
