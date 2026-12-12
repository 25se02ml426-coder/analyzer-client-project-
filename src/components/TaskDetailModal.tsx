import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ClientApprovalStatus,
  ProjectTask,
  TaskAcceptanceCriterion,
  TaskPriority,
  TaskSource,
  TaskStatus,
  TaskSubtask,
  WorkflowPhase,
} from '../types/project';

export interface TaskModalSubmitPayload {
  title: string;
  description: string;
  phase: string;
  status: TaskStatus;
  priority: TaskPriority;
  source: TaskSource;
  assigneeRole: string;
  estimatedDays: number;
  startDayOffset: number;
  durationNote: string;
  relatedRequirementText: string;
  notes: string;
  waitingForClientReason: string;
  blockerReason: string;
  requiredInputs: string[];
  dependsOnTaskIds: string[];
  subtasks: TaskSubtask[];
  acceptanceCriteria: TaskAcceptanceCriterion[];
  approvalRequired: boolean;
  clientApprovalStatus: ClientApprovalStatus;
}

interface TaskDetailModalProps {
  open: boolean;
  task: ProjectTask | null;
  phases: WorkflowPhase[];
  allTasks: ProjectTask[];
  defaultPhase?: string;
  saving?: boolean;
  onClose: () => void;
  onSubmit: (payload: TaskModalSubmitPayload) => Promise<void>;
}

const ROLE_PRESETS = ['Freelancer', 'Client', 'Shared / To be confirmed'];

export function TaskDetailModal({
  open,
  task,
  phases,
  allTasks,
  defaultPhase,
  saving = false,
  onClose,
  onSubmit,
}: TaskDetailModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [phase, setPhase] = useState('');
  const [status, setStatus] = useState<TaskStatus>('Todo');
  const [priority, setPriority] = useState<TaskPriority>('Medium');
  const [source, setSource] = useState<TaskSource>('Manual');
  const [assigneeRole, setAssigneeRole] = useState('Freelancer');
  const [estimatedDays, setEstimatedDays] = useState<number>(2);
  const [startDayOffset, setStartDayOffset] = useState<number>(0);
  const [durationNote, setDurationNote] = useState('');
  const [relatedRequirementText, setRelatedRequirementText] = useState('');
  const [notes, setNotes] = useState('');
  const [waitingForClientReason, setWaitingForClientReason] = useState('');
  const [blockerReason, setBlockerReason] = useState('');
  const [requiredInputs, setRequiredInputs] = useState<string[]>([]);
  const [dependsOnTaskIds, setDependsOnTaskIds] = useState<string[]>([]);
  const [subtasks, setSubtasks] = useState<TaskSubtask[]>([]);
  const [acceptanceCriteria, setAcceptanceCriteria] = useState<TaskAcceptanceCriterion[]>([]);
  const [approvalRequired, setApprovalRequired] = useState(false);
  const [clientApprovalStatus, setClientApprovalStatus] =
    useState<ClientApprovalStatus>('Not Required');

  const [newInputText, setNewInputText] = useState('');
  const [newSubtaskText, setNewSubtaskText] = useState('');
  const [newCriterionText, setNewCriterionText] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    setNewInputText('');
    setNewSubtaskText('');
    setNewCriterionText('');

    if (task) {
      setTitle(task.title);
      setDescription(task.description || '');
      setPhase(task.phase || phases[0]?.name || 'General');
      setStatus(task.status);
      setPriority(task.priority);
      setSource(task.source);
      setAssigneeRole(task.assigneeRole || 'Freelancer');
      setEstimatedDays(typeof task.estimatedDays === 'number' && task.estimatedDays > 0 ? task.estimatedDays : 2);
      setStartDayOffset(typeof task.startDayOffset === 'number' ? task.startDayOffset : 0);
      setDurationNote(task.durationNote || '');
      setRelatedRequirementText(task.relatedRequirementText || '');
      setNotes(task.notes || '');
      setWaitingForClientReason(task.waitingForClientReason || '');
      setBlockerReason(task.blockerReason || '');
      setRequiredInputs(task.requiredInputs || []);
      setDependsOnTaskIds(task.dependsOnTaskIds || []);
      setSubtasks(task.subtasks || []);
      setAcceptanceCriteria(task.acceptanceCriteria || []);
      setApprovalRequired(Boolean(task.approvalRequired));
      setClientApprovalStatus(
        task.clientApprovalStatus ||
          (task.approvalRequired ? 'Pending Client Approval' : 'Not Required')
      );
    } else {
      setTitle('');
      setDescription('');
      setPhase(defaultPhase || phases[0]?.name || 'Discovery & Planning');
      setStatus('Todo');
      setPriority('Medium');
      setSource('Manual');
      setAssigneeRole('Freelancer');
      setEstimatedDays(2);
      setStartDayOffset(0);
      setDurationNote('Est. 2 days');
      setRelatedRequirementText('');
      setNotes('');
      setWaitingForClientReason('');
      setBlockerReason('');
      setRequiredInputs([]);
      setDependsOnTaskIds([]);
      setSubtasks([]);
      setAcceptanceCriteria([]);
      setApprovalRequired(false);
      setClientApprovalStatus('Not Required');
    }
  }, [open, task, phases, defaultPhase]);

  // Prevent selecting self or any descendant that depends on this task (cycle safety)
  const forbiddenDependencyIds = useMemo(() => {
    const blockedIds = new Set<string>();
    if (!task) return blockedIds;
    blockedIds.add(task.id);

    const dependentsByParent = new Map<string, string[]>();
    for (const candidate of allTasks) {
      for (const depId of candidate.dependsOnTaskIds || []) {
        const list = dependentsByParent.get(depId) || [];
        list.push(candidate.id);
        dependentsByParent.set(depId, list);
      }
    }

    const queue = [task.id];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const childId of dependentsByParent.get(curr) || []) {
        if (!blockedIds.has(childId)) {
          blockedIds.add(childId);
          queue.push(childId);
        }
      }
    }
    return blockedIds;
  }, [task, allTasks]);

  const selectableDependencies = useMemo(() => {
    return allTasks.filter((t) => !forbiddenDependencyIds.has(t.id));
  }, [allTasks, forbiddenDependencyIds]);

  const selectedIncompleteDeps = useMemo(() => {
    return allTasks.filter(
      (t) => dependsOnTaskIds.includes(t.id) && t.status !== 'Done'
    );
  }, [allTasks, dependsOnTaskIds]);

  const phaseOptions = useMemo(() => {
    const names = new Set<string>(phases.map((p) => p.name));
    if (phase.trim()) names.add(phase.trim());
    return Array.from(names);
  }, [phases, phase]);

  if (!open) return null;

  const handleAddInput = () => {
    const trimmed = newInputText.trim();
    if (!trimmed) return;
    setRequiredInputs((prev) => [...prev, trimmed]);
    setNewInputText('');
  };

  const handleAddSubtask = () => {
    const trimmed = newSubtaskText.trim();
    if (!trimmed) return;
    setSubtasks((prev) => [
      ...prev,
      { id: `sub_${Date.now()}_${prev.length}`, title: trimmed, completed: false },
    ]);
    setNewSubtaskText('');
  };

  const handleAddCriterion = () => {
    const trimmed = newCriterionText.trim();
    if (!trimmed) return;
    setAcceptanceCriteria((prev) => [
      ...prev,
      {
        id: `tac_${Date.now()}_${prev.length}`,
        text: trimmed,
        approved: false,
        completed: false,
      },
    ]);
    setNewCriterionText('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setLocalError('Task title is required.');
      return;
    }
    setLocalError(null);
    await onSubmit({
      title: title.trim(),
      description: description.trim(),
      phase: phase.trim() || 'General',
      status,
      priority,
      source,
      assigneeRole: assigneeRole.trim() || 'Freelancer',
      estimatedDays: estimatedDays > 0 ? estimatedDays : 1,
      startDayOffset: Math.round(Math.max(0, startDayOffset || 0)),
      durationNote:
        durationNote.trim() ||
        `Est. ${estimatedDays} day${estimatedDays === 1 ? '' : 's'}`,
      relatedRequirementText: relatedRequirementText.trim(),
      notes: notes.trim(),
      waitingForClientReason: waitingForClientReason.trim(),
      blockerReason: blockerReason.trim(),
      requiredInputs,
      dependsOnTaskIds,
      subtasks,
      acceptanceCriteria,
      approvalRequired,
      clientApprovalStatus: approvalRequired
        ? clientApprovalStatus === 'Not Required'
          ? 'Pending Client Approval'
          : clientApprovalStatus
        : 'Not Required',
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={task ? `Edit task ${task.title}` : 'Create execution task'}
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-slate-900 truncate">
              {task ? 'Edit Execution Task' : 'New Execution Task'}
            </h2>
            <p className="text-xs text-slate-500">
              {task
                ? `Source: ${task.source} · Configure dependencies, inputs, schedule, and Definition of Done.`
                : 'Add a tracked execution task with dependencies, required inputs, and acceptance criteria.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {localError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {localError}
            </div>
          )}

          {/* Core Task Metadata */}
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Task Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Integrate Razorpay UPI & Card Checkout"
                className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#1E40AF]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Description
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                placeholder="Actionable scope, expected output, or technical instructions..."
                className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#1E40AF]"
              />
            </div>

            <div className="grid sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Phase
                </label>
                <select
                  value={phase}
                  onChange={(e) => setPhase(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900"
                >
                  {phaseOptions.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Status
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TaskStatus)}
                  className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900"
                >
                  <option value="Todo">To Do</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Waiting for Client">Waiting for Client</option>
                  <option value="Blocked">Blocked</option>
                  <option value="Done">Completed</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Priority
                </label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TaskPriority)}
                  className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900"
                >
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Source Category
                </label>
                <select
                  value={source}
                  disabled={Boolean(task)}
                  onChange={(e) => setSource(e.target.value as TaskSource)}
                  className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                >
                  <option value="Client Confirmed">Client Confirmed</option>
                  <option value="AI Suggested">AI Suggested</option>
                  <option value="Scope Change Approved">Scope Change Approved</option>
                  <option value="Manual">Manual</option>
                </select>
              </div>
            </div>

            <div className="grid sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Responsible Role (never invent people)
                </label>
                <input
                  type="text"
                  list="role-presets"
                  value={assigneeRole}
                  onChange={(e) => setAssigneeRole(e.target.value)}
                  placeholder="Freelancer, Client, or To be confirmed"
                  className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg text-slate-900"
                />
                <datalist id="role-presets">
                  {ROLE_PRESETS.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Est. Duration (Days)
                </label>
                <input
                  type="number"
                  min={0.5}
                  max={365}
                  step={0.5}
                  value={estimatedDays}
                  onChange={(e) => setEstimatedDays(Number(e.target.value) || 1)}
                  className="w-full px-3 py-2 text-xs font-mono bg-[#F8FAFC] border border-slate-300 rounded-lg text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Start Offset (Day)
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  step={1}
                  value={startDayOffset}
                  onChange={(e) => setStartDayOffset(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 text-xs font-mono bg-[#F8FAFC] border border-slate-300 rounded-lg text-slate-900"
                />
              </div>
            </div>

            {(status === 'Waiting for Client' || waitingForClientReason) && (
              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-lg space-y-1.5">
                <label className="block text-xs font-semibold text-amber-900">
                  Waiting for Client — Missing Information / Input
                </label>
                <input
                  type="text"
                  value={waitingForClientReason}
                  onChange={(e) => setWaitingForClientReason(e.target.value)}
                  placeholder="e.g., Waiting for updated Excel inventory & product photos"
                  className="w-full px-3 py-2 text-xs bg-white border border-amber-300 rounded-lg text-slate-900"
                />
              </div>
            )}

            {(status === 'Blocked' || blockerReason) && (
              <div className="p-3 bg-red-50/70 border border-red-200 rounded-lg space-y-1.5">
                <label className="block text-xs font-semibold text-red-900">
                  Blocker / Risk Explanation
                </label>
                <input
                  type="text"
                  value={blockerReason}
                  onChange={(e) => setBlockerReason(e.target.value)}
                  placeholder="Explain what prevents this task from starting or finishing..."
                  className="w-full px-3 py-2 text-xs bg-white border border-red-300 rounded-lg text-slate-900"
                />
              </div>
            )}
          </div>

          {/* Client Approval Gate */}
          <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-lg space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={approvalRequired}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setApprovalRequired(checked);
                    if (!checked) setClientApprovalStatus('Not Required');
                    else if (clientApprovalStatus === 'Not Required') {
                      setClientApprovalStatus('Pending Client Approval');
                    }
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-[#1E40AF]"
                />
                <ShieldCheck className="w-4 h-4 text-[#1E40AF]" />
                <span>Requires Client Approval Before Sign-off</span>
              </label>

              {approvalRequired && (
                <select
                  value={clientApprovalStatus}
                  onChange={(e) =>
                    setClientApprovalStatus(e.target.value as ClientApprovalStatus)
                  }
                  className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-900"
                >
                  <option value="Pending Client Approval">Pending Client Approval</option>
                  <option value="Approved">Approved</option>
                </select>
              )}
            </div>
            <input
              type="text"
              value={relatedRequirementText}
              onChange={(e) => setRelatedRequirementText(e.target.value)}
              placeholder="Linked client requirement (optional)"
              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-800"
            />
          </div>

          {/* Upstream Dependencies */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">
                Upstream Task Dependencies ({dependsOnTaskIds.length})
              </span>
              <span className="text-xs text-slate-500">
                Tasks that must finish before this task starts
              </span>
            </div>
            {selectedIncompleteDeps.length > 0 && (
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
                <span>
                  {selectedIncompleteDeps.length} upstream dependency{' '}
                  {selectedIncompleteDeps.length === 1 ? 'task is' : 'tasks are'} not Done yet (
                  {selectedIncompleteDeps.map((d) => d.title).join(', ')}).
                </span>
              </div>
            )}
            {selectableDependencies.length === 0 ? (
              <p className="text-xs text-slate-500">No other eligible tasks available to link.</p>
            ) : (
              <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100 bg-[#F8FAFC]">
                {selectableDependencies.map((dep) => {
                  const checked = dependsOnTaskIds.includes(dep.id);
                  return (
                    <label
                      key={dep.id}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-slate-100/70"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setDependsOnTaskIds((prev) => [...prev, dep.id]);
                            } else {
                              setDependsOnTaskIds((prev) => prev.filter((id) => id !== dep.id));
                            }
                          }}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-[#1E40AF]"
                        />
                        <span className="font-medium text-slate-800 truncate">{dep.title}</span>
                      </span>
                      <span className="text-slate-500 whitespace-nowrap shrink-0">
                        {dep.phase} · {dep.status}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Required Inputs & Resources */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-900">
              Required Inputs &amp; Resources ({requiredInputs.length})
            </span>
            {requiredInputs.length > 0 && (
              <div className="space-y-1.5">
                {requiredInputs.map((inp, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#F8FAFC] border border-slate-200 rounded-lg text-xs"
                  >
                    <span className="text-slate-800">{inp}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setRequiredInputs((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newInputText}
                onChange={(e) => setNewInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddInput();
                  }
                }}
                placeholder="Add required input or client resource..."
                className="flex-1 px-3 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                onClick={handleAddInput}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Input
              </button>
            </div>
          </div>

          {/* Subtasks */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-900">
              Subtasks ({subtasks.filter((s) => s.completed).length}/{subtasks.length})
            </span>
            {subtasks.length > 0 && (
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                {subtasks.map((sub, idx) => (
                  <div key={sub.id} className="px-3 py-2 flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer flex-1 min-w-0">
                      <input
                        type="checkbox"
                        checked={sub.completed}
                        onChange={(e) =>
                          setSubtasks((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, completed: e.target.checked } : item
                            )
                          )
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-[#1E40AF]"
                      />
                      <span className={sub.completed ? 'line-through text-slate-400' : ''}>
                        {sub.title}
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setSubtasks((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newSubtaskText}
                onChange={(e) => setNewSubtaskText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddSubtask();
                  }
                }}
                placeholder="Add actionable subtask..."
                className="flex-1 px-3 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                onClick={handleAddSubtask}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Subtask
              </button>
            </div>
          </div>

          {/* Acceptance Criteria (Definition of Done) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">
                Task Acceptance Criteria / Definition of Done (
                {acceptanceCriteria.filter((c) => c.completed).length}/{acceptanceCriteria.length})
              </span>
              <span className="text-xs text-slate-500">
                Editable &amp; approvable completion checks
              </span>
            </div>
            {acceptanceCriteria.length > 0 && (
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                {acceptanceCriteria.map((ac, idx) => (
                  <div
                    key={ac.id}
                    className="p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                      <input
                        type="checkbox"
                        checked={ac.completed}
                        title="Mark criterion met"
                        onChange={(e) =>
                          setAcceptanceCriteria((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, completed: e.target.checked } : item
                            )
                          )
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-[#16A34A]"
                      />
                      <input
                        type="text"
                        value={ac.text}
                        onChange={(e) =>
                          setAcceptanceCriteria((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, text: e.target.value } : item
                            )
                          )
                        }
                        className="flex-1 px-2 py-1 bg-white border border-slate-200 rounded text-slate-800 focus:outline-none focus:border-[#1E40AF]"
                      />
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setAcceptanceCriteria((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, approved: !item.approved } : item
                            )
                          )
                        }
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium whitespace-nowrap ${
                          ac.approved
                            ? 'bg-emerald-50 text-[#16A34A] border border-emerald-200'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{ac.approved ? 'Approved' : 'Approve'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setAcceptanceCriteria((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-slate-400 hover:text-red-600 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newCriterionText}
                onChange={(e) => setNewCriterionText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCriterion();
                  }
                }}
                placeholder="Add measurable completion criterion (Definition of Done)..."
                className="flex-1 px-3 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                onClick={handleAddCriterion}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Criterion
              </button>
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Execution Notes
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Progress notes, decisions, or handoff comments..."
              className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg text-slate-800"
            />
          </div>
        </form>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-[#F8FAFC] flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Check className="w-3.5 h-3.5" />
            )}
            <span>{task ? 'Save Task Changes' : 'Create Task'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
