import React, { useRef, useState } from 'react';
import { Send, Check, X, ArrowRight, Trash2, Loader2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

interface AssistantPanelProps {
  compact?: boolean;
}

const SUGGESTED_PROMPTS = [
  'What information is missing?',
  'Explain my project workflow',
  'Show pending questions',
  'Generate project PDF',
  'Create a task for adding payment integration',
  'Open dashboard',
];

export function AssistantPanel({ compact = false }: AssistantPanelProps) {
  const {
    activeProject,
    projects,
    chatHistory,
    assistantBusy,
    sendAssistantCommand,
    confirmAssistantTask,
    confirmAssistantTaskUpdate,
    dismissAssistantAction,
    clearChat,
  } = useWorkspace();

  const [input, setInput] = useState('');
  const [blockDownstreamMap, setBlockDownstreamMap] = useState<Record<string, boolean>>({});
  const listRef = useRef<HTMLDivElement>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || assistantBusy) return;
    const msg = input;
    setInput('');
    await sendAssistantCommand(msg);
    setTimeout(() => {
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
    }, 60);
  };

  return (
    <div className="flex flex-col h-full bg-white">
      <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900 truncate">
            Project Assistant
          </p>
          <p className="text-xs text-slate-500 truncate">
            {activeProject
              ? `Context: ${activeProject.title} · Scope v${activeProject.currentScopeVersion}`
              : `Context: ${projects.length} saved project${projects.length === 1 ? '' : 's'}`}
          </p>
        </div>
        <button
          type="button"
          onClick={clearChat}
          title="Clear conversation"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Clear
        </button>
      </div>

      <div ref={listRef} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
        {chatHistory.map((turn) => {
          const proposal = turn.action?.taskUpdateProposal;
          const alsoBlockDownstream = blockDownstreamMap[turn.id] ?? true;
          return (
            <div
              key={turn.id}
              className={`flex flex-col ${turn.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                  turn.role === 'user'
                    ? 'bg-[#0F172A] text-white'
                    : 'bg-[#F8FAFC] border border-slate-200 text-slate-800'
                }`}
              >
                <p className="whitespace-pre-wrap">{turn.content}</p>

                {turn.actionStatusText && (
                  <div className="mt-2.5 pt-2.5 border-t border-slate-200/80 text-xs font-medium text-[#1E40AF] flex items-center gap-1.5">
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    <span>{turn.actionStatusText}</span>
                  </div>
                )}

                {turn.action?.type === 'create_task' &&
                  turn.action.taskDraft &&
                  !turn.actionExecuted && (
                    <div className="mt-3 p-3.5 bg-white border border-slate-200 rounded-lg space-y-2">
                      <div className="text-xs font-semibold text-slate-900">
                        Confirm New Task Draft
                      </div>
                      <div className="text-sm font-medium text-slate-900">
                        {turn.action.taskDraft.title}
                      </div>
                      {turn.action.taskDraft.description && (
                        <p className="text-xs text-slate-600">
                          {turn.action.taskDraft.description}
                        </p>
                      )}
                      <div className="text-xs text-slate-500 flex items-center gap-2">
                        <span>Phase: {turn.action.taskDraft.phase}</span>
                        <span aria-hidden="true">·</span>
                        <span>Priority: {turn.action.taskDraft.priority}</span>
                      </div>
                      <div className="pt-2 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => confirmAssistantTask(turn.id, turn.action!)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Confirm &amp; Save Task
                        </button>
                        <button
                          type="button"
                          onClick={() => dismissAssistantAction(turn.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                {turn.action?.type === 'propose_task_update' &&
                  proposal &&
                  !turn.actionExecuted && (
                    <div className="mt-3 p-3.5 bg-white border border-amber-200 rounded-lg space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900">
                          Confirm Execution Status Update
                        </span>
                        <span className="text-[#D97706] font-semibold">
                          Approval Required
                        </span>
                      </div>
                      <div className="text-xs text-slate-600">
                        Project: <strong className="text-slate-900">{proposal.projectTitle}</strong>
                      </div>
                      <div className="p-2.5 bg-[#F8FAFC] border border-slate-200 rounded text-xs space-y-1">
                        <div className="font-semibold text-slate-900">{proposal.taskTitle}</div>
                        <div className="text-slate-600">
                          Status: <span>{proposal.currentStatus || 'Todo'}</span> →{' '}
                          <span className="font-semibold text-[#D97706]">
                            {proposal.suggestedStatus}
                          </span>
                        </div>
                        {proposal.reason && (
                          <div className="text-slate-600">Reason: {proposal.reason}</div>
                        )}
                      </div>

                      {proposal.scheduleImpact && (
                        <div className="text-xs text-slate-700">
                          <span className="font-semibold text-slate-900">Schedule impact: </span>
                          {proposal.scheduleImpact}
                        </div>
                      )}

                      {proposal.affectedDownstreamTasks.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-xs font-semibold text-slate-900">
                            Downstream Tasks Affected ({proposal.affectedDownstreamTasks.length}):
                          </div>
                          <ul className="list-disc pl-4 space-y-0.5 text-xs text-slate-600">
                            {proposal.affectedDownstreamTasks.map((dt) => (
                              <li key={dt.taskId}>
                                {dt.title} ({dt.currentStatus})
                              </li>
                            ))}
                          </ul>
                          <label className="flex items-center gap-2 text-xs text-slate-700 pt-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={alsoBlockDownstream}
                              onChange={(e) =>
                                setBlockDownstreamMap((prev) => ({
                                  ...prev,
                                  [turn.id]: e.target.checked,
                                }))
                              }
                              className="h-3.5 w-3.5 rounded border-slate-300 text-[#1E40AF]"
                            />
                            <span>
                              Also flag {proposal.affectedDownstreamTasks.length} downstream task
                              {proposal.affectedDownstreamTasks.length === 1 ? '' : 's'} as Blocked
                            </span>
                          </label>
                        </div>
                      )}

                      <div className="pt-1 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            confirmAssistantTaskUpdate(turn.id, turn.action!, alsoBlockDownstream)
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Confirm &amp; Update
                        </button>
                        <button
                          type="button"
                          onClick={() => dismissAssistantAction(turn.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
              </div>
            </div>
          );
        })}

        {assistantBusy && (
          <div className="flex items-start">
            <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-600 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#1E40AF]" />
              <span>Analysing project context...</span>
            </div>
          </div>
        )}
      </div>

      <div className="px-5 py-3 border-t border-slate-200 bg-[#F8FAFC]">
        {!compact && (
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {SUGGESTED_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={assistantBusy}
                onClick={() => sendAssistantCommand(prompt)}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-300 hover:text-slate-900 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {prompt}
              </button>
            ))}
          </div>
        )}
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about missing info, compare scope, or navigate..."
            className="flex-1 min-w-0 px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]/20 focus:border-[#1E40AF]"
          />
          <button
            type="submit"
            disabled={assistantBusy || !input.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  );
}
