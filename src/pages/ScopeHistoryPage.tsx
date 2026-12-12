import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ChevronDown, ChevronUp, History } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useWorkspace } from '../context/WorkspaceContext';

export function ScopeHistoryPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const {
    activeProject,
    activeScopeVersions,
    activeActivity,
    loadingActiveProject,
    loadProjectDetail,
  } = useWorkspace();

  const [expandedVersionId, setExpandedVersionId] = useState<string | null>(null);

  useEffect(() => {
    if (projectId) {
      loadProjectDetail(projectId);
    }
  }, [projectId, loadProjectDetail]);

  if (loadingActiveProject || !activeProject || activeProject.id !== projectId) {
    return (
      <AppShell breadcrumb="Scope History / Loading...">
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Loading scope history...
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell breadcrumb={`${activeProject.title} / Scope Change History`}>
      <div className="space-y-8">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Scope Version History &amp; Audit Trail
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Every approved scope baseline and scope change is preserved as an immutable snapshot. Current active version: v{activeProject.currentScopeVersion}.
          </p>
        </div>

        <div className="grid lg:grid-cols-12 gap-8">
          {/* Scope Versions */}
          <section className="lg:col-span-7 space-y-4">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Scope Snapshots ({activeScopeVersions.length})
            </h2>

            {activeScopeVersions.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-500">
                No scope versions recorded yet.
              </div>
            ) : (
              <div className="space-y-3">
                {activeScopeVersions.map((ver) => {
                  const isOpen = expandedVersionId === ver.id;
                  return (
                    <div
                      key={ver.id}
                      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedVersionId(isOpen ? null : ver.id)}
                        className="w-full p-5 text-left flex items-start justify-between gap-4 hover:bg-slate-50/60 transition-colors"
                      >
                        <div>
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <span className="font-mono font-semibold text-[#1E40AF]">
                              Version v{ver.versionNumber}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>Approved by {ver.approvedBy}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {new Date(ver.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <div className="mt-1.5 text-sm font-semibold text-slate-900">
                            {ver.changeSummary}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-600">{ver.reason}</p>
                        </div>
                        {isOpen ? (
                          <ChevronUp className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                        )}
                      </button>

                      {isOpen && ver.snapshot && (
                        <div className="px-5 pb-5 pt-3 border-t border-slate-100 bg-[#F8FAFC] space-y-4 text-xs">
                          <div className="grid sm:grid-cols-2 gap-3">
                            <div>
                              <span className="font-semibold text-slate-900">Budget: </span>
                              <span className="text-slate-700">{ver.snapshot.budgetSummary}</span>
                            </div>
                            <div>
                              <span className="font-semibold text-slate-900">Timeline: </span>
                              <span className="text-slate-700">{ver.snapshot.timelineSummary}</span>
                            </div>
                          </div>
                          <div>
                            <div className="font-semibold text-slate-900 mb-1">
                              Deliverables Snapshot ({ver.snapshot.deliverables?.length || 0})
                            </div>
                            <ul className="list-disc pl-4 space-y-1 text-slate-700">
                              {(ver.snapshot.deliverables || []).map((d, idx) => (
                                <li key={idx}>
                                  <span className="font-medium">{d.title}</span> ({d.source})
                                </li>
                              ))}
                            </ul>
                          </div>
                          <div>
                            <div className="font-semibold text-slate-900 mb-1">
                              Confirmed Requirements ({ver.snapshot.confirmedRequirements?.length || 0})
                            </div>
                            <ul className="list-disc pl-4 space-y-1 text-slate-700">
                              {(ver.snapshot.confirmedRequirements || []).map((r, idx) => (
                                <li key={idx}>{r.text}</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Activity Log */}
          <section className="lg:col-span-5 space-y-4">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Audit Log ({activeActivity.length})
            </h2>
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
              {activeActivity.length === 0 ? (
                <div className="p-6 text-xs text-slate-500">No activity recorded yet.</div>
              ) : (
                activeActivity.map((act) => (
                  <div key={act.id} className="p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                        <History className="w-3.5 h-3.5 text-[#1E40AF]" />
                        {act.actionType}
                      </span>
                      <span className="text-slate-400 tabular-nums">
                        {new Date(act.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{act.summary}</p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
