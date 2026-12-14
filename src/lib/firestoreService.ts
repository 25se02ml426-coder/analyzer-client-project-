import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type { ProjectAnalysisApiResponse } from './apiClient';
import { computeTaskStats } from './workflowUtils';
import {
  applyLocalGeneratedWorkflowToProject,
  approveLocalProjectWorkflowPlan,
  createLocalAnalyzedFeedbackItem,
  createLocalProjectFromAnalysis,
  createLocalProjectTask,
  deleteLocalProject,
  deleteLocalProjectTask,
  ensureLocalUserProfile,
  getLocalProjectById,
  getLocalPublicFeedbackPortal,
  getOrCreateLocalFeedbackPortal,
  GUEST_WORKSPACE_UID,
  listLocalAllRecentActivity,
  listLocalPendingPortalSubmissions,
  listLocalProjectActivity,
  listLocalProjectFeedback,
  listLocalProjects,
  listLocalProjectTasks,
  listLocalScopeVersions,
  markLocalPortalSubmissionImported,
  reanalyseLocalExistingProject,
  recordLocalFeedbackApprovalDecision,
  submitLocalExternalClientFeedback,
  toggleLocalFeedbackPortalActive,
  updateLocalProjectRequirementsAndMeta,
  updateLocalProjectTask,
  updateLocalUserProfileSettings,
} from './localWorkspaceStore';

function useLocalStore(ownerId?: string): boolean {
  return !auth.currentUser || ownerId === GUEST_WORKSPACE_UID;
}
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

function generateSafeId(prefix: string): string {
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

export async function sha256Hex(text: string): Promise<string> {
  const normalized = text.trim().toLowerCase().replace(/\s+/g, ' ');
  const bytes = new TextEncoder().encode(normalized);
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function formatTs(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function mapProject(id: string, data: any): Project {
  return {
    id,
    ownerId: data.ownerId,
    title: data.title,
    clientName: data.clientName,
    sourceChannel: data.sourceChannel,
    status: data.status,
    originalRequest: data.originalRequest,
    uploadedFileName: data.uploadedFileName || undefined,
    summary: data.summary || '',
    budgetSummary: data.budgetSummary || 'To be confirmed',
    timelineSummary: data.timelineSummary || 'To be confirmed',
    currentScopeVersion: Number(data.currentScopeVersion || 1),
    pendingQuestionsCount: Number(data.pendingQuestionsCount || 0),
    unresolvedFeedbackCount: Number(data.unresolvedFeedbackCount || 0),
    deliverablesCount: Number(data.deliverablesCount || 0),
    taskStats: data.taskStats || undefined,
    confirmedRequirements: Array.isArray(data.confirmedRequirements) ? data.confirmedRequirements : [],
    unclearRequirements: Array.isArray(data.unclearRequirements) ? data.unclearRequirements : [],
    missingInformation: Array.isArray(data.missingInformation) ? data.missingInformation : [],
    contradictions: Array.isArray(data.contradictions) ? data.contradictions : [],
    clarificationQuestions: Array.isArray(data.clarificationQuestions) ? data.clarificationQuestions : [],
    deliverables: Array.isArray(data.deliverables) ? data.deliverables : [],
    responsibilities: Array.isArray(data.responsibilities) ? data.responsibilities : [],
    acceptanceCriteria: Array.isArray(data.acceptanceCriteria) ? data.acceptanceCriteria : [],
    workflowPlan: data.workflowPlan || {
      overview: '',
      phases: [],
      milestones: [],
      dependencies: [],
      deadlineConsiderations: 'To be confirmed',
      budgetConsiderations: 'To be confirmed',
      pendingDecisions: [],
      approvedByFreelancer: false,
    },
    createdAt: formatTs(data.createdAt),
    updatedAt: formatTs(data.updatedAt),
  };
}

function buildRichTaskDocuments(
  suggestedTasks: SuggestedTaskInput[],
  ownerId: string,
  projectId: string
): Array<{ id: string; payload: Record<string, unknown>; asTask: ProjectTask }> {
  const sliced = suggestedTasks.slice(0, 30);
  const keyToId = new Map<string, string>();
  const assignedIds: string[] = sliced.map((t, idx) => {
    const id = generateSafeId('task');
    const key = t.taskKey || `task_${idx + 1}`;
    keyToId.set(key, id);
    keyToId.set(t.title.trim().toLowerCase(), id);
    return id;
  });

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

    const payload: Record<string, unknown> = {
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
      durationNote: (task.durationNote || `Est. ${estimatedDays} day${estimatedDays === 1 ? '' : 's'}`).slice(0, 200),
      startDayOffset: 0,
      assigneeRole: (task.assigneeRole || 'Freelancer').slice(0, 120),
      acceptanceCriteria,
      approvalRequired,
      clientApprovalStatus,
      waitingForClientReason: (task.waitingForClientReason || '').slice(0, 500),
      blockerReason: (task.blockerReason || '').slice(0, 500),
      notes: '',
      relatedRequirementText: (task.relatedRequirementText || '').slice(0, 500),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const asTask: ProjectTask = {
      id: taskId,
      ownerId,
      projectId,
      title: String(payload.title),
      description: String(payload.description),
      phase: String(payload.phase),
      status,
      source: task.source,
      priority: task.priority,
      dependencyNote: String(payload.dependencyNote),
      subtasks,
      requiredInputs: payload.requiredInputs as string[],
      dependsOnTaskIds: payload.dependsOnTaskIds as string[],
      estimatedDays,
      durationNote: String(payload.durationNote),
      startDayOffset: 0,
      assigneeRole: String(payload.assigneeRole),
      acceptanceCriteria,
      approvalRequired,
      clientApprovalStatus,
      waitingForClientReason: String(payload.waitingForClientReason),
      blockerReason: String(payload.blockerReason),
      notes: '',
      relatedRequirementText: String(payload.relatedRequirementText),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    return { id: taskId, payload, asTask };
  });
}

export async function syncProjectTaskStats(
  projectId: string,
  ownerId: string,
  tasksOverride?: ProjectTask[]
): Promise<ProjectTaskStats | undefined> {
  try {
    const tasks = tasksOverride ?? (await listProjectTasks(projectId, ownerId));
    const taskStats = computeTaskStats(tasks);
    await updateDoc(doc(db, 'projects', projectId), {
      taskStats,
      updatedAt: serverTimestamp(),
    });
    return taskStats;
  } catch {
    // Gracefully skip if project is Completed or unavailable
    return undefined;
  }
}

export async function ensureUserProfile(user: {
  uid: string;
  displayName?: string | null;
  email?: string | null;
}): Promise<UserProfile> {
  if (useLocalStore(user.uid)) {
    return ensureLocalUserProfile(
      user.uid,
      user.displayName || 'Freelancer',
      user.email || 'Instant Workspace'
    );
  }
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const d = snap.data();
      return {
        uid: d.uid,
        displayName: d.displayName,
        email: d.email,
        role: d.role,
        companyName: d.companyName,
        defaultCurrency: d.defaultCurrency,
        defaultHourlyRate: d.defaultHourlyRate,
        createdAt: formatTs(d.createdAt),
        updatedAt: formatTs(d.updatedAt),
      };
    }

    const displayName = (user.displayName || user.email?.split('@')[0] || 'Freelancer').slice(0, 120);
    const email = (user.email || 'user@example.com').slice(0, 200);
    await setDoc(ref, {
      uid: user.uid,
      displayName,
      email,
      role: 'freelancer',
      companyName: '',
      defaultCurrency: 'USD',
      defaultHourlyRate: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      uid: user.uid,
      displayName,
      email,
      role: 'freelancer',
      companyName: '',
      defaultCurrency: 'USD',
      defaultHourlyRate: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserProfileSettings(
  uid: string,
  updates: {
    displayName: string;
    companyName: string;
    defaultCurrency: string;
    defaultHourlyRate: number;
  }
): Promise<void> {
  if (useLocalStore(uid)) {
    updateLocalUserProfileSettings(uid, updates);
    return;
  }
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: updates.displayName.trim().slice(0, 120),
      companyName: updates.companyName.trim().slice(0, 120),
      defaultCurrency: updates.defaultCurrency.trim().slice(0, 10) || 'USD',
      defaultHourlyRate: Math.max(0, Math.min(100000, Number(updates.defaultHourlyRate) || 0)),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listProjects(ownerId: string): Promise<Project[]> {
  if (useLocalStore(ownerId)) {
    return listLocalProjects(ownerId);
  }
  const path = 'projects';
  try {
    const q = query(
      collection(db, 'projects'),
      where('ownerId', '==', ownerId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapProject(d.id, d.data()))
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 50);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getProjectById(projectId: string): Promise<Project | null> {
  if (useLocalStore()) {
    return getLocalProjectById(projectId);
  }
  const path = `projects/${projectId}`;
  try {
    const snap = await getDoc(doc(db, 'projects', projectId));
    if (!snap.exists()) return null;
    return mapProject(snap.id, snap.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createProjectFromAnalysis(params: {
  ownerId: string;
  ownerName: string;
  sourceChannel: SourceChannel;
  originalRequest: string;
  uploadedFileName?: string;
  analysis: ProjectAnalysisApiResponse;
}): Promise<Project> {
  if (useLocalStore(params.ownerId)) {
    return createLocalProjectFromAnalysis(params);
  }
  const projectId = generateSafeId('proj');
  const path = `projects/${projectId}`;
  try {
    const pendingQuestionsCount =
      params.analysis.clarificationQuestions.filter((q) => !q.answered).length +
      params.analysis.missingInformation.filter((m) => m.status === 'Pending').length;

    const projectPayload: Record<string, unknown> = {
      ownerId: params.ownerId,
      title: params.analysis.title.slice(0, 200),
      clientName: params.analysis.clientName.slice(0, 120),
      sourceChannel: params.sourceChannel,
      status: 'In Review' as ProjectStatus,
      originalRequest: params.originalRequest.slice(0, 40000),
      summary: params.analysis.summary.slice(0, 5000),
      budgetSummary: params.analysis.budgetSummary.slice(0, 500),
      timelineSummary: params.analysis.timelineSummary.slice(0, 500),
      currentScopeVersion: 1,
      pendingQuestionsCount,
      unresolvedFeedbackCount: 0,
      deliverablesCount: params.analysis.deliverables.length,
      confirmedRequirements: params.analysis.confirmedRequirements,
      unclearRequirements: params.analysis.unclearRequirements,
      missingInformation: params.analysis.missingInformation,
      contradictions: params.analysis.contradictions,
      clarificationQuestions: params.analysis.clarificationQuestions,
      deliverables: params.analysis.deliverables,
      responsibilities: params.analysis.responsibilities,
      acceptanceCriteria: params.analysis.acceptanceCriteria || [],
      workflowPlan: params.analysis.workflowPlan,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (params.uploadedFileName) {
      projectPayload.uploadedFileName = params.uploadedFileName.slice(0, 255);
    }

    const taskDocs = buildRichTaskDocuments(params.analysis.suggestedTasks, params.ownerId, projectId);
    const initialTaskStats = computeTaskStats(taskDocs.map((d) => d.asTask));
    projectPayload.taskStats = initialTaskStats;

    const batch = writeBatch(db);
    const projectRef = doc(db, 'projects', projectId);

    // Commit parent project document first so security rules on subcollections
    // can verify parent ownership via exists() / get().
    await setDoc(projectRef, projectPayload);

    // Create initial rich workflow tasks with resolved dependency IDs
    for (const taskDoc of taskDocs) {
      batch.set(doc(db, 'projects', projectId, 'tasks', taskDoc.id), taskDoc.payload);
    }

    // Create initial Scope Version v1 snapshot
    const versionId = generateSafeId('ver');
    batch.set(doc(db, 'projects', projectId, 'scopeVersions', versionId), {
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
      createdAt: serverTimestamp(),
    });

    // Log initial activity
    const actId = generateSafeId('act');
    batch.set(doc(db, 'projects', projectId, 'activity', actId), {
      ownerId: params.ownerId,
      projectId,
      projectTitle: (params.analysis.title.trim() || 'Untitled Client Project').slice(0, 200),
      actionType: 'Project Analysed',
      summary: `Extracted ${params.analysis.confirmedRequirements.length} confirmed requirements, ${params.analysis.unclearRequirements.length} unclear phrases, and ${params.analysis.missingInformation.length} missing items.`,
      createdAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (batchErr) {
      await deleteDoc(projectRef).catch(() => {});
      throw batchErr;
    }

    const created = await getProjectById(projectId);
    if (!created) throw new Error('Failed to load newly created project.');
    return created;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function reanalyseExistingProject(params: {
  project: Project;
  ownerName: string;
  sourceChannel: SourceChannel;
  originalRequest: string;
  uploadedFileName?: string;
  analysis: ProjectAnalysisApiResponse;
  preserveApprovedDeliverables?: boolean;
  reasonNote?: string;
}): Promise<Project> {
  if (useLocalStore(params.project.ownerId)) {
    return reanalyseLocalExistingProject(params);
  }
  const path = `projects/${params.project.id}`;
  try {
    const nextVersion = params.project.currentScopeVersion + 1;

    // Optionally preserve already client-confirmed or scope-change-approved deliverables
    let mergedDeliverables = params.analysis.deliverables;
    if (params.preserveApprovedDeliverables) {
      const existingApproved = params.project.deliverables.filter(
        (d) => d.confirmed || d.source === 'Scope Change Approved'
      );
      const seenTitles = new Set(mergedDeliverables.map((d) => d.title.trim().toLowerCase()));
      const extras = existingApproved.filter((d) => !seenTitles.has(d.title.trim().toLowerCase()));
      mergedDeliverables = [...mergedDeliverables, ...extras].slice(0, 60);
    }

    const pendingQuestionsCount =
      params.analysis.clarificationQuestions.filter((q) => !q.answered).length +
      params.analysis.missingInformation.filter((m) => m.status === 'Pending').length;

    const nextTitle = (params.analysis.title.trim() || params.project.title).slice(0, 200);
    const nextClient = (params.analysis.clientName.trim() || params.project.clientName).slice(0, 120);

    const updatePayload: Record<string, unknown> = {
      title: nextTitle,
      clientName: nextClient,
      sourceChannel: params.sourceChannel,
      status: 'In Review' as ProjectStatus,
      originalRequest: params.originalRequest.slice(0, 40000),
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
      updatedAt: serverTimestamp(),
    };

    if (params.uploadedFileName) {
      updatePayload.uploadedFileName = params.uploadedFileName.slice(0, 255);
    }

    // Add newly extracted suggested tasks without wiping existing task progress
    const existingTasks = await listProjectTasks(params.project.id, params.project.ownerId);
    const existingTitles = new Set(existingTasks.map((t) => t.title.trim().toLowerCase()));
    const newSuggested = params.analysis.suggestedTasks
      .slice(0, 25)
      .filter((t) => !existingTitles.has((t.title.trim() || 'Project Task').toLowerCase()));
    const newTaskDocs = buildRichTaskDocuments(newSuggested, params.project.ownerId, params.project.id);
    const combinedTasks = [...existingTasks, ...newTaskDocs.map((d) => d.asTask)];
    updatePayload.taskStats = computeTaskStats(combinedTasks);

    const batch = writeBatch(db);
    batch.update(doc(db, 'projects', params.project.id), updatePayload);

    // Preserve new snapshot in immutable scopeVersions history (previous versions remain intact)
    const versionId = generateSafeId('ver');
    batch.set(doc(db, 'projects', params.project.id, 'scopeVersions', versionId), {
      ownerId: params.project.ownerId,
      projectId: params.project.id,
      versionNumber: nextVersion,
      changeSummary: `Re-analysed project brief against updated client request (v${nextVersion}).`,
      reason:
        (params.reasonNote || '').trim().slice(0, 900) ||
        `Re-analysed from ${params.sourceChannel} while preserving v${params.project.currentScopeVersion} in history.`,
      approvedBy: (params.ownerName || 'Freelancer').trim().slice(0, 120) || 'Freelancer',
      snapshot: {
        summary: params.analysis.summary,
        budgetSummary: params.analysis.budgetSummary,
        timelineSummary: params.analysis.timelineSummary,
        deliverables: mergedDeliverables,
        confirmedRequirements: params.analysis.confirmedRequirements,
        workflowOverview: params.analysis.workflowPlan.overview,
      },
      createdAt: serverTimestamp(),
    });

    for (const taskDoc of newTaskDocs) {
      batch.set(doc(db, 'projects', params.project.id, 'tasks', taskDoc.id), taskDoc.payload);
    }

    const actId = generateSafeId('act');
    batch.set(doc(db, 'projects', params.project.id, 'activity', actId), {
      ownerId: params.project.ownerId,
      projectId: params.project.id,
      projectTitle: nextTitle,
      actionType: 'Project Re-analysed',
      summary: `Re-analysed brief as Scope v${nextVersion}: ${params.analysis.confirmedRequirements.length} confirmed requirements, ${params.analysis.unclearRequirements.length} unclear phrases, ${params.analysis.missingInformation.length} missing items.`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    const updated = await getProjectById(params.project.id);
    if (!updated) throw new Error('Failed to reload re-analysed project.');
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function applyGeneratedWorkflowToProject(params: {
  project: Project;
  workflowPlan: Project['workflowPlan'];
  suggestedTasks: SuggestedTaskInput[];
  replaceExistingTasks: boolean;
}): Promise<void> {
  if (useLocalStore(params.project.ownerId)) {
    applyLocalGeneratedWorkflowToProject(params);
    return;
  }
  const path = `projects/${params.project.id}`;
  try {
    const existingTasks = await listProjectTasks(params.project.id, params.project.ownerId);
    const batch = writeBatch(db);

    let resultingTasks: ProjectTask[] = [];
    if (params.replaceExistingTasks) {
      for (const oldTask of existingTasks) {
        batch.delete(doc(db, 'projects', params.project.id, 'tasks', oldTask.id));
      }
      const generatedDocs = buildRichTaskDocuments(
        params.suggestedTasks,
        params.project.ownerId,
        params.project.id
      );
      for (const d of generatedDocs) {
        batch.set(doc(db, 'projects', params.project.id, 'tasks', d.id), d.payload);
      }
      resultingTasks = generatedDocs.map((d) => d.asTask);
    } else {
      const existingTitles = new Set(existingTasks.map((t) => t.title.trim().toLowerCase()));
      const filteredNew = params.suggestedTasks.filter(
        (t) => !existingTitles.has(t.title.trim().toLowerCase())
      );
      const generatedDocs = buildRichTaskDocuments(
        filteredNew,
        params.project.ownerId,
        params.project.id
      );
      for (const d of generatedDocs) {
        batch.set(doc(db, 'projects', params.project.id, 'tasks', d.id), d.payload);
      }
      resultingTasks = [...existingTasks, ...generatedDocs.map((d) => d.asTask)];
    }

    batch.update(doc(db, 'projects', params.project.id), {
      workflowPlan: params.workflowPlan,
      taskStats: computeTaskStats(resultingTasks),
      updatedAt: serverTimestamp(),
    });

    const actId = generateSafeId('act');
    batch.set(doc(db, 'projects', params.project.id, 'activity', actId), {
      ownerId: params.project.ownerId,
      projectId: params.project.id,
      projectTitle: params.project.title,
      actionType: 'Execution Workflow Generated',
      summary: `${
        params.replaceExistingTasks ? 'Replaced tasks with' : 'Merged'
      } ${resultingTasks.length} dependency-linked execution tasks across ${
        params.workflowPlan.phases.length
      } phases.`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateProjectRequirementsAndMeta(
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
): Promise<void> {
  if (useLocalStore(project.ownerId)) {
    updateLocalProjectRequirementsAndMeta(project, updates, activitySummary);
    return;
  }
  const path = `projects/${project.id}`;
  try {
    const nextQuestions = updates.clarificationQuestions ?? project.clarificationQuestions;
    const nextMissing = updates.missingInformation ?? project.missingInformation;
    const nextDeliverables = updates.deliverables ?? project.deliverables;

    const pendingQuestionsCount =
      nextQuestions.filter((q) => !q.answered).length +
      nextMissing.filter((m) => m.status === 'Pending').length;

    const payload: Record<string, unknown> = {
      ...updates,
      pendingQuestionsCount,
      deliverablesCount: nextDeliverables.length,
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.update(doc(db, 'projects', project.id), payload);

    if (activitySummary) {
      const actId = generateSafeId('act');
      batch.set(doc(db, 'projects', project.id, 'activity', actId), {
        ownerId: project.ownerId,
        projectId: project.id,
        projectTitle: (updates.title ?? project.title).slice(0, 200),
        actionType: 'Requirements Updated',
        summary: activitySummary.slice(0, 1000),
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function approveProjectWorkflowPlan(
  project: Project,
  approverName: string,
  workflowPlan: Project['workflowPlan'],
  deliverables: Project['deliverables']
): Promise<number> {
  if (useLocalStore(project.ownerId)) {
    return approveLocalProjectWorkflowPlan(project, approverName, workflowPlan, deliverables);
  }
  const path = `projects/${project.id}`;
  try {
    const nextVersion = project.currentScopeVersion + 1;
    const approvedPlan: Project['workflowPlan'] = {
      ...workflowPlan,
      approvedByFreelancer: true,
      approvedAt: new Date().toISOString(),
    };

    const batch = writeBatch(db);
    batch.update(doc(db, 'projects', project.id), {
      workflowPlan: approvedPlan,
      deliverables,
      deliverablesCount: deliverables.length,
      status: 'Approved',
      currentScopeVersion: nextVersion,
      updatedAt: serverTimestamp(),
    });

    const versionId = generateSafeId('ver');
    batch.set(doc(db, 'projects', project.id, 'scopeVersions', versionId), {
      ownerId: project.ownerId,
      projectId: project.id,
      versionNumber: nextVersion,
      changeSummary: 'Freelancer reviewed and approved project scope and workflow plan.',
      reason: 'Baseline scope approval before client delivery.',
      approvedBy: approverName.slice(0, 120),
      snapshot: {
        summary: project.summary,
        budgetSummary: project.budgetSummary,
        timelineSummary: project.timelineSummary,
        deliverables,
        confirmedRequirements: project.confirmedRequirements,
        workflowOverview: approvedPlan.overview,
      },
      createdAt: serverTimestamp(),
    });

    const actId = generateSafeId('act');
    batch.set(doc(db, 'projects', project.id, 'activity', actId), {
      ownerId: project.ownerId,
      projectId: project.id,
      projectTitle: project.title,
      actionType: 'Scope Approved',
      summary: `Approved workflow plan and baseline scope v${nextVersion}.`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return nextVersion;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteProject(projectId: string): Promise<void> {
  if (useLocalStore()) {
    deleteLocalProject(projectId);
    return;
  }
  const path = `projects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listProjectTasks(projectId: string, ownerId: string): Promise<ProjectTask[]> {
  if (useLocalStore(ownerId)) {
    return listLocalProjectTasks(projectId, ownerId);
  }
  const path = `projects/${projectId}/tasks`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'tasks'),
      where('ownerId', '==', ownerId),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: data.ownerId,
          projectId: data.projectId,
          title: data.title,
          description: data.description || '',
          phase: data.phase,
          status: data.status,
          source: data.source,
          priority: data.priority,
          dependencyNote: data.dependencyNote || '',
          subtasks: Array.isArray(data.subtasks) ? data.subtasks : [],
          requiredInputs: Array.isArray(data.requiredInputs) ? data.requiredInputs : [],
          dependsOnTaskIds: Array.isArray(data.dependsOnTaskIds) ? data.dependsOnTaskIds : [],
          estimatedDays: typeof data.estimatedDays === 'number' ? data.estimatedDays : 2,
          durationNote: data.durationNote || '',
          startDayOffset: typeof data.startDayOffset === 'number' ? data.startDayOffset : 0,
          assigneeRole: data.assigneeRole || 'Freelancer',
          acceptanceCriteria: Array.isArray(data.acceptanceCriteria) ? data.acceptanceCriteria : [],
          approvalRequired: Boolean(data.approvalRequired),
          clientApprovalStatus: data.clientApprovalStatus || 'Not Required',
          waitingForClientReason: data.waitingForClientReason || '',
          blockerReason: data.blockerReason || '',
          notes: data.notes || '',
          relatedRequirementText: data.relatedRequirementText || '',
          createdAt: formatTs(data.createdAt),
          updatedAt: formatTs(data.updatedAt),
        };
      })
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createProjectTask(params: {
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
}): Promise<ProjectTask> {
  if (useLocalStore(params.ownerId)) {
    return createLocalProjectTask(params);
  }
  const taskId = generateSafeId('task');
  const path = `projects/${params.projectId}/tasks/${taskId}`;
  try {
    const status: TaskStatus = params.status || 'Todo';
    const estimatedDays =
      typeof params.estimatedDays === 'number' && params.estimatedDays > 0
        ? Math.min(365, params.estimatedDays)
        : 2;
    const approvalRequired = Boolean(params.approvalRequired);
    const clientApprovalStatus: ClientApprovalStatus =
      params.clientApprovalStatus ||
      (approvalRequired ? 'Pending Client Approval' : 'Not Required');

    const payload: Record<string, unknown> = {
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
      durationNote: (params.durationNote || `Est. ${estimatedDays} day${estimatedDays === 1 ? '' : 's'}`).slice(0, 200),
      startDayOffset: Math.max(0, Math.min(1000, Math.round(params.startDayOffset || 0))),
      assigneeRole: (params.assigneeRole || 'Freelancer').slice(0, 120),
      acceptanceCriteria: (params.acceptanceCriteria || []).slice(0, 25),
      approvalRequired,
      clientApprovalStatus,
      waitingForClientReason: (params.waitingForClientReason || '').slice(0, 500),
      blockerReason: (params.blockerReason || '').slice(0, 500),
      notes: (params.notes || '').slice(0, 2000),
      relatedRequirementText: (params.relatedRequirementText || '').slice(0, 500),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'projects', params.projectId, 'tasks', taskId), payload);

    const actId = generateSafeId('act');
    batch.set(doc(db, 'projects', params.projectId, 'activity', actId), {
      ownerId: params.ownerId,
      projectId: params.projectId,
      projectTitle: params.projectTitle,
      actionType: 'Task Added',
      summary: `Added task "${params.title.trim().slice(0, 120)}" (${params.source}).`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    await syncProjectTaskStats(params.projectId, params.ownerId);

    return {
      id: taskId,
      ownerId: params.ownerId,
      projectId: params.projectId,
      title: params.title.trim(),
      description: params.description.trim(),
      phase: params.phase.trim() || 'General',
      status,
      source: params.source,
      priority: params.priority,
      dependencyNote: params.dependencyNote || '',
      subtasks: payload.subtasks as TaskSubtask[],
      requiredInputs: payload.requiredInputs as string[],
      dependsOnTaskIds: payload.dependsOnTaskIds as string[],
      estimatedDays,
      durationNote: String(payload.durationNote),
      startDayOffset: Number(payload.startDayOffset),
      assigneeRole: String(payload.assigneeRole),
      acceptanceCriteria: payload.acceptanceCriteria as TaskAcceptanceCriterion[],
      approvalRequired,
      clientApprovalStatus,
      waitingForClientReason: String(payload.waitingForClientReason),
      blockerReason: String(payload.blockerReason),
      notes: String(payload.notes),
      relatedRequirementText: String(payload.relatedRequirementText),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateProjectTask(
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
  }>,
  ownerId?: string
): Promise<void> {
  if (useLocalStore(ownerId)) {
    updateLocalProjectTask(projectId, taskId, updates);
    return;
  }
  const path = `projects/${projectId}/tasks/${taskId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) clean.title = updates.title.trim().slice(0, 240);
    if (updates.description !== undefined) clean.description = updates.description.trim().slice(0, 2000);
    if (updates.phase !== undefined) clean.phase = updates.phase.trim().slice(0, 120) || 'General';
    if (updates.status !== undefined) clean.status = updates.status;
    if (updates.priority !== undefined) clean.priority = updates.priority;
    if (updates.dependencyNote !== undefined) clean.dependencyNote = updates.dependencyNote.slice(0, 500);
    if (updates.subtasks !== undefined) clean.subtasks = updates.subtasks.slice(0, 25);
    if (updates.requiredInputs !== undefined) {
      clean.requiredInputs = updates.requiredInputs.slice(0, 25).map((s) => s.slice(0, 200));
    }
    if (updates.dependsOnTaskIds !== undefined) {
      clean.dependsOnTaskIds = updates.dependsOnTaskIds.filter((id) => id !== taskId).slice(0, 25);
    }
    if (updates.estimatedDays !== undefined) {
      clean.estimatedDays = Math.max(0, Math.min(365, Number(updates.estimatedDays) || 1));
    }
    if (updates.durationNote !== undefined) clean.durationNote = updates.durationNote.slice(0, 200);
    if (updates.startDayOffset !== undefined) {
      clean.startDayOffset = Math.max(0, Math.min(1000, Math.round(updates.startDayOffset)));
    }
    if (updates.assigneeRole !== undefined) clean.assigneeRole = updates.assigneeRole.slice(0, 120);
    if (updates.acceptanceCriteria !== undefined) {
      clean.acceptanceCriteria = updates.acceptanceCriteria.slice(0, 25);
    }
    if (updates.approvalRequired !== undefined) clean.approvalRequired = Boolean(updates.approvalRequired);
    if (updates.clientApprovalStatus !== undefined) clean.clientApprovalStatus = updates.clientApprovalStatus;
    if (updates.waitingForClientReason !== undefined) {
      clean.waitingForClientReason = updates.waitingForClientReason.slice(0, 500);
    }
    if (updates.blockerReason !== undefined) clean.blockerReason = updates.blockerReason.slice(0, 500);
    if (updates.notes !== undefined) clean.notes = updates.notes.slice(0, 2000);
    if (updates.relatedRequirementText !== undefined) {
      clean.relatedRequirementText = updates.relatedRequirementText.slice(0, 500);
    }

    await updateDoc(doc(db, 'projects', projectId, 'tasks', taskId), clean);
    if (ownerId) {
      await syncProjectTaskStats(projectId, ownerId);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteProjectTask(
  projectId: string,
  taskId: string,
  ownerId?: string
): Promise<void> {
  if (useLocalStore(ownerId)) {
    deleteLocalProjectTask(projectId, taskId);
    return;
  }
  const path = `projects/${projectId}/tasks/${taskId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId, 'tasks', taskId));
    if (ownerId) {
      await syncProjectTaskStats(projectId, ownerId);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listProjectFeedback(projectId: string, ownerId: string): Promise<FeedbackItem[]> {
  if (useLocalStore(ownerId)) {
    return listLocalProjectFeedback(projectId, ownerId);
  }
  const path = `projects/${projectId}/feedback`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'feedback'),
      where('ownerId', '==', ownerId),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: data.ownerId,
          projectId: data.projectId,
          rawFeedback: data.rawFeedback,
          contentHash: data.contentHash,
          submissionMethod: data.submissionMethod,
          submittedByLabel: data.submittedByLabel,
          classification: data.classification,
          approvalStatus: data.approvalStatus,
          scopeImpactDetected: Boolean(data.scopeImpactDetected),
          analysis: data.analysis || {},
          decisionNote: data.decisionNote,
          resultingScopeVersion: data.resultingScopeVersion,
          createdAt: formatTs(data.createdAt),
          updatedAt: formatTs(data.updatedAt),
        };
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createAnalyzedFeedbackItem(params: {
  project: Project;
  rawFeedback: string;
  contentHash: string;
  submissionMethod: FeedbackItem['submissionMethod'];
  submittedByLabel: string;
  analysis: FeedbackAnalysis;
  currentUnresolvedCount: number;
}): Promise<FeedbackItem> {
  if (useLocalStore(params.project.ownerId)) {
    return createLocalAnalyzedFeedbackItem(params);
  }
  const feedbackId = generateSafeId('fb');
  const path = `projects/${params.project.id}/feedback/${feedbackId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'projects', params.project.id, 'feedback', feedbackId), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const nextUnresolved = params.currentUnresolvedCount + 1;
    const nextStatus: ProjectStatus =
      params.analysis.scopeImpactDetected && params.project.status !== 'Completed'
        ? 'Scope Change Pending'
        : params.project.status;

    batch.update(doc(db, 'projects', params.project.id), {
      unresolvedFeedbackCount: nextUnresolved,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });

    const actId = generateSafeId('act');
    batch.set(doc(db, 'projects', params.project.id, 'activity', actId), {
      ownerId: params.project.ownerId,
      projectId: params.project.id,
      projectTitle: params.project.title,
      actionType: 'Feedback Analysed',
      summary: `Feedback classified as "${params.analysis.classification}"${
        params.analysis.scopeImpactDetected ? ' (Scope impact flagged)' : ''
      }.`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    return {
      id: feedbackId,
      ownerId: params.project.ownerId,
      projectId: params.project.id,
      rawFeedback: params.rawFeedback,
      contentHash: params.contentHash,
      submissionMethod: params.submissionMethod,
      submittedByLabel: params.submittedByLabel,
      classification: params.analysis.classification,
      approvalStatus: 'Pending Review',
      scopeImpactDetected: params.analysis.scopeImpactDetected,
      analysis: params.analysis,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function recordFeedbackApprovalDecision(params: {
  project: Project;
  feedback: FeedbackItem;
  decision: Exclude<FeedbackApprovalStatus, 'Pending Review'>;
  decisionNote: string;
  approverName: string;
  remainingUnresolvedCount: number;
}): Promise<{ newScopeVersion?: number }> {
  if (useLocalStore(params.project.ownerId)) {
    return recordLocalFeedbackApprovalDecision(params);
  }
  const path = `projects/${params.project.id}/feedback/${params.feedback.id}`;
  try {
    const batch = writeBatch(db);
    const analysis = params.feedback.analysis as FeedbackAnalysis;
    const isScopeChange = params.decision === 'Approved Scope Change';
    const isInScopeApproved = params.decision === 'Approved In-Scope';

    let newScopeVersion: number | undefined;
    const feedbackUpdate: Record<string, unknown> = {
      approvalStatus: params.decision,
      decisionNote: params.decisionNote.slice(0, 2000),
      updatedAt: serverTimestamp(),
    };

    if (isScopeChange) {
      newScopeVersion = params.project.currentScopeVersion + 1;
      feedbackUpdate.resultingScopeVersion = newScopeVersion;

      const updatedDeliverables = [...params.project.deliverables];
      if (analysis?.proposedDeliverableTitle) {
        updatedDeliverables.push({
          id: generateSafeId('del'),
          title: analysis.proposedDeliverableTitle.slice(0, 200),
          description: analysis.summary.slice(0, 500),
          source: 'Scope Change Approved',
          confirmed: true,
        });
      }

      const updatedRequirements = [...params.project.confirmedRequirements];
      updatedRequirements.push({
        id: generateSafeId('req'),
        text: analysis?.summary || params.feedback.rawFeedback.slice(0, 300),
        evidence: params.feedback.rawFeedback.slice(0, 300),
        evidenceVerified: true,
        category: `Scope v${newScopeVersion}`,
      });

      batch.update(doc(db, 'projects', params.project.id), {
        currentScopeVersion: newScopeVersion,
        deliverables: updatedDeliverables,
        deliverablesCount: updatedDeliverables.length,
        confirmedRequirements: updatedRequirements,
        unresolvedFeedbackCount: Math.max(0, params.remainingUnresolvedCount),
        status: params.remainingUnresolvedCount > 0 ? 'Scope Change Pending' : 'Active',
        updatedAt: serverTimestamp(),
      });

      const versionId = generateSafeId('ver');
      batch.set(doc(db, 'projects', params.project.id, 'scopeVersions', versionId), {
        ownerId: params.project.ownerId,
        projectId: params.project.id,
        versionNumber: newScopeVersion,
        changeSummary: analysis?.summary || params.decisionNote || 'Approved client scope change.',
        reason: `Approved feedback (${params.feedback.classification}): ${params.decisionNote || 'Freelancer approved scope expansion.'}`,
        approvedBy: params.approverName.slice(0, 120),
        snapshot: {
          summary: params.project.summary,
          budgetSummary: params.project.budgetSummary,
          timelineSummary: params.project.timelineSummary,
          deliverables: updatedDeliverables,
          confirmedRequirements: updatedRequirements,
          workflowOverview: params.project.workflowPlan.overview,
        },
        createdAt: serverTimestamp(),
      });
    } else {
      batch.update(doc(db, 'projects', params.project.id), {
        unresolvedFeedbackCount: Math.max(0, params.remainingUnresolvedCount),
        status: params.remainingUnresolvedCount > 0 ? params.project.status : 'Active',
        updatedAt: serverTimestamp(),
      });
    }

    batch.update(doc(db, 'projects', params.project.id, 'feedback', params.feedback.id), feedbackUpdate);

    // Add proposed tasks when approved (in-scope or scope change)
    if ((isScopeChange || isInScopeApproved) && Array.isArray(analysis?.proposedTasks)) {
      const generatedDocs = buildRichTaskDocuments(
        analysis.proposedTasks.slice(0, 6).map((t) => ({
          ...t,
          source: isScopeChange ? ('Scope Change Approved' as const) : ('Client Confirmed' as const),
          dependencyNote: `Created from feedback: ${params.feedback.submittedByLabel}`,
        })),
        params.project.ownerId,
        params.project.id
      );
      for (const taskDoc of generatedDocs) {
        batch.set(doc(db, 'projects', params.project.id, 'tasks', taskDoc.id), taskDoc.payload);
      }
    }

    const actId = generateSafeId('act');
    batch.set(doc(db, 'projects', params.project.id, 'activity', actId), {
      ownerId: params.project.ownerId,
      projectId: params.project.id,
      projectTitle: params.project.title,
      actionType: 'Feedback Decision',
      summary: `${params.decision}${newScopeVersion ? ` — Created Scope v${newScopeVersion}` : ''}. ${params.decisionNote ? params.decisionNote.slice(0, 200) : ''}`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    await syncProjectTaskStats(params.project.id, params.project.ownerId);
    return { newScopeVersion };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listScopeVersions(projectId: string, ownerId: string): Promise<ScopeVersion[]> {
  if (useLocalStore(ownerId)) {
    return listLocalScopeVersions(projectId, ownerId);
  }
  const path = `projects/${projectId}/scopeVersions`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'scopeVersions'),
      where('ownerId', '==', ownerId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: data.ownerId,
          projectId: data.projectId,
          versionNumber: Number(data.versionNumber),
          changeSummary: data.changeSummary,
          reason: data.reason,
          approvedBy: data.approvedBy,
          snapshot: data.snapshot,
          createdAt: formatTs(data.createdAt),
        };
      })
      .sort((a, b) => b.versionNumber - a.versionNumber);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listProjectActivity(projectId: string, ownerId: string): Promise<ActivityRecord[]> {
  if (useLocalStore(ownerId)) {
    return listLocalProjectActivity(projectId, ownerId);
  }
  const path = `projects/${projectId}/activity`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'activity'),
      where('ownerId', '==', ownerId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: data.ownerId,
          projectId: data.projectId,
          projectTitle: data.projectTitle,
          actionType: data.actionType,
          summary: data.summary,
          createdAt: formatTs(data.createdAt),
        };
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 50);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listAllRecentActivity(
  projects: Project[],
  ownerId: string
): Promise<ActivityRecord[]> {
  if (useLocalStore(ownerId)) {
    return listLocalAllRecentActivity(projects, ownerId);
  }
  const topProjects = projects.slice(0, 6);
  const lists = await Promise.all(topProjects.map((p) => listProjectActivity(p.id, ownerId)));
  return lists
    .flat()
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 15);
}

export async function getOrCreateFeedbackPortal(
  project: Project,
  ownerId: string
): Promise<FeedbackPortal> {
  if (useLocalStore(ownerId)) {
    return getOrCreateLocalFeedbackPortal(project, ownerId);
  }
  const path = 'feedbackPortals';
  try {
    const q = query(
      collection(db, 'feedbackPortals'),
      where('ownerId', '==', ownerId),
      limit(100)
    );
    const snap = await getDocs(q);
    const existingDoc = snap.docs.find((d) => d.data().projectId === project.id);
    if (existingDoc) {
      const data = existingDoc.data();
      const secretSnap = await getDoc(doc(db, 'feedbackPortals', existingDoc.id, 'secrets', 'config'));
      const accessCode = secretSnap.exists() ? String(secretSnap.data().accessCode) : '';
      return {
        id: existingDoc.id,
        ownerId: data.ownerId,
        projectId: data.projectId,
        projectTitle: data.projectTitle,
        clientName: data.clientName,
        approvedSummary: data.approvedSummary,
        deliverablesList: data.deliverablesList || [],
        active: Boolean(data.active),
        accessCode,
        createdAt: formatTs(data.createdAt),
        updatedAt: formatTs(data.updatedAt),
      };
    }

    const portalId = generateSafeId('portal');
    const accessCode = generateAccessCode();
    const deliverablesList = project.deliverables.slice(0, 40).map((d) => d.title);

    // Create parent portal first so security rule exists() check on secret succeeds
    await setDoc(doc(db, 'feedbackPortals', portalId), {
      ownerId,
      projectId: project.id,
      projectTitle: project.title,
      clientName: project.clientName,
      approvedSummary: project.summary.slice(0, 3000),
      deliverablesList,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'feedbackPortals', portalId, 'secrets', 'config'), {
      ownerId,
      portalId,
      accessCode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      id: portalId,
      ownerId,
      projectId: project.id,
      projectTitle: project.title,
      clientName: project.clientName,
      approvedSummary: project.summary.slice(0, 3000),
      deliverablesList,
      active: true,
      accessCode,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function toggleFeedbackPortalActive(
  portalId: string,
  active: boolean
): Promise<void> {
  if (useLocalStore() && toggleLocalFeedbackPortalActive(portalId, active)) {
    return;
  }
  const path = `feedbackPortals/${portalId}`;
  try {
    await updateDoc(doc(db, 'feedbackPortals', portalId), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function getPublicFeedbackPortal(portalId: string): Promise<FeedbackPortal | null> {
  const local = getLocalPublicFeedbackPortal(portalId);
  if (local) return local;
  const path = `feedbackPortals/${portalId}`;
  try {
    const snap = await getDoc(doc(db, 'feedbackPortals', portalId));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      id: snap.id,
      ownerId: data.ownerId,
      projectId: data.projectId,
      projectTitle: data.projectTitle,
      clientName: data.clientName,
      approvedSummary: data.approvedSummary,
      deliverablesList: data.deliverablesList || [],
      active: Boolean(data.active),
      createdAt: formatTs(data.createdAt),
      updatedAt: formatTs(data.updatedAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function submitExternalClientFeedback(params: {
  portalId: string;
  projectId: string;
  accessCode: string;
  clientLabel: string;
  rawFeedback: string;
}): Promise<void> {
  const handledLocally = await submitLocalExternalClientFeedback(params);
  if (handledLocally) return;

  const subId = generateSafeId('sub');
  const path = `feedbackPortals/${params.portalId}/submissions/${subId}`;
  try {
    const contentHash = await sha256Hex(params.rawFeedback);
    await setDoc(doc(db, 'feedbackPortals', params.portalId, 'submissions', subId), {
      portalId: params.portalId,
      projectId: params.projectId,
      accessCode: params.accessCode.trim(),
      clientLabel: params.clientLabel.trim().slice(0, 120),
      rawFeedback: params.rawFeedback.trim().slice(0, 20000),
      contentHash,
      imported: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listPendingPortalSubmissions(
  portalId: string
): Promise<ClientSubmission[]> {
  if (useLocalStore()) {
    return listLocalPendingPortalSubmissions(portalId) || [];
  }
  const path = `feedbackPortals/${portalId}/submissions`;
  try {
    const q = query(
      collection(db, 'feedbackPortals', portalId, 'submissions'),
      where('imported', '==', false),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        portalId: data.portalId,
        projectId: data.projectId,
        accessCode: data.accessCode,
        clientLabel: data.clientLabel,
        rawFeedback: data.rawFeedback,
        contentHash: data.contentHash,
        imported: Boolean(data.imported),
        createdAt: formatTs(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function markPortalSubmissionImported(
  portalId: string,
  submissionId: string
): Promise<void> {
  if (useLocalStore() && markLocalPortalSubmissionImported(portalId, submissionId)) {
    return;
  }
  const path = `feedbackPortals/${portalId}/submissions/${submissionId}`;
  try {
    await updateDoc(doc(db, 'feedbackPortals', portalId, 'submissions', submissionId), {
      imported: true,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
