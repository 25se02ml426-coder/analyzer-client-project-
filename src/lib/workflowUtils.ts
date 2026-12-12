import type {
  Project,
  ProjectTask,
  ProjectTaskStats,
  WorkflowPhase,
} from '../types/project';

export interface TaskDependencyDiagnostic {
  taskId: string;
  incompleteUpstream: ProjectTask[];
  allUpstream: ProjectTask[];
  downstreamDependents: ProjectTask[];
  isBlockedByDependency: boolean;
  effectiveBlocked: boolean;
  blockExplanation: string;
}

export interface ScheduledTaskNode {
  task: ProjectTask;
  computedStartDay: number;
  computedEndDay: number;
  durationDays: number;
  isScheduleDelayed: boolean;
  delayReason: string;
  diagnostic: TaskDependencyDiagnostic;
}

export interface PhaseExecutionSummary {
  id: string;
  name: string;
  objective: string;
  source: 'AI Suggested' | 'Client Approved' | 'Custom';
  estimatedEffortNote: string;
  estimatedDays?: number;
  dependsOnPhases: string[];
  approvalGate?: string;
  tasks: ProjectTask[];
  doneCount: number;
  inProgressCount: number;
  waitingCount: number;
  blockedCount: number;
  todoCount: number;
  status: 'Completed' | 'Blocked' | 'Waiting on Client' | 'In Progress' | 'Not Started';
}

export function computeTaskStats(tasks: ProjectTask[]): ProjectTaskStats {
  let todo = 0;
  let inProgress = 0;
  let waitingForClient = 0;
  let blocked = 0;
  let done = 0;
  let pendingApprovals = 0;

  for (const t of tasks) {
    if (t.status === 'Done') done += 1;
    else if (t.status === 'In Progress') inProgress += 1;
    else if (t.status === 'Waiting for Client') waitingForClient += 1;
    else if (t.status === 'Blocked') blocked += 1;
    else todo += 1;

    if (t.approvalRequired && t.clientApprovalStatus !== 'Approved' && t.status !== 'Done') {
      pendingApprovals += 1;
    }
  }

  return {
    total: tasks.length,
    todo,
    inProgress,
    waitingForClient,
    blocked,
    done,
    pendingApprovals,
  };
}

export function computeDependencyDiagnostics(
  tasks: ProjectTask[]
): Record<string, TaskDependencyDiagnostic> {
  const byId = new Map<string, ProjectTask>();
  for (const t of tasks) {
    byId.set(t.id, t);
  }

  const downstreamMap = new Map<string, ProjectTask[]>();
  for (const t of tasks) {
    for (const depId of t.dependsOnTaskIds || []) {
      if (!byId.has(depId)) continue;
      const list = downstreamMap.get(depId) || [];
      list.push(t);
      downstreamMap.set(depId, list);
    }
  }

  const out: Record<string, TaskDependencyDiagnostic> = {};
  for (const t of tasks) {
    const allUpstream = (t.dependsOnTaskIds || [])
      .map((id) => byId.get(id))
      .filter((x): x is ProjectTask => Boolean(x));

    const incompleteUpstream = allUpstream.filter((u) => u.status !== 'Done');
    const downstreamDependents = downstreamMap.get(t.id) || [];
    const isBlockedByDependency = t.status !== 'Done' && incompleteUpstream.length > 0;
    const effectiveBlocked = t.status === 'Blocked' || isBlockedByDependency;

    let blockExplanation = '';
    if (t.status === 'Blocked' && t.blockerReason) {
      blockExplanation = t.blockerReason;
    } else if (incompleteUpstream.length > 0 && t.status !== 'Done') {
      const first = incompleteUpstream[0];
      blockExplanation = `Blocked until "${first.title}" (${first.status}) is completed${
        incompleteUpstream.length > 1 ? ` (+${incompleteUpstream.length - 1} more)` : ''
      }.`;
    } else if (t.status === 'Waiting for Client' && t.waitingForClientReason) {
      blockExplanation = `Waiting on client: ${t.waitingForClientReason}`;
    } else if (t.status === 'Blocked') {
      blockExplanation = 'Marked as Blocked — review dependencies or missing inputs.';
    }

    out[t.id] = {
      taskId: t.id,
      incompleteUpstream,
      allUpstream,
      downstreamDependents,
      isBlockedByDependency,
      effectiveBlocked,
      blockExplanation,
    };
  }

  return out;
}

export function computeScheduleTimeline(tasks: ProjectTask[]): {
  nodes: ScheduledTaskNode[];
  totalEstimatedDays: number;
  delayedTaskCount: number;
} {
  const diagnostics = computeDependencyDiagnostics(tasks);
  const byId = new Map<string, ProjectTask>(tasks.map((t) => [t.id, t]));
  const startCache = new Map<string, number>();
  const endCache = new Map<string, number>();
  const delayedCache = new Map<string, { delayed: boolean; reason: string }>();
  const visiting = new Set<string>();

  function resolveTiming(taskId: string): { start: number; end: number; delayed: boolean; reason: string } {
    if (startCache.has(taskId)) {
      const d = delayedCache.get(taskId)!;
      return {
        start: startCache.get(taskId)!,
        end: endCache.get(taskId)!,
        delayed: d.delayed,
        reason: d.reason,
      };
    }

    const task = byId.get(taskId);
    if (!task) return { start: 0, end: 1, delayed: false, reason: '' };

    const duration =
      typeof task.estimatedDays === 'number' && task.estimatedDays > 0 ? task.estimatedDays : 2;

    if (visiting.has(taskId)) {
      // Cycle safety guard
      const start = Math.max(0, task.startDayOffset || 0);
      return { start, end: start + duration, delayed: true, reason: 'Circular dependency detected' };
    }

    visiting.add(taskId);
    let earliestStart = Math.max(0, task.startDayOffset || 0);
    let delayed = task.status === 'Blocked' || task.status === 'Waiting for Client';
    let reason =
      task.status === 'Waiting for Client'
        ? task.waitingForClientReason || 'Waiting for client input'
        : task.status === 'Blocked'
        ? task.blockerReason || 'Task is blocked'
        : '';

    for (const depId of task.dependsOnTaskIds || []) {
      if (!byId.has(depId)) continue;
      const upstream = resolveTiming(depId);
      if (upstream.end > earliestStart) {
        earliestStart = upstream.end;
      }
      const upstreamTask = byId.get(depId)!;
      if (upstreamTask.status !== 'Done' && (upstream.delayed || upstreamTask.status === 'Waiting for Client' || upstreamTask.status === 'Blocked')) {
        delayed = true;
        if (!reason) {
          reason = `Delayed by upstream task "${upstreamTask.title}" (${upstreamTask.status})`;
        }
      }
    }
    visiting.delete(taskId);

    const end = earliestStart + duration;
    startCache.set(taskId, earliestStart);
    endCache.set(taskId, end);
    delayedCache.set(taskId, { delayed: task.status === 'Done' ? false : delayed, reason });
    return {
      start: earliestStart,
      end,
      delayed: task.status === 'Done' ? false : delayed,
      reason,
    };
  }

  let totalEstimatedDays = 0;
  let delayedTaskCount = 0;

  const nodes: ScheduledTaskNode[] = tasks.map((task) => {
    const resolved = resolveTiming(task.id);
    if (resolved.end > totalEstimatedDays) {
      totalEstimatedDays = resolved.end;
    }
    if (resolved.delayed) {
      delayedTaskCount += 1;
    }
    const durationDays =
      typeof task.estimatedDays === 'number' && task.estimatedDays > 0 ? task.estimatedDays : 2;

    return {
      task,
      computedStartDay: resolved.start,
      computedEndDay: resolved.end,
      durationDays,
      isScheduleDelayed: resolved.delayed,
      delayReason: resolved.reason,
      diagnostic: diagnostics[task.id],
    };
  });

  nodes.sort(
    (a, b) =>
      a.computedStartDay - b.computedStartDay ||
      (a.task.priority === 'High' ? -1 : 1) - (b.task.priority === 'High' ? -1 : 1)
  );

  return {
    nodes,
    totalEstimatedDays: Math.max(totalEstimatedDays, nodes.length > 0 ? 1 : 0),
    delayedTaskCount,
  };
}

export function computePhaseSummaries(
  phases: WorkflowPhase[],
  tasks: ProjectTask[]
): PhaseExecutionSummary[] {
  const diagnostics = computeDependencyDiagnostics(tasks);
  const grouped = new Map<string, ProjectTask[]>();
  const normalizedPhaseNames = new Map<string, string>();

  for (const p of phases) {
    normalizedPhaseNames.set(p.name.trim().toLowerCase(), p.name);
    grouped.set(p.name, []);
  }

  for (const t of tasks) {
    const rawPhase = (t.phase || 'General').trim();
    const matchedName = normalizedPhaseNames.get(rawPhase.toLowerCase()) || rawPhase;
    const list = grouped.get(matchedName) || [];
    list.push(t);
    grouped.set(matchedName, list);
  }

  const orderedPhases: Array<WorkflowPhase | { id: string; name: string; objective: string; source: 'Custom'; estimatedEffortNote: string }> = [
    ...phases,
  ];
  for (const phaseName of grouped.keys()) {
    if (!phases.some((p) => p.name === phaseName)) {
      orderedPhases.push({
        id: `custom_${phaseName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        name: phaseName,
        objective: 'Additional tasks grouped under this phase.',
        source: 'Custom',
        estimatedEffortNote: 'Based on active tasks',
      });
    }
  }

  return orderedPhases.map((phase) => {
    const phaseTasks = grouped.get(phase.name) || [];
    let doneCount = 0;
    let inProgressCount = 0;
    let waitingCount = 0;
    let blockedCount = 0;
    let todoCount = 0;

    for (const t of phaseTasks) {
      if (t.status === 'Done') doneCount += 1;
      else if (t.status === 'In Progress') inProgressCount += 1;
      else if (t.status === 'Waiting for Client') waitingCount += 1;
      else if (t.status === 'Blocked' || diagnostics[t.id]?.isBlockedByDependency) blockedCount += 1;
      else todoCount += 1;
    }

    let status: PhaseExecutionSummary['status'] = 'Not Started';
    if (phaseTasks.length > 0 && doneCount === phaseTasks.length) {
      status = 'Completed';
    } else if (blockedCount > 0) {
      status = 'Blocked';
    } else if (waitingCount > 0 && inProgressCount === 0) {
      status = 'Waiting on Client';
    } else if (inProgressCount > 0 || doneCount > 0) {
      status = 'In Progress';
    }

    const totalPhaseDays = phaseTasks.reduce(
      (sum, t) => sum + (typeof t.estimatedDays === 'number' && t.estimatedDays > 0 ? t.estimatedDays : 0),
      0
    );

    return {
      id: phase.id,
      name: phase.name,
      objective: phase.objective,
      source: phase.source,
      estimatedEffortNote: phase.estimatedEffortNote,
      estimatedDays:
        'estimatedDays' in phase && typeof phase.estimatedDays === 'number'
          ? phase.estimatedDays
          : totalPhaseDays || undefined,
      dependsOnPhases:
        'dependsOnPhases' in phase && Array.isArray(phase.dependsOnPhases)
          ? phase.dependsOnPhases
          : [],
      approvalGate: 'approvalGate' in phase ? phase.approvalGate : undefined,
      tasks: phaseTasks,
      doneCount,
      inProgressCount,
      waitingCount,
      blockedCount,
      todoCount,
      status,
    };
  });
}

export function getEffectiveProjectTaskStats(project: Project, tasks?: ProjectTask[]): ProjectTaskStats {
  if (tasks && tasks.length > 0) {
    return computeTaskStats(tasks);
  }
  if (project.taskStats) {
    return project.taskStats;
  }
  return {
    total: 0,
    todo: 0,
    inProgress: 0,
    waitingForClient: 0,
    blocked: 0,
    done: 0,
    pendingApprovals: 0,
  };
}
