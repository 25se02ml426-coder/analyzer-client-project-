import type { ProjectAnalysisApiResponse } from './apiClient';
import { computeTaskStats } from './workflowUtils';
import type {
  ActivityRecord,
  ClientApprovalStatus,
  ClientSubmission,
  FeedbackAnalysis,
  FeedbackApprovalStatus,
  FeedbackItem,
  FeedbackPortal,
  Project,
  ProjectStatus,
  ProjectTask,
  ProjectTaskStats,
  ScopeVersion,
  SourceChannel,
  SuggestedTaskInput,
  TaskAcceptanceCriterion,
  TaskPriority,
  TaskSource,
  TaskStatus,
  TaskSubtask,
  UserProfile,
} from '../types/project';

export const GUEST_WORKSPACE_UID = 'guest_workspace';
const STORAGE_KEY = 'briefready_local_workspace_v1';

interface LocalWorkspaceData {
  users: Record<string, UserProfile>;
  projects: Record<string, Project>;
  tasks: Record<string, ProjectTask[]>;
  feedback: Record<string, FeedbackItem[]>;
  scopeVersions: Record<string, ScopeVersion[]>;
  activity: Record<string, ActivityRecord[]>;
  portals: Record<string, FeedbackPortal>;
  portalSecrets: Record<string, string>;
  portalSubmissions: Record<string, ClientSubmission[]>;
}

function emptyStore(): LocalWorkspaceData {
  return {
    users: {},
    projects: {},
    tasks: {},
    feedback: {},
    scopeVersions: {},
    activity: {},
    portals: {},
    portalSecrets: {},
    portalSubmissions: {},
  };
}

function readStore(): LocalWorkspaceData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<LocalWorkspaceData>;
    return {
      users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
      projects: parsed.projects && typeof parsed.projects === 'object' ? parsed.projects : {},
      tasks: parsed.tasks && typeof parsed.tasks === 'object' ? parsed.tasks : {},
      feedback: parsed.feedback && typeof parsed.feedback === 'object' ? parsed.feedback : {},
      scopeVersions:
        parsed.scopeVersions && typeof parsed.scopeVersions === 'object' ? parsed.scopeVersions : {},
      activity: parsed.activity && typeof parsed.activity === 'object' ? parsed.activity : {},
      portals: parsed.portals && typeof parsed.portals === 'object' ? parsed.portals : {},
      portalSecrets:
        parsed.portalSecrets && typeof parsed.portalSecrets === 'object' ? parsed.portalSecrets : {},
      portalSubmissions:
        parsed.portalSubmissions && typeof parsed.portalSubmissions === 'object'
          ? parsed.portalSubmissions
          : {},
    };
  } catch {
    return emptyStore();
  }
}

function writeStore(data: LocalWorkspaceData): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (err) {
    console.error('Failed to persist workspace to localStorage:', err);
    throw new Error('Browser storage limit reached. Please remove old projects or clear unused data.');
  }
}

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function generateAccessCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

async function sha256HexLocal(text: string): Promise<string> {
  const normalized = text.trim().toLowerCase().replace(/\s+/g, ' ');
  const bytes = new TextEncoder().encode(normalized);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function buildLocalRichTasks(
  suggestedTasks: SuggestedTaskInput[],
  ownerId: string,
  projectId: string
): ProjectTask[] {
  const sliced = suggestedTasks.slice(0, 30);
  const keyToId = new Map<string, string>();
  const assignedIds: string[] = sliced.map((t, idx) => {
    const id = generateId('task');
    const key = t.taskKey || `task_${idx + 1}`;
    keyToId.set(key, id);
    keyToId.set(t.title.trim().toLowerCase(), id);
    return id;
  });

  const now = new Date().toISOString();
  return sliced.map((task, idx) => {
    const taskId = assignedIds[idx];
    const resolvedDeps: string[] = [];
    for (const rawKey of task.dependsOnKeys || []) {
      const foundId = keyToId.get(rawKey) || keyToId.get(rawKey.trim().toLowerCase());
      if (foundId && foundId !== taskId && !resolvedDeps.includes(foundId)) {
        resolvedDeps.push(foundId);
      }
    }

    const subtasks: TaskSubtask[] = (task.subtasks || []).slice(0, 20).map((s, sIdx) => ({
      id: `sub_${idx + 1}_${sIdx + 1}`,
      title: String(s).slice(0, 200),
      completed: false,
    }));

    const acceptanceCriteria: TaskAcceptanceCriterion[] = (task.acceptanceCriteria || [])
      .slice(0, 20)
      .map((c, cIdx) => ({
        id: `ac_${idx + 1}_${cIdx + 1}`,
        text: String(c).slice(0, 240),
        approved: task.source === 'Client Confirmed',
        completed: false,
      }));

    const status: TaskStatus = task.initialStatus || 'Todo';
    const approvalRequired = Boolean(task.approvalRequired);
    const clientApprovalStatus: ClientApprovalStatus = approvalRequired
      ? 'Pending Client Approval'
      : 'Not Required';
    const estimatedDays =
      typeof task.estimatedDays === 'number' && task.estimatedDays > 0
        ? Math.min(365, task.estimatedDays)
        : 2;

    return {
      id: taskId,
      ownerId,
      projectId,
      title: (task.title.trim() || 'Project Task').slice(0, 240),
      description: (task.description || '').trim().slice(0, 2000),
      phase: ((task.phase || '').trim() || 'Discovery').slice(0, 120),
      status,
      source: task.source,
      priority: task.priority,
      dependencyNote: (task.dependencyNote || '').slice(0, 500),
      subtasks,
      requiredInputs: (task.requiredInputs || []).slice(0, 20).map((x) => String(x).slice(0, 200)),
      dependsOnTaskIds: resolvedDeps.slice(0, 20),
      estimatedDays,
      durationNote: (
        task.durationNote || `Est. ${estimatedDays} day${estimatedDays === 1 ? '' : 's'}`
      ).slice(0, 200),
      startDayOffset: 0,
      assigneeRole: (task.assigneeRole || 'Freelancer').slice(0, 120),
      acceptanceCriteria,
      approvalRequired,
      clientApprovalStatus,
      waitingForClientReason: (task.waitingForClientReason || '').slice(0, 500),
      blockerReason: (task.blockerReason || '').slice(0, 500),
      notes: '',
      relatedRequirementText: (task.relatedRequirementText || '').slice(0, 500),
      createdAt: now,
      updatedAt: now,
    };
  });
}

function appendLocalActivity(
  store: LocalWorkspaceData,
  entry: Omit<ActivityRecord, 'id' | 'createdAt'>
): void {
  const list = store.activity[entry.projectId] || [];
  list.unshift({
    ...entry,
    id: generateId('act'),
    createdAt: new Date().toISOString(),
  });
  store.activity[entry.projectId] = list.slice(0, 100);
}

function syncLocalTaskStats(store: LocalWorkspaceData, projectId: string): ProjectTaskStats {
  const tasks = store.tasks[projectId] || [];
  const stats = computeTaskStats(tasks);
  if (store.projects[projectId]) {
    store.projects[projectId] = {
      ...store.projects[projectId],
      taskStats: stats,
      updatedAt: new Date().toISOString(),
    };
  }
  return stats;
}

export function ensureLocalUserProfile(
  uid = GUEST_WORKSPACE_UID,
  displayName = 'Freelancer',
  email = 'Instant Workspace'
): UserProfile {
  const store = readStore();
  if (store.users[uid]) {
    return store.users[uid];
  }
  const now = new Date().toISOString();
  const profile: UserProfile = {
    uid,
    displayName: displayName.slice(0, 120) || 'Freelancer',
    email: email.slice(0, 200) || 'Instant Workspace',
    role: 'freelancer',
    companyName: '',
    defaultCurrency: 'USD',
    defaultHourlyRate: 0,
    createdAt: now,
    updatedAt: now,
  };
  store.users[uid] = profile;
  writeStore(store);
  return profile;
}

export function updateLocalUserProfileSettings(
  uid: string,
  updates: {
    displayName: string;
    companyName: string;
    defaultCurrency: string;
    defaultHourlyRate: number;
  }
): UserProfile {
  const store = readStore();
  const existing = store.users[uid] || ensureLocalUserProfile(uid);
  const next: UserProfile = {
    ...existing,
    displayName: updates.displayName.trim().slice(0, 120) || 'Freelancer',
    companyName: updates.companyName.trim().slice(0, 120),
    defaultCurrency: updates.defaultCurrency.trim().slice(0, 10) || 'USD',
    defaultHourlyRate: Math.max(0, Math.min(100000, Number(updates.defaultHourlyRate) || 0)),
    updatedAt: new Date().toISOString(),
  };
  store.users[uid] = next;
  writeStore(store);
  return next;
}

export function listLocalProjects(ownerId: string): Project[] {
  const store = readStore();
  return Object.values(store.projects)
    .filter((p) => p.ownerId === ownerId)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, 50);
}

export function getLocalProjectById(projectId: string): Project | null {
  const store = readStore();
  return store.projects[projectId] || null;
}

export function createLocalProjectFromAnalysis(params: {
  ownerId: string;
  ownerName: string;
  sourceChannel: SourceChannel;
  originalRequest: string;
  uploadedFileName?: string;
  analysis: ProjectAnalysisApiResponse;
}): Project {
  const store = readStore();
  const projectId = generateId('proj');
  const now = new Date().toISOString();

  const pendingQuestionsCount =
    params.analysis.clarificationQuestions.filter((q) => !q.answered).length +
    params.analysis.missingInformation.filter((m) => m.status === 'Pending').length;

  const tasks = buildLocalRichTasks(params.analysis.suggestedTasks, params.ownerId, projectId);
  const taskStats = computeTaskStats(tasks);

  const project: Project = {
    id: projectId,
    ownerId: params.ownerId,
    title: params.analysis.title.slice(0, 200),
    clientName: params.analysis.clientName.slice(0, 120),
    sourceChannel: params.sourceChannel,
    status: 'In Review',
    originalRequest: params.originalRequest.slice(0, 40000),
    uploadedFileName: params.uploadedFileName ? params.uploadedFileName.slice(0, 255) : undefined,
    summary: params.analysis.summary.slice(0, 5000),
    budgetSummary: params.analysis.budgetSummary.slice(0, 500),
    timelineSummary: params.analysis.timelineSummary.slice(0, 500),
    currentScopeVersion: 1,
    pendingQuestionsCount,
    unresolvedFeedbackCount: 0,
    deliverablesCount: params.analysis.deliverables.length,
    taskStats,
    confirmedRequirements: params.analysis.confirmedRequirements,
    unclearRequirements: params.analysis.unclearRequirements,
    missingInformation: params.analysis.missingInformation,
    contradictions: params.analysis.contradictions,
    clarificationQuestions: params.analysis.clarificationQuestions,
    deliverables: params.analysis.deliverables,
    responsibilities: params.analysis.responsibilities,
    acceptanceCriteria: params.analysis.acceptanceCriteria || [],
    workflowPlan: params.analysis.workflowPlan,
    createdAt: now,
    updatedAt: now,
  };

  store.projects[projectId] = project;
  store.tasks[projectId] = tasks;
  store.feedback[projectId] = [];
  store.scopeVersions[projectId] = [
    {
      id: generateId('ver'),
      ownerId: params.ownerId,
      projectId,
      versionNumber: 1,
      changeSummary: 'Initial AI-extracted brief and baseline workflow generated.',
      reason: `Analysed from ${params.sourceChannel} client request.`,
      approvedBy: (params.ownerName || 'Freelancer').trim().slice(0, 120) || 'Freelancer',
      snapshot: {
        summary: params.analysis.summary,
        budgetSummary: params.analysis.budgetSummary,
        timelineSummary: params.analysis.timelineSummary,
        deliverables: params.analysis.deliverables,
        confirmedRequirements: params.analysis.confirmedRequirements,
        workflowOverview: params.analysis.workflowPlan.overview,
      },
      createdAt: now,
    },
  ];

  appendLocalActivity(store, {
    ownerId: params.ownerId,
    projectId,
    projectTitle: (params.analysis.title.trim() || 'Untitled Client Project').slice(0, 200),
    actionType: 'Project Analysed',
    summary: `Extracted ${params.analysis.confirmedRequirements.length} confirmed requirements, ${params.analysis.unclearRequirements.length} unclear phrases, and ${params.analysis.missingInformation.length} missing items.`,
  });

  writeStore(store);
  return project;
}

export function reanalyseLocalExistingProject(params: {
  project: Project;
  ownerName: string;
  sourceChannel: SourceChannel;
  originalRequest: string;
  uploadedFileName?: string;
  analysis: ProjectAnalysisApiResponse;
  preserveApprovedDeliverables?: boolean;
  reasonNote?: string;
}): Project {
  const store = readStore();
  const current = store.projects[params.project.id] || params.project;
  const nextVersion = current.currentScopeVersion + 1;
  const now = new Date().toISOString();

  let mergedDeliverables = params.analysis.deliverables;
  if (params.preserveApprovedDeliverables) {
    const existingApproved = current.deliverables.filter(
      (d) => d.confirmed || d.source === 'Scope Change Approved'
    );
    const seenTitles = new Set(mergedDeliverables.map((d) => d.title.trim().toLowerCase()));
    const extras = existingApproved.filter((d) => !seenTitles.has(d.title.trim().toLowerCase()));
    mergedDeliverables = [...mergedDeliverables, ...extras].slice(0, 60);
  }

  const pendingQuestionsCount =
    params.analysis.clarificationQuestions.filter((q) => !q.answered).length +
    params.analysis.missingInformation.filter((m) => m.status === 'Pending').length;

  const nextTitle = (params.analysis.title.trim() || current.title).slice(0, 200);
  const nextClient = (params.analysis.clientName.trim() || current.clientName).slice(0, 120);

  const existingTasks = store.tasks[current.id] || [];
  const existingTitles = new Set(existingTasks.map((t) => t.title.trim().toLowerCase()));
  const newSuggested = params.analysis.suggestedTasks
    .slice(0, 25)
    .filter((t) => !existingTitles.has((t.title.trim() || 'Project Task').toLowerCase()));
  const newTasks = buildLocalRichTasks(newSuggested, current.ownerId, current.id);
  const combinedTasks = [...existingTasks, ...newTasks];

  const updated: Project = {
    ...current,
    title: nextTitle,
    clientName: nextClient,
    sourceChannel: params.sourceChannel,
    status: 'In Review',
    originalRequest: params.originalRequest.slice(0, 40000),
    uploadedFileName: params.uploadedFileName
      ? params.uploadedFileName.slice(0, 255)
      : current.uploadedFileName,
    summary: params.analysis.summary.slice(0, 5000),
    budgetSummary: params.analysis.budgetSummary.slice(0, 500),
    timelineSummary: params.analysis.timelineSummary.slice(0, 500),
    currentScopeVersion: nextVersion,
    pendingQuestionsCount,
    deliverablesCount: mergedDeliverables.length,
    confirmedRequirements: params.analysis.confirmedRequirements,
    unclearRequirements: params.analysis.unclearRequirements,
    missingInformation: params.analysis.missingInformation,
    contradictions: params.analysis.contradictions,
    clarificationQuestions: params.analysis.clarificationQuestions,
    deliverables: mergedDeliverables,
    responsibilities: params.analysis.responsibilities,
    acceptanceCriteria: params.analysis.acceptanceCriteria || [],
    workflowPlan: params.analysis.workflowPlan,
    taskStats: computeTaskStats(combinedTasks),
    updatedAt: now,
  };

  store.projects[current.id] = updated;
  store.tasks[current.id] = combinedTasks;

  const versions = store.scopeVersions[current.id] || [];
  versions.unshift({
    id: generateId('ver'),
    ownerId: current.ownerId,
    projectId: current.id,
    versionNumber: nextVersion,
    changeSummary: `Re-analysed project brief against updated client request (v${nextVersion}).`,
    reason:
      (params.reasonNote || '').trim().slice(0, 900) ||
      `Re-analysed from ${params.sourceChannel} while preserving v${current.currentScopeVersion} in history.`,
    approvedBy: (params.ownerName || 'Freelancer').trim().slice(0, 120) || 'Freelancer',
    snapshot: {
      summary: params.analysis.summary,
      budgetSummary: params.analysis.budgetSummary,
      timelineSummary: params.analysis.timelineSummary,
      deliverables: mergedDeliverables,
      confirmedRequirements: params.analysis.confirmedRequirements,
      workflowOverview: params.analysis.workflowPlan.overview,
    },
    createdAt: now,
  });
  store.scopeVersions[current.id] = versions;

  appendLocalActivity(store, {
    ownerId: current.ownerId,
    projectId: current.id,
    projectTitle: nextTitle,
    actionType: 'Project Re-analysed',
    summary: `Re-analysed brief as Scope v${nextVersion}: ${params.analysis.confirmedRequirements.length} confirmed requirements, ${params.analysis.unclearRequirements.length} unclear phrases, ${params.analysis.missingInformation.length} missing items.`,
  });

  writeStore(store);
  return updated;
}

export function applyLocalGeneratedWorkflowToProject(params: {
  project: Project;
  workflowPlan: Project['workflowPlan'];
  suggestedTasks: SuggestedTaskInput[];
  replaceExistingTasks: boolean;
}): void {
  const store = readStore();
  const current = store.projects[params.project.id] || params.project;
  const existingTasks = store.tasks[current.id] || [];

  let resultingTasks: ProjectTask[] = [];
  if (params.replaceExistingTasks) {
    resultingTasks = buildLocalRichTasks(params.suggestedTasks, current.ownerId, current.id);
  } else {
    const existingTitles = new Set(existingTasks.map((t) => t.title.trim().toLowerCase()));
    const filteredNew = params.suggestedTasks.filter(
      (t) => !existingTitles.has(t.title.trim().toLowerCase())
    );
    const added = buildLocalRichTasks(filteredNew, current.ownerId, current.id);
    resultingTasks = [...existingTasks, ...added];
  }

  store.tasks[current.id] = resultingTasks;
  store.projects[current.id] = {
    ...current,
    workflowPlan: params.workflowPlan,
    taskStats: computeTaskStats(resultingTasks),
    updatedAt: new Date().toISOString(),
  };

  appendLocalActivity(store, {
    ownerId: current.ownerId,
    projectId: current.id,
    projectTitle: current.title,
    actionType: 'Execution Workflow Generated',
    summary: `${
      params.replaceExistingTasks ? 'Replaced tasks with' : 'Merged'
    } ${resultingTasks.length} dependency-linked execution tasks across ${
      params.workflowPlan.phases.length
    } phases.`,
  });

  writeStore(store);
}

export function updateLocalProjectRequirementsAndMeta(
  project: Project,
  updates: Partial<
    Pick<
      Project,
      | 'title'
      | 'clientName'
      | 'summary'
      | 'budgetSummary'
      | 'timelineSummary'
      | 'confirmedRequirements'
      | 'unclearRequirements'
      | 'missingInformation'
      | 'contradictions'
      | 'clarificationQuestions'
      | 'deliverables'
      | 'responsibilities'
      | 'acceptanceCriteria'
      | 'status'
    >
  >,
  activitySummary?: string
): void {
  const store = readStore();
  const current = store.projects[project.id] || project;
  const nextQuestions = updates.clarificationQuestions ?? current.clarificationQuestions;
  const nextMissing = updates.missingInformation ?? current.missingInformation;
  const nextDeliverables = updates.deliverables ?? current.deliverables;

  const pendingQuestionsCount =
    nextQuestions.filter((q) => !q.answered).length +
    nextMissing.filter((m) => m.status === 'Pending').length;

  store.projects[project.id] = {
    ...current,
    ...updates,
    pendingQuestionsCount,
    deliverablesCount: nextDeliverables.length,
    updatedAt: new Date().toISOString(),
  };

  if (activitySummary) {
    appendLocalActivity(store, {
      ownerId: current.ownerId,
      projectId: current.id,
      projectTitle: (updates.title ?? current.title).slice(0, 200),
      actionType: 'Requirements Updated',
      summary: activitySummary.slice(0, 1000),
    });
  }

  writeStore(store);
}

export function approveLocalProjectWorkflowPlan(
  project: Project,
  approverName: string,
  workflowPlan: Project['workflowPlan'],
  deliverables: Project['deliverables']
): number {
  const store = readStore();
  const current = store.projects[project.id] || project;
  const nextVersion = current.currentScopeVersion + 1;
  const now = new Date().toISOString();

  const approvedPlan: Project['workflowPlan'] = {
    ...workflowPlan,
    approvedByFreelancer: true,
    approvedAt: now,
  };

  store.projects[current.id] = {
    ...current,
    workflowPlan: approvedPlan,
    deliverables,
    deliverablesCount: deliverables.length,
    status: 'Approved',
    currentScopeVersion: nextVersion,
    updatedAt: now,
  };

  const versions = store.scopeVersions[current.id] || [];
  versions.unshift({
    id: generateId('ver'),
    ownerId: current.ownerId,
    projectId: current.id,
    versionNumber: nextVersion,
    changeSummary: 'Freelancer reviewed and approved project scope and workflow plan.',
    reason: 'Baseline scope approval before client delivery.',
    approvedBy: approverName.slice(0, 120),
    snapshot: {
      summary: current.summary,
      budgetSummary: current.budgetSummary,
      timelineSummary: current.timelineSummary,
      deliverables,
      confirmedRequirements: current.confirmedRequirements,
      workflowOverview: approvedPlan.overview,
    },
    createdAt: now,
  });
  store.scopeVersions[current.id] = versions;

  appendLocalActivity(store, {
    ownerId: current.ownerId,
    projectId: current.id,
    projectTitle: current.title,
    actionType: 'Scope Approved',
    summary: `Approved workflow plan and baseline scope v${nextVersion}.`,
  });

  writeStore(store);
  return nextVersion;
}

export function deleteLocalProject(projectId: string): void {
  const store = readStore();
  delete store.projects[projectId];
  delete store.tasks[projectId];
  delete store.feedback[projectId];
  delete store.scopeVersions[projectId];
  delete store.activity[projectId];
  writeStore(store);
}

export function listLocalProjectTasks(projectId: string, ownerId: string): ProjectTask[] {
  const store = readStore();
  const tasks = store.tasks[projectId] || [];
  return tasks
    .filter((t) => t.ownerId === ownerId)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

export function createLocalProjectTask(params: {
  ownerId: string;
  projectId: string;
  projectTitle: string;
  title: string;
  description: string;
  phase: string;
  source: TaskSource;
  priority: TaskPriority;
  status?: TaskStatus;
  dependencyNote?: string;
  subtasks?: TaskSubtask[];
  requiredInputs?: string[];
  dependsOnTaskIds?: string[];
  estimatedDays?: number;
  durationNote?: string;
  startDayOffset?: number;
  assigneeRole?: string;
  acceptanceCriteria?: TaskAcceptanceCriterion[];
  approvalRequired?: boolean;
  clientApprovalStatus?: ClientApprovalStatus;
  waitingForClientReason?: string;
  blockerReason?: string;
  notes?: string;
  relatedRequirementText?: string;
}): ProjectTask {
  const store = readStore();
  const taskId = generateId('task');
  const now = new Date().toISOString();
  const status: TaskStatus = params.status || 'Todo';
  const estimatedDays =
    typeof params.estimatedDays === 'number' && params.estimatedDays > 0
      ? Math.min(365, params.estimatedDays)
      : 2;
  const approvalRequired = Boolean(params.approvalRequired);
  const clientApprovalStatus: ClientApprovalStatus =
    params.clientApprovalStatus || (approvalRequired ? 'Pending Client Approval' : 'Not Required');

  const newTask: ProjectTask = {
    id: taskId,
    ownerId: params.ownerId,
    projectId: params.projectId,
    title: params.title.trim().slice(0, 240),
    description: params.description.trim().slice(0, 2000),
    phase: params.phase.trim().slice(0, 120) || 'General',
    status,
    source: params.source,
    priority: params.priority,
    dependencyNote: (params.dependencyNote || '').slice(0, 500),
    subtasks: (params.subtasks || []).slice(0, 25),
    requiredInputs: (params.requiredInputs || []).slice(0, 25).map((r) => r.slice(0, 200)),
    dependsOnTaskIds: (params.dependsOnTaskIds || []).slice(0, 25),
    estimatedDays,
    durationNote: (
      params.durationNote || `Est. ${estimatedDays} day${estimatedDays === 1 ? '' : 's'}`
    ).slice(0, 200),
    startDayOffset: Math.max(0, Math.min(1000, Math.round(params.startDayOffset || 0))),
    assigneeRole: (params.assigneeRole || 'Freelancer').slice(0, 120),
    acceptanceCriteria: (params.acceptanceCriteria || []).slice(0, 25),
    approvalRequired,
    clientApprovalStatus,
    waitingForClientReason: (params.waitingForClientReason || '').slice(0, 500),
    blockerReason: (params.blockerReason || '').slice(0, 500),
    notes: (params.notes || '').slice(0, 2000),
    relatedRequirementText: (params.relatedRequirementText || '').slice(0, 500),
    createdAt: now,
    updatedAt: now,
  };

  const list = store.tasks[params.projectId] || [];
  list.push(newTask);
  store.tasks[params.projectId] = list;

  appendLocalActivity(store, {
    ownerId: params.ownerId,
    projectId: params.projectId,
    projectTitle: params.projectTitle,
    actionType: 'Task Added',
    summary: `Added task "${params.title.trim().slice(0, 120)}" (${params.source}).`,
  });

  syncLocalTaskStats(store, params.projectId);
  writeStore(store);
  return newTask;
}

export function updateLocalProjectTask(
  projectId: string,
  taskId: string,
  updates: Partial<{
    title: string;
    description: string;
    phase: string;
    status: TaskStatus;
    priority: TaskPriority;
    dependencyNote: string;
    subtasks: TaskSubtask[];
    requiredInputs: string[];
    dependsOnTaskIds: string[];
    estimatedDays: number;
    durationNote: string;
    startDayOffset: number;
    assigneeRole: string;
    acceptanceCriteria: TaskAcceptanceCriterion[];
    approvalRequired: boolean;
    clientApprovalStatus: ClientApprovalStatus;
    waitingForClientReason: string;
    blockerReason: string;
    notes: string;
    relatedRequirementText: string;
  }>
): void {
  const store = readStore();
  const list = store.tasks[projectId] || [];
  const idx = list.findIndex((t) => t.id === taskId);
  if (idx === -1) return;

  const existing = list[idx];
  const next: ProjectTask = {
    ...existing,
    ...(updates.title !== undefined ? { title: updates.title.trim().slice(0, 240) } : {}),
    ...(updates.description !== undefined
      ? { description: updates.description.trim().slice(0, 2000) }
      : {}),
    ...(updates.phase !== undefined ? { phase: updates.phase.trim().slice(0, 120) || 'General' } : {}),
    ...(updates.status !== undefined ? { status: updates.status } : {}),
    ...(updates.priority !== undefined ? { priority: updates.priority } : {}),
    ...(updates.dependencyNote !== undefined
      ? { dependencyNote: updates.dependencyNote.slice(0, 500) }
      : {}),
    ...(updates.subtasks !== undefined ? { subtasks: updates.subtasks.slice(0, 25) } : {}),
    ...(updates.requiredInputs !== undefined
      ? { requiredInputs: updates.requiredInputs.slice(0, 25).map((s) => s.slice(0, 200)) }
      : {}),
    ...(updates.dependsOnTaskIds !== undefined
      ? { dependsOnTaskIds: updates.dependsOnTaskIds.filter((id) => id !== taskId).slice(0, 25) }
      : {}),
    ...(updates.estimatedDays !== undefined
      ? { estimatedDays: Math.max(0, Math.min(365, Number(updates.estimatedDays) || 1)) }
      : {}),
    ...(updates.durationNote !== undefined
      ? { durationNote: updates.durationNote.slice(0, 200) }
      : {}),
    ...(updates.startDayOffset !== undefined
      ? { startDayOffset: Math.max(0, Math.min(1000, Math.round(updates.startDayOffset))) }
      : {}),
    ...(updates.assigneeRole !== undefined
      ? { assigneeRole: updates.assigneeRole.slice(0, 120) }
      : {}),
    ...(updates.acceptanceCriteria !== undefined
      ? { acceptanceCriteria: updates.acceptanceCriteria.slice(0, 25) }
      : {}),
    ...(updates.approvalRequired !== undefined
      ? { approvalRequired: Boolean(updates.approvalRequired) }
      : {}),
    ...(updates.clientApprovalStatus !== undefined
      ? { clientApprovalStatus: updates.clientApprovalStatus }
      : {}),
    ...(updates.waitingForClientReason !== undefined
      ? { waitingForClientReason: updates.waitingForClientReason.slice(0, 500) }
      : {}),
    ...(updates.blockerReason !== undefined
      ? { blockerReason: updates.blockerReason.slice(0, 500) }
      : {}),
    ...(updates.notes !== undefined ? { notes: updates.notes.slice(0, 2000) } : {}),
    ...(updates.relatedRequirementText !== undefined
      ? { relatedRequirementText: updates.relatedRequirementText.slice(0, 500) }
      : {}),
    updatedAt: new Date().toISOString(),
  };

  list[idx] = next;
  store.tasks[projectId] = list;
  syncLocalTaskStats(store, projectId);
  writeStore(store);
}

export function deleteLocalProjectTask(projectId: string, taskId: string): void {
  const store = readStore();
  store.tasks[projectId] = (store.tasks[projectId] || []).filter((t) => t.id !== taskId);
  syncLocalTaskStats(store, projectId);
  writeStore(store);
}

export function listLocalProjectFeedback(projectId: string, ownerId: string): FeedbackItem[] {
  const store = readStore();
  return (store.feedback[projectId] || [])
    .filter((f) => f.ownerId === ownerId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function createLocalAnalyzedFeedbackItem(params: {
  project: Project;
  rawFeedback: string;
  contentHash: string;
  submissionMethod: FeedbackItem['submissionMethod'];
  submittedByLabel: string;
  analysis: FeedbackAnalysis;
  currentUnresolvedCount: number;
}): FeedbackItem {
  const store = readStore();
  const feedbackId = generateId('fb');
  const now = new Date().toISOString();

  const item: FeedbackItem = {
    id: feedbackId,
    ownerId: params.project.ownerId,
    projectId: params.project.id,
    rawFeedback: params.rawFeedback.slice(0, 20000),
    contentHash: params.contentHash,
    submissionMethod: params.submissionMethod,
    submittedByLabel: params.submittedByLabel.slice(0, 120),
    classification: params.analysis.classification,
    approvalStatus: 'Pending Review',
    scopeImpactDetected: params.analysis.scopeImpactDetected,
    analysis: params.analysis,
    createdAt: now,
    updatedAt: now,
  };

  const list = store.feedback[params.project.id] || [];
  list.unshift(item);
  store.feedback[params.project.id] = list;

  const currentProject = store.projects[params.project.id] || params.project;
  const nextStatus: ProjectStatus =
    params.analysis.scopeImpactDetected && currentProject.status !== 'Completed'
      ? 'Scope Change Pending'
      : currentProject.status;

  store.projects[params.project.id] = {
    ...currentProject,
    unresolvedFeedbackCount: params.currentUnresolvedCount + 1,
    status: nextStatus,
    updatedAt: now,
  };

  appendLocalActivity(store, {
    ownerId: currentProject.ownerId,
    projectId: currentProject.id,
    projectTitle: currentProject.title,
    actionType: 'Feedback Analysed',
    summary: `Feedback classified as "${params.analysis.classification}"${
      params.analysis.scopeImpactDetected ? ' (Scope impact flagged)' : ''
    }.`,
  });

  writeStore(store);
  return item;
}

export function recordLocalFeedbackApprovalDecision(params: {
  project: Project;
  feedback: FeedbackItem;
  decision: Exclude<FeedbackApprovalStatus, 'Pending Review'>;
  decisionNote: string;
  approverName: string;
  remainingUnresolvedCount: number;
}): { newScopeVersion?: number } {
  const store = readStore();
  const currentProject = store.projects[params.project.id] || params.project;
  const analysis = params.feedback.analysis as FeedbackAnalysis;
  const isScopeChange = params.decision === 'Approved Scope Change';
  const isInScopeApproved = params.decision === 'Approved In-Scope';
  const now = new Date().toISOString();

  let newScopeVersion: number | undefined;

  if (isScopeChange) {
    newScopeVersion = currentProject.currentScopeVersion + 1;
    const updatedDeliverables = [...currentProject.deliverables];
    if (analysis?.proposedDeliverableTitle) {
      updatedDeliverables.push({
        id: generateId('del'),
        title: analysis.proposedDeliverableTitle.slice(0, 200),
        description: analysis.summary.slice(0, 500),
        source: 'Scope Change Approved',
        confirmed: true,
      });
    }

    const updatedRequirements = [...currentProject.confirmedRequirements];
    updatedRequirements.push({
      id: generateId('req'),
      text: analysis?.summary || params.feedback.rawFeedback.slice(0, 300),
      evidence: params.feedback.rawFeedback.slice(0, 300),
      evidenceVerified: true,
      category: `Scope v${newScopeVersion}`,
    });

    store.projects[currentProject.id] = {
      ...currentProject,
      currentScopeVersion: newScopeVersion,
      deliverables: updatedDeliverables,
      deliverablesCount: updatedDeliverables.length,
      confirmedRequirements: updatedRequirements,
      unresolvedFeedbackCount: Math.max(0, params.remainingUnresolvedCount),
      status: params.remainingUnresolvedCount > 0 ? 'Scope Change Pending' : 'Active',
      updatedAt: now,
    };

    const versions = store.scopeVersions[currentProject.id] || [];
    versions.unshift({
      id: generateId('ver'),
      ownerId: currentProject.ownerId,
      projectId: currentProject.id,
      versionNumber: newScopeVersion,
      changeSummary: analysis?.summary || params.decisionNote || 'Approved client scope change.',
      reason: `Approved feedback (${params.feedback.classification}): ${
        params.decisionNote || 'Freelancer approved scope expansion.'
      }`,
      approvedBy: params.approverName.slice(0, 120),
      snapshot: {
        summary: currentProject.summary,
        budgetSummary: currentProject.budgetSummary,
        timelineSummary: currentProject.timelineSummary,
        deliverables: updatedDeliverables,
        confirmedRequirements: updatedRequirements,
        workflowOverview: currentProject.workflowPlan.overview,
      },
      createdAt: now,
    });
    store.scopeVersions[currentProject.id] = versions;
  } else {
    store.projects[currentProject.id] = {
      ...currentProject,
      unresolvedFeedbackCount: Math.max(0, params.remainingUnresolvedCount),
      status: params.remainingUnresolvedCount > 0 ? currentProject.status : 'Active',
      updatedAt: now,
    };
  }

  store.feedback[currentProject.id] = (store.feedback[currentProject.id] || []).map((f) =>
    f.id === params.feedback.id
      ? {
          ...f,
          approvalStatus: params.decision,
          decisionNote: params.decisionNote.slice(0, 2000),
          ...(newScopeVersion !== undefined ? { resultingScopeVersion: newScopeVersion } : {}),
          updatedAt: now,
        }
      : f
  );

  if ((isScopeChange || isInScopeApproved) && Array.isArray(analysis?.proposedTasks)) {
    const generated = buildLocalRichTasks(
      analysis.proposedTasks.slice(0, 6).map((t) => ({
        ...t,
        source: isScopeChange ? ('Scope Change Approved' as const) : ('Client Confirmed' as const),
        dependencyNote: `Created from feedback: ${params.feedback.submittedByLabel}`,
      })),
      currentProject.ownerId,
      currentProject.id
    );
    store.tasks[currentProject.id] = [...(store.tasks[currentProject.id] || []), ...generated];
    syncLocalTaskStats(store, currentProject.id);
  }

  appendLocalActivity(store, {
    ownerId: currentProject.ownerId,
    projectId: currentProject.id,
    projectTitle: currentProject.title,
    actionType: 'Feedback Decision',
    summary: `${params.decision}${newScopeVersion ? ` — Created Scope v${newScopeVersion}` : ''}. ${
      params.decisionNote ? params.decisionNote.slice(0, 200) : ''
    }`,
  });

  writeStore(store);
  return { newScopeVersion };
}

export function listLocalScopeVersions(projectId: string, ownerId: string): ScopeVersion[] {
  const store = readStore();
  return (store.scopeVersions[projectId] || [])
    .filter((v) => v.ownerId === ownerId)
    .sort((a, b) => b.versionNumber - a.versionNumber);
}

export function listLocalProjectActivity(projectId: string, ownerId: string): ActivityRecord[] {
  const store = readStore();
  return (store.activity[projectId] || [])
    .filter((a) => a.ownerId === ownerId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 50);
}

export function listLocalAllRecentActivity(
  projects: Project[],
  ownerId: string
): ActivityRecord[] {
  const topProjects = projects.slice(0, 6);
  return topProjects
    .flatMap((p) => listLocalProjectActivity(p.id, ownerId))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 15);
}

export function getOrCreateLocalFeedbackPortal(
  project: Project,
  ownerId: string
): FeedbackPortal {
  const store = readStore();
  const existing = Object.values(store.portals).find(
    (p) => p.ownerId === ownerId && p.projectId === project.id
  );
  if (existing) {
    return {
      ...existing,
      accessCode: store.portalSecrets[existing.id] || existing.accessCode || '',
    };
  }

  const portalId = generateId('portal');
  const accessCode = generateAccessCode();
  const now = new Date().toISOString();
  const portal: FeedbackPortal = {
    id: portalId,
    ownerId,
    projectId: project.id,
    projectTitle: project.title,
    clientName: project.clientName,
    approvedSummary: project.summary.slice(0, 3000),
    deliverablesList: project.deliverables.slice(0, 40).map((d) => d.title),
    active: true,
    accessCode,
    createdAt: now,
    updatedAt: now,
  };

  store.portals[portalId] = portal;
  store.portalSecrets[portalId] = accessCode;
  store.portalSubmissions[portalId] = [];
  writeStore(store);
  return portal;
}

export function toggleLocalFeedbackPortalActive(portalId: string, active: boolean): boolean {
  const store = readStore();
  if (!store.portals[portalId]) return false;
  store.portals[portalId] = {
    ...store.portals[portalId],
    active,
    updatedAt: new Date().toISOString(),
  };
  writeStore(store);
  return true;
}

export function getLocalPublicFeedbackPortal(portalId: string): FeedbackPortal | null {
  const store = readStore();
  const portal = store.portals[portalId];
  if (!portal) return null;
  return {
    ...portal,
    accessCode: undefined,
  };
}

export async function submitLocalExternalClientFeedback(params: {
  portalId: string;
  projectId: string;
  accessCode: string;
  clientLabel: string;
  rawFeedback: string;
}): Promise<boolean> {
  const store = readStore();
  const portal = store.portals[params.portalId];
  if (!portal) return false;
  if (!portal.active || portal.projectId !== params.projectId) {
    throw new Error('This feedback portal is inactive or does not match the project.');
  }
  const expectedCode = store.portalSecrets[params.portalId] || portal.accessCode || '';
  if (params.accessCode.trim().toUpperCase() !== expectedCode.toUpperCase()) {
    throw new Error('Invalid access code.');
  }

  const contentHash = await sha256HexLocal(params.rawFeedback);
  const sub: ClientSubmission = {
    id: generateId('sub'),
    portalId: params.portalId,
    projectId: params.projectId,
    accessCode: params.accessCode.trim().toUpperCase(),
    clientLabel: params.clientLabel.trim().slice(0, 120),
    rawFeedback: params.rawFeedback.trim().slice(0, 20000),
    contentHash,
    imported: false,
    createdAt: new Date().toISOString(),
  };

  const list = store.portalSubmissions[params.portalId] || [];
  list.push(sub);
  store.portalSubmissions[params.portalId] = list;
  writeStore(store);
  return true;
}

export function listLocalPendingPortalSubmissions(portalId: string): ClientSubmission[] | null {
  const store = readStore();
  if (!store.portals[portalId]) return null;
  return (store.portalSubmissions[portalId] || []).filter((s) => !s.imported);
}

export function markLocalPortalSubmissionImported(
  portalId: string,
  submissionId: string
): boolean {
  const store = readStore();
  if (!store.portals[portalId]) return false;
  store.portalSubmissions[portalId] = (store.portalSubmissions[portalId] || []).map((s) =>
    s.id === submissionId ? { ...s, imported: true } : s
  );
  writeStore(store);
  return true;
}
