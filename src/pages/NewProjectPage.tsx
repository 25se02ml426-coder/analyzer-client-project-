import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  FileUp,
  Loader2,
  Sparkles,
  AlertCircle,
  RefreshCw,
  ShieldAlert,
  Check,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  analyzeProjectWithGemini,
  uploadAndExtractDocument,
  type ProjectAnalysisApiResponse,
} from '../lib/apiClient';
import {
  createProjectFromAnalysis,
  reanalyseExistingProject,
} from '../lib/firestoreService';
import type { Project, SourceChannel } from '../types/project';

const SAMPLE_BRIEFS: Array<{
  label: string;
  channel: SourceChannel;
  text: string;
}> = [
  {
    label: 'Bakery Website (Missing Budget & Vague Phrases)',
    channel: 'Fiverr',
    text: `Hi! I own Hearth & Crumb Bakery and I need a modern, user-friendly website ASAP. We want an online menu, custom cake inquiry form, store hours/location map, and Instagram gallery. It needs to look really clean and load super fast on mobile. Let me know once you can start!`,
  },
  {
    label: 'SaaS Portal (Contradictory Instructions)',
    channel: 'Email',
    text: `Hello, we need a simple 1-page minimalist landing site for our B2B logistics tool, launched by this Friday with a $600 budget. Also, it must include a full customer login dashboard, Stripe subscription billing, real-time shipment tracking table, role permissions for 4 user types, and multi-language support in English, Spanish, and German. Keep it lightweight with zero backend complexity.`,
  },
];

export function NewProjectPage() {
  const { user, profile } = useAuth();
  const { projects, refreshProjects, loadProjectDetail } = useWorkspace();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const queryProjectId = searchParams.get('projectId') || '';
  const state = (location.state as { prefillText?: string; autoRun?: boolean } | null) || null;

  const [targetProjectId, setTargetProjectId] = useState<string>(queryProjectId);
  const [rawRequest, setRawRequest] = useState(state?.prefillText || '');
  const [projectTitle, setProjectTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [sourceChannel, setSourceChannel] = useState<SourceChannel>('Fiverr');
  const [uploadedFileName, setUploadedFileName] = useState<string | undefined>();
  const [extracting, setExtracting] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [savingUpdate, setSavingUpdate] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Pending confirmation when re-analysing an existing project
  const [pendingReanalysis, setPendingReanalysis] = useState<{
    targetProject: Project;
    analysis: ProjectAnalysisApiResponse;
    originalText: string;
  } | null>(null);
  const [preserveApproved, setPreserveApproved] = useState(true);
  const [reanalysisReason, setReanalysisReason] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const autoRanRef = useRef(false);
  const analyzingRef = useRef(false);
  const prefilledIdRef = useRef<string>('');

  const selectedExistingProject = useMemo(
    () => projects.find((p) => p.id === targetProjectId) || null,
    [projects, targetProjectId]
  );

  const hasApprovedInfo = useMemo(() => {
    if (!selectedExistingProject) return false;
    return (
      selectedExistingProject.status === 'Approved' ||
      selectedExistingProject.status === 'Active' ||
      selectedExistingProject.status === 'Scope Change Pending' ||
      Boolean(selectedExistingProject.workflowPlan?.approvedByFreelancer) ||
      selectedExistingProject.deliverables.some((d) => d.confirmed)
    );
  }, [selectedExistingProject]);

  useEffect(() => {
    if (queryProjectId && queryProjectId !== targetProjectId) {
      setTargetProjectId(queryProjectId);
    }
  }, [queryProjectId]);

  useEffect(() => {
    if (selectedExistingProject && prefilledIdRef.current !== selectedExistingProject.id) {
      prefilledIdRef.current = selectedExistingProject.id;
      setRawRequest(selectedExistingProject.originalRequest);
      setProjectTitle(selectedExistingProject.title);
      setClientName(selectedExistingProject.clientName);
      setSourceChannel(selectedExistingProject.sourceChannel);
      setUploadedFileName(selectedExistingProject.uploadedFileName);
      setPendingReanalysis(null);
      setErrorMsg(null);
    } else if (!targetProjectId && prefilledIdRef.current) {
      prefilledIdRef.current = '';
      setPendingReanalysis(null);
    }
  }, [selectedExistingProject, targetProjectId]);

  const formatErrorMessage = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err || 'Failed to analyse client request.');
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.error) {
        return `Could not save project (${parsed.operationType || 'write'}): ${parsed.error}`;
      }
    } catch {
      // Non-JSON message
    }
    return raw || 'Failed to analyse client request.';
  };

  const runAnalysis = async (textToAnalyze: string) => {
    if (!user || analyzingRef.current) return;
    if (textToAnalyze.trim().length < 10) {
      setErrorMsg('Please paste a client request (at least 10 characters) or upload a document.');
      return;
    }

    if (selectedExistingProject && selectedExistingProject.status === 'Completed') {
      setErrorMsg('This project is marked Completed and locked from scope edits.');
      return;
    }

    analyzingRef.current = true;
    setAnalyzing(true);
    setErrorMsg(null);
    try {
      const analysis = await analyzeProjectWithGemini({
        rawText: textToAnalyze.trim(),
        projectTitle: projectTitle.trim() || undefined,
        clientName: clientName.trim() || undefined,
      });

      if (selectedExistingProject) {
        // Hold new analysis for explicit user confirmation before updating existing project & creating vNext
        setPendingReanalysis({
          targetProject: selectedExistingProject,
          analysis,
          originalText: textToAnalyze.trim(),
        });
      } else {
        const created = await createProjectFromAnalysis({
          ownerId: user.uid,
          ownerName: profile?.displayName || user.displayName || 'Freelancer',
          sourceChannel,
          originalRequest: textToAnalyze.trim(),
          uploadedFileName,
          analysis,
        });
        await refreshProjects();
        await loadProjectDetail(created.id);
        navigate(`/projects/${created.id}`);
      }
    } catch (err: any) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      analyzingRef.current = false;
      setAnalyzing(false);
    }
  };

  const handleConfirmReanalysis = async () => {
    if (!pendingReanalysis || !user) return;
    setSavingUpdate(true);
    setErrorMsg(null);
    try {
      const updated = await reanalyseExistingProject({
        project: pendingReanalysis.targetProject,
        ownerName: profile?.displayName || user.displayName || 'Freelancer',
        sourceChannel,
        originalRequest: pendingReanalysis.originalText,
        uploadedFileName,
        analysis: pendingReanalysis.analysis,
        preserveApprovedDeliverables: preserveApproved,
        reasonNote: reanalysisReason,
      });
      setPendingReanalysis(null);
      await refreshProjects();
      await loadProjectDetail(updated.id);
      navigate(`/projects/${updated.id}`);
    } catch (err: any) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setSavingUpdate(false);
    }
  };

  useEffect(() => {
    if (state?.autoRun && state.prefillText && !autoRanRef.current && user) {
      autoRanRef.current = true;
      runAnalysis(state.prefillText);
    }
  }, [state, user]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setExtracting(true);
    try {
      const res = await uploadAndExtractDocument(file);
      setRawRequest((prev) =>
        prev.trim()
          ? `${prev.trim()}\n\n--- Uploaded Document (${res.fileName}) ---\n${res.text}`
          : res.text
      );
      setUploadedFileName(res.fileName);
      setSourceChannel('Document');
    } catch (err: any) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setExtracting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <AppShell
      breadcrumb={
        selectedExistingProject
          ? `Analyse Project / Re-analyse ${selectedExistingProject.title}`
          : 'Analyse Project / New Request'
      }
    >
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900">
              {selectedExistingProject
                ? 'Re-analyse Existing Project'
                : 'New Project & Requirement Analysis'}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Paste your client&apos;s raw message or upload a PDF, DOCX, or TXT brief. Previous scope versions are preserved automatically when re-analysing.
            </p>
          </div>
        </div>

        {/* Target Selection: New vs Existing Project */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <label htmlFor="target-project-select" className="text-xs font-semibold text-slate-900">
                Analysis Target
              </label>
              <p className="text-xs text-slate-500">
                Create a brand-new project record or re-analyse an existing project with version history.
              </p>
            </div>
            <select
              id="target-project-select"
              value={targetProjectId}
              onChange={(e) => {
                const nextId = e.target.value;
                setTargetProjectId(nextId);
                if (!nextId) {
                  setRawRequest('');
                  setProjectTitle('');
                  setClientName('');
                  setUploadedFileName(undefined);
                  setPendingReanalysis(null);
                }
              }}
              className="px-3 py-2 text-xs font-medium bg-[#F8FAFC] border border-slate-300 rounded-lg text-slate-900 min-w-[240px] focus:outline-none focus:border-[#1E40AF]"
            >
              <option value="">Create New Project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  Re-analyse: {p.title} (v{p.currentScopeVersion} · {p.status})
                </option>
              ))}
            </select>
          </div>

          {selectedExistingProject && hasApprovedInfo && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
              <span>
                <strong>{selectedExistingProject.title}</strong> already has approved or confirmed project information (Scope v
                {selectedExistingProject.currentScopeVersion}). Re-analysis will ask for your explicit confirmation before saving Scope v
                {selectedExistingProject.currentScopeVersion + 1}.
              </span>
            </div>
          )}
        </div>

        {/* Confirmation Panel for Re-analysing Existing Project */}
        {pendingReanalysis && (
          <div className="bg-white border border-[#1E40AF] rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-[#1E40AF]">
                  Confirmation Required Before Overwriting Project Data
                </div>
                <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
                  Review Re-analysis for {pendingReanalysis.targetProject.title}
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  This updates the shared project record ({pendingReanalysis.targetProject.id}) and archives the new snapshot as Scope v
                  {pendingReanalysis.targetProject.currentScopeVersion + 1} while keeping Scope v
                  {pendingReanalysis.targetProject.currentScopeVersion} in Scope History.
                </p>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4 text-xs bg-[#F8FAFC] border border-slate-200 rounded-lg p-4">
              <div className="space-y-1">
                <div className="font-semibold text-slate-900">
                  Current (Scope v{pendingReanalysis.targetProject.currentScopeVersion})
                </div>
                <div className="text-slate-600">
                  Status: {pendingReanalysis.targetProject.status} · Budget:{' '}
                  {pendingReanalysis.targetProject.budgetSummary}
                </div>
                <div className="text-slate-600 tabular-nums">
                  {pendingReanalysis.targetProject.confirmedRequirements.length} confirmed ·{' '}
                  {pendingReanalysis.targetProject.unclearRequirements.length} unclear ·{' '}
                  {pendingReanalysis.targetProject.missingInformation.length} missing ·{' '}
                  {pendingReanalysis.targetProject.deliverables.length} deliverables
                </div>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-[#1E40AF]">
                  New Analysis (Creates Scope v{pendingReanalysis.targetProject.currentScopeVersion + 1})
                </div>
                <div className="text-slate-600">
                  Budget: {pendingReanalysis.analysis.budgetSummary} · Timeline:{' '}
                  {pendingReanalysis.analysis.timelineSummary}
                </div>
                <div className="text-slate-600 tabular-nums">
                  {pendingReanalysis.analysis.confirmedRequirements.length} confirmed ·{' '}
                  {pendingReanalysis.analysis.unclearRequirements.length} unclear ·{' '}
                  {pendingReanalysis.analysis.missingInformation.length} missing ·{' '}
                  {pendingReanalysis.analysis.deliverables.length} deliverables
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preserveApproved}
                  onChange={(e) => setPreserveApproved(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#1E40AF]"
                />
                <span>
                  Preserve previously confirmed / scope-approved deliverables alongside newly extracted deliverables
                </span>
              </label>

              <input
                type="text"
                value={reanalysisReason}
                onChange={(e) => setReanalysisReason(e.target.value)}
                placeholder="Reason for re-analysis (saved to Scope History, optional)..."
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E40AF]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                disabled={savingUpdate}
                onClick={() => setPendingReanalysis(null)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel (Keep Current Scope)</span>
              </button>
              <button
                type="button"
                disabled={savingUpdate}
                onClick={handleConfirmReanalysis}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
              >
                {savingUpdate ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>
                  {savingUpdate
                    ? 'Updating Project...'
                    : `Confirm & Save as Scope v${pendingReanalysis.targetProject.currentScopeVersion + 1}`}
                </span>
              </button>
            </div>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          {!selectedExistingProject && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">
                Load an example request to test extraction:
              </span>
              <div className="flex flex-wrap gap-2">
                {SAMPLE_BRIEFS.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => {
                      setRawRequest(sample.text);
                      setSourceChannel(sample.channel);
                      setUploadedFileName(undefined);
                      setErrorMsg(null);
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-[#F8FAFC] border border-slate-200 hover:border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <textarea
            value={rawRequest}
            onChange={(e) => setRawRequest(e.target.value)}
            rows={10}
            placeholder="Paste your client's project request here."
            className="w-full p-4 text-sm text-slate-900 bg-[#F8FAFC] border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]/20 focus:border-[#1E40AF]"
          />

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Channel
              </label>
              <select
                value={sourceChannel}
                onChange={(e) => setSourceChannel(e.target.value as SourceChannel)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#1E40AF]"
              >
                <option value="Fiverr">Fiverr</option>
                <option value="Email">Email</option>
                <option value="Upwork">Upwork</option>
                <option value="Document">Document</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Project Title (optional)
              </label>
              <input
                type="text"
                value={projectTitle}
                onChange={(e) => setProjectTitle(e.target.value)}
                placeholder="Auto-detected if blank"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1E40AF]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Client Name (optional)
              </label>
              <input
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Auto-detected if blank"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1E40AF]"
              />
            </div>
          </div>

          {uploadedFileName && (
            <div className="text-xs text-slate-600">
              Extracted text from <span className="font-semibold text-slate-900">{uploadedFileName}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200">
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.txt,.md"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={extracting || analyzing}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {extracting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FileUp className="w-4 h-4 text-slate-500" />
                )}
                <span>{extracting ? 'Extracting Document...' : 'Upload Document (PDF, DOCX, TXT)'}</span>
              </button>
            </div>

            <button
              type="button"
              disabled={analyzing || extracting || savingUpdate || rawRequest.trim().length < 10}
              onClick={() => runAnalysis(rawRequest)}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Analysing Request...</span>
                </>
              ) : selectedExistingProject ? (
                <>
                  <RefreshCw className="w-4 h-4" />
                  <span>Re-analyse Project</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Analyse Project</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
