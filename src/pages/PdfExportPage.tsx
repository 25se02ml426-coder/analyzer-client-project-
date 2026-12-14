import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Eye,
  FileText,
  Layers,
  LayoutGrid,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useWorkspace } from '../context/WorkspaceContext';
import { generateProjectPlanBlueprint } from '../lib/apiClient';
import {
  renderArchitectureDiagram,
  renderErDiagram,
  renderSystemWorkflowDiagram,
  renderUiMockupImage,
} from '../lib/pdfDiagramRenderer';
import {
  buildDeterministicPlanSpec,
  generateConsultancyProjectPlanPdf,
  projectPlanToMarkdown,
  type GeneratedPdfResult,
} from '../lib/pdfExport';
import type { ProjectPlanDocumentSpec } from '../types/project';

type ExportViewTab = 'pdf' | 'mockups' | 'diagrams';

export function PdfExportPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const {
    activeProject,
    activeTasks,
    activeFeedback,
    activeScopeVersions,
    loadingActiveProject,
    loadProjectDetail,
  } = useWorkspace();

  const [planSpec, setPlanSpec] = useState<ProjectPlanDocumentSpec | null>(null);
  const [isAiEnhanced, setIsAiEnhanced] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [pdfResult, setPdfResult] = useState<GeneratedPdfResult | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);
  const [viewTab, setViewTab] = useState<ExportViewTab>('pdf');

  useEffect(() => {
    if (projectId) {
      loadProjectDetail(projectId);
    }
  }, [projectId, loadProjectDetail]);

  const cacheKey = useMemo(() => {
    if (!activeProject) return '';
    return `briefready_plan_spec_${activeProject.id}_v${activeProject.currentScopeVersion}_${activeProject.updatedAt}_noauth`;
  }, [activeProject]);

  useEffect(() => {
    if (!activeProject || activeProject.id !== projectId) return;

    let restored: ProjectPlanDocumentSpec | null = null;
    if (cacheKey) {
      try {
        const raw = sessionStorage.getItem(cacheKey);
        if (raw) {
          restored = JSON.parse(raw) as ProjectPlanDocumentSpec;
        }
      } catch {
        restored = null;
      }
    }

    if (restored) {
      setPlanSpec(restored);
      setIsAiEnhanced(true);
      setPdfResult(generateConsultancyProjectPlanPdf(activeProject, activeTasks, restored));
    } else {
      const fallback = buildDeterministicPlanSpec(activeProject, activeTasks, activeFeedback);
      setPlanSpec(fallback);
      setIsAiEnhanced(false);
      setPdfResult(generateConsultancyProjectPlanPdf(activeProject, activeTasks, fallback));
    }
  }, [activeProject, activeTasks, activeFeedback, projectId, cacheKey]);

  const handleSynthesizeAiPlan = async () => {
    if (!activeProject || generatingAi) return;
    setGeneratingAi(true);
    setAiError(null);
    try {
      const aiSpec = await generateProjectPlanBlueprint({
        project: activeProject,
        tasks: activeTasks,
        feedback: activeFeedback,
        scopeVersions: activeScopeVersions,
      });
      if (cacheKey) {
        try {
          sessionStorage.setItem(cacheKey, JSON.stringify(aiSpec));
        } catch {
          // Ignore storage quota issues
        }
      }
      setPlanSpec(aiSpec);
      setIsAiEnhanced(true);
      const nextPdf = generateConsultancyProjectPlanPdf(activeProject, activeTasks, aiSpec);
      setPdfResult(nextPdf);
    } catch (err: any) {
      setAiError(err?.message || 'Failed to synthesize full AI consultancy plan.');
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleCopyMarkdown = async () => {
    if (!activeProject || !planSpec) return;
    const md = projectPlanToMarkdown(activeProject, planSpec);
    await navigator.clipboard.writeText(md);
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 2000);
  };

  const renderedScreens = useMemo(() => {
    if (!planSpec) return [];
    return planSpec.sectionGUiUxDesign.screens
      .filter((s) => s.included && s.archetype !== 'auth')
      .map((screen, idx) => {
        const normalizedScreen = { ...screen, screenNumber: idx + 1 };
        let imgUrl = '';
        try {
          imgUrl = renderUiMockupImage(
            normalizedScreen,
            planSpec.sectionAOverview.projectName,
            planSpec.sectionAOverview.clientName
          );
        } catch {
          imgUrl = '';
        }
        return { screen: normalizedScreen, imgUrl };
      });
  }, [planSpec]);

  const renderedDiagrams = useMemo(() => {
    if (!planSpec) return null;
    try {
      return {
        workflowImg: renderSystemWorkflowDiagram(
          planSpec.sectionFSystemWorkflow,
          planSpec.sectionAOverview.projectName
        ),
        erImg: renderErDiagram(
          planSpec.sectionHDatabaseDesign.entities,
          planSpec.sectionHDatabaseDesign.relationships
        ),
        archImg: renderArchitectureDiagram(
          planSpec.sectionITechnicalArchitecture,
          planSpec.sectionAOverview.projectName
        ),
      };
    } catch {
      return null;
    }
  }, [planSpec]);

  if (loadingActiveProject || !activeProject || activeProject.id !== projectId) {
    return (
      <AppShell breadcrumb="Export PDF / Loading...">
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Preparing client-specific project plan export...
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      breadcrumb={`${activeProject.title} / Project Plan PDF`}
      primaryAction={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSynthesizeAiPlan}
            disabled={generatingAi}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1E40AF] bg-[#EFF6FF] border border-[#BFDBFE] hover:bg-[#DBEAFE] disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0"
          >
            {generatingAi ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isAiEnhanced ? (
              <RefreshCw className="w-3.5 h-3.5" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {generatingAi
                ? 'Synthesizing Plan...'
                : isAiEnhanced
                ? 'Regenerate AI Plan'
                : 'Generate Full AI Plan (A–L)'}
            </span>
          </button>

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
              if (!planSpec) return;
              const latest = generateConsultancyProjectPlanPdf(activeProject, activeTasks, planSpec);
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
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="font-display text-2xl font-bold text-slate-900">
                Consultancy Project Plan &amp; UI Blueprint
              </h1>
              <span
                className={`text-[11px] font-medium px-2.5 py-0.5 rounded border ${
                  isAiEnhanced
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {isAiEnhanced ? 'AI Full Blueprint (Sections A–L)' : 'Standard Scope Baseline'}
              </span>
            </div>
            <p className="text-sm text-slate-600 mt-1">
              Complete 12-section client-specific proposal covering requirements, clarifications, risk matrix, system workflow diagram, bespoke UI mockups, ER database schema, technical architecture, 7-phase roadmap, QA, and deliverables.
            </p>
          </div>
          {pdfResult && (
            <span className="font-mono text-xs text-slate-500 flex items-center gap-1.5 shrink-0">
              <FileText className="w-4 h-4 text-[#1E40AF]" />
              {pdfResult.fileName}
            </span>
          )}
        </div>

        {!isAiEnhanced && !generatingAi && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-700 leading-relaxed">
              <span className="font-semibold text-slate-900">Want deep Business Analyst, Architect &amp; UI/UX synthesis?</span>{' '}
              Click <span className="font-semibold text-[#1E40AF]">Generate Full AI Plan (A–L)</span> to analyze {activeProject.clientName}&apos;s brief into tailored requirement tables, domain risk analysis, ER database schemas, architecture layers, and custom visual UI screen mockups.
            </div>
            <button
              type="button"
              onClick={handleSynthesizeAiPlan}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] rounded-lg whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Generate Full AI Plan</span>
            </button>
          </div>
        )}

        {aiError && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-2.5 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">AI Project Plan Generation Failed</div>
              <div className="mt-0.5">{aiError}</div>
            </div>
          </div>
        )}

        {/* View Switcher */}
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setViewTab('pdf')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
              viewTab === 'pdf'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>PDF Document Preview</span>
          </button>
          <button
            type="button"
            onClick={() => setViewTab('mockups')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
              viewTab === 'mockups'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Section G: UI/UX Mockups ({renderedScreens.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setViewTab('diagrams')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
              viewTab === 'diagrams'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>System, ER &amp; Architecture Diagrams</span>
          </button>
        </div>

        {viewTab === 'pdf' && pdfResult && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            <iframe
              title="Project Plan PDF Preview"
              src={pdfResult.blobUrl}
              className="w-full h-[820px]"
            />
          </div>
        )}

        {viewTab === 'mockups' && planSpec && (
          <div className="space-y-6">
            {renderedScreens.map(({ screen, imgUrl }) => (
              <div
                key={screen.id}
                className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      {screen.screenNumber}. {screen.title}
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {screen.purpose} · Target Users: <span className="font-medium">{screen.targetUsers}</span>
                    </p>
                  </div>
                  <span className="text-[11px] font-medium px-2.5 py-1 rounded bg-slate-100 text-slate-700 self-start">
                    {screen.groundingStatus}
                  </span>
                </div>

                {imgUrl && (
                  <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                    <img src={imgUrl} alt={screen.title} className="w-full h-auto block" />
                  </div>
                )}

                {screen.interactions.length > 0 && (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                        <tr>
                          <th className="px-3.5 py-2.5 font-semibold">Element</th>
                          <th className="px-3.5 py-2.5 font-semibold">Type</th>
                          <th className="px-3.5 py-2.5 font-semibold">User Interaction Behavior</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {screen.interactions.map((it, idx) => (
                          <tr key={idx}>
                            <td className="px-3.5 py-2 font-medium text-slate-900">{it.element}</td>
                            <td className="px-3.5 py-2 text-slate-600">{it.actionType}</td>
                            <td className="px-3.5 py-2 text-slate-700">{it.behavior}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {viewTab === 'diagrams' && renderedDiagrams && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h2 className="font-display text-base font-bold text-slate-900">
                Section F — End-to-End System Workflow Diagram
              </h2>
              <img
                src={renderedDiagrams.workflowImg}
                alt="System Workflow Diagram"
                className="w-full h-auto rounded-lg border border-slate-200"
              />
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h2 className="font-display text-base font-bold text-slate-900">
                Section H — Entity-Relationship (ER) Database Diagram
              </h2>
              <img
                src={renderedDiagrams.erImg}
                alt="Entity Relationship Diagram"
                className="w-full h-auto rounded-lg border border-slate-200"
              />
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h2 className="font-display text-base font-bold text-slate-900">
                Section I — Technical Architecture Diagram
              </h2>
              <img
                src={renderedDiagrams.archImg}
                alt="Technical Architecture Diagram"
                className="w-full h-auto rounded-lg border border-slate-200"
              />
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
