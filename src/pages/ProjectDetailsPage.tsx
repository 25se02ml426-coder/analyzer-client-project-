import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Edit3,
  GitCompare,
  HelpCircle,
  ListChecks,
  Loader2,
  MessageSquareText,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useWorkspace } from '../context/WorkspaceContext';
import { updateProjectRequirementsAndMeta } from '../lib/firestoreService';
import type {
  AcceptanceCriterion,
  ClarificationQuestion,
  ConfirmedRequirement,
  ContradictionItem,
  DeliverableItem,
  MissingInformationItem,
  UnclearRequirement,
} from '../types/project';

type SectionTab =
  | 'requirements'
  | 'risks'
  | 'deliverables'
  | 'questions'
  | 'plan'
  | 'criteria'
  | 'all';

type RequirementSubFilter = 'all' | 'confirmed' | 'unclear' | 'missing' | 'pending';

interface ActionCentreItem {
  id: string;
  priority: 'High' | 'Medium' | 'Low';
  title: string;
  explanation: string;
  whyItMatters: string;
  recommendedAction: string;
  evidence?: string;
  targetTab: SectionTab;
}

export function ProjectDetailsPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const {
    activeProject,
    activeTasks,
    loadingActiveProject,
    loadProjectDetail,
    refreshProjects,
    triggerPdfForProject,
    setAssistantOpen,
  } = useWorkspace();

  const [title, setTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [summary, setSummary] = useState('');
  const [budgetSummary, setBudgetSummary] = useState('');
  const [timelineSummary, setTimelineSummary] = useState('');
  const [confirmed, setConfirmed] = useState<ConfirmedRequirement[]>([]);
  const [unclear, setUnclear] = useState<UnclearRequirement[]>([]);
  const [missing, setMissing] = useState<MissingInformationItem[]>([]);
  const [contradictions, setContradictions] = useState<ContradictionItem[]>([]);
  const [questions, setQuestions] = useState<ClarificationQuestion[]>([]);
  const [deliverables, setDeliverables] = useState<DeliverableItem[]>([]);
  const [criteria, setCriteria] = useState<AcceptanceCriterion[]>([]);

  const [activeTab, setActiveTab] = useState<SectionTab>('requirements');
  const [reqFilter, setReqFilter] = useState<RequirementSubFilter>('all');
  const [editMode, setEditMode] = useState(false);
  const [showFullSummary, setShowFullSummary] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const [expandedActionIds, setExpandedActionIds] = useState<Record<string, boolean>>({});
  const [expandedReqIds, setExpandedReqIds] = useState<Record<string, boolean>>({});
  const [expandedQuestionIds, setExpandedQuestionIds] = useState<Record<string, boolean>>({});
  const [confirmingConflictId, setConfirmingConflictId] = useState<string | null>(null);
  const [pendingConflictNote, setPendingConflictNote] = useState('');

  const [newReqText, setNewReqText] = useState('');
  const [newReqCategory, setNewReqCategory] = useState('Functional');
  const [newDeliverableTitle, setNewDeliverableTitle] = useState('');
  const [newDeliverableDesc, setNewDeliverableDesc] = useState('');
  const [newCriterionText, setNewCriterionText] = useState('');
  const [newCriterionSource, setNewCriterionSource] = useState<'Client Confirmed' | 'AI Suggested'>(
    'Client Confirmed'
  );

  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedQuestions, setCopiedQuestions] = useState(false);
  const [copiedSingleQId, setCopiedSingleQId] = useState<string | null>(null);

  const formatErrorMessage = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err || 'Failed to save changes.');
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.error) {
        return `Could not save project (${parsed.operationType || 'write'}): ${parsed.error}`;
      }
    } catch {
      // Non-JSON
    }
    return raw || 'Failed to save changes.';
  };

  useEffect(() => {
    if (projectId) {
      loadProjectDetail(projectId);
    }
  }, [projectId, loadProjectDetail]);

  useEffect(() => {
    if (activeProject && activeProject.id === projectId) {
      setTitle(activeProject.title);
      setClientName(activeProject.clientName);
      setSummary(activeProject.summary);
      setBudgetSummary(activeProject.budgetSummary);
      setTimelineSummary(activeProject.timelineSummary);
      setConfirmed(activeProject.confirmedRequirements);
      setUnclear(activeProject.unclearRequirements);
      setMissing(activeProject.missingInformation);
      setContradictions(activeProject.contradictions);
      setQuestions(activeProject.clarificationQuestions);
      setDeliverables(activeProject.deliverables);

      const storedCriteria = activeProject.acceptanceCriteria || [];
      if (storedCriteria.length > 0) {
        setCriteria(storedCriteria);
      } else {
        // Backwards-compatible fallback for projects created before acceptanceCriteria field existed
        const derivedFromMilestones: AcceptanceCriterion[] =
          activeProject.workflowPlan.milestones
            .filter((m) => m.exitCriteria?.trim())
            .map((m, idx) => ({
              id: `ac_m_${idx + 1}`,
              criterion: `${m.title}: ${m.exitCriteria}`,
              source: 'AI Suggested',
              met: false,
            }));
        setCriteria(derivedFromMilestones);
      }
      setDirty(false);
    }
  }, [activeProject, projectId]);

  useEffect(() => {
    const tabParam = searchParams.get('tab') as SectionTab | null;
    const filterParam = searchParams.get('filter') as RequirementSubFilter | null;
    if (
      tabParam &&
      ['requirements', 'risks', 'deliverables', 'questions', 'plan', 'criteria', 'all'].includes(
        tabParam
      )
    ) {
      setActiveTab(tabParam);
    }
    if (filterParam && ['all', 'confirmed', 'unclear', 'missing', 'pending'].includes(filterParam)) {
      setReqFilter(filterParam);
    }
    if (location.hash === '#questions') {
      setActiveTab('questions');
    }
  }, [searchParams, location.hash]);

  const counts = useMemo(() => {
    const unresolvedUnclear = unclear.filter((u) => !u.resolved).length;
    const pendingMissing = missing.filter((m) => m.status === 'Pending').length;
    const criticalMissing = missing.filter(
      (m) => m.status === 'Pending' && m.importance === 'Critical'
    ).length;
    const unresolvedConflicts = contradictions.filter((c) => !c.resolved).length;
    const openQuestions = questions.filter((q) => !q.answered).length;
    const confirmedDeliverables = deliverables.filter((d) => d.confirmed).length;
    const metCriteria = criteria.filter((c) => c.met).length;
    const importantRisks = unresolvedConflicts + criticalMissing;

    return {
      confirmed: confirmed.length,
      unclearTotal: unclear.length,
      unresolvedUnclear,
      missingTotal: missing.length,
      pendingMissing,
      criticalMissing,
      conflictsTotal: contradictions.length,
      unresolvedConflicts,
      openQuestions,
      questionsTotal: questions.length,
      deliverablesTotal: deliverables.length,
      confirmedDeliverables,
      criteriaTotal: criteria.length,
      metCriteria,
      importantRisks,
    };
  }, [confirmed, unclear, missing, contradictions, questions, deliverables, criteria]);

  const readinessState = useMemo(() => {
    if (!activeProject) return { label: 'Loading', tone: 'text-slate-600' };
    if (activeProject.status === 'Completed') {
      return { label: 'Completed', tone: 'text-[#16A34A]' };
    }
    if (counts.unresolvedConflicts > 0) {
      return { label: 'Blocked by Conflicts', tone: 'text-[#DC2626]' };
    }
    if (counts.criticalMissing > 0 || counts.unresolvedUnclear > 0) {
      return { label: 'Needs Clarification', tone: 'text-[#D97706]' };
    }
    if (!activeProject.workflowPlan.approvedByFreelancer) {
      return { label: 'Pending Approval', tone: 'text-[#1E40AF]' };
    }
    return { label: 'Ready & Approved', tone: 'text-[#16A34A]' };
  }, [activeProject, counts]);

  const priorityIssues = useMemo<ActionCentreItem[]>(() => {
    if (!activeProject) return [];
    const items: ActionCentreItem[] = [];

    // 1. Unresolved contradictions -> High Priority
    contradictions
      .filter((c) => !c.resolved)
      .forEach((c) => {
        items.push({
          id: `act_con_${c.id}`,
          priority: 'High',
          title: `Conflicting instruction: ${c.itemA}`,
          explanation: `Conflicts with "${c.itemB}".`,
          whyItMatters: c.explanation,
          recommendedAction: c.resolutionPrompt,
          evidence: `Client constraint A: "${c.itemA}" vs Constraint B: "${c.itemB}"`,
          targetTab: 'risks',
        });
      });

    // 2. Critical pending missing info -> High Priority
    missing
      .filter((m) => m.status === 'Pending' && m.importance === 'Critical')
      .forEach((m) => {
        items.push({
          id: `act_miss_${m.id}`,
          priority: 'High',
          title: `Missing critical detail: ${m.item}`,
          explanation: `${m.item} was not specified in the client request.`,
          whyItMatters: 'Missing commercial or scope boundaries lead to rework and budget friction.',
          recommendedAction: m.question,
          targetTab: 'requirements',
        });
      });

    // 3. Unresolved unclear phrases -> High/Medium Priority
    unclear
      .filter((u) => !u.resolved)
      .forEach((u, idx) => {
        items.push({
          id: `act_unc_${u.id}`,
          priority: idx < 2 ? 'High' : 'Medium',
          title: `Ambiguous requirement: "${u.phrase}"`,
          explanation: u.whyUnclear,
          whyItMatters: 'Subjective wording creates mismatched expectations at delivery.',
          recommendedAction: u.suggestedQuestion,
          evidence: u.evidence,
          targetTab: 'requirements',
        });
      });

    // 4. Recommended pending missing info -> Medium Priority
    missing
      .filter((m) => m.status === 'Pending' && m.importance !== 'Critical')
      .forEach((m) => {
        items.push({
          id: `act_rec_${m.id}`,
          priority: 'Medium',
          title: `Clarify ${m.item}`,
          explanation: `${m.item} is currently marked To be confirmed.`,
          whyItMatters: 'Confirming ownership and constraints prevents mid-project delays.',
          recommendedAction: m.question,
          targetTab: 'requirements',
        });
      });

    // 5. Pending workflow approval -> Low Priority when no blockers, or informative step
    if (!activeProject.workflowPlan.approvedByFreelancer) {
      items.push({
        id: 'act_approve_plan',
        priority: items.length === 0 ? 'Medium' : 'Low',
        title: `Scope v${activeProject.currentScopeVersion} awaits freelancer approval`,
        explanation: 'AI-suggested phases and deliverables are still in review.',
        whyItMatters: 'Locking an approved baseline protects against unquoted scope creep.',
        recommendedAction: 'Review deliverables and approve baseline workflow plan.',
        targetTab: 'plan',
      });
    }

    const rank: Record<'High' | 'Medium' | 'Low', number> = { High: 0, Medium: 1, Low: 2 };
    return items.sort((a, b) => rank[a.priority] - rank[b.priority]).slice(0, 5);
  }, [activeProject, contradictions, missing, unclear]);

  const whatHappensNext = useMemo<string[]>(() => {
    if (!activeProject) return [];
    const steps: string[] = [];

    for (const c of contradictions.filter((item) => !item.resolved).slice(0, 2)) {
      steps.push(`Resolve conflict between "${c.itemA}" and "${c.itemB}".`);
    }
    for (const m of missing.filter((item) => item.status === 'Pending').slice(0, 2)) {
      steps.push(`Confirm ${m.item.toLowerCase()} with ${clientName || activeProject.clientName}.`);
    }
    for (const u of unclear.filter((item) => !item.resolved).slice(0, 1)) {
      steps.push(`Clarify "${u.phrase}" before finalising design/build commitments.`);
    }
    if (!activeProject.workflowPlan.approvedByFreelancer && steps.length < 4) {
      steps.push(`Approve the Scope v${activeProject.currentScopeVersion} baseline plan.`);
    }
    if (steps.length === 0) {
      steps.push('Proceed with approved phase tasks or share the Client Feedback Portal link.');
    }

    return steps.slice(0, 4);
  }, [activeProject, contradictions, missing, unclear, clientName]);

  const persistChanges = async (
    overrides?: Partial<{
      contradictions: ContradictionItem[];
      unclear: UnclearRequirement[];
      missing: MissingInformationItem[];
      deliverables: DeliverableItem[];
      criteria: AcceptanceCriterion[];
    }>,
    customActivitySummary?: string
  ) => {
    if (!activeProject) return;
    setSaving(true);
    setSaveMessage(null);
    setErrorMsg(null);
    try {
      await updateProjectRequirementsAndMeta(
        activeProject,
        {
          title: title.trim() || activeProject.title,
          clientName: clientName.trim() || activeProject.clientName,
          summary: summary.trim(),
          budgetSummary: budgetSummary.trim() || 'To be confirmed',
          timelineSummary: timelineSummary.trim() || 'To be confirmed',
          confirmedRequirements: confirmed,
          unclearRequirements: overrides?.unclear ?? unclear,
          missingInformation: overrides?.missing ?? missing,
          contradictions: overrides?.contradictions ?? contradictions,
          clarificationQuestions: questions,
          deliverables: overrides?.deliverables ?? deliverables,
          acceptanceCriteria: overrides?.criteria ?? criteria,
        },
        customActivitySummary ||
          'Updated extracted requirements, clarifications, deliverables, and acceptance criteria.'
      );
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
      setDirty(false);
      setEditMode(false);
      setSaveMessage('Project changes saved across Dashboard, Projects, and AI Assistant.');
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmResolveConflict = async (conflictId: string) => {
    const nextList = contradictions.map((c) =>
      c.id === conflictId
        ? {
            ...c,
            resolved: true,
            resolutionNote: pendingConflictNote.trim() || c.resolutionNote || 'Confirmed resolved by freelancer',
          }
        : c
    );
    setContradictions(nextList);
    setConfirmingConflictId(null);
    setPendingConflictNote('');
    await persistChanges(
      { contradictions: nextList },
      'Confirmed conflict resolution in Risks & Conflicts.'
    );
  };

  const handleReopenConflict = async (conflictId: string) => {
    const nextList = contradictions.map((c) =>
      c.id === conflictId ? { ...c, resolved: false } : c
    );
    setContradictions(nextList);
    await persistChanges(
      { contradictions: nextList },
      'Reopened conflict in Risks & Conflicts.'
    );
  };

  const handleAddRequirement = () => {
    if (!newReqText.trim()) return;
    setConfirmed((prev) => [
      ...prev,
      {
        id: `req_${Date.now()}`,
        text: newReqText.trim(),
        evidence: 'Added manually by freelancer',
        evidenceVerified: true,
        category: newReqCategory,
      },
    ]);
    setNewReqText('');
    setDirty(true);
  };

  const handleAddDeliverable = () => {
    if (!newDeliverableTitle.trim()) return;
    setDeliverables((prev) => [
      ...prev,
      {
        id: `del_${Date.now()}`,
        title: newDeliverableTitle.trim(),
        description: newDeliverableDesc.trim() || 'Added by freelancer',
        source: 'AI Suggested',
        confirmed: false,
      },
    ]);
    setNewDeliverableTitle('');
    setNewDeliverableDesc('');
    setDirty(true);
  };

  const handleAddCriterion = () => {
    if (!newCriterionText.trim()) return;
    setCriteria((prev) => [
      ...prev,
      {
        id: `ac_${Date.now()}`,
        criterion: newCriterionText.trim(),
        source: newCriterionSource,
        met: false,
      },
    ]);
    setNewCriterionText('');
    setDirty(true);
  };

  const handleCopySummary = async () => {
    if (!activeProject) return;
    const text = [
      `${title} (Scope v${activeProject.currentScopeVersion} · ${activeProject.status})`,
      `Client: ${clientName} | Budget: ${budgetSummary} | Timeline: ${timelineSummary}`,
      '',
      'Summary:',
      summary,
      '',
      `Confirmed Requirements (${confirmed.length}):`,
      ...confirmed.map((r) => `- ${r.text}`),
      '',
      'What Happens Next:',
      ...whatHappensNext.map((s, idx) => `${idx + 1}. ${s}`),
    ].join('\n');
    await navigator.clipboard.writeText(text);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  const handleCopyClarifications = async () => {
    const openQs = questions.filter((q) => !q.answered).map((q, idx) => `${idx + 1}. ${q.question}`);
    const openMissing = missing
      .filter((m) => m.status === 'Pending')
      .map((m, idx) => `${openQs.length + idx + 1}. [${m.item}] ${m.question}`);
    const text = `Hi ${clientName},\n\nThank you for sending your project brief! Before locking in the final timeline and deliverables, could you clarify a few details?\n\n${[
      ...openQs,
      ...openMissing,
    ].join('\n')}\n\nThank you!`;
    await navigator.clipboard.writeText(text);
    setCopiedQuestions(true);
    setTimeout(() => setCopiedQuestions(false), 2000);
  };

  const handleCopySingleQuestion = async (q: ClarificationQuestion) => {
    const msg = `Hi ${clientName},\n\nQuick question regarding ${title}:\n"${q.question}"\n(${q.reason})\n\nThank you!`;
    await navigator.clipboard.writeText(msg);
    setCopiedSingleQId(q.id);
    setTimeout(() => setCopiedSingleQId(null), 2000);
  };

  const handleGeneratePdf = () => {
    if (!activeProject) return;
    const latestProject = {
      ...activeProject,
      title: title.trim() || activeProject.title,
      clientName: clientName.trim() || activeProject.clientName,
      summary: summary.trim(),
      budgetSummary: budgetSummary.trim() || 'To be confirmed',
      timelineSummary: timelineSummary.trim() || 'To be confirmed',
      confirmedRequirements: confirmed,
      unclearRequirements: unclear,
      missingInformation: missing,
      contradictions,
      clarificationQuestions: questions,
      deliverables,
      acceptanceCriteria: criteria,
    };
    const pdf = triggerPdfForProject(latestProject, activeTasks);
    pdf.download();
  };

  const switchTab = (tab: SectionTab, nextFilter?: RequirementSubFilter) => {
    setActiveTab(tab);
    if (nextFilter) setReqFilter(nextFilter);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', tab);
    if (nextFilter) nextParams.set('filter', nextFilter);
    else nextParams.delete('filter');
    setSearchParams(nextParams, { replace: true });
  };

  if (loadingActiveProject || !activeProject || activeProject.id !== projectId) {
    return (
      <AppShell breadcrumb="Projects / Loading...">
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          {loadingActiveProject ? 'Loading project intelligence...' : 'Project not found.'}
        </div>
      </AppShell>
    );
  }

  const showSection = (section: Exclude<SectionTab, 'all'>) =>
    activeTab === 'all' || activeTab === section;

  const filteredUnclear =
    reqFilter === 'pending' ? unclear.filter((u) => !u.resolved) : unclear;
  const filteredMissing =
    reqFilter === 'pending' ? missing.filter((m) => m.status === 'Pending') : missing;

  return (
    <AppShell
      breadcrumb={`Projects / ${activeProject.title}`}
      primaryAction={
        <button
          type="button"
          disabled={saving}
          onClick={() => persistChanges()}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            dirty
              ? 'text-white bg-[#1E40AF] hover:bg-[#1D4ED8]'
              : 'text-slate-700 bg-white border border-slate-300 hover:bg-slate-50'
          }`}
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          <span>{saving ? 'Saving...' : dirty ? 'Save Changes' : 'Save Updates'}</span>
        </button>
      }
    >
      <div className="space-y-6">
        {saveMessage && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{saveMessage}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* 1. PROJECT OVERVIEW AT THE TOP */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>Client: <strong className="font-medium text-slate-800">{clientName}</strong></span>
                <span aria-hidden="true">·</span>
                <span>{activeProject.sourceChannel}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">Scope v{activeProject.currentScopeVersion}</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-slate-900">{activeProject.status}</span>
                <span aria-hidden="true">·</span>
                <span className={`font-semibold ${readinessState.tone}`}>
                  Readiness: {readinessState.label}
                </span>
              </div>

              {editMode ? (
                <div className="grid sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      Project Name
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => {
                        setTitle(e.target.value);
                        setDirty(true);
                      }}
                      className="w-full px-3 py-2 text-sm font-semibold text-slate-900 bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E40AF]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      Client Name
                    </label>
                    <input
                      type="text"
                      value={clientName}
                      onChange={(e) => {
                        setClientName(e.target.value);
                        setDirty(true);
                      }}
                      className="w-full px-3 py-2 text-sm font-medium text-slate-900 bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E40AF]"
                    />
                  </div>
                </div>
              ) : (
                <h1 className="font-display text-2xl font-bold text-slate-900 text-balance">
                  {title}
                </h1>
              )}

              {editMode ? (
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    Project Summary
                  </label>
                  <textarea
                    value={summary}
                    onChange={(e) => {
                      setSummary(e.target.value);
                      setDirty(true);
                    }}
                    rows={3}
                    className="w-full p-3 text-sm text-slate-800 bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E40AF]"
                  />
                </div>
              ) : (
                <div className="max-w-3xl">
                  <p
                    className={`text-sm text-slate-600 leading-relaxed ${
                      showFullSummary ? '' : 'line-clamp-3'
                    }`}
                  >
                    {summary || 'No summary extracted yet.'}
                  </p>
                  {summary.length > 210 && (
                    <button
                      type="button"
                      onClick={() => setShowFullSummary(!showFullSummary)}
                      className="mt-1 text-xs font-medium text-[#1E40AF] hover:underline"
                    >
                      {showFullSummary ? 'Show concise summary' : 'Read full summary'}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Commercial Key Facts (Budget, Deadline, Plan Status) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-3 lg:w-64 shrink-0 pt-2 lg:pt-0 lg:pl-6 lg:border-l border-slate-200">
              <div>
                <div className="text-xs text-slate-500">Budget</div>
                {editMode ? (
                  <input
                    type="text"
                    value={budgetSummary}
                    onChange={(e) => {
                      setBudgetSummary(e.target.value);
                      setDirty(true);
                    }}
                    className="mt-0.5 w-full px-2.5 py-1 text-xs font-semibold text-slate-900 bg-[#F8FAFC] border border-slate-300 rounded-md"
                  />
                ) : (
                  <div className="mt-0.5 text-sm font-semibold text-slate-900">
                    {budgetSummary}
                  </div>
                )}
              </div>

              <div>
                <div className="text-xs text-slate-500">Deadline / Timeline</div>
                {editMode ? (
                  <input
                    type="text"
                    value={timelineSummary}
                    onChange={(e) => {
                      setTimelineSummary(e.target.value);
                      setDirty(true);
                    }}
                    className="mt-0.5 w-full px-2.5 py-1 text-xs font-semibold text-slate-900 bg-[#F8FAFC] border border-slate-300 rounded-md"
                  />
                ) : (
                  <div className="mt-0.5 text-sm font-semibold text-slate-900">
                    {timelineSummary}
                  </div>
                )}
              </div>

              <div>
                <div className="text-xs text-slate-500">Baseline Scope Approval</div>
                <div
                  className={`mt-0.5 text-xs font-semibold ${
                    activeProject.workflowPlan.approvedByFreelancer
                      ? 'text-[#16A34A]'
                      : 'text-[#D97706]'
                  }`}
                >
                  {activeProject.workflowPlan.approvedByFreelancer
                    ? 'Client / Freelancer Approved'
                    : 'Pending Approval'}
                </div>
              </div>
            </div>
          </div>

          {showOriginal && (
            <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-lg space-y-1.5">
              <div className="text-xs font-semibold text-slate-900">Original Client Request</div>
              <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                {activeProject.originalRequest}
              </p>
            </div>
          )}

          {/* 4 Compact Visual Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => switchTab('requirements', 'confirmed')}
              className="text-left p-4 bg-[#F8FAFC] hover:bg-slate-100/80 border border-slate-200 rounded-lg transition-colors"
            >
              <div className="text-xs font-medium text-slate-500">Confirmed Requirements</div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="font-mono text-2xl font-semibold text-[#16A34A] tabular-nums">
                  {counts.confirmed}
                </span>
                <span className="text-xs text-slate-500">Client Confirmed</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => switchTab('requirements', 'unclear')}
              className="text-left p-4 bg-[#F8FAFC] hover:bg-slate-100/80 border border-slate-200 rounded-lg transition-colors"
            >
              <div className="text-xs font-medium text-slate-500">Unclear Requirements</div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="font-mono text-2xl font-semibold text-[#D97706] tabular-nums">
                  {counts.unresolvedUnclear}
                </span>
                <span className="text-xs text-slate-500 tabular-nums">
                  of {counts.unclearTotal} total
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => switchTab('requirements', 'missing')}
              className="text-left p-4 bg-[#F8FAFC] hover:bg-slate-100/80 border border-slate-200 rounded-lg transition-colors"
            >
              <div className="text-xs font-medium text-slate-500">Missing Information</div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="font-mono text-2xl font-semibold text-[#1E40AF] tabular-nums">
                  {counts.pendingMissing}
                </span>
                <span className="text-xs text-slate-500 tabular-nums">
                  of {counts.missingTotal} items
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => switchTab('risks')}
              className="text-left p-4 bg-[#F8FAFC] hover:bg-slate-100/80 border border-slate-200 rounded-lg transition-colors"
            >
              <div className="text-xs font-medium text-slate-500">Important Risks</div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span
                  className={`font-mono text-2xl font-semibold tabular-nums ${
                    counts.importantRisks > 0 ? 'text-[#DC2626]' : 'text-slate-900'
                  }`}
                >
                  {counts.importantRisks}
                </span>
                <span className="text-xs text-slate-500 tabular-nums">
                  {counts.unresolvedConflicts} conflicts · {counts.criticalMissing} critical
                </span>
              </div>
            </button>
          </div>

          {/* 6. CLEAR ACTION BAR */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setEditMode(!editMode)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  editMode
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{editMode ? 'Done Editing' : 'Edit Brief'}</span>
              </button>

              <button
                type="button"
                onClick={handleCopySummary}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {copiedSummary ? (
                  <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedSummary ? 'Copied Summary' : 'Copy Summary'}</span>
              </button>

              <button
                type="button"
                onClick={handleGeneratePdf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Generate PDF</span>
              </button>

              <button
                type="button"
                onClick={() => navigate(`/projects/${activeProject.id}/workflow`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span>View Project Plan</span>
              </button>

              <button
                type="button"
                onClick={() => setAssistantOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E40AF] bg-[#1E40AF]/10 hover:bg-[#1E40AF]/15 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <MessageSquareText className="w-3.5 h-3.5" />
                <span>Ask AI Assistant</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowOriginal(!showOriginal)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                {showOriginal ? 'Hide Original Text' : 'View Original Text'}
              </button>
              <Link
                to={`/new-project?projectId=${activeProject.id}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Re-analyse Brief</span>
              </Link>
            </div>
          </div>
        </section>

        {/* 2. PRIORITY-BASED ACTION CENTRE & 5. "WHAT HAPPENS NEXT?" */}
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Priority Action Centre */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  Priority Action Centre
                </h2>
                <p className="text-xs text-slate-500">
                  The {priorityIssues.length} highest-impact gaps, risks, or unclear instructions to resolve first.
                </p>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                Top {priorityIssues.length} issues
              </span>
            </div>

            {priorityIssues.length === 0 ? (
              <div className="p-6 bg-[#F8FAFC] border border-slate-200 rounded-lg text-sm text-slate-600 flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
                <span>No open conflicts or critical clarifications remain on this project.</span>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {priorityIssues.map((issue) => {
                  const isExpanded = Boolean(expandedActionIds[issue.id]);
                  return (
                    <div key={issue.id} className="py-4 first:pt-1 last:pb-1 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-semibold">
                            {issue.priority === 'High' ? (
                              <ShieldAlert className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
                            ) : issue.priority === 'Medium' ? (
                              <AlertTriangle className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                            ) : (
                              <HelpCircle className="w-3.5 h-3.5 text-[#1E40AF] shrink-0" />
                            )}
                            <span
                              className={
                                issue.priority === 'High'
                                  ? 'text-[#DC2626]'
                                  : issue.priority === 'Medium'
                                  ? 'text-[#D97706]'
                                  : 'text-[#1E40AF]'
                              }
                            >
                              {issue.priority} Priority
                            </span>
                          </div>
                          <h3 className="text-sm font-semibold text-slate-900">{issue.title}</h3>
                          <p className="text-xs text-slate-600">{issue.explanation}</p>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedActionIds((prev) => ({
                              ...prev,
                              [issue.id]: !prev[issue.id],
                            }))
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-[#F8FAFC] border border-slate-200 hover:border-slate-300 rounded-md whitespace-nowrap shrink-0"
                        >
                          <span>{isExpanded ? 'Hide Details' : 'View Details'}</span>
                          {isExpanded ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      </div>

                      <div className="grid sm:grid-cols-2 gap-3 text-xs pt-1">
                        <div>
                          <span className="font-semibold text-slate-800">Why it matters: </span>
                          <span className="text-slate-600">{issue.whyItMatters}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-[#1E40AF]">Recommended action: </span>
                          <span className="text-slate-700">{issue.recommendedAction}</span>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="mt-2 p-3 bg-[#F8FAFC] border border-slate-200 rounded-lg space-y-2 text-xs">
                          {issue.evidence ? (
                            <p className="text-slate-700">
                              <strong className="text-slate-900">Client wording / evidence:</strong>{' '}
                              &ldquo;{issue.evidence}&rdquo;
                            </p>
                          ) : (
                            <p className="text-slate-600">
                              Not explicitly stated in the original client request.
                            </p>
                          )}
                          <button
                            type="button"
                            onClick={() => switchTab(issue.targetTab)}
                            className="inline-flex items-center gap-1 font-medium text-[#1E40AF] hover:underline"
                          >
                            <span>Open in detailed section</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 5. "What happens next?" + 7. Client Facts vs AI Suggestions */}
          <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  What happens next?
                </h2>
                <p className="text-xs text-slate-500">
                  Recommended sequence derived from your live analysis state.
                </p>
              </div>

              <ol className="space-y-3">
                {whatHappensNext.map((stepText, idx) => (
                  <li key={idx} className="flex items-start gap-3 text-sm text-slate-800">
                    <span className="font-mono text-xs font-semibold text-[#1E40AF] tabular-nums mt-0.5 shrink-0">
                      0{idx + 1}.
                    </span>
                    <span className="leading-snug">{stepText}</span>
                  </li>
                ))}
              </ol>
            </div>

            {/* Client Facts vs AI Recommendations Governance Summary */}
            <div className="pt-4 border-t border-slate-200 space-y-2.5 text-xs">
              <div className="font-semibold text-slate-900">
                Client Facts vs. AI Suggestions
              </div>
              <div className="grid grid-cols-2 gap-3 text-slate-600 tabular-nums">
                <div>
                  <span className="font-semibold text-[#16A34A]">Client Confirmed:</span>{' '}
                  {deliverables.filter((d) => d.confirmed).length} deliverables, {confirmed.length}{' '}
                  requirements
                </div>
                <div>
                  <span className="font-semibold text-[#1E40AF]">AI Suggested:</span>{' '}
                  {deliverables.filter((d) => !d.confirmed).length} deliverables,{' '}
                  {activeProject.workflowPlan.phases.length} phases
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <Link
                  to={`/projects/${activeProject.id}/feedback`}
                  className="text-xs font-medium text-[#1E40AF] hover:underline"
                >
                  Feedback &amp; Scope ({activeProject.unresolvedFeedbackCount} open)
                </Link>
                <Link
                  to={`/projects/${activeProject.id}/history`}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Scope History (v{activeProject.currentScopeVersion})
                </Link>
              </div>
            </div>
          </aside>
        </div>

        {/* 3. SEGMENTED SECTION TABS FOR DETAILED ANALYSIS */}
        <div className="bg-white border border-slate-200 rounded-xl p-1.5 flex items-center gap-1 overflow-x-auto">
          {(
            [
              {
                id: 'requirements',
                label: `Requirements (${counts.confirmed + counts.unclearTotal + counts.missingTotal})`,
              },
              {
                id: 'risks',
                label: `Risks & Conflicts (${counts.conflictsTotal})`,
              },
              {
                id: 'deliverables',
                label: `Deliverables (${counts.deliverablesTotal})`,
              },
              {
                id: 'questions',
                label: `Clarification Questions (${counts.openQuestions} open)`,
              },
              {
                id: 'plan',
                label: `Project Plan (${activeProject.workflowPlan.phases.length} phases)`,
              },
              {
                id: 'criteria',
                label: `Acceptance Criteria (${counts.criteriaTotal})`,
              },
              {
                id: 'all',
                label: 'Show All Sections',
              },
            ] as Array<{ id: SectionTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => switchTab(tab.id)}
              className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* A. REQUIREMENTS SECTION */}
        {showSection('requirements') && (
          <section id="requirements-section" className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  A. Requirements Analysis
                </h2>
                <p className="text-xs text-slate-500">
                  Separates client-confirmed facts from vague phrasing and missing details.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'confirmed', label: `Confirmed (${counts.confirmed})` },
                    { id: 'unclear', label: `Unclear (${counts.unclearTotal})` },
                    { id: 'missing', label: `Missing (${counts.missingTotal})` },
                    {
                      id: 'pending',
                      label: `Pending Only (${counts.unresolvedUnclear + counts.pendingMissing})`,
                    },
                  ] as Array<{ id: RequirementSubFilter; label: string }>
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setReqFilter(f.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      reqFilter === f.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Confirmed */}
            {(reqFilter === 'all' || reqFilter === 'confirmed') && (
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Confirmed Requirements ({confirmed.length})
                    </h3>
                  </div>
                  <span className="text-xs font-medium text-[#16A34A]">Client Confirmed</span>
                </div>

                <div className="divide-y divide-slate-100">
                  {confirmed.length === 0 ? (
                    <p className="py-3 text-xs text-slate-500">No confirmed requirements recorded.</p>
                  ) : (
                    confirmed.map((req, idx) => {
                      const open = Boolean(expandedReqIds[req.id]);
                      return (
                        <div key={req.id} className="py-3 space-y-2">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                <span className="font-semibold text-[#16A34A]">Client Confirmed</span>
                                <span aria-hidden="true">·</span>
                                <span>{req.category}</span>
                                {req.evidenceVerified === false && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-[#D97706]">Paraphrased (verify wording)</span>
                                  </>
                                )}
                              </div>
                              <input
                                type="text"
                                value={req.text}
                                onChange={(e) => {
                                  setConfirmed((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, text: e.target.value } : item
                                    )
                                  );
                                  setDirty(true);
                                }}
                                className="w-full text-sm font-medium text-slate-900 bg-transparent border-b border-transparent hover:border-slate-200 focus:border-[#1E40AF] focus:outline-none py-0.5"
                              />
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {req.evidence && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedReqIds((prev) => ({ ...prev, [req.id]: !open }))
                                  }
                                  className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 whitespace-nowrap"
                                >
                                  {open ? 'Hide evidence' : 'Evidence'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmed((prev) => prev.filter((_, i) => i !== idx));
                                  setDirty(true);
                                }}
                                className="p-1 text-slate-400 hover:text-red-600"
                                title="Remove requirement"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                          {open && req.evidence && (
                            <p className="text-xs text-slate-600 bg-[#F8FAFC] px-3 py-2 rounded-lg border border-slate-200">
                              Source quote: &ldquo;{req.evidence}&rdquo;
                            </p>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="pt-2 flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newReqText}
                    onChange={(e) => setNewReqText(e.target.value)}
                    placeholder="Add a confirmed requirement..."
                    className="flex-1 px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E40AF]"
                  />
                  <select
                    value={newReqCategory}
                    onChange={(e) => setNewReqCategory(e.target.value)}
                    className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="Functional">Functional</option>
                    <option value="Design">Design</option>
                    <option value="Technical">Technical</option>
                    <option value="Content">Content</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddRequirement}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Requirement</span>
                  </button>
                </div>
              </div>
            )}

            {/* Unclear & Missing */}
            {(reqFilter === 'all' || reqFilter === 'unclear' || reqFilter === 'missing' || reqFilter === 'pending') && (
              <div className="grid lg:grid-cols-2 gap-6 pt-4 border-t border-slate-100">
                {(reqFilter === 'all' || reqFilter === 'unclear' || reqFilter === 'pending') && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-[#D97706]" />
                        <h3 className="text-sm font-semibold text-slate-900">
                          Unclear Requirements ({filteredUnclear.length})
                        </h3>
                      </div>
                      <span className="text-xs text-[#D97706] font-medium">Needs Clarification</span>
                    </div>

                    <div className="divide-y divide-slate-100">
                      {filteredUnclear.length === 0 ? (
                        <p className="py-3 text-xs text-slate-500">No unclear phrases in this filter.</p>
                      ) : (
                        filteredUnclear.map((u) => {
                          const realIdx = unclear.findIndex((item) => item.id === u.id);
                          const open = Boolean(expandedReqIds[u.id]);
                          return (
                            <div key={u.id} className="py-3 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-slate-900">
                                  &ldquo;{u.phrase}&rdquo;
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedReqIds((prev) => ({ ...prev, [u.id]: !open }))
                                    }
                                    className="text-xs text-slate-500 hover:text-slate-900"
                                  >
                                    {open ? 'Less' : 'Explain'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setUnclear((prev) =>
                                        prev.map((item, i) =>
                                          i === realIdx ? { ...item, resolved: !item.resolved } : item
                                        )
                                      );
                                      setDirty(true);
                                    }}
                                    className={`text-xs font-semibold whitespace-nowrap ${
                                      u.resolved ? 'text-[#16A34A]' : 'text-[#D97706]'
                                    }`}
                                  >
                                    {u.resolved ? 'Resolved' : 'Needs Clarification'}
                                  </button>
                                </div>
                              </div>
                              <p className="text-xs text-slate-600">{u.whyUnclear}</p>
                              {open && (
                                <div className="p-2.5 bg-[#F8FAFC] border border-slate-200 rounded-lg space-y-1 text-xs">
                                  {u.evidence && (
                                    <p className="text-slate-600">
                                      <strong>Evidence:</strong> &ldquo;{u.evidence}&rdquo;
                                    </p>
                                  )}
                                  <p className="text-[#1E40AF]">
                                    <strong>Suggested question:</strong> {u.suggestedQuestion}
                                  </p>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {(reqFilter === 'all' || reqFilter === 'missing' || reqFilter === 'pending') && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <HelpCircle className="w-4 h-4 text-[#1E40AF]" />
                        <h3 className="text-sm font-semibold text-slate-900">
                          Missing Information ({filteredMissing.length})
                        </h3>
                      </div>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {counts.pendingMissing} pending
                      </span>
                    </div>

                    <div className="divide-y divide-slate-100">
                      {filteredMissing.length === 0 ? (
                        <p className="py-3 text-xs text-slate-500">No missing items in this filter.</p>
                      ) : (
                        filteredMissing.map((m) => {
                          const realIdx = missing.findIndex((item) => item.id === m.id);
                          return (
                            <div key={m.id} className="py-3 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-slate-900">{m.item}</span>
                                <span
                                  className={`text-xs font-semibold ${
                                    m.status === 'Answered'
                                      ? 'text-[#16A34A]'
                                      : m.importance === 'Critical'
                                      ? 'text-[#DC2626]'
                                      : 'text-[#D97706]'
                                  }`}
                                >
                                  {m.status === 'Answered' ? 'Resolved' : `${m.importance} · Pending`}
                                </span>
                              </div>
                              <p className="text-xs text-slate-600">{m.question}</p>
                              <input
                                type="text"
                                value={m.answer || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setMissing((prev) =>
                                    prev.map((item, i) =>
                                      i === realIdx
                                        ? {
                                            ...item,
                                            answer: val,
                                            status: val.trim() ? 'Answered' : 'Pending',
                                          }
                                        : item
                                    )
                                  );
                                  setDirty(true);
                                }}
                                placeholder="Record client's answer..."
                                className="w-full px-3 py-1.5 text-xs bg-[#F8FAFC] border border-slate-200 rounded-md focus:outline-none focus:border-[#1E40AF]"
                              />
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* B. RISKS & CONFLICTS SECTION */}
        {showSection('risks') && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 flex items-center gap-2">
                  <GitCompare className="w-5 h-5 text-[#DC2626]" />
                  <span>B. Risks &amp; Conflicts</span>
                </h2>
                <p className="text-xs text-slate-500">
                  Side-by-side comparison of conflicting expectations. Resolving requires explicit confirmation.
                </p>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {counts.unresolvedConflicts} unresolved
              </span>
            </div>

            {contradictions.length === 0 ? (
              <p className="text-sm text-slate-500 py-2">
                No conflicting instructions were detected in the client&apos;s request.
              </p>
            ) : (
              <div className="space-y-4">
                {contradictions.map((c) => {
                  const isConfirming = confirmingConflictId === c.id;
                  return (
                    <div
                      key={c.id}
                      className="p-5 bg-[#F8FAFC] border border-slate-200 rounded-xl space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span
                          className={`text-xs font-semibold ${
                            c.resolved ? 'text-[#16A34A]' : 'text-[#DC2626]'
                          }`}
                        >
                          {c.resolved ? 'Resolved' : 'Unresolved Conflict'}
                        </span>

                        {!c.resolved ? (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmingConflictId(isConfirming ? null : c.id);
                              setPendingConflictNote(c.resolutionNote || '');
                            }}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
                          >
                            Mark Resolved
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleReopenConflict(c.id)}
                            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
                          >
                            Reopen Conflict
                          </button>
                        )}
                      </div>

                      <div className="grid md:grid-cols-2 gap-4">
                        <div className="p-3.5 bg-white border border-slate-200 rounded-lg">
                          <div className="text-xs font-semibold text-slate-500">
                            Client&apos;s Original Expectation
                          </div>
                          <p className="mt-1 text-sm font-medium text-slate-900">{c.itemA}</p>
                        </div>
                        <div className="p-3.5 bg-white border border-slate-200 rounded-lg">
                          <div className="text-xs font-semibold text-slate-500">
                            Conflicting Constraint
                          </div>
                          <p className="mt-1 text-sm font-medium text-slate-900">{c.itemB}</p>
                        </div>
                      </div>

                      <div className="grid md:grid-cols-2 gap-4 text-xs">
                        <div>
                          <span className="font-semibold text-slate-900">Why it is a problem: </span>
                          <span className="text-slate-600">{c.explanation}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-[#1E40AF]">Suggested resolution: </span>
                          <span className="text-slate-700">{c.resolutionPrompt}</span>
                        </div>
                      </div>

                      {c.resolved && c.resolutionNote && (
                        <div className="text-xs text-slate-700 pt-2 border-t border-slate-200">
                          <strong>Confirmed resolution note:</strong> {c.resolutionNote}
                        </div>
                      )}

                      {isConfirming && (
                        <div className="p-4 bg-white border border-slate-300 rounded-lg space-y-3">
                          <div className="text-xs font-semibold text-slate-900">
                            Confirm Conflict Resolution
                          </div>
                          <p className="text-xs text-slate-600">
                            Record how you and the client resolved this conflict. Confirming saves this change directly to the project record.
                          </p>
                          <input
                            type="text"
                            value={pendingConflictNote}
                            onChange={(e) => setPendingConflictNote(e.target.value)}
                            placeholder="Resolution note (e.g., Client agreed to Phase 1 MVP scope)..."
                            className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E40AF]"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmingConflictId(null);
                                setPendingConflictNote('');
                              }}
                              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleConfirmResolveConflict(c.id)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#16A34A] hover:bg-emerald-700 disabled:opacity-50 rounded-lg whitespace-nowrap"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Confirm Resolved</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* C. DELIVERABLES SECTION */}
        {showSection('deliverables') && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  C. Deliverables Checklist
                </h2>
                <p className="text-xs text-slate-500">
                  Clearly distinguishes client-confirmed commitments from AI-suggested recommendations.
                </p>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {counts.confirmedDeliverables}/{counts.deliverablesTotal} confirmed
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {deliverables.length === 0 ? (
                <p className="py-4 text-xs text-slate-500">No deliverables extracted yet.</p>
              ) : (
                deliverables.map((d, idx) => (
                  <label key={d.id} className="py-3.5 flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={d.confirmed}
                      onChange={(e) => {
                        setDeliverables((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, confirmed: e.target.checked } : item
                          )
                        );
                        setDirty(true);
                      }}
                      className="mt-1 h-4 w-4 rounded border-slate-300 text-[#1E40AF]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium text-slate-900">{d.title}</span>
                        <div className="flex items-center gap-3 text-xs whitespace-nowrap shrink-0">
                          <span
                            className={`font-semibold ${
                              d.source === 'Client Confirmed' || d.source === 'Scope Change Approved'
                                ? 'text-[#16A34A]'
                                : 'text-[#1E40AF]'
                            }`}
                          >
                            {d.source}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className={d.confirmed ? 'text-[#16A34A] font-medium' : 'text-slate-500'}>
                            {d.confirmed ? 'Confirmed' : 'Pending Approval'}
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">{d.description}</p>
                    </div>
                  </label>
                ))
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 grid sm:grid-cols-12 gap-2">
              <input
                type="text"
                value={newDeliverableTitle}
                onChange={(e) => setNewDeliverableTitle(e.target.value)}
                placeholder="Deliverable name..."
                className="sm:col-span-5 px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E40AF]"
              />
              <input
                type="text"
                value={newDeliverableDesc}
                onChange={(e) => setNewDeliverableDesc(e.target.value)}
                placeholder="Short description..."
                className="sm:col-span-5 px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E40AF]"
              />
              <button
                type="button"
                onClick={handleAddDeliverable}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Item</span>
              </button>
            </div>
          </section>
        )}

        {/* D. CLARIFICATION QUESTIONS SECTION */}
        {showSection('questions') && (
          <section id="questions-section" className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  D. Clarification Questions
                </h2>
                <p className="text-xs text-slate-500">
                  High-impact questions to confirm scope before starting development.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyClarifications}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] rounded-lg whitespace-nowrap shrink-0"
              >
                {copiedQuestions ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedQuestions ? 'Copied Client Message' : 'Copy Client Message'}</span>
              </button>
            </div>

            {questions.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">No open clarification questions.</p>
            ) : (
              <div className="grid md:grid-cols-2 gap-4">
                {questions.map((q, idx) => {
                  const priority = q.priority || (idx < 2 ? 'High' : 'Medium');
                  const isOpen = Boolean(expandedQuestionIds[q.id]);
                  return (
                    <div
                      key={q.id}
                      className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl flex flex-col justify-between space-y-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span
                            className={`font-semibold ${
                              priority === 'High'
                                ? 'text-[#DC2626]'
                                : priority === 'Medium'
                                ? 'text-[#D97706]'
                                : 'text-slate-600'
                            }`}
                          >
                            {priority} Priority
                          </span>
                          <span
                            className={`font-semibold ${
                              q.answered ? 'text-[#16A34A]' : 'text-[#D97706]'
                            }`}
                          >
                            {q.answered ? 'Answered' : 'Pending'}
                          </span>
                        </div>

                        <p className="text-sm font-medium text-slate-900 leading-snug">
                          {q.question}
                        </p>
                        <p className="text-xs text-slate-600">
                          <span className="font-semibold text-slate-700">Why needed:</span> {q.reason}
                        </p>
                      </div>

                      <div className="space-y-2 pt-2 border-t border-slate-200">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopySingleQuestion(q)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#1E40AF] hover:underline whitespace-nowrap"
                          >
                            {copiedSingleQId === q.id ? (
                              <Check className="w-3 h-3 text-[#16A34A]" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>
                              {copiedSingleQId === q.id ? 'Copied Message' : 'Copy Client Message'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedQuestionIds((prev) => ({ ...prev, [q.id]: !isOpen }))
                            }
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
                          >
                            <span>{isOpen ? 'Hide Answer Box' : q.answered ? 'View Answer' : 'Record Answer'}</span>
                            {isOpen ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                          </button>
                        </div>

                        {isOpen && (
                          <input
                            type="text"
                            value={q.answer || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? { ...item, answer: val, answered: Boolean(val.trim()) }
                                    : item
                                )
                              );
                              setDirty(true);
                            }}
                            placeholder="Record client's reply here..."
                            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E40AF]"
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* E. PROJECT PLAN VISUAL TIMELINE */}
        {showSection('plan') && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  E. Project Plan &amp; Timeline
                </h2>
                <p className="text-xs text-slate-500">
                  AI-suggested phases and dependencies. Missing dates remain marked pending rather than invented.
                </p>
              </div>
              <Link
                to={`/projects/${activeProject.id}/workflow`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] rounded-lg whitespace-nowrap shrink-0"
              >
                <span>Manage Tasks &amp; Approve Plan</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="grid md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-lg">
                <div className="font-semibold text-slate-900">
                  Deadline Considerations ({timelineSummary})
                </div>
                <p className="mt-1 text-slate-600 leading-relaxed">
                  {activeProject.workflowPlan.deadlineConsiderations}
                </p>
              </div>
              <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-lg">
                <div className="font-semibold text-slate-900">
                  Budget Considerations ({budgetSummary})
                </div>
                <p className="mt-1 text-slate-600 leading-relaxed">
                  {activeProject.workflowPlan.budgetConsiderations}
                </p>
              </div>
            </div>

            {/* Visual Timeline of Phases */}
            <div className="space-y-3">
              {activeProject.workflowPlan.phases.map((phase, idx) => (
                <div
                  key={phase.id}
                  className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-xs font-bold text-[#1E40AF] tabular-nums">
                        0{idx + 1}
                      </span>
                      <h3 className="text-sm font-semibold text-slate-900">{phase.name}</h3>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-medium text-[#1E40AF]">{phase.source}</span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="text-slate-600">{phase.estimatedEffortNote}</span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600">{phase.objective}</p>
                  {phase.tasks.length > 0 && (
                    <ul className="grid sm:grid-cols-2 gap-1.5 pt-2 border-t border-slate-200 text-xs text-slate-700 list-disc pl-4">
                      {phase.tasks.map((t, i) => (
                        <li key={i}>{t}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>

            {/* Dependencies & Pending Decisions */}
            <div className="grid md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 text-xs">
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-900">Dependencies</div>
                {activeProject.workflowPlan.dependencies.length === 0 ? (
                  <p className="text-slate-500">No external dependencies flagged.</p>
                ) : (
                  <ul className="list-disc pl-4 space-y-1 text-slate-600">
                    {activeProject.workflowPlan.dependencies.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="font-semibold text-slate-900">Pending Decisions</div>
                {activeProject.workflowPlan.pendingDecisions.length === 0 ? (
                  <p className="text-slate-500">No pending decisions recorded.</p>
                ) : (
                  <ul className="list-disc pl-4 space-y-1 text-slate-600">
                    {activeProject.workflowPlan.pendingDecisions.map((pd, i) => (
                      <li key={i}>{pd}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {activeTasks.length > 0 && (
              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span className="tabular-nums">
                  Active tracked tasks: <strong>{activeTasks.length}</strong> total ·{' '}
                  {activeTasks.filter((t) => t.status === 'Done').length} done ·{' '}
                  {activeTasks.filter((t) => t.status === 'In Progress').length} in progress ·{' '}
                  {activeTasks.filter((t) => t.status === 'Waiting for Client').length} waiting for client ·{' '}
                  {activeTasks.filter((t) => t.status === 'Blocked').length} blocked
                </span>
                <Link
                  to={`/projects/${activeProject.id}/workflow`}
                  className="font-medium text-[#1E40AF] hover:underline"
                >
                  Open Execution Workspace →
                </Link>
              </div>
            )}
          </section>
        )}

        {/* F. ACCEPTANCE CRITERIA CHECKLIST */}
        {showSection('criteria') && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  F. Acceptance Criteria
                </h2>
                <p className="text-xs text-slate-500">
                  Measurable completion checks separating client-stated criteria from AI recommendations.
                </p>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {counts.metCriteria}/{counts.criteriaTotal} met
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {criteria.length === 0 ? (
                <p className="py-4 text-xs text-slate-500">
                  No acceptance criteria recorded yet. Add one below to establish completion checks.
                </p>
              ) : (
                criteria.map((ac, idx) => (
                  <div key={ac.id} className="py-3 flex items-start justify-between gap-3">
                    <label className="flex items-start gap-3 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ac.met}
                        onChange={(e) => {
                          setCriteria((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, met: e.target.checked } : item
                            )
                          );
                          setDirty(true);
                        }}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1E40AF]"
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={`font-semibold ${
                              ac.source === 'Client Confirmed'
                                ? 'text-[#16A34A]'
                                : 'text-[#1E40AF]'
                            }`}
                          >
                            {ac.source}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className={ac.met ? 'text-[#16A34A]' : 'text-slate-500'}>
                            {ac.met ? 'Completed' : 'Open'}
                          </span>
                        </div>
                        <p className="text-sm text-slate-900">{ac.criterion}</p>
                        {ac.evidence && (
                          <p className="text-xs text-slate-500">Evidence: &ldquo;{ac.evidence}&rdquo;</p>
                        )}
                      </div>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setCriteria((prev) => prev.filter((_, i) => i !== idx));
                        setDirty(true);
                      }}
                      className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                      title="Remove criterion"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newCriterionText}
                onChange={(e) => setNewCriterionText(e.target.value)}
                placeholder="Add measurable completion criterion..."
                className="flex-1 px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E40AF]"
              />
              <select
                value={newCriterionSource}
                onChange={(e) =>
                  setNewCriterionSource(e.target.value as 'Client Confirmed' | 'AI Suggested')
                }
                className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg"
              >
                <option value="Client Confirmed">Client Confirmed</option>
                <option value="AI Suggested">AI Suggested</option>
              </select>
              <button
                type="button"
                onClick={handleAddCriterion}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Criterion</span>
              </button>
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
