import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  GitBranch,
  Layers,
  LayoutGrid,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { TaskDetailModal, type TaskModalSubmitPayload } from '../components/TaskDetailModal';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  fetchNextActionsWithGemini,
  generateWorkflowWithGemini,
  sendAssistantMessage,
  type GeneratedWorkflowApiResponse,
} from '../lib/apiClient';
import {
  applyGeneratedWorkflowToProject,
  approveProjectWorkflowPlan,
  createProjectTask,
  deleteProjectTask,
  updateProjectTask,
} from '../lib/firestoreService';
import {
  computeDependencyDiagnostics,
  computePhaseSummaries,
  computeScheduleTimeline,
  computeTaskStats,
} from '../lib/workflowUtils';
import type {
  AssistantTaskUpdateProposal,
  NextActionRecommendation,
  ProjectTask,
  SuggestedTaskInput,
  TaskStatus,
} from '../types/project';

type WorkspaceView = 'roadmap' | 'board' | 'timeline' | 'dependencies';
type BoardCategoryFilter =
  | 'All'
  | 'Client Confirmed'
  | 'AI Suggested'
  | 'Waiting on Client Info'
  | 'Approval Required';

const BOARD_COLUMNS: Array<{
  status: TaskStatus;
  label: string;
  accentText: string;
}> = [
  { status: 'Todo', label: 'To Do', accentText: 'text-slate-700' },
  { status: 'In Progress', label: 'In Progress', accentText: 'text-[#1E40AF]' },
  { status: 'Waiting for Client', label: 'Waiting for Client', accentText: 'text-[#D97706]' },
  { status: 'Blocked', label: 'Blocked', accentText: 'text-[#DC2626]' },
  { status: 'Done', label: 'Completed', accentText: 'text-[#16A34A]' },
];

export function ProjectWorkflowPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { user, profile } = useAuth();
  const {
    activeProject,
    activeTasks,
    activeFeedback,
    loadingActiveProject,
    loadProjectDetail,
    refreshProjects,
  } = useWorkspace();

  const [activeView, setActiveView] = useState<WorkspaceView>('roadmap');
  const [expandedPhases, setExpandedPhases] = useState<Record<string, boolean>>({});
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});
  const [inlineCriterionDrafts, setInlineCriterionDrafts] = useState<Record<string, string>>({});
  const [boardSearch, setBoardSearch] = useState('');
  const [boardCategory, setBoardCategory] = useState<BoardCategoryFilter>('All');

  // Task create/edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<ProjectTask | null>(null);
  const [modalDefaultPhase, setModalDefaultPhase] = useState<string | undefined>(undefined);
  const [savingModal, setSavingModal] = useState(false);

  // Plan generation & approval state
  const [approving, setApproving] = useState(false);
  const [generatingWorkflow, setGeneratingWorkflow] = useState(false);
  const [workflowPreview, setWorkflowPreview] = useState<GeneratedWorkflowApiResponse | null>(null);
  const [applyingWorkflow, setApplyingWorkflow] = useState(false);

  // Next Action Intelligence state
  const [loadingNextActions, setLoadingNextActions] = useState(false);
  const [nextActions, setNextActions] = useState<NextActionRecommendation[]>([]);
  const [nextActionsSummary, setNextActionsSummary] = useState<string | null>(null);

  // Real-time execution update / blocker prompt state
  const [updateInput, setUpdateInput] = useState('');
  const [sendingUpdate, setSendingUpdate] = useState(false);
  const [pendingProposal, setPendingProposal] = useState<{
    reply: string;
    proposal: AssistantTaskUpdateProposal;
  } | null>(null);
  const [proposalBlockDownstream, setProposalBlockDownstream] = useState(true);
  const [applyingProposal, setApplyingProposal] = useState(false);

  // Inline Timeline schedule edits (unsaved local overrides)
  const [scheduleEdits, setScheduleEdits] = useState<
    Record<string, { estimatedDays: number; startDayOffset: number }>
  >({});
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Inline dependency adder
  const [depDraftTarget, setDepDraftTarget] = useState<Record<string, string>>({});

  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  const formatErrorMessage = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err || 'Operation failed.');
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.error) {
        return `Database operation failed (${parsed.operationType || 'write'}): ${parsed.error}`;
      }
    } catch {
      // Non-JSON
    }
    return raw || 'Operation failed.';
  };

  useEffect(() => {
    if (projectId) {
      loadProjectDetail(projectId);
    }
  }, [projectId, loadProjectDetail]);

  // Expand all phases by default when project loads
  useEffect(() => {
    if (activeProject?.workflowPlan?.phases?.length) {
      setExpandedPhases((prev) => {
        if (Object.keys(prev).length > 0) return prev;
        const init: Record<string, boolean> = {};
        for (const p of activeProject.workflowPlan.phases) {
          init[p.name] = true;
        }
        return init;
      });
    }
  }, [activeProject]);

  // Reset schedule draft overrides when tasks reload
  useEffect(() => {
    setScheduleEdits({});
  }, [activeTasks]);

  const effectiveTasksForTimeline = useMemo(() => {
    if (Object.keys(scheduleEdits).length === 0) return activeTasks;
    return activeTasks.map((t) => {
      const ov = scheduleEdits[t.id];
      if (!ov) return t;
      return {
        ...t,
        estimatedDays: ov.estimatedDays,
        startDayOffset: ov.startDayOffset,
      };
    });
  }, [activeTasks, scheduleEdits]);

  const taskStats = useMemo(() => computeTaskStats(activeTasks), [activeTasks]);
  const diagnostics = useMemo(
    () => computeDependencyDiagnostics(activeTasks),
    [activeTasks]
  );
  const phaseSummaries = useMemo(
    () =>
      activeProject
        ? computePhaseSummaries(activeProject.workflowPlan.phases, activeTasks)
        : [],
    [activeProject, activeTasks]
  );
  const timeline = useMemo(
    () => computeScheduleTimeline(effectiveTasksForTimeline),
    [effectiveTasksForTimeline]
  );

  const blockedDiagnosticList = useMemo(() => {
    return activeTasks
      .map((t) => ({ task: t, diag: diagnostics[t.id] }))
      .filter(
        ({ task, diag }) =>
          Boolean(diag) &&
          (diag.isBlockedByDependency || task.status === 'Blocked')
      );
  }, [activeTasks, diagnostics]);

  const readyToUnblockTasks = useMemo(() => {
    return activeTasks.filter((t) => {
      const d = diagnostics[t.id];
      return t.status === 'Blocked' && d && d.incompleteUpstream.length === 0;
    });
  }, [activeTasks, diagnostics]);

  const filteredBoardTasks = useMemo(() => {
    const q = boardSearch.trim().toLowerCase();
    return activeTasks.filter((t) => {
      if (q) {
        const match =
          t.title.toLowerCase().includes(q) ||
          t.phase.toLowerCase().includes(q) ||
          (t.description || '').toLowerCase().includes(q) ||
          (t.assigneeRole || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      if (boardCategory === 'Client Confirmed') return t.source === 'Client Confirmed';
      if (boardCategory === 'AI Suggested') return t.source === 'AI Suggested';
      if (boardCategory === 'Waiting on Client Info') {
        return t.status === 'Waiting for Client' || Boolean(t.waitingForClientReason);
      }
      if (boardCategory === 'Approval Required') return Boolean(t.approvalRequired);
      return true;
    });
  }, [activeTasks, boardSearch, boardCategory]);

  const handleApprovePlan = async () => {
    if (!activeProject || !user) return;
    setApproving(true);
    setFeedbackMsg(null);
    setErrorMsg(null);
    try {
      const nextVer = await approveProjectWorkflowPlan(
        activeProject,
        profile?.displayName || user.displayName || 'Freelancer',
        activeProject.workflowPlan,
        activeProject.deliverables
      );
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
      setFeedbackMsg(`Project plan approved and locked as Scope v${nextVer}.`);
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setApproving(false);
    }
  };

  const handleGenerateWorkflowPreview = async () => {
    if (!activeProject) return;
    setGeneratingWorkflow(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await generateWorkflowWithGemini({
        project: activeProject,
        existingTasks: activeTasks,
      });
      setWorkflowPreview(res);
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setGeneratingWorkflow(false);
    }
  };

  const handleConfirmApplyWorkflow = async (replaceExistingTasks: boolean) => {
    if (!activeProject || !workflowPreview) return;
    setApplyingWorkflow(true);
    setErrorMsg(null);
    try {
      await applyGeneratedWorkflowToProject({
        project: activeProject,
        workflowPlan: {
          ...workflowPreview.workflowPlan,
          approvedByFreelancer: activeProject.workflowPlan.approvedByFreelancer,
          approvedAt: activeProject.workflowPlan.approvedAt,
        },
        suggestedTasks: workflowPreview.suggestedTasks,
        replaceExistingTasks,
      });
      setWorkflowPreview(null);
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
      setFeedbackMsg(
        replaceExistingTasks
          ? 'Generated execution workspace plan and replaced prior task list.'
          : 'Generated execution plan and merged missing tasks into your workspace.'
      );
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setApplyingWorkflow(false);
    }
  };

  const handleFetchNextActions = async () => {
    if (!activeProject) return;
    setLoadingNextActions(true);
    setErrorMsg(null);
    try {
      const recs = await fetchNextActionsWithGemini({
        project: activeProject,
        tasks: activeTasks,
        feedback: activeFeedback,
      });
      setNextActions(recs);
      setNextActionsSummary(
        `Evaluated ${activeTasks.length} execution task${activeTasks.length === 1 ? '' : 's'}, ${activeProject.pendingQuestionsCount} pending clarifications, and ${activeFeedback.length} feedback item${activeFeedback.length === 1 ? '' : 's'}.`
      );
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setLoadingNextActions(false);
    }
  };

  const handleSubmitExecutionUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !user || !updateInput.trim() || sendingUpdate) return;
    setSendingUpdate(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await sendAssistantMessage({
        message: updateInput.trim(),
        history: [],
        activeProjectId: activeProject.id,
        projectsSummary: [
          {
            id: activeProject.id,
            title: activeProject.title,
            clientName: activeProject.clientName,
            status: activeProject.status,
            pendingQuestionsCount: activeProject.pendingQuestionsCount,
            unresolvedFeedbackCount: activeProject.unresolvedFeedbackCount,
            budgetSummary: activeProject.budgetSummary,
            timelineSummary: activeProject.timelineSummary,
          },
        ],
        activeProjectContext: {
          project: activeProject,
          tasks: activeTasks,
          feedback: activeFeedback,
        },
      });

      if (res.action?.type === 'propose_task_update' && res.action.taskUpdateProposal) {
        setPendingProposal({
          reply: res.reply,
          proposal: res.action.taskUpdateProposal,
        });
        setProposalBlockDownstream(true);
        setUpdateInput('');
      } else {
        setFeedbackMsg(res.reply);
      }
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setSendingUpdate(false);
    }
  };

  const handleConfirmProposal = async () => {
    if (!pendingProposal || !activeProject || !user) return;
    const { proposal } = pendingProposal;
    setApplyingProposal(true);
    setErrorMsg(null);
    try {
      await updateProjectTask(
        activeProject.id,
        proposal.taskId,
        {
          status: proposal.suggestedStatus,
          waitingForClientReason:
            proposal.suggestedStatus === 'Waiting for Client' ? proposal.reason : undefined,
          blockerReason:
            proposal.suggestedStatus === 'Blocked' ? proposal.reason : undefined,
        },
        user.uid
      );

      let blockedCount = 0;
      if (proposalBlockDownstream && proposal.affectedDownstreamTasks.length > 0) {
        for (const dt of proposal.affectedDownstreamTasks) {
          if (dt.currentStatus === 'Done') continue;
          await updateProjectTask(
            activeProject.id,
            dt.taskId,
            {
              status: 'Blocked',
              blockerReason: `Blocked by "${proposal.taskTitle}" (${proposal.suggestedStatus}): ${proposal.reason}`,
            },
            user.uid
          );
          blockedCount += 1;
        }
      }

      setPendingProposal(null);
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
      setFeedbackMsg(
        `Updated "${proposal.taskTitle}" to ${proposal.suggestedStatus}${
          blockedCount > 0
            ? ` and flagged ${blockedCount} downstream task${blockedCount === 1 ? '' : 's'} as Blocked`
            : ''
        }.`
      );
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setApplyingProposal(false);
    }
  };

  const handleOpenCreateModal = (defaultPhase?: string) => {
    setEditingTask(null);
    setModalDefaultPhase(defaultPhase);
    setModalOpen(true);
  };

  const handleOpenEditModal = (task: ProjectTask) => {
    setEditingTask(task);
    setModalDefaultPhase(undefined);
    setModalOpen(true);
  };

  const handleModalSubmit = async (payload: TaskModalSubmitPayload) => {
    if (!activeProject || !user) return;
    setSavingModal(true);
    setErrorMsg(null);
    try {
      if (editingTask) {
        await updateProjectTask(
          activeProject.id,
          editingTask.id,
          {
            title: payload.title,
            description: payload.description,
            phase: payload.phase,
            status: payload.status,
            priority: payload.priority,
            assigneeRole: payload.assigneeRole,
            estimatedDays: payload.estimatedDays,
            startDayOffset: payload.startDayOffset,
            durationNote: payload.durationNote,
            relatedRequirementText: payload.relatedRequirementText,
            notes: payload.notes,
            waitingForClientReason: payload.waitingForClientReason,
            blockerReason: payload.blockerReason,
            requiredInputs: payload.requiredInputs,
            dependsOnTaskIds: payload.dependsOnTaskIds,
            subtasks: payload.subtasks,
            acceptanceCriteria: payload.acceptanceCriteria,
            approvalRequired: payload.approvalRequired,
            clientApprovalStatus: payload.clientApprovalStatus,
          },
          user.uid
        );
        setFeedbackMsg(`Saved changes to "${payload.title}".`);
      } else {
        await createProjectTask({
          ownerId: user.uid,
          projectId: activeProject.id,
          projectTitle: activeProject.title,
          title: payload.title,
          description: payload.description,
          phase: payload.phase,
          source: payload.source,
          priority: payload.priority,
          status: payload.status,
          assigneeRole: payload.assigneeRole,
          estimatedDays: payload.estimatedDays,
          startDayOffset: payload.startDayOffset,
          durationNote: payload.durationNote,
          relatedRequirementText: payload.relatedRequirementText,
          notes: payload.notes,
          waitingForClientReason: payload.waitingForClientReason,
          blockerReason: payload.blockerReason,
          requiredInputs: payload.requiredInputs,
          dependsOnTaskIds: payload.dependsOnTaskIds,
          subtasks: payload.subtasks,
          acceptanceCriteria: payload.acceptanceCriteria,
          approvalRequired: payload.approvalRequired,
          clientApprovalStatus: payload.clientApprovalStatus,
        });
        setFeedbackMsg(`Created task "${payload.title}".`);
      }
      setModalOpen(false);
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setSavingModal(false);
    }
  };

  const handleStatusChange = async (taskId: string, nextStatus: TaskStatus) => {
    if (!activeProject || !user) return;
    setBusyTaskId(taskId);
    setErrorMsg(null);
    try {
      await updateProjectTask(activeProject.id, taskId, { status: nextStatus }, user.uid);
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!activeProject || !user) return;
    setBusyTaskId(taskId);
    setErrorMsg(null);
    try {
      await deleteProjectTask(activeProject.id, taskId, user.uid);
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleSaveScheduleEdits = async () => {
    if (!activeProject || !user) return;
    const entries = Object.entries(scheduleEdits);
    if (entries.length === 0) return;
    setSavingSchedule(true);
    setErrorMsg(null);
    try {
      for (const [taskId, ov] of entries) {
        await updateProjectTask(
          activeProject.id,
          taskId,
          {
            estimatedDays: ov.estimatedDays,
            startDayOffset: Math.round(Math.max(0, ov.startDayOffset || 0)),
            durationNote: `Est. ${ov.estimatedDays} day${ov.estimatedDays === 1 ? '' : 's'}`,
          },
          user.uid
        );
      }
      setScheduleEdits({});
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
      setFeedbackMsg('Saved schedule updates and recalculated timeline.');
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleAddDependencyLink = async (task: ProjectTask, upstreamId: string) => {
    if (!activeProject || !user || !upstreamId) return;
    const existing = task.dependsOnTaskIds || [];
    if (existing.includes(upstreamId) || upstreamId === task.id) return;
    setBusyTaskId(task.id);
    setErrorMsg(null);
    try {
      await updateProjectTask(
        activeProject.id,
        task.id,
        { dependsOnTaskIds: [...existing, upstreamId] },
        user.uid
      );
      setDepDraftTarget((prev) => ({ ...prev, [task.id]: '' }));
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleRemoveDependencyLink = async (task: ProjectTask, upstreamId: string) => {
    if (!activeProject || !user) return;
    const nextDeps = (task.dependsOnTaskIds || []).filter((id) => id !== upstreamId);
    setBusyTaskId(task.id);
    setErrorMsg(null);
    try {
      await updateProjectTask(
        activeProject.id,
        task.id,
        { dependsOnTaskIds: nextDeps },
        user.uid
      );
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleSyncBlockedStatus = async (task: ProjectTask, explanation: string) => {
    if (!activeProject || !user) return;
    setBusyTaskId(task.id);
    setErrorMsg(null);
    try {
      await updateProjectTask(
        activeProject.id,
        task.id,
        { status: 'Blocked', blockerReason: explanation },
        user.uid
      );
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
      setFeedbackMsg(`Flagged "${task.title}" as Blocked.`);
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleUnblockReadyTasks = async () => {
    if (!activeProject || !user || readyToUnblockTasks.length === 0) return;
    setErrorMsg(null);
    try {
      for (const t of readyToUnblockTasks) {
        await updateProjectTask(
          activeProject.id,
          t.id,
          { status: 'Todo', blockerReason: '' },
          user.uid
        );
      }
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
      setFeedbackMsg(
        `Unblocked ${readyToUnblockTasks.length} task${readyToUnblockTasks.length === 1 ? '' : 's'} whose upstream dependencies are complete.`
      );
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    }
  };

  const handleToggleSubtaskInline = async (task: ProjectTask, subtaskIdx: number) => {
    if (!activeProject || !user) return;
    const nextSubtasks = (task.subtasks || []).map((s, idx) =>
      idx === subtaskIdx ? { ...s, completed: !s.completed } : s
    );
    setBusyTaskId(task.id);
    setErrorMsg(null);
    try {
      await updateProjectTask(
        activeProject.id,
        task.id,
        { subtasks: nextSubtasks },
        user.uid
      );
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleToggleCriterionInline = async (
    task: ProjectTask,
    criterionIdx: number,
    field: 'completed' | 'approved'
  ) => {
    if (!activeProject || !user) return;
    const nextCriteria = (task.acceptanceCriteria || []).map((c, idx) =>
      idx === criterionIdx ? { ...c, [field]: !c[field] } : c
    );
    setBusyTaskId(task.id);
    setErrorMsg(null);
    try {
      await updateProjectTask(
        activeProject.id,
        task.id,
        { acceptanceCriteria: nextCriteria },
        user.uid
      );
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleAddCriterionInline = async (task: ProjectTask) => {
    if (!activeProject || !user) return;
    const draft = (inlineCriterionDrafts[task.id] || '').trim();
    if (!draft) return;
    const nextCriteria = [
      ...(task.acceptanceCriteria || []),
      {
        id: `tac_${Date.now()}_${(task.acceptanceCriteria || []).length}`,
        text: draft,
        approved: false,
        completed: false,
      },
    ];
    setBusyTaskId(task.id);
    setErrorMsg(null);
    try {
      await updateProjectTask(
        activeProject.id,
        task.id,
        { acceptanceCriteria: nextCriteria },
        user.uid
      );
      setInlineCriterionDrafts((prev) => ({ ...prev, [task.id]: '' }));
      await loadProjectDetail(activeProject.id);
      await refreshProjects();
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setBusyTaskId(null);
    }
  };

  if (loadingActiveProject || !activeProject || activeProject.id !== projectId) {
    return (
      <AppShell breadcrumb="Execution Workspace / Loading...">
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Loading project execution workspace...
        </div>
      </AppShell>
    );
  }

  const wp = activeProject.workflowPlan;
  const totalCount = taskStats.total;
  const completionPct =
    totalCount > 0 ? Math.round((taskStats.done / totalCount) * 100) : 0;

  return (
    <AppShell
      breadcrumb={`${activeProject.title} / Execution Workspace`}
      primaryAction={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={generatingWorkflow}
            onClick={handleGenerateWorkflowPreview}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {generatingWorkflow ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1E40AF]" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-[#1E40AF]" />
            )}
            <span>
              {generatingWorkflow ? 'Generating Plan...' : 'Generate Plan from Analysis'}
            </span>
          </button>

          <Link
            to={`/projects/${activeProject.id}/export`}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export PDF</span>
          </Link>

          <button
            type="button"
            disabled={approving}
            onClick={handleApprovePlan}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {approving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5" />
            )}
            <span>
              {wp.approvedByFreelancer ? 'Re-Approve Scope' : 'Approve Baseline Plan'}
            </span>
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {feedbackMsg && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedbackMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Confirmation Modal/Drawer for Regenerating Execution Plan from Saved Analysis */}
        {workflowPreview && (
          <section className="bg-white border border-[#1E40AF] rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Generated Execution Plan Preview ({workflowPreview.workflowPlan.phases.length}{' '}
                  phases · {workflowPreview.suggestedTasks.length} tasks)
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Derived directly from your saved analysis for {activeProject.title}. Review and
                  choose whether to merge missing tasks or replace your current task board.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWorkflowPreview(null)}
                className="text-xs font-medium text-slate-500 hover:text-slate-900"
              >
                Dismiss
              </button>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3 bg-[#F8FAFC] border border-slate-200 rounded-lg tabular-nums">
                <div className="text-slate-500">Client Confirmed</div>
                <div className="font-mono text-lg font-semibold text-[#16A34A] mt-0.5">
                  {
                    workflowPreview.suggestedTasks.filter(
                      (t: SuggestedTaskInput) => t.source === 'Client Confirmed'
                    ).length
                  }
                </div>
              </div>
              <div className="p-3 bg-[#F8FAFC] border border-slate-200 rounded-lg tabular-nums">
                <div className="text-slate-500">AI Recommended</div>
                <div className="font-mono text-lg font-semibold text-[#1E40AF] mt-0.5">
                  {
                    workflowPreview.suggestedTasks.filter(
                      (t: SuggestedTaskInput) => t.source === 'AI Suggested'
                    ).length
                  }
                </div>
              </div>
              <div className="p-3 bg-[#F8FAFC] border border-slate-200 rounded-lg tabular-nums">
                <div className="text-slate-500">Waiting on Client Info</div>
                <div className="font-mono text-lg font-semibold text-[#D97706] mt-0.5">
                  {
                    workflowPreview.suggestedTasks.filter(
                      (t: SuggestedTaskInput) => t.initialStatus === 'Waiting for Client'
                    ).length
                  }
                </div>
              </div>
              <div className="p-3 bg-[#F8FAFC] border border-slate-200 rounded-lg tabular-nums">
                <div className="text-slate-500">Requiring Client Approval</div>
                <div className="font-mono text-lg font-semibold text-slate-900 mt-0.5">
                  {
                    workflowPreview.suggestedTasks.filter(
                      (t: SuggestedTaskInput) => t.approvalRequired
                    ).length
                  }
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                disabled={applyingWorkflow}
                onClick={() => handleConfirmApplyWorkflow(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
              >
                {applyingWorkflow && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Merge Missing Tasks (Keep Existing Progress)</span>
              </button>
              <button
                type="button"
                disabled={applyingWorkflow}
                onClick={() => handleConfirmApplyWorkflow(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
              >
                <span>Replace All Existing Tasks</span>
              </button>
              <button
                type="button"
                disabled={applyingWorkflow}
                onClick={() => setWorkflowPreview(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
            </div>
          </section>
        )}

        {/* 1. SMART PROJECT PROGRESS & GOVERNANCE OVERVIEW */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>Client: <strong className="text-slate-900">{activeProject.clientName}</strong></span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">Scope v{activeProject.currentScopeVersion}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-semibold ${
                    wp.approvedByFreelancer ? 'text-[#16A34A]' : 'text-[#D97706]'
                  }`}
                >
                  {wp.approvedByFreelancer
                    ? 'Approved Baseline Plan'
                    : 'AI-Suggested Plan (Pending Freelancer Approval)'}
                </span>
              </div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                Project Execution Workspace
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
                {wp.overview || activeProject.summary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleOpenCreateModal()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Task</span>
              </button>
            </div>
          </div>

          {/* Real Task Progress Strip (Zero fake numbers) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-[#F8FAFC]">
            <div className="p-3.5">
              <div className="text-xs text-slate-500">Completed</div>
              <div className="mt-1 font-mono text-xl font-semibold text-[#16A34A] tabular-nums">
                {taskStats.done}
                <span className="text-xs font-normal text-slate-500">/{totalCount}</span>
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-xs text-slate-500">In Progress</div>
              <div className="mt-1 font-mono text-xl font-semibold text-[#1E40AF] tabular-nums">
                {taskStats.inProgress}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-xs text-slate-500">To Do</div>
              <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                {taskStats.todo}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-xs text-slate-500">Waiting on Client</div>
              <div className="mt-1 font-mono text-xl font-semibold text-[#D97706] tabular-nums">
                {taskStats.waitingForClient}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-xs text-slate-500">Blocked Tasks</div>
              <div className="mt-1 font-mono text-xl font-semibold text-[#DC2626] tabular-nums">
                {blockedDiagnosticList.length}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-xs text-slate-500">Pending Approvals</div>
              <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                {taskStats.pendingApprovals}
              </div>
            </div>
          </div>

          {totalCount > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
                <span>
                  Actual Task Completion: <strong className="font-mono text-slate-900">{completionPct}%</strong>{' '}
                  ({taskStats.done} of {totalCount} tasks completed)
                </span>
                <span>
                  Proposed Schedule Span:{' '}
                  <strong className="font-mono text-slate-900">{timeline.totalEstimatedDays} days</strong>
                  {' · '}
                  Client Deadline:{' '}
                  <strong className="text-slate-900">{activeProject.timelineSummary}</strong>
                </span>
              </div>
              <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden flex">
                <div
                  className="bg-[#16A34A] transition-all"
                  style={{ width: `${(taskStats.done / totalCount) * 100}%` }}
                  title={`Completed: ${taskStats.done}`}
                />
                <div
                  className="bg-[#1E40AF] transition-all"
                  style={{ width: `${(taskStats.inProgress / totalCount) * 100}%` }}
                  title={`In Progress: ${taskStats.inProgress}`}
                />
                <div
                  className="bg-[#D97706] transition-all"
                  style={{ width: `${(taskStats.waitingForClient / totalCount) * 100}%` }}
                  title={`Waiting for Client: ${taskStats.waitingForClient}`}
                />
                <div
                  className="bg-[#DC2626] transition-all"
                  style={{ width: `${(taskStats.blocked / totalCount) * 100}%` }}
                  title={`Blocked: ${taskStats.blocked}`}
                />
              </div>
            </div>
          )}

          {/* Budget, Deadline & Pending Decisions Governance */}
          <div className="grid md:grid-cols-2 gap-4 pt-3 border-t border-slate-100 text-xs">
            <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-lg">
              <div className="font-semibold text-slate-900">
                Budget Considerations ({activeProject.budgetSummary})
              </div>
              <p className="mt-1 text-slate-600 leading-relaxed">{wp.budgetConsiderations}</p>
            </div>
            <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-lg">
              <div className="font-semibold text-slate-900">
                Approved Deadline vs. Proposed Timeline ({activeProject.timelineSummary})
              </div>
              <p className="mt-1 text-slate-600 leading-relaxed">{wp.deadlineConsiderations}</p>
            </div>
          </div>
        </section>

        {/* 2. PROJECT EXECUTION INTELLIGENCE & REAL CHANGE HANDLING */}
        <section className="grid lg:grid-cols-12 gap-6">
          {/* "What should I do next?" */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Project Execution Intelligence
                </h2>
                <p className="text-xs text-slate-500">
                  Evaluates live tasks, missing info, blockers, approvals, and feedback to surface top priorities.
                </p>
              </div>
              <button
                type="button"
                disabled={loadingNextActions}
                onClick={handleFetchNextActions}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
              >
                {loadingNextActions ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{loadingNextActions ? 'Analysing State...' : 'What should I do next?'}</span>
              </button>
            </div>

            {nextActionsSummary && (
              <p className="text-xs text-slate-600 bg-[#F8FAFC] border border-slate-200 rounded-lg px-3 py-2">
                {nextActionsSummary}
              </p>
            )}

            {nextActions.length === 0 ? (
              <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-lg text-xs text-slate-500">
                Click &ldquo;What should I do next?&rdquo; to get top 3 execution priorities grounded in this project&apos;s current task statuses, dependencies, and open client questions.
              </div>
            ) : (
              <div className="space-y-3">
                {nextActions.map((rec, idx) => {
                  const matchedTask = rec.targetTaskId
                    ? activeTasks.find((t) => t.id === rec.targetTaskId)
                    : undefined;
                  return (
                    <div
                      key={rec.id}
                      className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-lg space-y-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono font-semibold text-slate-500 tabular-nums">
                              0{idx + 1}
                            </span>
                            <span
                              className={`font-semibold ${
                                rec.priority === 'High'
                                  ? 'text-[#DC2626]'
                                  : rec.priority === 'Medium'
                                  ? 'text-[#D97706]'
                                  : 'text-[#1E40AF]'
                              }`}
                            >
                              {rec.priority} Priority
                            </span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="text-slate-600 truncate">{rec.relatedEntity}</span>
                          </div>
                          <h3 className="text-sm font-semibold text-slate-900">{rec.title}</h3>
                        </div>

                        {matchedTask && (
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(matchedTask)}
                            className="px-2.5 py-1 text-xs font-medium text-[#1E40AF] bg-white border border-slate-200 hover:border-slate-300 rounded-md whitespace-nowrap shrink-0"
                          >
                            Open Task
                          </button>
                        )}
                      </div>

                      <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                        <p className="text-slate-600">
                          <strong className="text-slate-800">Why it matters:</strong> {rec.whyItMatters}
                        </p>
                        <p className="text-slate-700">
                          <strong className="text-[#1E40AF]">Suggested action:</strong>{' '}
                          {rec.suggestedAction}
                        </p>
                      </div>
                      <p className="text-xs text-slate-500">
                        <strong className="text-slate-700">Expected outcome:</strong>{' '}
                        {rec.expectedOutcome}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Report Real Project Change / Blocker (with downstream check & confirmation) */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Report Execution Update or Blocker
              </h2>
              <p className="text-xs text-slate-500">
                Describe real updates (e.g., &ldquo;Product images are still pending.&rdquo;). AI proposes affected task changes and downstream impact for your confirmation before saving.
              </p>
            </div>

            <form onSubmit={handleSubmitExecutionUpdate} className="space-y-3">
              <textarea
                value={updateInput}
                onChange={(e) => setUpdateInput(e.target.value)}
                rows={2}
                placeholder='e.g., "Product images are still pending." or "Payment gateway credentials arrived."'
                className="w-full p-3 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#1E40AF]"
              />
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setUpdateInput('Product images are still pending.')}
                  className="text-xs text-[#1E40AF] hover:underline"
                >
                  Use example update
                </button>
                <button
                  type="submit"
                  disabled={sendingUpdate || updateInput.trim().length < 3}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
                >
                  {sendingUpdate ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>{sendingUpdate ? 'Checking Impact...' : 'Analyse Update'}</span>
                </button>
              </div>
            </form>

            {pendingProposal && (
              <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-lg space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    Confirm Task &amp; Dependency Impact
                  </span>
                  <span className="font-semibold text-[#D97706]">Confirmation Required</span>
                </div>
                <p className="text-slate-700 leading-relaxed">{pendingProposal.reply}</p>
                <div className="p-2.5 bg-white border border-amber-200 rounded space-y-1">
                  <div className="font-semibold text-slate-900">
                    {pendingProposal.proposal.taskTitle}
                  </div>
                  <div className="text-slate-600">
                    Status: {pendingProposal.proposal.currentStatus || 'Todo'} →{' '}
                    <strong className="text-[#D97706]">
                      {pendingProposal.proposal.suggestedStatus}
                    </strong>
                  </div>
                  <div className="text-slate-600">
                    Schedule impact: {pendingProposal.proposal.scheduleImpact}
                  </div>
                </div>

                {pendingProposal.proposal.affectedDownstreamTasks.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-semibold text-slate-900">
                      Downstream Dependent Tasks (
                      {pendingProposal.proposal.affectedDownstreamTasks.length}):
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
                      {pendingProposal.proposal.affectedDownstreamTasks.map((dt) => (
                        <li key={dt.taskId}>
                          {dt.title} ({dt.currentStatus})
                        </li>
                      ))}
                    </ul>
                    <label className="flex items-center gap-2 text-slate-800 pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={proposalBlockDownstream}
                        onChange={(e) => setProposalBlockDownstream(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-[#1E40AF]"
                      />
                      <span>
                        Also flag downstream dependent tasks as Blocked
                      </span>
                    </label>
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={applyingProposal}
                    onClick={handleConfirmProposal}
                    className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
                  >
                    {applyingProposal ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>Confirm &amp; Save Update</span>
                  </button>
                  <button
                    type="button"
                    disabled={applyingProposal}
                    onClick={() => setPendingProposal(null)}
                    className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* 3. SEGMENTED 4-VIEW WORKSPACE SWITCHER */}
        <div className="bg-white border border-slate-200 rounded-xl p-1.5 flex items-center gap-1 overflow-x-auto">
          {(
            [
              {
                id: 'roadmap',
                label: `Roadmap (${phaseSummaries.length} phases)`,
                icon: Layers,
              },
              {
                id: 'board',
                label: `Task Board (${activeTasks.length})`,
                icon: LayoutGrid,
              },
              {
                id: 'timeline',
                label: `Timeline (${timeline.totalEstimatedDays}d est.)`,
                icon: CalendarClock,
              },
              {
                id: 'dependencies',
                label: `Dependencies (${blockedDiagnosticList.length} blocked)`,
                icon: GitBranch,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveView(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  activeView === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* VIEW A: ROADMAP */}
        {activeView === 'roadmap' && (
          <section className="space-y-4">
            {phaseSummaries.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
                <p className="text-sm font-medium text-slate-900">
                  No phases generated for this project yet.
                </p>
                <button
                  type="button"
                  onClick={handleGenerateWorkflowPreview}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1E40AF] rounded-lg"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Generate Execution Plan from Analysis</span>
                </button>
              </div>
            ) : (
              phaseSummaries.map((phase, idx) => {
                const isExpanded = expandedPhases[phase.name] ?? true;
                const phaseTotal = phase.tasks.length;
                const phasePct =
                  phaseTotal > 0 ? Math.round((phase.doneCount / phaseTotal) * 100) : 0;

                return (
                  <div
                    key={phase.id}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                  >
                    <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPhases((prev) => ({
                            ...prev,
                            [phase.name]: !isExpanded,
                          }))
                        }
                        className="text-left flex items-start gap-3 flex-1 min-w-0"
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-slate-500 mt-1 shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-500 mt-1 shrink-0" />
                        )}
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono font-bold text-[#1E40AF] tabular-nums">
                              0{idx + 1}
                            </span>
                            <span
                              className={`font-semibold ${
                                phase.status === 'Completed'
                                  ? 'text-[#16A34A]'
                                  : phase.status === 'Blocked'
                                  ? 'text-[#DC2626]'
                                  : phase.status === 'Waiting on Client'
                                  ? 'text-[#D97706]'
                                  : phase.status === 'In Progress'
                                  ? 'text-[#1E40AF]'
                                  : 'text-slate-600'
                              }`}
                            >
                              {phase.status}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="text-slate-500">{phase.source}</span>
                            {phase.estimatedDays ? (
                              <>
                                <span aria-hidden="true" className="text-slate-300">·</span>
                                <span className="font-mono text-slate-500 tabular-nums">
                                  ~{phase.estimatedDays}d
                                </span>
                              </>
                            ) : null}
                          </div>
                          <h3 className="text-base font-semibold text-slate-900">{phase.name}</h3>
                          <p className="text-xs text-slate-600">{phase.objective}</p>
                        </div>
                      </button>

                      <div className="flex items-center gap-4 shrink-0">
                        <div className="text-right tabular-nums">
                          <div className="font-mono text-xs font-semibold text-slate-900">
                            {phase.doneCount}/{phaseTotal} tasks ({phasePct}%)
                          </div>
                          <div className="mt-1 w-28 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#16A34A]"
                              style={{ width: `${phasePct}%` }}
                            />
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleOpenCreateModal(phase.name)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-[#F8FAFC] border border-slate-200 hover:border-slate-300 rounded-lg whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Task</span>
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-slate-100 bg-[#F8FAFC]/60 px-5 py-4 space-y-4">
                        {(phase.dependsOnPhases.length > 0 || phase.approvalGate) && (
                          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                            {phase.dependsOnPhases.length > 0 && (
                              <span>
                                <strong className="text-slate-800">Depends on phases:</strong>{' '}
                                {phase.dependsOnPhases.join(', ')}
                              </span>
                            )}
                            {phase.approvalGate && (
                              <span>
                                <strong className="text-slate-800">Approval gate:</strong>{' '}
                                {phase.approvalGate}
                              </span>
                            )}
                          </div>
                        )}

                        {phase.tasks.length === 0 ? (
                          <p className="text-xs text-slate-500">
                            No tracked tasks under this phase yet.
                          </p>
                        ) : (
                          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
                            {phase.tasks.map((task) => {
                              const diag = diagnostics[task.id];
                              const metCriteria = (task.acceptanceCriteria || []).filter(
                                (c) => c.completed
                              ).length;
                              const totalCriteria = (task.acceptanceCriteria || []).length;
                              const isTaskExpanded = Boolean(expandedTaskIds[task.id]);
                              return (
                                <div key={task.id} className="divide-y divide-slate-100">
                                  <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                                    <div className="min-w-0 flex-1 space-y-1">
                                      <div className="flex flex-wrap items-center gap-2 text-xs">
                                        <span
                                          className={`font-semibold ${
                                            task.source === 'Client Confirmed'
                                              ? 'text-[#16A34A]'
                                              : task.source === 'Scope Change Approved'
                                              ? 'text-purple-700'
                                              : 'text-[#1E40AF]'
                                          }`}
                                        >
                                          {task.source}
                                        </span>
                                        <span aria-hidden="true" className="text-slate-300">·</span>
                                        <span className="text-slate-500">
                                          Role: {task.assigneeRole || 'Freelancer'}
                                        </span>
                                        <span aria-hidden="true" className="text-slate-300">·</span>
                                        <span className="font-mono text-slate-500 tabular-nums">
                                          {task.estimatedDays || 2}d
                                        </span>
                                        <span aria-hidden="true" className="text-slate-300">·</span>
                                        <span
                                          className={
                                            task.priority === 'High'
                                              ? 'text-[#DC2626] font-medium'
                                              : 'text-slate-500'
                                          }
                                        >
                                          {task.priority} Priority
                                        </span>
                                        {task.approvalRequired && (
                                          <>
                                            <span aria-hidden="true" className="text-slate-300">·</span>
                                            <span className="text-[#D97706] font-medium">
                                              {task.clientApprovalStatus || 'Approval Required'}
                                            </span>
                                          </>
                                        )}
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedTaskIds((prev) => ({
                                            ...prev,
                                            [task.id]: !isTaskExpanded,
                                          }))
                                        }
                                        className="text-left text-sm font-semibold text-slate-900 hover:text-[#1E40AF] transition-colors flex items-center gap-1.5"
                                      >
                                        {isTaskExpanded ? (
                                          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                        ) : (
                                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                        )}
                                        <span>{task.title}</span>
                                      </button>

                                      {task.description && (
                                        <p className="text-xs text-slate-600 line-clamp-2 pl-5">
                                          {task.description}
                                        </p>
                                      )}

                                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 tabular-nums pl-5">
                                        {totalCriteria > 0 && (
                                          <span>
                                            Criteria: {metCriteria}/{totalCriteria} met
                                          </span>
                                        )}
                                        {(task.subtasks || []).length > 0 && (
                                          <span>
                                            Subtasks:{' '}
                                            {(task.subtasks || []).filter((s) => s.completed).length}/
                                            {(task.subtasks || []).length}
                                          </span>
                                        )}
                                        {(task.requiredInputs || []).length > 0 && (
                                          <span>
                                            Inputs: {(task.requiredInputs || []).join(', ')}
                                          </span>
                                        )}
                                      </div>

                                      {diag?.effectiveBlocked && diag.blockExplanation && (
                                        <div className="text-xs text-[#DC2626] flex items-center gap-1.5 pt-0.5 pl-5">
                                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                                          <span>{diag.blockExplanation}</span>
                                        </div>
                                      )}
                                      {task.status === 'Waiting for Client' &&
                                        task.waitingForClientReason &&
                                        !diag?.isBlockedByDependency && (
                                          <div className="text-xs text-[#D97706] flex items-center gap-1.5 pt-0.5 pl-5">
                                            <Clock className="w-3.5 h-3.5 shrink-0" />
                                            <span>Waiting on client: {task.waitingForClientReason}</span>
                                          </div>
                                        )}
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                      <select
                                        disabled={busyTaskId === task.id}
                                        value={task.status}
                                        onChange={(e) =>
                                          handleStatusChange(task.id, e.target.value as TaskStatus)
                                        }
                                        className="px-2.5 py-1.5 text-xs font-medium bg-[#F8FAFC] border border-slate-300 rounded-lg text-slate-800"
                                      >
                                        <option value="Todo">To Do</option>
                                        <option value="In Progress">In Progress</option>
                                        <option value="Waiting for Client">Waiting for Client</option>
                                        <option value="Blocked">Blocked</option>
                                        <option value="Done">Completed</option>
                                      </select>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedTaskIds((prev) => ({
                                            ...prev,
                                            [task.id]: !isTaskExpanded,
                                          }))
                                        }
                                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
                                      >
                                        {isTaskExpanded ? 'Hide Details' : 'Details'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenEditModal(task)}
                                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
                                      >
                                        Edit
                                      </button>
                                    </div>
                                  </div>

                                  {isTaskExpanded && (
                                    <div className="bg-[#F8FAFC]/70 px-5 py-4 space-y-4 text-xs">
                                      {task.description && (
                                        <div>
                                          <div className="font-semibold text-slate-700 mb-1">
                                            Execution Details
                                          </div>
                                          <p className="text-slate-600 leading-relaxed">
                                            {task.description}
                                          </p>
                                        </div>
                                      )}

                                      <div className="grid md:grid-cols-2 gap-4">
                                        {task.relatedRequirementText && (
                                          <div>
                                            <div className="font-semibold text-slate-700 mb-1">
                                              Linked Requirement
                                            </div>
                                            <p className="text-slate-600">
                                              {task.relatedRequirementText}
                                            </p>
                                          </div>
                                        )}
                                        {task.notes && (
                                          <div>
                                            <div className="font-semibold text-slate-700 mb-1">
                                              Execution Notes
                                            </div>
                                            <p className="text-slate-600">{task.notes}</p>
                                          </div>
                                        )}
                                      </div>

                                      <div className="grid md:grid-cols-2 gap-4">
                                        <div>
                                          <div className="font-semibold text-slate-700 mb-1.5">
                                            Required Inputs &amp; Resources (
                                            {(task.requiredInputs || []).length})
                                          </div>
                                          {(task.requiredInputs || []).length === 0 ? (
                                            <p className="text-slate-400">
                                              No external inputs specified.
                                            </p>
                                          ) : (
                                            <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                                              {(task.requiredInputs || []).map((inp, idx) => (
                                                <li key={idx}>{inp}</li>
                                              ))}
                                            </ul>
                                          )}
                                        </div>

                                        <div>
                                          <div className="font-semibold text-slate-700 mb-1.5">
                                            Upstream Dependencies (
                                            {diag?.allUpstream.length || 0})
                                          </div>
                                          {!diag?.allUpstream.length ? (
                                            <p className="text-slate-400">
                                              No upstream task dependencies.
                                            </p>
                                          ) : (
                                            <div className="flex flex-wrap gap-1.5">
                                              {diag.allUpstream.map((up) => (
                                                <button
                                                  key={up.id}
                                                  type="button"
                                                  onClick={() => handleOpenEditModal(up)}
                                                  className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-slate-200 hover:border-[#1E40AF] rounded text-slate-700"
                                                >
                                                  <span>{up.title}</span>
                                                  <span
                                                    className={
                                                      up.status === 'Done'
                                                        ? 'text-[#16A34A] font-medium'
                                                        : 'text-[#D97706] font-medium'
                                                    }
                                                  >
                                                    ({up.status})
                                                  </span>
                                                </button>
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                      </div>

                                      {/* Inline Subtasks */}
                                      <div className="space-y-1.5 pt-2 border-t border-slate-200/70">
                                        <div className="font-semibold text-slate-700">
                                          Subtasks (
                                          {(task.subtasks || []).filter((s) => s.completed).length}/
                                          {(task.subtasks || []).length})
                                        </div>
                                        {(task.subtasks || []).length === 0 ? (
                                          <p className="text-slate-400">
                                            No subtasks added. Use Edit to add subtasks.
                                          </p>
                                        ) : (
                                          <div className="space-y-1">
                                            {(task.subtasks || []).map((sub, sIdx) => (
                                              <label
                                                key={sub.id}
                                                className="flex items-center gap-2 text-slate-700 cursor-pointer"
                                              >
                                                <input
                                                  type="checkbox"
                                                  disabled={busyTaskId === task.id}
                                                  checked={sub.completed}
                                                  onChange={() =>
                                                    handleToggleSubtaskInline(task, sIdx)
                                                  }
                                                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#1E40AF]"
                                                />
                                                <span
                                                  className={
                                                    sub.completed
                                                      ? 'line-through text-slate-400'
                                                      : ''
                                                  }
                                                >
                                                  {sub.title}
                                                </span>
                                              </label>
                                            ))}
                                          </div>
                                        )}
                                      </div>

                                      {/* Inline Acceptance Criteria (Definition of Done) */}
                                      <div className="space-y-2 pt-2 border-t border-slate-200/70">
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="font-semibold text-slate-700">
                                            Definition of Done / Acceptance Criteria ({metCriteria}/
                                            {totalCriteria} met)
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => handleOpenEditModal(task)}
                                            className="text-[#1E40AF] hover:underline font-medium"
                                          >
                                            Edit all criteria
                                          </button>
                                        </div>

                                        {totalCriteria > 0 && (
                                          <div className="space-y-1.5">
                                            {(task.acceptanceCriteria || []).map((ac, cIdx) => (
                                              <div
                                                key={ac.id}
                                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-white border border-slate-200 rounded-md"
                                              >
                                                <label className="flex items-center gap-2 text-slate-800 cursor-pointer flex-1 min-w-[200px]">
                                                  <input
                                                    type="checkbox"
                                                    disabled={busyTaskId === task.id}
                                                    checked={ac.completed}
                                                    onChange={() =>
                                                      handleToggleCriterionInline(
                                                        task,
                                                        cIdx,
                                                        'completed'
                                                      )
                                                    }
                                                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#16A34A]"
                                                  />
                                                  <span
                                                    className={
                                                      ac.completed
                                                        ? 'line-through text-slate-400'
                                                        : ''
                                                    }
                                                  >
                                                    {ac.text}
                                                  </span>
                                                </label>
                                                <button
                                                  type="button"
                                                  disabled={busyTaskId === task.id}
                                                  onClick={() =>
                                                    handleToggleCriterionInline(
                                                      task,
                                                      cIdx,
                                                      'approved'
                                                    )
                                                  }
                                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium whitespace-nowrap shrink-0 ${
                                                    ac.approved
                                                      ? 'bg-emerald-50 text-[#16A34A] border border-emerald-200'
                                                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                                  }`}
                                                >
                                                  <CheckCircle2 className="w-3 h-3" />
                                                  <span>
                                                    {ac.approved ? 'Approved' : 'Approve'}
                                                  </span>
                                                </button>
                                              </div>
                                            ))}
                                          </div>
                                        )}

                                        <div className="flex items-center gap-2 pt-1">
                                          <input
                                            type="text"
                                            value={inlineCriterionDrafts[task.id] || ''}
                                            onChange={(e) =>
                                              setInlineCriterionDrafts((prev) => ({
                                                ...prev,
                                                [task.id]: e.target.value,
                                              }))
                                            }
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter') {
                                                e.preventDefault();
                                                handleAddCriterionInline(task);
                                              }
                                            }}
                                            placeholder="Add measurable acceptance criterion..."
                                            className="flex-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-slate-800 focus:outline-none focus:border-[#1E40AF]"
                                          />
                                          <button
                                            type="button"
                                            disabled={
                                              busyTaskId === task.id ||
                                              !(inlineCriterionDrafts[task.id] || '').trim()
                                            }
                                            onClick={() => handleAddCriterionInline(task)}
                                            className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-40 rounded-md whitespace-nowrap shrink-0"
                                          >
                                            <Plus className="w-3 h-3" />
                                            <span>Add</span>
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </section>
        )}

        {/* VIEW B: TASK BOARD (5 COLUMNS) */}
        {activeView === 'board' && (
          <section className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={boardSearch}
                    onChange={(e) => setBoardSearch(e.target.value)}
                    placeholder="Filter tasks or roles..."
                    className="pl-9 pr-3 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#1E40AF]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      'All',
                      'Client Confirmed',
                      'AI Suggested',
                      'Waiting on Client Info',
                      'Approval Required',
                    ] as BoardCategoryFilter[]
                  ).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setBoardCategory(cat)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        boardCategory === cat
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleOpenCreateModal()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] rounded-lg whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Task</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
              {BOARD_COLUMNS.map((col) => {
                const colTasks = filteredBoardTasks.filter((t) => t.status === col.status);
                return (
                  <div
                    key={col.status}
                    className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3 flex flex-col space-y-3 min-h-[280px]"
                  >
                    <div className="flex items-center justify-between px-1 pt-0.5">
                      <span className={`text-xs font-bold uppercase tracking-wide ${col.accentText}`}>
                        {col.label}
                      </span>
                      <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
                        {colTasks.length}
                      </span>
                    </div>

                    <div className="space-y-2.5 flex-1">
                      {colTasks.length === 0 ? (
                        <div className="p-4 border border-dashed border-slate-200 rounded-lg text-center text-xs text-slate-400">
                          No tasks
                        </div>
                      ) : (
                        colTasks.map((task) => {
                          const diag = diagnostics[task.id];
                          const criteriaList = task.acceptanceCriteria || [];
                          const criteriaMet = criteriaList.filter((c) => c.completed).length;
                          return (
                            <div
                              key={task.id}
                              className="bg-white border border-slate-200 hover:border-slate-300 rounded-lg p-3.5 space-y-2.5 transition-colors"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span
                                  className={`text-[11px] font-semibold ${
                                    task.source === 'Client Confirmed'
                                      ? 'text-[#16A34A]'
                                      : task.source === 'Scope Change Approved'
                                      ? 'text-purple-700'
                                      : 'text-[#1E40AF]'
                                  }`}
                                >
                                  {task.source}
                                </span>
                                <span
                                  className={`text-[11px] font-semibold ${
                                    task.priority === 'High'
                                      ? 'text-[#DC2626]'
                                      : task.priority === 'Medium'
                                      ? 'text-[#D97706]'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {task.priority}
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleOpenEditModal(task)}
                                className="text-left text-sm font-semibold text-slate-900 hover:text-[#1E40AF] leading-snug block w-full"
                              >
                                {task.title}
                              </button>

                              <div className="text-[11px] text-slate-500 space-y-0.5 tabular-nums">
                                <div className="truncate">{task.phase}</div>
                                <div>
                                  Role: {task.assigneeRole || 'Freelancer'} · {task.estimatedDays || 2}d
                                </div>
                                {criteriaList.length > 0 && (
                                  <div>
                                    Criteria: {criteriaMet}/{criteriaList.length} met
                                  </div>
                                )}
                              </div>

                              {diag?.isBlockedByDependency && (
                                <div className="p-2 bg-red-50 border border-red-200 rounded text-[11px] text-red-700 leading-snug">
                                  {diag.blockExplanation}
                                </div>
                              )}
                              {task.status === 'Waiting for Client' && task.waitingForClientReason && (
                                <div className="p-2 bg-amber-50 border border-amber-200 rounded text-[11px] text-amber-800 leading-snug">
                                  {task.waitingForClientReason}
                                </div>
                              )}

                              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5">
                                <select
                                  disabled={busyTaskId === task.id}
                                  value={task.status}
                                  onChange={(e) =>
                                    handleStatusChange(task.id, e.target.value as TaskStatus)
                                  }
                                  className="min-w-0 flex-1 px-2 py-1 text-[11px] font-medium bg-[#F8FAFC] border border-slate-300 rounded text-slate-800"
                                >
                                  <option value="Todo">To Do</option>
                                  <option value="In Progress">In Progress</option>
                                  <option value="Waiting for Client">Waiting for Client</option>
                                  <option value="Blocked">Blocked</option>
                                  <option value="Done">Completed</option>
                                </select>

                                {task.status !== 'Done' && (
                                  <button
                                    type="button"
                                    disabled={busyTaskId === task.id}
                                    onClick={() => handleStatusChange(task.id, 'Done')}
                                    title="Mark Completed"
                                    className="p-1.5 text-[#16A34A] hover:bg-emerald-50 rounded"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={busyTaskId === task.id}
                                  onClick={() => handleDeleteTask(task.id)}
                                  title="Delete task"
                                  className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* VIEW C: TIMELINE & SCHEDULE RECALCULATION */}
        {activeView === 'timeline' && (
          <section className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900">
                    Proposed Schedule &amp; Delay Risk Timeline
                  </h2>
                  <p className="text-xs text-slate-500">
                    Distinguishes{' '}
                    <strong className="text-slate-800">Estimated Proposed Dates</strong> (recalculated automatically from task durations &amp; dependencies) from{' '}
                    <strong className="text-slate-800">
                      Client-Approved Deadline ({activeProject.timelineSummary})
                    </strong>
                    .
                  </p>
                </div>

                {Object.keys(scheduleEdits).length > 0 && (
                  <button
                    type="button"
                    disabled={savingSchedule}
                    onClick={handleSaveScheduleEdits}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
                  >
                    {savingSchedule ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>Save Schedule Changes ({Object.keys(scheduleEdits).length})</span>
                  </button>
                )}
              </div>

              <div className="grid sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-lg tabular-nums">
                  <div className="text-slate-500">Proposed Estimated Span</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-slate-900">
                    Day 0 – Day {timeline.totalEstimatedDays} ({timeline.totalEstimatedDays} days)
                  </div>
                </div>
                <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-lg">
                  <div className="text-slate-500">Stated / Approved Client Deadline</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {activeProject.timelineSummary}
                  </div>
                </div>
                <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-lg tabular-nums">
                  <div className="text-slate-500">Tasks at Delay Risk</div>
                  <div
                    className={`mt-1 font-mono text-lg font-semibold ${
                      timeline.delayedTaskCount > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
                    }`}
                  >
                    {timeline.delayedTaskCount}
                  </div>
                </div>
              </div>

              {timeline.nodes.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  No tasks to schedule yet.
                </p>
              ) : (
                <div className="space-y-3 pt-2">
                  {timeline.nodes.map((node) => {
                    const totalDays = Math.max(1, timeline.totalEstimatedDays);
                    const leftPct = Math.min(95, (node.computedStartDay / totalDays) * 100);
                    const widthPct = Math.max(
                      4,
                      Math.min(100 - leftPct, (node.durationDays / totalDays) * 100)
                    );
                    const barColor =
                      node.task.status === 'Done'
                        ? 'bg-[#16A34A]'
                        : node.isScheduleDelayed || node.task.status === 'Blocked'
                        ? 'bg-[#DC2626]'
                        : node.task.status === 'Waiting for Client'
                        ? 'bg-[#D97706]'
                        : node.task.status === 'In Progress'
                        ? 'bg-[#1E40AF]'
                        : 'bg-slate-600';

                    const currentDuration =
                      scheduleEdits[node.task.id]?.estimatedDays ??
                      (node.task.estimatedDays || 2);
                    const currentOffset =
                      scheduleEdits[node.task.id]?.startDayOffset ??
                      (node.task.startDayOffset || 0);

                    return (
                      <div
                        key={node.task.id}
                        className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-lg space-y-2"
                      >
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <button
                                type="button"
                                onClick={() => handleOpenEditModal(node.task)}
                                className="font-semibold text-slate-900 hover:text-[#1E40AF] text-left"
                              >
                                {node.task.title}
                              </button>
                              <span className="text-slate-400">·</span>
                              <span className="text-slate-500">{node.task.phase}</span>
                              {node.isScheduleDelayed && (
                                <span className="inline-flex items-center gap-1 font-semibold text-[#DC2626]">
                                  <AlertTriangle className="w-3 h-3" />
                                  Delay Risk
                                </span>
                              )}
                            </div>
                            {node.delayReason && (
                              <p className="text-[11px] text-[#DC2626] mt-0.5">
                                {node.delayReason}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-xs shrink-0 tabular-nums">
                            <label className="flex items-center gap-1 text-slate-600">
                              <span>Offset Day:</span>
                              <input
                                type="number"
                                min={0}
                                max={365}
                                value={currentOffset}
                                onChange={(e) => {
                                  const nextOffset = Math.round(
                                    Math.max(0, Number(e.target.value) || 0)
                                  );
                                  setScheduleEdits((prev) => ({
                                    ...prev,
                                    [node.task.id]: {
                                      estimatedDays: currentDuration,
                                      startDayOffset: nextOffset,
                                    },
                                  }));
                                }}
                                className="w-14 px-2 py-1 font-mono bg-white border border-slate-300 rounded text-slate-900"
                              />
                            </label>

                            <label className="flex items-center gap-1 text-slate-600">
                              <span>Duration (d):</span>
                              <input
                                type="number"
                                min={0.5}
                                max={365}
                                step={0.5}
                                value={currentDuration}
                                onChange={(e) => {
                                  const nextDur = Math.max(0.5, Number(e.target.value) || 1);
                                  setScheduleEdits((prev) => ({
                                    ...prev,
                                    [node.task.id]: {
                                      estimatedDays: nextDur,
                                      startDayOffset: currentOffset,
                                    },
                                  }));
                                }}
                                className="w-14 px-2 py-1 font-mono bg-white border border-slate-300 rounded text-slate-900"
                              />
                            </label>

                            <span className="font-mono font-semibold text-slate-800 w-24 text-right">
                              Est. D{node.computedStartDay}–D{node.computedEndDay}
                            </span>
                          </div>
                        </div>

                        <div className="h-3 w-full bg-white border border-slate-200 rounded-full relative overflow-hidden">
                          <div
                            className={`h-full rounded-full ${barColor} transition-all absolute top-0`}
                            style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Milestones Rail */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Project Milestones ({wp.milestones.length})
              </h3>
              {wp.milestones.length === 0 ? (
                <p className="text-xs text-slate-500">No milestones defined yet.</p>
              ) : (
                <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {wp.milestones.map((m) => (
                    <div
                      key={m.id}
                      className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-lg space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{m.title}</span>
                        <span className="text-slate-500 shrink-0">{m.targetTiming}</span>
                      </div>
                      <div className="text-slate-500">Phase: {m.phase}</div>
                      <p className="text-slate-600">Exit criteria: {m.exitCriteria}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* VIEW D: DEPENDENCIES & AUTOMATIC BLOCKING */}
        {activeView === 'dependencies' && (
          <section className="space-y-6">
            {/* Auto-Flagged Blocked Tasks Panel */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900">
                    Blocked &amp; Waiting Dependency Diagnostics ({blockedDiagnosticList.length})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Automatically flags tasks with incomplete upstream dependencies, explains what is blocking them, and identifies tasks ready to unblock.
                  </p>
                </div>

                {readyToUnblockTasks.length > 0 && (
                  <button
                    type="button"
                    onClick={handleUnblockReadyTasks}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#16A34A] hover:bg-emerald-700 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>
                      Unblock {readyToUnblockTasks.length} Ready Task
                      {readyToUnblockTasks.length === 1 ? '' : 's'}
                    </span>
                  </button>
                )}
              </div>

              {blockedDiagnosticList.length === 0 ? (
                <div className="p-5 bg-emerald-50/60 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    No tasks are currently blocked by incomplete upstream tasks or flagged blockers.
                  </span>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {blockedDiagnosticList.map(({ task, diag }) => (
                    <div
                      key={task.id}
                      className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-[#DC2626] flex items-center gap-1">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            {task.status === 'Blocked' ? 'Marked Blocked' : 'Blocked by Upstream'}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="text-slate-500">{task.phase}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(task)}
                          className="text-sm font-semibold text-slate-900 hover:text-[#1E40AF] text-left"
                        >
                          {task.title}
                        </button>
                        <p className="text-xs text-slate-700">{diag.blockExplanation}</p>

                        {diag.incompleteUpstream.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                            <span className="font-semibold text-slate-700">Needs completion first:</span>
                            {diag.incompleteUpstream.map((up) => (
                              <button
                                key={up.id}
                                type="button"
                                onClick={() => handleOpenEditModal(up)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#F8FAFC] border border-slate-300 hover:border-[#1E40AF] rounded text-slate-800"
                              >
                                <span>{up.title}</span>
                                <span className="text-slate-500">({up.status})</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {task.status !== 'Blocked' && diag.isBlockedByDependency && (
                          <button
                            type="button"
                            disabled={busyTaskId === task.id}
                            onClick={() => handleSyncBlockedStatus(task, diag.blockExplanation)}
                            className="px-3 py-1.5 text-xs font-medium text-[#DC2626] bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg whitespace-nowrap"
                          >
                            Sync Status to Blocked
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(task)}
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                        >
                          Manage Task
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Interactive Dependency Map */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Upstream &rarr; Downstream Dependency Chain ({activeTasks.length} tasks)
                </h3>
                <p className="text-xs text-slate-500">
                  Link tasks to upstream prerequisites or inspect downstream impact when a task slips.
                </p>
              </div>

              <div className="divide-y divide-slate-100">
                {activeTasks.map((task) => {
                  const diag = diagnostics[task.id];
                  const eligibleUpstream = activeTasks.filter(
                    (candidate) =>
                      candidate.id !== task.id &&
                      !(task.dependsOnTaskIds || []).includes(candidate.id)
                  );
                  return (
                    <div
                      key={task.id}
                      className="py-4 grid lg:grid-cols-12 gap-4 items-start text-xs"
                    >
                      <div className="lg:col-span-4 space-y-1">
                        <div className="font-semibold text-sm text-slate-900">{task.title}</div>
                        <div className="text-slate-500">
                          {task.phase} · <strong className="text-slate-700">{task.status}</strong>
                        </div>
                      </div>

                      <div className="lg:col-span-4 space-y-1.5">
                        <div className="font-semibold text-slate-700">
                          Depends On (Upstream Prerequisites)
                        </div>
                        {diag?.allUpstream.length ? (
                          <div className="space-y-1">
                            {diag.allUpstream.map((up) => (
                              <div
                                key={up.id}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#F8FAFC] border border-slate-200 rounded"
                              >
                                <span className="truncate">
                                  <span
                                    className={`font-medium ${
                                      up.status === 'Done' ? 'text-[#16A34A]' : 'text-[#D97706]'
                                    }`}
                                  >
                                    [{up.status}]
                                  </span>{' '}
                                  {up.title}
                                </span>
                                <button
                                  type="button"
                                  disabled={busyTaskId === task.id}
                                  onClick={() => handleRemoveDependencyLink(task, up.id)}
                                  className="text-slate-400 hover:text-red-600 shrink-0"
                                  title="Remove dependency"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-slate-400">No upstream tasks</p>
                        )}

                        {eligibleUpstream.length > 0 && (
                          <div className="flex items-center gap-1.5 pt-1">
                            <select
                              value={depDraftTarget[task.id] || ''}
                              onChange={(e) =>
                                setDepDraftTarget((prev) => ({
                                  ...prev,
                                  [task.id]: e.target.value,
                                }))
                              }
                              className="flex-1 min-w-0 px-2 py-1 bg-white border border-slate-300 rounded text-xs"
                            >
                              <option value="">Link upstream task...</option>
                              {eligibleUpstream.map((cand) => (
                                <option key={cand.id} value={cand.id}>
                                  {cand.title} ({cand.status})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={!depDraftTarget[task.id] || busyTaskId === task.id}
                              onClick={() =>
                                handleAddDependencyLink(task, depDraftTarget[task.id])
                              }
                              className="px-2.5 py-1 bg-slate-900 text-white rounded disabled:opacity-40 whitespace-nowrap"
                            >
                              Link
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="lg:col-span-4 space-y-1.5">
                        <div className="font-semibold text-slate-700">
                          Unlocks / Impacts Downstream
                        </div>
                        {diag?.downstreamDependents.length ? (
                          <div className="space-y-1">
                            {diag.downstreamDependents.map((down) => (
                              <div
                                key={down.id}
                                className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#F8FAFC] border border-slate-200 rounded text-slate-800"
                              >
                                <ArrowRight className="w-3 h-3 text-[#1E40AF] shrink-0" />
                                <span className="truncate">{down.title}</span>
                                <span className="text-slate-500 shrink-0">({down.status})</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-slate-400">No downstream tasks depend on this</p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}
      </div>

      <TaskDetailModal
        open={modalOpen}
        task={editingTask}
        phases={wp.phases}
        allTasks={activeTasks}
        defaultPhase={modalDefaultPhase}
        saving={savingModal}
        onClose={() => setModalOpen(false)}
        onSubmit={handleModalSubmit}
      />
    </AppShell>
  );
}
