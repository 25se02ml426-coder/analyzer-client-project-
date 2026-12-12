import React, { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  FileUp,
  Loader2,
  Search,
  Sparkles,
  Clock,
  AlertCircle,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { analyzeProjectWithGemini, uploadAndExtractDocument } from '../lib/apiClient';
import { createProjectFromAnalysis } from '../lib/firestoreService';
import { getEffectiveProjectTaskStats } from '../lib/workflowUtils';
import type { SourceChannel } from '../types/project';

export function DashboardPage() {
  const { user, profile } = useAuth();
  const { projects, loadingProjects, projectsError, recentActivity, refreshProjects, loadProjectDetail } =
    useWorkspace();
  const navigate = useNavigate();

  const [rawRequest, setRawRequest] = useState('');
  const [sourceChannel, setSourceChannel] = useState<SourceChannel>('Fiverr');
  const [uploadedFileName, setUploadedFileName] = useState<string | undefined>();
  const [extractingFile, setExtractingFile] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const analyzingRef = useRef(false);

  const formatErrorMessage = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err || 'Analysis failed.');
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.error) {
        return `Could not save project (${parsed.operationType || 'write'}): ${parsed.error}`;
      }
    } catch {
      // Non-JSON message
    }
    return raw || 'Analysis failed. Please try again.';
  };

  const metrics = useMemo(() => {
    const total = projects.length;
    const active = projects.filter((p) =>
      ['Active', 'Approved', 'Scope Change Pending'].includes(p.status)
    ).length;
    const pendingReqs = projects.reduce((sum, p) => sum + (p.pendingQuestionsCount || 0), 0);
    const unresolvedFeedback = projects.reduce(
      (sum, p) => sum + (p.unresolvedFeedbackCount || 0),
      0
    );

    let tasksTotal = 0;
    let tasksDone = 0;
    let tasksInProgress = 0;
    let tasksWaiting = 0;
    let tasksBlocked = 0;
    let taskApprovalsPending = 0;

    for (const p of projects) {
      const ts = getEffectiveProjectTaskStats(p);
      tasksTotal += ts.total;
      tasksDone += ts.done;
      tasksInProgress += ts.inProgress;
      tasksWaiting += ts.waitingForClient;
      tasksBlocked += ts.blocked;
      taskApprovalsPending += ts.pendingApprovals;
    }

    const planApprovalsPending = projects.filter(
      (p) =>
        p.status === 'In Review' ||
        p.status === 'Scope Change Pending' ||
        !p.workflowPlan?.approvedByFreelancer
    ).length;

    return {
      total,
      active,
      pendingReqs,
      unresolvedFeedback,
      pendingApprovals: planApprovalsPending + taskApprovalsPending,
      tasksTotal,
      tasksDone,
      tasksInProgress,
      tasksWaiting,
      tasksBlocked,
    };
  }, [projects]);

  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      const matchesFilter = statusFilter === 'All' || p.status === statusFilter;
      const q = searchTerm.trim().toLowerCase();
      const matchesQuery =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.clientName.toLowerCase().includes(q) ||
        p.sourceChannel.toLowerCase().includes(q);
      return matchesFilter && matchesQuery;
    });
  }, [projects, searchTerm, statusFilter]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setExtractingFile(true);
    try {
      const result = await uploadAndExtractDocument(file);
      setRawRequest((prev) =>
        prev.trim() ? `${prev.trim()}\n\n--- Attached Document (${result.fileName}) ---\n${result.text}` : result.text
      );
      setUploadedFileName(result.fileName);
      setSourceChannel('Document');
    } catch (err: any) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setExtractingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || analyzingRef.current) return;
    if (rawRequest.trim().length < 10) {
      setErrorMsg('Please paste a client request or upload a project document first.');
      return;
    }

    analyzingRef.current = true;
    setAnalyzing(true);
    setErrorMsg(null);
    try {
      const analysis = await analyzeProjectWithGemini({
        rawText: rawRequest.trim(),
      });
      const created = await createProjectFromAnalysis({
        ownerId: user.uid,
        ownerName: profile?.displayName || user.displayName || 'Freelancer',
        sourceChannel,
        originalRequest: rawRequest.trim(),
        uploadedFileName,
        analysis,
      });
      await refreshProjects();
      await loadProjectDetail(created.id);
      navigate(`/projects/${created.id}`);
    } catch (err: any) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      analyzingRef.current = false;
      setAnalyzing(false);
    }
  };

  return (
    <AppShell
      breadcrumb="Dashboard"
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
      <div className="space-y-8">
        {/* Single-Input Primary Quick-Start */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">
                Analyse a Client Request
              </h1>
              <p className="text-sm text-slate-600 mt-0.5">
                One input generates your structured brief, gap checks, clarification questions, deliverables, and project workflow.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="dash-channel" className="text-xs font-medium text-slate-600">
                Source
              </label>
              <select
                id="dash-channel"
                value={sourceChannel}
                onChange={(e) => setSourceChannel(e.target.value as SourceChannel)}
                className="px-3 py-1.5 text-xs font-medium bg-[#F8FAFC] border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-[#1E40AF]"
              >
                <option value="Fiverr">Fiverr</option>
                <option value="Email">Email</option>
                <option value="Upwork">Upwork</option>
                <option value="Document">Document</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>

          <form onSubmit={handleAnalyze} className="space-y-4">
            <textarea
              value={rawRequest}
              onChange={(e) => setRawRequest(e.target.value)}
              rows={5}
              placeholder="Paste your client's project request here."
              className="w-full p-4 text-sm text-slate-900 bg-[#F8FAFC] border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]/20 focus:border-[#1E40AF] resize-y"
            />

            {uploadedFileName && (
              <div className="text-xs text-slate-600 flex items-center gap-2">
                <span>Attached document:</span>
                <span className="font-medium text-slate-900">{uploadedFileName}</span>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.txt,.md"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={extractingFile || analyzing}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {extractingFile ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FileUp className="w-4 h-4 text-slate-500" />
                  )}
                  <span>{extractingFile ? 'Extracting...' : 'Upload PDF / DOCX / TXT'}</span>
                </button>
              </div>

              <button
                type="submit"
                disabled={analyzing || extractingFile || rawRequest.trim().length < 10}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Analysing Request...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Analyse Project</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </section>

        {/* KPI Metric Strip */}
        <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-5">
              <div className="text-xs font-medium text-slate-500">Total Projects</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {metrics.total}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs font-medium text-slate-500">Active Projects</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {metrics.active}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs font-medium text-slate-500">Pending Requirements</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-[#D97706] tabular-nums">
                {metrics.pendingReqs}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs font-medium text-slate-500">Unresolved Feedback</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-[#DC2626] tabular-nums">
                {metrics.unresolvedFeedback}
              </div>
            </div>
            <div className="p-5 col-span-2 sm:col-span-1">
              <div className="text-xs font-medium text-slate-500">Pending Approvals</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-[#1E40AF] tabular-nums">
                {metrics.pendingApprovals}
              </div>
            </div>
          </div>

          {metrics.tasksTotal > 0 && (
            <div className="px-5 py-3 bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 tabular-nums rounded-b-xl">
              <span className="font-semibold text-slate-900">
                Execution Tasks Across Workspace ({metrics.tasksTotal})
              </span>
              <div className="flex flex-wrap items-center gap-4">
                <span>
                  <strong className="font-mono text-[#16A34A]">{metrics.tasksDone}</strong> completed
                </span>
                <span>
                  <strong className="font-mono text-[#1E40AF]">{metrics.tasksInProgress}</strong> in progress
                </span>
                <span>
                  <strong className="font-mono text-[#D97706]">{metrics.tasksWaiting}</strong> waiting for client
                </span>
                <span>
                  <strong className="font-mono text-[#DC2626]">{metrics.tasksBlocked}</strong> blocked
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Projects & Activity Grid */}
        <section className="grid lg:grid-cols-12 gap-8">
          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Saved Projects
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Filter projects..."
                    className="pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1E40AF]"
                  />
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {['All', 'In Review', 'Active', 'Scope Change Pending'].map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setStatusFilter(tab)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        statusFilter === tab
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {projectsError && (
              <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
                {formatErrorMessage(projectsError)}
              </div>
            )}

            {loadingProjects ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse"
                  />
                ))}
              </div>
            ) : filteredProjects.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
                <p className="text-sm font-medium text-slate-900">
                  {projects.length === 0
                    ? 'No saved projects yet'
                    : 'No projects match your current filter'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {projects.length === 0
                    ? 'Paste a client message above or upload a document to generate your first structured brief.'
                    : 'Try clearing the search box or switching status filters.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredProjects.map((project) => {
                  const taskStats = getEffectiveProjectTaskStats(project);
                  const donePct =
                    taskStats.total > 0
                      ? Math.round((taskStats.done / taskStats.total) * 100)
                      : 0;
                  return (
                    <Link
                      key={project.id}
                      to={`/projects/${project.id}`}
                      className="block bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-5 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-slate-900 truncate">
                            {project.title}
                          </h3>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            <span>{project.clientName}</span>
                            <span aria-hidden="true">·</span>
                            <span>{project.sourceChannel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              Scope v{project.currentScopeVersion}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              Updated {new Date(project.updatedAt).toLocaleDateString()}
                            </span>
                          </div>
                        </div>
                        <span
                          className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                            project.status === 'Scope Change Pending'
                              ? 'text-[#DC2626]'
                              : project.status === 'In Review'
                              ? 'text-[#D97706]'
                              : project.status === 'Approved' || project.status === 'Active'
                              ? 'text-[#16A34A]'
                              : 'text-slate-600'
                          }`}
                        >
                          {project.status}
                        </span>
                      </div>

                      <p className="mt-2.5 text-sm text-slate-600 line-clamp-2">
                        {project.summary}
                      </p>

                      {taskStats.total > 0 && (
                        <div className="mt-3 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
                            <span>
                              Tasks:{' '}
                              <strong className="font-mono text-slate-900">
                                {taskStats.done}/{taskStats.total}
                              </strong>{' '}
                              completed ({donePct}%)
                            </span>
                            <span className="flex flex-wrap items-center gap-2.5">
                              {taskStats.inProgress > 0 && (
                                <span className="text-[#1E40AF]">
                                  {taskStats.inProgress} in progress
                                </span>
                              )}
                              {taskStats.waitingForClient > 0 && (
                                <span className="text-[#D97706]">
                                  {taskStats.waitingForClient} waiting on client
                                </span>
                              )}
                              {taskStats.blocked > 0 && (
                                <span className="text-[#DC2626]">
                                  {taskStats.blocked} blocked
                                </span>
                              )}
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#16A34A] transition-all"
                              style={{ width: `${donePct}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-4 text-xs text-slate-500 tabular-nums">
                        <span>Budget: {project.budgetSummary}</span>
                        <span aria-hidden="true">·</span>
                        <span>Timeline: {project.timelineSummary}</span>
                        <span aria-hidden="true">·</span>
                        <span>{project.pendingQuestionsCount} pending clarifications</span>
                        <span aria-hidden="true">·</span>
                        <span>{project.unresolvedFeedbackCount} unresolved feedback</span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          <div className="lg:col-span-4 space-y-4">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Recent Activity
            </h2>
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
              {recentActivity.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 text-center">
                  Project analyses, scope approvals, and feedback decisions will appear here.
                </div>
              ) : (
                recentActivity.map((act) => (
                  <Link
                    key={act.id}
                    to={`/projects/${act.projectId}`}
                    className="block p-4 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 truncate">
                        {act.projectTitle}
                      </span>
                      <span className="text-slate-400 tabular-nums shrink-0 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {new Date(act.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="mt-1 text-xs font-medium text-[#1E40AF]">
                      {act.actionType}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600 line-clamp-2">
                      {act.summary}
                    </p>
                  </Link>
                ))
              )}
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
