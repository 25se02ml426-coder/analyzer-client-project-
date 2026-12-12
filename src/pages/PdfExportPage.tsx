import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Download, Copy, Check, FileText } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useWorkspace } from '../context/WorkspaceContext';
import type { GeneratedPdfResult } from '../lib/pdfExport';

export function PdfExportPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const {
    activeProject,
    activeTasks,
    loadingActiveProject,
    loadProjectDetail,
    triggerPdfForProject,
    lastGeneratedPdf,
  } = useWorkspace();

  const [pdfResult, setPdfResult] = useState<GeneratedPdfResult | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);

  useEffect(() => {
    if (projectId) {
      loadProjectDetail(projectId);
    }
  }, [projectId, loadProjectDetail]);

  useEffect(() => {
    if (activeProject && activeProject.id === projectId) {
      if (lastGeneratedPdf?.projectId === activeProject.id) {
        setPdfResult(lastGeneratedPdf.pdf);
      } else {
        const generated = triggerPdfForProject(activeProject, activeTasks);
        setPdfResult(generated);
      }
    }
  }, [activeProject, activeTasks, projectId]);

  const handleCopyMarkdown = async () => {
    if (!activeProject) return;
    const md = `# ${activeProject.title} (Scope v${activeProject.currentScopeVersion})
Client: ${activeProject.clientName} | Budget: ${activeProject.budgetSummary} | Timeline: ${activeProject.timelineSummary}

## Overview
${activeProject.summary}

## Confirmed Requirements
${activeProject.confirmedRequirements.map((r) => `- [${r.category}] ${r.text} (Evidence: "${r.evidence}")`).join('\n')}

## Deliverables
${activeProject.deliverables.map((d) => `- [${d.confirmed ? 'Confirmed' : 'AI Suggested'}] ${d.title}: ${d.description}`).join('\n')}

## Workflow Phases (AI Recommendation)
${activeProject.workflowPlan.phases.map((p) => `### ${p.name}\n${p.objective}\n${p.tasks.map((t) => `- ${t}`).join('\n')}`).join('\n\n')}
`;
    await navigator.clipboard.writeText(md);
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 2000);
  };

  if (loadingActiveProject || !activeProject || activeProject.id !== projectId) {
    return (
      <AppShell breadcrumb="Export PDF / Loading...">
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Preparing document export...
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      breadcrumb={`${activeProject.title} / PDF & Document Export`}
      primaryAction={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
          >
            {copiedMd ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedMd ? 'Copied Markdown' : 'Copy Markdown'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const latest = triggerPdfForProject(activeProject, activeTasks);
              setPdfResult(latest);
              latest.download();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] rounded-lg whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download PDF</span>
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900">
              Project Brief &amp; Plan Export
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Downloadable PDF separating client-confirmed requirements from AI workflow recommendations and pending decisions.
            </p>
          </div>
          {pdfResult && (
            <span className="font-mono text-xs text-slate-500 flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-[#1E40AF]" />
              {pdfResult.fileName}
            </span>
          )}
        </div>

        {pdfResult && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <iframe
              title="Project Brief PDF Preview"
              src={pdfResult.blobUrl}
              className="w-full h-[760px]"
            />
          </div>
        )}
      </div>
    </AppShell>
  );
}
