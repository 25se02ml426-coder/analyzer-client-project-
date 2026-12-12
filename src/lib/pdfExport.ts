import { jsPDF } from 'jspdf';
import type { Project, ProjectTask } from '../types/project';

export interface GeneratedPdfResult {
  fileName: string;
  blobUrl: string;
  download: () => void;
}

export function generateProjectPlanPdf(project: Project, tasks: ProjectTask[] = []): GeneratedPdfResult {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 48;
  const maxWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (needed = 40) => {
    if (y + needed > pageHeight - 48) {
      doc.addPage();
      y = 52;
    }
  };

  const addSectionTitle = (title: string) => {
    ensureSpace(44);
    y += 10;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(title, margin, y);
    y += 6;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.75);
    doc.line(margin, y, pageWidth - margin, y);
    y += 14;
  };

  const addBodyText = (text: string, indent = 0, color: [number, number, number] = [51, 65, 85], fontSize = 10) => {
    if (!text) return;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(color[0], color[1], color[2]);
    const lines = doc.splitTextToSize(text, maxWidth - indent);
    for (const line of lines) {
      ensureSpace(16);
      doc.text(line, margin + indent, y);
      y += 14;
    }
  };

  // Document Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(30, 64, 175);
  doc.text('BRIEFREADY — PROJECT BRIEF & SCOPE SPECIFICATION', margin, y);
  y += 20;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(15, 23, 42);
  const titleLines = doc.splitTextToSize(project.title, maxWidth);
  for (const line of titleLines) {
    doc.text(line, margin, y);
    y += 24;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Client: ${project.clientName}   |   Scope Version: v${project.currentScopeVersion}   |   Status: ${project.status}   |   Channel: ${project.sourceChannel}`,
    margin,
    y
  );
  y += 14;
  doc.text(`Generated: ${new Date().toLocaleDateString()}   |   Workflow Approval: ${project.workflowPlan.approvedByFreelancer ? 'Approved' : 'Pending Freelancer Approval'}`, margin, y);
  y += 16;

  // Overview
  addSectionTitle('1. Project Overview');
  addBodyText(project.summary || 'To be confirmed');

  // Commercial & Timeline Considerations
  addSectionTitle('2. Budget & Timeline Considerations');
  addBodyText(`Stated Budget: ${project.budgetSummary || 'To be confirmed'}`);
  addBodyText(`Stated Deadline / Timeline: ${project.timelineSummary || 'To be confirmed'}`);
  y += 4;
  addBodyText(`AI Budget Note: ${project.workflowPlan.budgetConsiderations || 'Pending budget confirmation.'}`, 0, [71, 85, 105]);
  addBodyText(`AI Deadline Note: ${project.workflowPlan.deadlineConsiderations || 'Pending deadline confirmation.'}`, 0, [71, 85, 105]);

  // Confirmed Requirements
  addSectionTitle('3. Client-Confirmed Requirements (Verified Evidence)');
  if (project.confirmedRequirements.length === 0) {
    addBodyText('No confirmed requirements recorded yet.');
  } else {
    for (const req of project.confirmedRequirements) {
      ensureSpace(34);
      addBodyText(`• [${req.category}] ${req.text}`, 4, [15, 23, 42], 10);
      if (req.evidence) {
        addBodyText(`Evidence: "${req.evidence}"`, 14, [100, 116, 139], 9);
      }
      y += 2;
    }
  }

  // Unclear Requirements & Risks / Conflicts
  addSectionTitle('4. Unclear Phrases & Contradictions');
  if (project.unclearRequirements.length === 0 && project.contradictions.length === 0) {
    addBodyText('No ambiguous requirements or conflicting constraints detected.');
  } else {
    for (const u of project.unclearRequirements) {
      ensureSpace(36);
      addBodyText(
        `• [Unclear — ${u.resolved ? 'Clarified' : 'Needs Clarification'}] "${u.phrase}"`,
        4,
        [15, 23, 42],
        10
      );
      addBodyText(`Why unclear: ${u.whyUnclear} | Ask: ${u.suggestedQuestion}`, 14, [100, 116, 139], 9);
    }
    for (const c of project.contradictions) {
      ensureSpace(40);
      addBodyText(
        `• [Conflict — ${c.resolved ? 'Resolved' : 'Unresolved'}] "${c.itemA}" vs "${c.itemB}"`,
        4,
        [185, 28, 28],
        10
      );
      addBodyText(`Problem: ${c.explanation}`, 14, [71, 85, 105], 9);
      addBodyText(
        `Resolution: ${c.resolutionNote ? c.resolutionNote : c.resolutionPrompt}`,
        14,
        [100, 116, 139],
        9
      );
    }
  }

  // Deliverables
  addSectionTitle('5. Deliverables Checklist');
  if (project.deliverables.length === 0) {
    addBodyText('Deliverables to be confirmed.');
  } else {
    for (const del of project.deliverables) {
      const marker = del.confirmed ? '[Client Confirmed]' : `[${del.source}]`;
      addBodyText(`• ${marker} ${del.title} — ${del.description}`, 4);
    }
  }

  // Acceptance Criteria
  addSectionTitle('6. Acceptance Criteria');
  const criteria = project.acceptanceCriteria || [];
  if (criteria.length === 0) {
    addBodyText('Acceptance criteria to be confirmed with client.');
  } else {
    for (const ac of criteria) {
      addBodyText(
        `• [${ac.met ? 'Met' : 'Open'} · ${ac.source}] ${ac.criterion}`,
        4
      );
    }
  }

  // Responsibilities
  addSectionTitle('7. Responsibilities');
  if (project.responsibilities.length === 0) {
    addBodyText('Responsibilities to be confirmed.');
  } else {
    for (const r of project.responsibilities) {
      addBodyText(`• ${r.party}: ${r.responsibility} (${r.confirmed ? 'Confirmed' : 'Pending'})`, 4);
    }
  }

  // AI-Suggested Workflow Plan
  addSectionTitle('8. Suggested Project Workflow & Phases (AI Recommendation)');
  addBodyText(project.workflowPlan.overview || 'No workflow overview generated.');
  y += 4;
  for (const phase of project.workflowPlan.phases) {
    ensureSpace(44);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(`${phase.name} (${phase.source})`, margin, y);
    y += 14;
    addBodyText(`Objective: ${phase.objective} | Effort: ${phase.estimatedEffortNote}`, 10, [71, 85, 105], 9);
    for (const t of phase.tasks) {
      addBodyText(`- ${t}`, 14, [51, 65, 85], 9);
    }
    y += 4;
  }

  // Milestones & Dependencies
  if (project.workflowPlan.milestones.length > 0 || project.workflowPlan.dependencies.length > 0) {
    addSectionTitle('9. Milestones & Dependencies');
    for (const m of project.workflowPlan.milestones) {
      addBodyText(`• ${m.title} (${m.phase}) — Timing: ${m.targetTiming}. Exit criteria: ${m.exitCriteria}`, 4);
    }
    if (project.workflowPlan.dependencies.length > 0) {
      y += 4;
      addBodyText('Dependencies:', 0, [15, 23, 42], 10);
      for (const dep of project.workflowPlan.dependencies) {
        addBodyText(`- ${dep}`, 10, [71, 85, 105], 9);
      }
    }
  }

  // Pending Decisions, Missing Info & Clarification Questions
  addSectionTitle('10. Missing Information, Pending Decisions & Clarifications');
  const openQuestions = project.clarificationQuestions;
  const pendingMissing = project.missingInformation;
  if (
    project.workflowPlan.pendingDecisions.length === 0 &&
    openQuestions.length === 0 &&
    pendingMissing.length === 0
  ) {
    addBodyText('All key decisions and clarifications have been resolved.');
  } else {
    for (const pd of project.workflowPlan.pendingDecisions) {
      addBodyText(`• [Pending Decision] ${pd}`, 4);
    }
    for (const m of pendingMissing) {
      addBodyText(
        `• [Missing · ${m.importance} · ${m.status}] ${m.item}: ${m.question}${m.answer ? ` (Answer: ${m.answer})` : ''}`,
        4
      );
    }
    for (const q of openQuestions) {
      addBodyText(
        `• [Question · ${q.priority || 'Medium'} · ${q.answered ? 'Answered' : 'Pending'}] ${q.question}${q.answer ? ` (Answer: ${q.answer})` : ''}`,
        4
      );
    }
  }

  // Task Register
  if (tasks.length > 0) {
    addSectionTitle('11. Active Execution Task Breakdown');
    for (const task of tasks) {
      const dur = task.estimatedDays ? `${task.estimatedDays}d` : '';
      const role = task.assigneeRole || 'Freelancer';
      const acTotal = task.acceptanceCriteria?.length || 0;
      const acDone = task.acceptanceCriteria?.filter((c) => c.completed).length || 0;
      const acSuffix = acTotal > 0 ? ` · DoD ${acDone}/${acTotal}` : '';
      addBodyText(
        `• [${task.status}] ${task.title} (${task.phase} · ${task.priority} · ${task.source} · Role: ${role}${dur ? ` · Est. ${dur}` : ''}${acSuffix})`,
        4,
        [51, 65, 85],
        9
      );
    }
  }

  const safeName = project.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  const fileName = `${safeName || 'briefready-project'}-v${project.currentScopeVersion}.pdf`;
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  return {
    fileName,
    blobUrl,
    download: () => {
      doc.save(fileName);
    },
  };
}
