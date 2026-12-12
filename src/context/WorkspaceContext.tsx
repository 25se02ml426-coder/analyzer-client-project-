import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import {
  listAllRecentActivity,
  listProjectActivity,
  listProjectFeedback,
  listProjects,
  listProjectTasks,
  listScopeVersions,
  getProjectById,
  createProjectTask,
  updateProjectTask,
} from '../lib/firestoreService';
import { sendAssistantMessage } from '../lib/apiClient';
import { computeTaskStats } from '../lib/workflowUtils';
import { generateProjectPlanPdf, type GeneratedPdfResult } from '../lib/pdfExport';
import type {
  ActivityRecord,
  AssistantAction,
  ChatTurn,
  FeedbackItem,
  Project,
  ProjectTask,
  ScopeVersion,
} from '../types/project';

interface WorkspaceContextValue {
  projects: Project[];
  loadingProjects: boolean;
  projectsError: string | null;
  recentActivity: ActivityRecord[];
  activeProject: Project | null;
  activeTasks: ProjectTask[];
  activeFeedback: FeedbackItem[];
  activeScopeVersions: ScopeVersion[];
  activeActivity: ActivityRecord[];
  loadingActiveProject: boolean;
  refreshProjects: () => Promise<void>;
  loadProjectDetail: (projectId: string) => Promise<Project | null>;
  assistantOpen: boolean;
  setAssistantOpen: (open: boolean) => void;
  chatHistory: ChatTurn[];
  assistantBusy: boolean;
  lastGeneratedPdf: { projectId: string; pdf: GeneratedPdfResult } | null;
  sendAssistantCommand: (message: string) => Promise<void>;
  confirmAssistantTask: (turnId: string, action: AssistantAction) => Promise<void>;
  confirmAssistantTaskUpdate: (
    turnId: string,
    action: AssistantAction,
    alsoBlockDownstream: boolean
  ) => Promise<void>;
  dismissAssistantAction: (turnId: string) => void;
  triggerPdfForProject: (project: Project, tasks?: ProjectTask[]) => GeneratedPdfResult;
  clearChat: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useAuth();
  const navigate = useNavigate();

  const [projects, setProjects] = useState<Project[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [recentActivity, setRecentActivity] = useState<ActivityRecord[]>([]);

  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [activeTasks, setActiveTasks] = useState<ProjectTask[]>([]);
  const [activeFeedback, setActiveFeedback] = useState<FeedbackItem[]>([]);
  const [activeScopeVersions, setActiveScopeVersions] = useState<ScopeVersion[]>([]);
  const [activeActivity, setActiveActivity] = useState<ActivityRecord[]>([]);
  const [loadingActiveProject, setLoadingActiveProject] = useState(false);

  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [lastGeneratedPdf, setLastGeneratedPdf] = useState<{
    projectId: string;
    pdf: GeneratedPdfResult;
  } | null>(null);

  const [chatHistory, setChatHistory] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Ask me about missing project details, explain your workflow, report task blockers, compare new client feedback against approved scope, export a project PDF, or tell me which page or project to open.',
      createdAt: new Date().toISOString(),
    },
  ]);

  const refreshProjects = useCallback(async () => {
    if (!authReady || !user) {
      setProjects([]);
      setRecentActivity([]);
      return;
    }
    setLoadingProjects(true);
    setProjectsError(null);
    try {
      const list = await listProjects(user.uid);
      const enrichedList = await Promise.all(
        list.map(async (proj) => {
          if (proj.taskStats) return proj;
          try {
            const tasks = await listProjectTasks(proj.id, user.uid);
            return { ...proj, taskStats: computeTaskStats(tasks) };
          } catch {
            return proj;
          }
        })
      );
      setProjects(enrichedList);
      if (enrichedList.length > 0) {
        const act = await listAllRecentActivity(enrichedList, user.uid);
        setRecentActivity(act);
      } else {
        setRecentActivity([]);
      }
    } catch (err: any) {
      setProjectsError(err?.message || 'Failed to load projects.');
    } finally {
      setLoadingProjects(false);
    }
  }, [authReady, user]);

  useEffect(() => {
    refreshProjects();
  }, [refreshProjects]);

  const loadProjectDetail = useCallback(
    async (projectId: string): Promise<Project | null> => {
      if (!authReady || !user || !projectId) return null;
      setLoadingActiveProject(true);
      try {
        const proj = await getProjectById(projectId);
        if (!proj || proj.ownerId !== user.uid) {
          setActiveProject(null);
          return null;
        }
        const [tasks, feedback, versions, activity] = await Promise.all([
          listProjectTasks(projectId, user.uid),
          listProjectFeedback(projectId, user.uid),
          listScopeVersions(projectId, user.uid),
          listProjectActivity(projectId, user.uid),
        ]);
        setActiveProject(proj);
        setActiveTasks(tasks);
        setActiveFeedback(feedback);
        setActiveScopeVersions(versions);
        setActiveActivity(activity);
        return proj;
      } finally {
        setLoadingActiveProject(false);
      }
    },
    [authReady, user]
  );

  const triggerPdfForProject = useCallback(
    (project: Project, tasks?: ProjectTask[]): GeneratedPdfResult => {
      const pdf = generateProjectPlanPdf(project, tasks ?? activeTasks);
      setLastGeneratedPdf({ projectId: project.id, pdf });
      return pdf;
    },
    [activeTasks]
  );

  const executeAssistantAction = useCallback(
    async (action: AssistantAction): Promise<{ executed: boolean; statusText?: string }> => {
      if (!action || action.type === 'none') {
        return { executed: false };
      }

      const targetProjectId = action.projectId || activeProject?.id;
      const hasAuthorizedProject = (pid?: string) =>
        Boolean(pid && projects.some((p) => p.id === pid));

      switch (action.type) {
        case 'navigate_to_page': {
          const page = action.page || 'dashboard';
          if (page === 'dashboard') navigate('/dashboard');
          else if (page === 'projects') navigate('/projects');
          else if (page === 'new-project') navigate('/new-project');
          else if (page === 'assistant') navigate('/assistant');
          else if (page === 'settings') navigate('/settings');
          else if (targetProjectId && hasAuthorizedProject(targetProjectId)) {
            if (page === 'project-details') navigate(`/projects/${targetProjectId}`);
            else if (page === 'workflow') navigate(`/projects/${targetProjectId}/workflow`);
            else if (page === 'feedback') navigate(`/projects/${targetProjectId}/feedback`);
            else if (page === 'history') navigate(`/projects/${targetProjectId}/history`);
            else if (page === 'export') navigate(`/projects/${targetProjectId}/export`);
          } else {
            navigate('/projects');
            return {
              executed: true,
              statusText: 'Opened Projects list (select an authorized project first).',
            };
          }
          return { executed: true, statusText: `Navigated to ${page}.` };
        }

        case 'open_project': {
          if (!targetProjectId || !hasAuthorizedProject(targetProjectId)) {
            return {
              executed: false,
              statusText: 'Permission denied or project not found in your workspace.',
            };
          }
          const loaded = await loadProjectDetail(targetProjectId);
          if (!loaded) {
            return {
              executed: false,
              statusText: 'Could not open project — access verification failed.',
            };
          }
          const sub = action.page;
          if (sub === 'workflow') navigate(`/projects/${targetProjectId}/workflow`);
          else if (sub === 'feedback') navigate(`/projects/${targetProjectId}/feedback`);
          else if (sub === 'history') navigate(`/projects/${targetProjectId}/history`);
          else if (sub === 'export') navigate(`/projects/${targetProjectId}/export`);
          else navigate(`/projects/${targetProjectId}`);
          return {
            executed: true,
            statusText: `Opened ${loaded.title}.`,
          };
        }

        case 'show_pending_questions': {
          if (!targetProjectId || !hasAuthorizedProject(targetProjectId)) {
            return {
              executed: false,
              statusText: 'Please open or specify an authorized project first.',
            };
          }
          const loaded = await loadProjectDetail(targetProjectId);
          if (!loaded) {
            return { executed: false, statusText: 'Project not accessible.' };
          }
          navigate(`/projects/${targetProjectId}?tab=questions`);
          return { executed: true, statusText: 'Displayed pending clarification questions.' };
        }

        case 'show_pending_requirements': {
          if (!targetProjectId || !hasAuthorizedProject(targetProjectId)) {
            return {
              executed: false,
              statusText: 'Please open or specify an authorized project first.',
            };
          }
          const loaded = await loadProjectDetail(targetProjectId);
          if (!loaded) {
            return { executed: false, statusText: 'Project not accessible.' };
          }
          navigate(`/projects/${targetProjectId}?tab=requirements&filter=pending`);
          return {
            executed: true,
            statusText: `Opened pending & unclear requirements for ${loaded.title}.`,
          };
        }

        case 'analyse_requirements': {
          if (action.rawText) {
            navigate('/new-project', { state: { prefillText: action.rawText, autoRun: true } });
            return { executed: true, statusText: 'Opened Requirement Analyzer with your brief.' };
          }
          navigate(targetProjectId ? `/new-project?projectId=${targetProjectId}` : '/new-project');
          return { executed: true, statusText: 'Opened Requirement Analyzer.' };
        }

        case 'analyse_feedback':
        case 'compare_scope': {
          if (!targetProjectId || !hasAuthorizedProject(targetProjectId)) {
            return {
              executed: false,
              statusText: 'Select an authorized project before analysing feedback.',
            };
          }
          const loaded = await loadProjectDetail(targetProjectId);
          if (!loaded) {
            return { executed: false, statusText: 'Project not accessible.' };
          }
          navigate(`/projects/${targetProjectId}/feedback`, {
            state: action.feedbackText
              ? { prefillFeedback: action.feedbackText, autoAnalyze: true }
              : undefined,
          });
          return {
            executed: true,
            statusText: action.feedbackText
              ? 'Opened Feedback & Scope Comparison and started analysis.'
              : 'Opened Feedback & Scope Comparison.',
          };
        }

        case 'generate_project_pdf': {
          if (!targetProjectId || !hasAuthorizedProject(targetProjectId)) {
            return {
              executed: false,
              statusText: 'Select an authorized project before exporting a PDF.',
            };
          }
          let targetProj = activeProject?.id === targetProjectId ? activeProject : null;
          let targetTasks = activeProject?.id === targetProjectId ? activeTasks : [];
          if (!targetProj) {
            targetProj = await loadProjectDetail(targetProjectId);
            if (targetProj && user) {
              targetTasks = await listProjectTasks(targetProj.id, user.uid);
            }
          }
          if (!targetProj) return { executed: false, statusText: 'Project not found or not authorized.' };
          try {
            const pdf = triggerPdfForProject(targetProj, targetTasks);
            pdf.download();
            navigate(`/projects/${targetProj.id}/export`);
            return {
              executed: true,
              statusText: `Generated and downloaded ${pdf.fileName}.`,
            };
          } catch (err: any) {
            return {
              executed: false,
              statusText: `PDF generation failed: ${err?.message || 'Unknown error'}`,
            };
          }
        }

        case 'create_task':
        case 'propose_task_update': {
          // Mutating action: never auto-execute without explicit user confirmation
          return { executed: false };
        }

        default:
          return { executed: false };
      }
    },
    [activeProject, activeTasks, loadProjectDetail, navigate, projects, triggerPdfForProject, user]
  );

  const sendAssistantCommand = async (message: string) => {
    if (!user || !message.trim()) return;
    const userTurn: ChatTurn = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: message.trim(),
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...chatHistory, userTurn];
    setChatHistory(nextHistory);
    setAssistantBusy(true);

    try {
      const projectsSummary = projects.map((p) => ({
        id: p.id,
        title: p.title,
        clientName: p.clientName,
        status: p.status,
        pendingQuestionsCount: p.pendingQuestionsCount,
        unresolvedFeedbackCount: p.unresolvedFeedbackCount,
        budgetSummary: p.budgetSummary,
        timelineSummary: p.timelineSummary,
      }));

      const activeProjectContext = activeProject
        ? {
            project: activeProject,
            tasks: activeTasks,
            feedback: activeFeedback,
          }
        : null;

      const res = await sendAssistantMessage({
        message: message.trim(),
        history: nextHistory,
        activeProjectId: activeProject?.id,
        projectsSummary,
        activeProjectContext,
      });

      const outcome = await executeAssistantAction(res.action);

      const assistantTurn: ChatTurn = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        action: res.action,
        actionExecuted: outcome.executed,
        actionStatusText: outcome.statusText,
        createdAt: new Date().toISOString(),
      };
      setChatHistory((prev) => [...prev, assistantTurn]);
    } catch (err: any) {
      setChatHistory((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content:
            err?.message ||
            'I encountered an error processing that request. Please verify your connection and try again.',
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setAssistantBusy(false);
    }
  };

  const confirmAssistantTask = async (turnId: string, action: AssistantAction) => {
    if (!user || !action.projectId || !action.taskDraft) return;
    const targetProj =
      projects.find((p) => p.id === action.projectId) ||
      (activeProject?.id === action.projectId ? activeProject : null);
    if (!targetProj || targetProj.ownerId !== user.uid) {
      setChatHistory((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                actionExecuted: false,
                actionStatusText: 'Permission denied: cannot save task to this project.',
              }
            : t
        )
      );
      return;
    }

    try {
      await createProjectTask({
        ownerId: user.uid,
        projectId: targetProj.id,
        projectTitle: targetProj.title,
        title: action.taskDraft.title,
        description: action.taskDraft.description,
        phase: action.taskDraft.phase,
        source: 'Manual',
        priority: action.taskDraft.priority,
      });

      await loadProjectDetail(targetProj.id);
      await refreshProjects();
      setChatHistory((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                actionExecuted: true,
                actionStatusText: `Saved task "${action.taskDraft?.title}" to ${targetProj.title}.`,
              }
            : t
        )
      );
    } catch (err: any) {
      const msg = err?.message || 'Database write failed.';
      setChatHistory((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                actionExecuted: false,
                actionStatusText: `Failed to save task: ${msg}`,
              }
            : t
        )
      );
    }
  };

  const confirmAssistantTaskUpdate = async (
    turnId: string,
    action: AssistantAction,
    alsoBlockDownstream: boolean
  ) => {
    const proposal = action.taskUpdateProposal;
    if (!user || !proposal?.projectId || !proposal?.taskId) return;
    const targetProj =
      projects.find((p) => p.id === proposal.projectId) ||
      (activeProject?.id === proposal.projectId ? activeProject : null);
    if (!targetProj || targetProj.ownerId !== user.uid) {
      setChatHistory((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                actionExecuted: false,
                actionStatusText: 'Permission denied: cannot update tasks on this project.',
              }
            : t
        )
      );
      return;
    }

    try {
      await updateProjectTask(
        targetProj.id,
        proposal.taskId,
        {
          status: proposal.suggestedStatus,
          waitingForClientReason:
            proposal.suggestedStatus === 'Waiting for Client'
              ? proposal.reason
              : undefined,
          blockerReason:
            proposal.suggestedStatus === 'Blocked' ? proposal.reason : undefined,
        },
        user.uid
      );

      let blockedCount = 0;
      if (alsoBlockDownstream && proposal.affectedDownstreamTasks.length > 0) {
        for (const dt of proposal.affectedDownstreamTasks) {
          if (dt.currentStatus === 'Done') continue;
          await updateProjectTask(
            targetProj.id,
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

      await loadProjectDetail(targetProj.id);
      await refreshProjects();
      setChatHistory((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                actionExecuted: true,
                actionStatusText: `Updated "${proposal.taskTitle}" to ${proposal.suggestedStatus}${
                  blockedCount > 0
                    ? ` and flagged ${blockedCount} downstream task${blockedCount === 1 ? '' : 's'} as Blocked`
                    : ''
                }.`,
              }
            : t
        )
      );
    } catch (err: any) {
      const msg = err?.message || 'Database write failed.';
      setChatHistory((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                actionExecuted: false,
                actionStatusText: `Failed to update task: ${msg}`,
              }
            : t
        )
      );
    }
  };

  const dismissAssistantAction = (turnId: string) => {
    setChatHistory((prev) =>
      prev.map((t) =>
        t.id === turnId
          ? {
              ...t,
              actionExecuted: true,
              actionStatusText: 'Proposed change cancelled. No changes were saved.',
            }
          : t
      )
    );
  };

  const clearChat = () => {
    setChatHistory([
      {
        id: `welcome_${Date.now()}`,
        role: 'assistant',
        content: 'Conversation cleared. How can I help with your projects?',
        createdAt: new Date().toISOString(),
      },
    ]);
  };

  return (
    <WorkspaceContext.Provider
      value={{
        projects,
        loadingProjects,
        projectsError,
        recentActivity,
        activeProject,
        activeTasks,
        activeFeedback,
        activeScopeVersions,
        activeActivity,
        loadingActiveProject,
        refreshProjects,
        loadProjectDetail,
        assistantOpen,
        setAssistantOpen,
        chatHistory,
        assistantBusy,
        lastGeneratedPdf,
        sendAssistantCommand,
        confirmAssistantTask,
        confirmAssistantTaskUpdate,
        dismissAssistantAction,
        triggerPdfForProject,
        clearChat,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider.');
  }
  return ctx;
}
