import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import {
  Check,
  Copy,
  FileUp,
  Link2,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  AlertCircle,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { analyzeFeedbackWithGemini, uploadAndExtractDocument } from '../lib/apiClient';
import {
  createAnalyzedFeedbackItem,
  getOrCreateFeedbackPortal,
  listPendingPortalSubmissions,
  markPortalSubmissionImported,
  recordFeedbackApprovalDecision,
  toggleFeedbackPortalActive,
} from '../lib/firestoreService';
import type { FeedbackAnalysis, FeedbackApprovalStatus, FeedbackItem, FeedbackPortal } from '../types/project';

export function FeedbackManagementPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const location = useLocation();
  const state = (location.state as { prefillFeedback?: string; autoAnalyze?: boolean } | null) || null;

  const { user, profile } = useAuth();
  const {
    activeProject,
    activeTasks,
    activeFeedback,
    loadingActiveProject,
    loadProjectDetail,
    refreshProjects,
  } = useWorkspace();

  const [rawFeedback, setRawFeedback] = useState(state?.prefillFeedback || '');
  const [clientLabel, setClientLabel] = useState('');
  const [submissionMethod, setSubmissionMethod] = useState<'Freelancer Paste' | 'Document Upload'>('Freelancer Paste');
  const [analyzing, setAnalyzing] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [portal, setPortal] = useState<FeedbackPortal | null>(null);
  const [loadingPortal, setLoadingPortal] = useState(false);
  const [syncingPortal, setSyncingPortal] = useState(false);
  const [copiedPortal, setCopiedPortal] = useState(false);
  const [copiedReplyId, setCopiedReplyId] = useState<string | null>(null);
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [decidingId, setDecidingId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const autoRanRef = useRef(false);

  const formatErrorMessage = (err: unknown, fallback: string): string => {
    const raw = err instanceof Error ? err.message : String(err || fallback);
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.error) {
        return `Database operation failed (${parsed.operationType || 'write'}): ${parsed.error}`;
      }
    } catch {
      // Non-JSON message
    }
    return raw || fallback;
  };

  useEffect(() => {
    if (projectId) {
      loadProjectDetail(projectId);
    }
  }, [projectId, loadProjectDetail]);

  useEffect(() => {
    if (activeProject && activeProject.id === projectId && !clientLabel) {
      setClientLabel(activeProject.clientName);
    }
  }, [activeProject, projectId, clientLabel]);

  const handleAnalyzeAndSaveFeedback = async (
    textToAnalyze: string,
    method: FeedbackItem['submissionMethod'],
    senderLabel: string
  ) => {
    if (!activeProject || !user || textToAnalyze.trim().length < 3) return;
    setAnalyzing(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const existingHashes = activeFeedback.map((f) => f.contentHash);
      const res = await analyzeFeedbackWithGemini({
        project: activeProject,
        rawFeedback: textToAnalyze.trim(),
        existingHashes,
        existingTasks: activeTasks.map((t) => ({
          id: t.id,
          title: t.title,
          phase: t.phase,
          status: t.status,
        })),
      });

      const unresolvedCount = activeFeedback.filter(
        (f) => f.approvalStatus === 'Pending Review' || f.approvalStatus === 'Needs Client Reply'
      ).length;

      await createAnalyzedFeedbackItem({
        project: activeProject,
        rawFeedback: textToAnalyze.trim(),
        contentHash: res.contentHash,
        submissionMethod: method,
        submittedByLabel: senderLabel || activeProject.clientName,
        analysis: res.analysis,
        currentUnresolvedCount: unresolvedCount,
      });

      setRawFeedback('');
      setSubmissionMethod('Freelancer Paste');
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
      setStatusMsg(
        res.isDuplicate
          ? 'Duplicate feedback detected and logged for reference.'
          : `Feedback analysed as "${res.analysis.classification}". Review and approve below.`
      );
    } catch (err: any) {
      setErrorMsg(formatErrorMessage(err, 'Failed to analyse feedback.'));
    } finally {
      setAnalyzing(false);
    }
  };

  useEffect(() => {
    if (
      state?.autoAnalyze &&
      state.prefillFeedback &&
      activeProject &&
      activeProject.id === projectId &&
      !autoRanRef.current
    ) {
      autoRanRef.current = true;
      handleAnalyzeAndSaveFeedback(
        state.prefillFeedback,
        'Freelancer Paste',
        activeProject.clientName
      );
    }
  }, [state, activeProject, projectId]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtracting(true);
    setErrorMsg(null);
    try {
      const extracted = await uploadAndExtractDocument(file);
      setRawFeedback(extracted.text);
      setSubmissionMethod('Document Upload');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to extract feedback document.');
    } finally {
      setExtracting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCreateOrLoadPortal = async () => {
    if (!activeProject || !user) return;
    setLoadingPortal(true);
    try {
      const p = await getOrCreateFeedbackPortal(activeProject, user.uid);
      setPortal(p);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not initialize client feedback link.');
    } finally {
      setLoadingPortal(false);
    }
  };

  const handleSyncPortalSubmissions = async () => {
    if (!portal || !activeProject) return;
    setSyncingPortal(true);
    setErrorMsg(null);
    try {
      const pending = await listPendingPortalSubmissions(portal.id);
      if (pending.length === 0) {
        setStatusMsg('No new client portal submissions waiting.');
        return;
      }

      let currentHashes = activeFeedback.map((f) => f.contentHash);
      let unresolvedCount = activeFeedback.filter(
        (f) => f.approvalStatus === 'Pending Review' || f.approvalStatus === 'Needs Client Reply'
      ).length;

      for (const sub of pending) {
        const res = await analyzeFeedbackWithGemini({
          project: activeProject,
          rawFeedback: sub.rawFeedback,
          existingHashes: currentHashes,
          existingTasks: activeTasks.map((t) => ({
            id: t.id,
            title: t.title,
            phase: t.phase,
            status: t.status,
          })),
        });
        await createAnalyzedFeedbackItem({
          project: activeProject,
          rawFeedback: sub.rawFeedback,
          contentHash: res.contentHash,
          submissionMethod: 'Client Portal Link',
          submittedByLabel: sub.clientLabel,
          analysis: res.analysis,
          currentUnresolvedCount: unresolvedCount,
        });
        await markPortalSubmissionImported(portal.id, sub.id);
        currentHashes = [...currentHashes, res.contentHash];
        unresolvedCount += 1;
      }

      await loadProjectDetail(activeProject.id);
      await refreshProjects();
      setStatusMsg(`Imported and analysed ${pending.length} client submission(s).`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to sync client submissions.');
    } finally {
      setSyncingPortal(false);
    }
  };

  const handleDecision = async (
    item: FeedbackItem,
    decision: Exclude<FeedbackApprovalStatus, 'Pending Review'>
  ) => {
    if (!activeProject || !user) return;
    setDecidingId(item.id);
    setErrorMsg(null);
    try {
      const remainingUnresolved = activeFeedback.filter(
        (f) =>
          f.id !== item.id &&
          (f.approvalStatus === 'Pending Review' || f.approvalStatus === 'Needs Client Reply')
      ).length;

      const res = await recordFeedbackApprovalDecision({
        project: activeProject,
        feedback: item,
        decision,
        decisionNote: decisionNotes[item.id] || '',
        approverName: profile?.displayName || user.displayName || 'Freelancer',
        remainingUnresolvedCount:
          decision === 'Needs Client Reply' ? remainingUnresolved + 1 : remainingUnresolved,
      });

      await loadProjectDetail(activeProject.id);
      await refreshProjects();
      setStatusMsg(
        res.newScopeVersion
          ? `Decision recorded: ${decision}. Created Scope v${res.newScopeVersion} and updated tasks.`
          : `Decision recorded: ${decision}.`
      );
    } catch (err: any) {
      setErrorMsg(formatErrorMessage(err, 'Failed to record approval decision.'));
    } finally {
      setDecidingId(null);
    }
  };

  if (loadingActiveProject || !activeProject || activeProject.id !== projectId) {
    return (
      <AppShell breadcrumb="Feedback & Scope / Loading...">
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Loading feedback workspace...
        </div>
      </AppShell>
    );
  }

  const portalUrl = portal
    ? `${window.location.origin}/feedback-portal/${portal.id}`
    : '';

  return (
    <AppShell breadcrumb={`${activeProject.title} / Feedback & Scope Control`}>
      <div className="space-y-8">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Intelligent Feedback &amp; Scope Protection
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Every client comment is compared against Scope v{activeProject.currentScopeVersion}. New features and scope changes are never accepted without your explicit approval.
          </p>
        </div>

        {statusMsg && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-800">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Dual Feedback Input Methods */}
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Method 1: Freelancer Paste / Upload */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              1. Paste or Upload Client Feedback
            </h2>
            <textarea
              value={rawFeedback}
              onChange={(e) => setRawFeedback(e.target.value)}
              rows={4}
              placeholder="Paste client email, Fiverr reply, or change request here..."
              className="w-full p-3.5 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E40AF]"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.txt,.md"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={extracting || analyzing}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
                >
                  {extracting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileUp className="w-3.5 h-3.5" />
                  )}
                  <span>{extracting ? 'Extracting...' : 'Upload Document'}</span>
                </button>
                <input
                  type="text"
                  value={clientLabel}
                  onChange={(e) => setClientLabel(e.target.value)}
                  placeholder="Client name"
                  className="px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg w-36"
                />
              </div>

              <button
                type="button"
                disabled={analyzing || rawFeedback.trim().length < 3}
                onClick={() =>
                  handleAnalyzeAndSaveFeedback(rawFeedback, submissionMethod, clientLabel)
                }
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Analysing Feedback...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Analyse Feedback</span>
                  </>
                )}
              </button>
            </div>
          </section>

          {/* Method 2: Access-Controlled Client Link */}
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900">
                2. Client Feedback Link
              </h2>
              {portal && (
                <button
                  type="button"
                  onClick={async () => {
                    await toggleFeedbackPortalActive(portal.id, !portal.active);
                    setPortal({ ...portal, active: !portal.active });
                  }}
                  className={`text-xs font-semibold ${
                    portal.active ? 'text-[#16A34A]' : 'text-slate-500'
                  }`}
                >
                  {portal.active ? 'Link Active' : 'Link Paused'}
                </button>
              )}
            </div>

            {!portal ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Generate a passcode-protected link so your client can review approved deliverables and submit feedback directly into this queue.
                </p>
                <button
                  type="button"
                  disabled={loadingPortal}
                  onClick={handleCreateOrLoadPortal}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap"
                >
                  {loadingPortal ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Link2 className="w-3.5 h-3.5" />
                  )}
                  <span>Get Client Feedback Link</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="p-3 bg-[#F8FAFC] border border-slate-200 rounded-lg space-y-2 text-xs">
                  <div>
                    <span className="text-slate-500">Portal URL: </span>
                    <span className="font-mono text-slate-900 break-all">{portalUrl}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Access Code: </span>
                    <span className="font-mono font-semibold text-slate-900">
                      {portal.accessCode}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(
                        `Feedback Portal: ${portalUrl}\nAccess Code: ${portal.accessCode}`
                      );
                      setCopiedPortal(true);
                      setTimeout(() => setCopiedPortal(false), 2000);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
                  >
                    {copiedPortal ? (
                      <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedPortal ? 'Copied Invite' : 'Copy Link & Code'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={syncingPortal}
                    onClick={handleSyncPortalSubmissions}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] rounded-lg whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingPortal ? 'animate-spin' : ''}`} />
                    <span>{syncingPortal ? 'Syncing...' : 'Sync Client Submissions'}</span>
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Feedback Review Queue */}
        <section className="space-y-4">
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Feedback &amp; Scope Analysis Queue ({activeFeedback.length})
          </h2>

          {activeFeedback.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              No client feedback submitted yet. Paste a message or share the client portal link above.
            </div>
          ) : (
            <div className="space-y-5">
              {activeFeedback.map((item) => {
                const a = item.analysis as FeedbackAnalysis;
                const isPending =
                  item.approvalStatus === 'Pending Review' ||
                  item.approvalStatus === 'Needs Client Reply';

                return (
                  <div
                    key={item.id}
                    className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-semibold text-slate-900">
                            {item.submittedByLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{item.submissionMethod}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {new Date(item.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-3">
                          <span className="text-sm font-semibold text-slate-900">
                            Classification: {item.classification}
                          </span>
                          {item.scopeImpactDetected && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#DC2626]">
                              <ShieldAlert className="w-3.5 h-3.5" />
                              Scope Change Detected
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-right">
                        <span
                          className={`text-xs font-semibold ${
                            item.approvalStatus === 'Pending Review'
                              ? 'text-[#D97706]'
                              : item.approvalStatus === 'Approved Scope Change' ||
                                item.approvalStatus === 'Approved In-Scope'
                              ? 'text-[#16A34A]'
                              : 'text-slate-600'
                          }`}
                        >
                          {item.approvalStatus}
                        </span>
                        {item.resultingScopeVersion && (
                          <div className="text-xs font-mono text-slate-500 mt-0.5">
                            Created Scope v{item.resultingScopeVersion}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-lg text-sm text-slate-700 whitespace-pre-wrap">
                      {item.rawFeedback}
                    </div>

                    {a && a.summary && (
                      <div className="grid md:grid-cols-2 gap-5 text-xs">
                        <div className="space-y-2.5">
                          <div>
                            <div className="font-semibold text-slate-900">AI Scope Comparison</div>
                            <p className="text-slate-600 mt-0.5 leading-relaxed">
                              {a.scopeComparisonNote}
                            </p>
                          </div>
                          <div>
                            <div className="font-semibold text-slate-900">Related Requirement</div>
                            <p className="text-slate-600 mt-0.5">{a.relatedRequirement}</p>
                          </div>
                          <div className="grid grid-cols-3 gap-2 pt-1">
                            <div className="p-2.5 bg-[#F8FAFC] border border-slate-200 rounded">
                              <div className="font-semibold text-slate-900">Tasks</div>
                              <p className="text-slate-600 mt-0.5">{a.taskImpact}</p>
                            </div>
                            <div className="p-2.5 bg-[#F8FAFC] border border-slate-200 rounded">
                              <div className="font-semibold text-slate-900">Timeline</div>
                              <p className="text-slate-600 mt-0.5">{a.timelineImpact}</p>
                            </div>
                            <div className="p-2.5 bg-[#F8FAFC] border border-slate-200 rounded">
                              <div className="font-semibold text-slate-900">Budget</div>
                              <p className="text-slate-600 mt-0.5">{a.budgetImpact}</p>
                            </div>
                          </div>
                        </div>

                        <div className="space-y-2.5">
                          <div>
                            <div className="font-semibold text-slate-900">Recommended Action</div>
                            <p className="text-[#1E40AF] mt-0.5 font-medium">
                              {a.recommendedAction}
                            </p>
                          </div>
                          {Array.isArray(a.affectedExistingTasks) && a.affectedExistingTasks.length > 0 && (
                            <div>
                              <div className="font-semibold text-slate-900">
                                Affected Workflow Tasks ({a.affectedExistingTasks.length})
                              </div>
                              <ul className="mt-1 space-y-1 text-slate-700">
                                {a.affectedExistingTasks.map((at, idx) => (
                                  <li
                                    key={`${at.taskId}_${idx}`}
                                    className="p-2 bg-[#F8FAFC] border border-slate-200 rounded"
                                  >
                                    <span className="font-medium text-slate-900">{at.taskTitle}</span>
                                    <span className="text-slate-500"> — {at.impactReason}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {Array.isArray(a.proposedTasks) && a.proposedTasks.length > 0 && (
                            <div>
                              <div className="font-semibold text-slate-900">
                                Proposed Workflow Tasks Upon Approval ({a.proposedTasks.length})
                              </div>
                              <ul className="mt-1 space-y-1 text-slate-700">
                                {a.proposedTasks.map((pt, idx) => (
                                  <li
                                    key={idx}
                                    className="p-2 bg-[#F8FAFC] border border-slate-200 rounded space-y-0.5"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-medium text-slate-900">{pt.title}</span>
                                      <span className="font-mono text-slate-500 shrink-0">
                                        {pt.phase} · {pt.priority}
                                        {pt.estimatedDays ? ` · ${pt.estimatedDays}d` : ''}
                                      </span>
                                    </div>
                                    {pt.description && (
                                      <p className="text-slate-600">{pt.description}</p>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          <div>
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-slate-900">
                                Draft Client Response
                              </span>
                              <button
                                type="button"
                                onClick={async () => {
                                  await navigator.clipboard.writeText(a.draftClientReply);
                                  setCopiedReplyId(item.id);
                                  setTimeout(() => setCopiedReplyId(null), 2000);
                                }}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#1E40AF] hover:underline"
                              >
                                {copiedReplyId === item.id ? (
                                  <>
                                    <Check className="w-3 h-3" /> Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" /> Copy Reply
                                  </>
                                )}
                              </button>
                            </div>
                            <div className="mt-1 p-3 bg-[#F8FAFC] border border-slate-200 rounded text-slate-700 whitespace-pre-wrap leading-relaxed">
                              {a.draftClientReply}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {isPending ? (
                      <div className="pt-4 border-t border-slate-200 space-y-3">
                        <input
                          type="text"
                          value={decisionNotes[item.id] || ''}
                          onChange={(e) =>
                            setDecisionNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          placeholder="Add approval decision note (optional)..."
                          className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E40AF]"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={decidingId === item.id}
                            onClick={() => handleDecision(item, 'Approved In-Scope')}
                            className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
                          >
                            Approve In-Scope
                          </button>
                          <button
                            type="button"
                            disabled={decidingId === item.id}
                            onClick={() => handleDecision(item, 'Approved Scope Change')}
                            className="px-3.5 py-2 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] rounded-lg whitespace-nowrap shrink-0"
                          >
                            Approve Scope Change (Creates v{activeProject.currentScopeVersion + 1})
                          </button>
                          <button
                            type="button"
                            disabled={decidingId === item.id}
                            onClick={() => handleDecision(item, 'Needs Client Reply')}
                            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
                          >
                            Needs Client Reply
                          </button>
                          <button
                            type="button"
                            disabled={decidingId === item.id}
                            onClick={() => handleDecision(item, 'Declined')}
                            className="px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg whitespace-nowrap shrink-0"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    ) : (
                      item.decisionNote && (
                        <div className="pt-3 border-t border-slate-100 text-xs text-slate-600">
                          Decision note: <span className="text-slate-900">{item.decisionNote}</span>
                        </div>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
