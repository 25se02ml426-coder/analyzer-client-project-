import { jsPDF } from 'jspdf';
import type {
  FeedbackItem,
  GroundingStatus,
  Project,
  ProjectPlanDocumentSpec,
  ProjectTask,
} from '../types/project';
import {
  renderArchitectureDiagram,
  renderErDiagram,
  renderSystemWorkflowDiagram,
  renderUiMockupImage,
} from './pdfDiagramRenderer';

export interface GeneratedPdfResult {
  fileName: string;
  blobUrl: string;
  download: () => void;
}

export function buildDeterministicPlanSpec(
  project: Project,
  tasks: ProjectTask[] = [],
  feedback: FeedbackItem[] = []
): ProjectPlanDocumentSpec {
  const reqRows: ProjectPlanDocumentSpec['sectionBRequirements'] =
    project.confirmedRequirements.length > 0
      ? project.confirmedRequirements.map((r, idx) => ({
          id: r.id || `req_${idx + 1}`,
          originalRequirement: r.evidence || r.text,
          interpretedRequirement: r.text,
          expectedFunctionality: `[${r.category}] Deliver verified capability aligned with client brief.`,
          priority: idx < 3 ? 'High' : 'Medium',
          implementationApproach:
            r.editableNote || 'Implement modularly with validation and role-based access.',
          groundingStatus: 'Client Confirmed' as const,
          evidenceQuote: r.evidence,
        }))
      : [
          {
            id: 'req_pending',
            originalRequirement: project.originalRequest.slice(0, 260) || 'Pending brief input',
            interpretedRequirement: 'Initial scope summary pending formal requirement breakdown.',
            expectedFunctionality: 'To be confirmed after client clarification.',
            priority: 'High',
            implementationApproach: 'Confirm requirement scope in Phase 1 discovery.',
            groundingStatus: 'Pending Clarification',
          },
        ];

  const clarifications: ProjectPlanDocumentSpec['sectionCMissingAndClarifications'] = [
    ...project.missingInformation.map((m, idx) => ({
      id: m.id || `miss_${idx + 1}`,
      category: 'Missing Requirement' as const,
      issue: m.item,
      projectImpact:
        m.importance === 'Critical'
          ? 'Critical blocker: prevents final architecture sizing, estimation, or launch sign-off.'
          : 'Recommended detail: clarifies edge cases and reduces revision cycles.',
      clarificationQuestion: m.question,
      status: m.status === 'Answered' ? ('Resolved' as const) : ('Pending Clarification' as const),
      resolutionAnswer: m.answer,
    })),
    ...project.unclearRequirements.map((u, idx) => ({
      id: u.id || `unc_${idx + 1}`,
      category: 'Ambiguous Statement' as const,
      issue: `"${u.phrase}" — ${u.whyUnclear}`,
      projectImpact: 'Subjective interpretation risk during UI/UX design and acceptance testing.',
      clarificationQuestion: u.suggestedQuestion,
      status: u.resolved ? ('Resolved' as const) : ('Pending Clarification' as const),
    })),
    ...project.contradictions.map((c, idx) => ({
      id: c.id || `con_${idx + 1}`,
      category: 'Conflicting Information' as const,
      issue: `"${c.itemA}" conflicts with "${c.itemB}" (${c.explanation})`,
      projectImpact: 'Direct delivery conflict; development cannot proceed cleanly without resolution.',
      clarificationQuestion: c.resolutionPrompt,
      status: c.resolved ? ('Resolved' as const) : ('Pending Clarification' as const),
      resolutionAnswer: c.resolutionNote,
    })),
  ];

  const hasCustomerPortal =
    /client|customer|buyer|portal|booking|order|shop|patient|student|tenant/i.test(
      `${project.title} ${project.originalRequest}`
    );

  const taskRows = tasks.slice(0, 5).map((t) => [
    t.title.slice(0, 28),
    t.phase.slice(0, 16),
    t.status,
    t.priority,
  ]);

  const defaultPhases: ProjectPlanDocumentSpec['sectionJDevelopmentRoadmap'] = [
    {
      phaseNumber: 1,
      phaseName: 'Requirement confirmation',
      objective: 'Resolve open clarifications, lock scope baseline, and confirm priorities.',
      keyActivities: [
        'Review confirmed requirements and evidence with client',
        'Resolve critical missing details and conflicting constraints',
        'Sign off v1 scope specification',
      ],
      expectedOutput: 'Signed-off Requirement Specification & Scope Baseline',
      estimatedTimelineNote: project.timelineSummary || 'To be confirmed',
      dependencies: 'Client availability for clarification responses',
    },
    {
      phaseNumber: 2,
      phaseName: 'UI/UX design',
      objective: 'Design responsive screens, navigation hierarchy, and user flows.',
      keyActivities: [
        'Create wireframes for dashboard, auth, forms, and management views',
        'Review interactive prototypes with client stakeholders',
      ],
      expectedOutput: 'Approved UI/UX Wireframes & Component Specification',
      estimatedTimelineNote: 'Pending timeline confirmation',
      dependencies: 'Phase 1 Requirement confirmation',
    },
    {
      phaseNumber: 3,
      phaseName: 'Database and backend development',
      objective: 'Build schema, security rules, authentication, and server API endpoints.',
      keyActivities: [
        'Provision database collections/tables and access rules',
        'Implement authenticated API handlers and validation schemas',
      ],
      expectedOutput: 'Tested Backend API & Secured Database Schema',
      estimatedTimelineNote: 'Pending timeline confirmation',
      dependencies: 'Phase 1 & Phase 2 sign-off',
    },
    {
      phaseNumber: 4,
      phaseName: 'Frontend development',
      objective: 'Implement user interfaces, forms, data tables, and client-facing views.',
      keyActivities: [
        'Build modular UI screens and client state management',
        'Implement form validation and responsive layouts',
      ],
      expectedOutput: 'Complete Frontend Application Build',
      estimatedTimelineNote: 'Pending timeline confirmation',
      dependencies: 'Phase 2 UI/UX & Phase 3 API contracts',
    },
    {
      phaseNumber: 5,
      phaseName: 'Integration',
      objective: 'Connect frontend, backend, database, and any confirmed external services.',
      keyActivities: [
        'Wire end-to-end data flows and error handling',
        'Verify confirmed third-party integrations',
      ],
      expectedOutput: 'Integrated Staging Environment',
      estimatedTimelineNote: 'Pending timeline confirmation',
      dependencies: 'Phases 3 & 4',
    },
    {
      phaseNumber: 6,
      phaseName: 'Testing',
      objective: 'Verify functional, security, validation, workflow, and UAT criteria.',
      keyActivities: [
        'Execute functional, security, and workflow test suites',
        'Conduct client User Acceptance Testing (UAT)',
      ],
      expectedOutput: 'QA Sign-off Report & UAT Approval',
      estimatedTimelineNote: 'Pending timeline confirmation',
      dependencies: 'Phase 5 Integration',
    },
    {
      phaseNumber: 7,
      phaseName: 'Deployment',
      objective: 'Launch production system, transfer documentation, and monitor handoff.',
      keyActivities: [
        'Configure production environment variables and hosting',
        'Deploy application and deliver handoff documentation',
      ],
      expectedOutput: 'Live Production System & Handoff Package',
      estimatedTimelineNote: 'Pending timeline confirmation',
      dependencies: 'Phase 6 Testing & UAT Sign-off',
    },
  ];

  return {
    generatedAt: new Date().toISOString(),
    documentVersionLabel: `Scope v${project.currentScopeVersion} — Project Plan`,
    accuracyNotice:
      'Client-confirmed facts are separated from AI recommendations and pending clarifications. Run "Generate Complete AI Project Plan" for deep BA/Architect/UI synthesis.',
    sectionAOverview: {
      projectName: project.title,
      clientName: project.clientName,
      clientBusinessAndIndustry: `${project.clientName} (${project.sourceChannel} intake — industry details to be confirmed if not stated)`,
      businessBackground: project.summary || 'To be confirmed.',
      mainProblem:
        project.unclearRequirements[0]?.whyUnclear ||
        'Client needs a structured software system based on the submitted request.',
      projectObjective: project.summary || 'Deliver confirmed project requirements cleanly.',
      proposedSolution:
        project.workflowPlan?.overview ||
        'Structured web application covering confirmed requirements, workflow tracking, and scope governance.',
      budgetSummary: project.budgetSummary || 'To be confirmed',
      timelineSummary: project.timelineSummary || 'To be confirmed',
    },
    sectionBRequirements: reqRows,
    sectionCMissingAndClarifications: clarifications,
    sectionDRiskAnalysis: [
      {
        id: 'risk_1',
        category: 'Undefined Business Policy',
        riskTitle: 'Unresolved Missing Information & Budget/Timeline Ambiguity',
        severity: clarifications.length > 0 ? 'High' : 'Medium',
        likelihood: clarifications.length > 0 ? 'High' : 'Low',
        impactDescription:
          'Starting build before confirming missing policies or deadlines leads to rework and scope disputes.',
        mitigationStrategy:
          'Complete Phase 1 clarification sign-off and lock scope baseline before Phase 3 development.',
      },
      {
        id: 'risk_2',
        category: 'Security Concern',
        riskTitle: 'Unauthorized Data Access Across User Roles',
        severity: 'High',
        likelihood: 'Medium',
        impactDescription: 'Improper access checks could expose sensitive client or operational records.',
        mitigationStrategy:
          'Enforce server-side token verification and least-privilege database access rules.',
      },
      {
        id: 'risk_3',
        category: 'Inconsistent Data',
        riskTitle: 'Unvalidated User Inputs & Duplicate Submissions',
        severity: 'Medium',
        likelihood: 'Medium',
        impactDescription: 'Malformed records disrupt workflow automation and reporting accuracy.',
        mitigationStrategy:
          'Apply shared schema validation on both frontend forms and backend endpoints.',
      },
    ],
    sectionEFunctionalRequirements: project.deliverables.slice(0, 8).map((d, idx) => ({
      id: d.id || `feat_${idx + 1}`,
      featureName: d.title,
      purpose: d.description,
      targetUsers: 'Authorized Project Users',
      howItWorks: 'Users interact via structured UI controls backed by validated API endpoints.',
      inputs: ['Validated user form inputs', 'Authenticated user session'],
      outputs: ['Persisted database records', 'Updated status & confirmation feedback'],
      dependencies: ['Authentication', 'Database schema'],
      groundingStatus: d.confirmed ? 'Client Confirmed' : 'AI Proposed / Assumption',
    })),
    sectionFSystemWorkflow: {
      summary:
        project.workflowPlan?.overview ||
        'End-to-end flow connecting users, frontend views, backend API validation, and database storage.',
      stepByStepFlow: [
        {
          stepNumber: 1,
          actorOrLayer: 'Users',
          action: 'Authenticate and submit domain inputs or requests',
          dataMoved: 'Credentials & structured request payload',
        },
        {
          stepNumber: 2,
          actorOrLayer: 'Frontend',
          action: 'Validate fields and dispatch authenticated request',
          dataMoved: 'JSON payload + auth token',
        },
        {
          stepNumber: 3,
          actorOrLayer: 'Backend',
          action: 'Verify permissions, run business logic, and process data',
          dataMoved: 'Validated domain entities',
        },
        {
          stepNumber: 4,
          actorOrLayer: 'Database',
          action: 'Persist records and return updated state',
          dataMoved: 'Stored documents & query snapshots',
        },
      ],
      diagramNodes: [
        { id: 'u1', label: `${project.clientName} Users`, lane: 'Users', groundingStatus: 'Client Confirmed' },
        { id: 'f1', label: 'Web App UI & Forms', lane: 'Frontend', groundingStatus: 'AI Proposed / Assumption' },
        { id: 'b1', label: 'API & Validation Layer', lane: 'Backend', groundingStatus: 'AI Proposed / Assumption' },
        { id: 'd1', label: 'Primary Database', lane: 'Database', groundingStatus: 'AI Proposed / Assumption' },
      ],
      diagramEdges: [
        { fromId: 'u1', toId: 'f1', label: 'Interacts' },
        { fromId: 'f1', toId: 'b1', label: 'Authenticated API' },
        { fromId: 'b1', toId: 'd1', label: 'Read / Write' },
      ],
    },
    sectionGUiUxDesign: {
      designPrinciples: [
        'Role-focused navigation tailored to actual project workflows',
        'Clear distinction between confirmed data and pending actions',
        'Accessible forms with inline validation and immediate feedback',
      ],
      screens: [
        {
          id: 'screen_1',
          screenNumber: 1,
          title: `${project.title} — Main Dashboard`,
          archetype: 'dashboard',
          included: true,
          inclusionReason: 'Core operational overview for daily project monitoring.',
          purpose: 'Provide at-a-glance status metrics, recent activity, and quick navigation.',
          targetUsers: 'Primary Operators & Managers',
          groundingStatus: 'AI Proposed / Assumption',
          layoutSummary: 'Left sidebar navigation, top action bar, KPI summary strip, trend chart, and active items table.',
          navItems: ['Dashboard', 'Workspace', 'Records', 'Reports', 'Settings'],
          primaryActionLabel: 'Create New Entry',
          secondaryActionLabel: 'Export Summary',
          kpis: [
            { label: 'Confirmed Reqs', value: String(project.confirmedRequirements.length) },
            { label: 'Active Deliverables', value: String(project.deliverables.length) },
            { label: 'Open Clarifications', value: String(project.pendingQuestionsCount) },
          ],
          tableColumns: ['Task / Item', 'Phase', 'Status', 'Priority'],
          tableSampleRows:
            taskRows.length > 0 ? taskRows : [['Core Setup', 'Discovery', 'Todo', 'High']],
          chartTitle: 'Progress Overview',
          chartSeriesLabels: ['Phase 1', 'Phase 2', 'Phase 3', 'Phase 4'],
          interactions: [
            {
              element: 'Create New Entry button',
              actionType: 'Button',
              behavior: 'Opens the primary creation form for adding a new domain record.',
            },
            {
              element: 'KPI Summary Cards',
              actionType: 'Filter',
              behavior: 'Filters the main workspace view to matching open or active items.',
            },
          ],
        },
        {
          id: 'screen_2',
          screenNumber: 2,
          title: 'Core Management Table',
          archetype: 'table',
          included: true,
          inclusionReason: 'Supports searching, filtering, and managing operational records.',
          purpose: 'Enable fast filtering, inspection, and status updates across domain entities.',
          targetUsers: 'Operations & Admin Users',
          groundingStatus: 'AI Proposed / Assumption',
          layoutSummary: 'Search input, status filter chips, and sortable multi-column data table.',
          navItems: ['Dashboard', 'Workspace', 'Records', 'Reports', 'Settings'],
          primaryActionLabel: 'Add Record',
          tableColumns: ['Title', 'Phase', 'Status', 'Priority'],
          tableSampleRows:
            taskRows.length > 0 ? taskRows : [['Initial Deliverable', 'Phase 1', 'In Progress', 'High']],
          interactions: [
            {
              element: 'Status Filter Chips',
              actionType: 'Filter',
              behavior: 'Filters table rows immediately by lifecycle status.',
            },
            {
              element: 'Table Row Click',
              actionType: 'Table Row',
              behavior: 'Opens detailed record drawer for editing and audit history review.',
            },
          ],
        },
        {
          id: 'screen_3',
          screenNumber: 3,
          title: 'Client / Customer Portal',
          archetype: 'customer_portal',
          included: hasCustomerPortal,
          inclusionReason: hasCustomerPortal
            ? 'Client request references external client/customer interaction.'
            : 'No explicit external customer portal requested yet; included only if confirmed.',
          purpose: 'Allow external clients to review progress and submit structured feedback.',
          targetUsers: 'External Clients / Customers',
          groundingStatus: hasCustomerPortal ? 'AI Proposed / Assumption' : 'Pending Clarification',
          layoutSummary: 'Clean top-header portal with summary card and guided submission form.',
          navItems: ['Overview', 'Submit Request'],
          primaryActionLabel: 'Submit Request',
          formFields: [
            { label: 'Your Name', fieldType: 'Text', placeholder: 'Full name', required: true },
            { label: 'Request Details', fieldType: 'Textarea', placeholder: 'Describe request...', required: true },
          ],
          interactions: [
            {
              element: 'Submit Request button',
              actionType: 'Form',
              behavior: 'Validates submission, persists entry, and displays confirmation reference.',
            },
          ],
        },
      ],
    },
    sectionHDatabaseDesign: {
      dataFlowSummary: 'Normalized entity storage separating user accounts, core records, and audit logs.',
      entities: [
        {
          name: 'Users',
          purpose: 'Stores authenticated user accounts and roles.',
          groundingStatus: 'AI Proposed / Assumption',
          fields: [
            { name: 'id', type: 'string (UUID)', keyType: 'PK', constraints: 'NOT NULL, UNIQUE' },
            { name: 'email', type: 'string', keyType: 'None', constraints: 'NOT NULL, UNIQUE' },
            { name: 'role', type: 'enum', keyType: 'None', constraints: 'NOT NULL' },
          ],
        },
        {
          name: 'Records',
          purpose: 'Core domain entities managed for the client.',
          groundingStatus: 'Client Confirmed',
          fields: [
            { name: 'id', type: 'string (UUID)', keyType: 'PK', constraints: 'NOT NULL, UNIQUE' },
            { name: 'owner_id', type: 'string (UUID)', keyType: 'FK', constraints: 'REFERENCES Users(id)' },
            { name: 'title', type: 'string', keyType: 'None', constraints: 'NOT NULL' },
            { name: 'status', type: 'enum', keyType: 'None', constraints: 'NOT NULL' },
          ],
        },
      ],
      relationships: [
        {
          fromEntity: 'Users',
          toEntity: 'Records',
          cardinality: '1:N',
          description: 'One user manages or owns multiple domain records.',
        },
      ],
    },
    sectionITechnicalArchitecture: {
      frontend: {
        recommendation: 'React + TypeScript SPA with Tailwind CSS',
        rationale: 'Component modularity, type safety, and responsive UI delivery.',
        groundingStatus: 'AI Proposed / Assumption',
      },
      backend: {
        recommendation: 'Node.js + Express REST API',
        rationale: 'Lightweight authenticated API endpoints and server-side validation.',
        groundingStatus: 'AI Proposed / Assumption',
      },
      database: {
        recommendation: 'Managed Cloud Database (Firestore / PostgreSQL)',
        rationale: 'Reliable persistence with strict per-user/role security rules.',
        groundingStatus: 'AI Proposed / Assumption',
      },
      apisAndIntegrations: {
        recommendation: 'No external integrations confirmed unless explicitly requested by client',
        rationale: 'Avoid unconfirmed third-party dependencies until Phase 1 sign-off.',
        groundingStatus: 'Pending Clarification',
      },
      authentication: {
        recommendation: 'Token-based Authentication (OAuth / Email Verification)',
        rationale: 'Protects private workspace records and enforces role boundaries.',
        groundingStatus: 'AI Proposed / Assumption',
      },
      hostingAndDeployment: {
        recommendation: 'Managed Cloud Container / Static + API Hosting',
        rationale: 'Simple CI/CD deployment with HTTPS and environment secret management.',
        groundingStatus: 'AI Proposed / Assumption',
      },
    },
    sectionJDevelopmentRoadmap: defaultPhases,
    sectionKTestingAndQa: {
      functionalTesting: [
        'Verify each confirmed requirement works end-to-end with valid and invalid inputs.',
        ...feedback.slice(0, 2).map((f) => `Regression test feedback item: ${f.classification}`),
      ],
      userAcceptanceTesting: [
        'Walk through every deliverable and acceptance criterion with the client.',
        'Verify UI flows match agreed business rules before production launch.',
      ],
      securityTesting: [
        'Verify unauthenticated requests are rejected with HTTP 401.',
        'Verify cross-account access attempts are blocked.',
      ],
      dataValidation: [
        'Enforce required fields, type checks, and character limits on client and server.',
      ],
      workflowTesting: [
        'Verify state transitions, status updates, and approval gates across all workflow phases.',
      ],
    },
    sectionLFinalDeliverables: project.deliverables.map((d) => ({
      title: d.title,
      description: d.description,
      acceptanceCondition: d.confirmed
        ? 'Verified against client-confirmed requirements.'
        : 'Pending client approval of AI-proposed deliverable.',
      groundingStatus: d.confirmed ? 'Client Confirmed' : 'AI Proposed / Assumption',
    })),
  };
}

function badgeColors(status: GroundingStatus): { bg: [number, number, number]; fg: [number, number, number] } {
  if (status === 'Client Confirmed') return { bg: [236, 253, 245], fg: [6, 95, 70] };
  if (status === 'Pending Clarification') return { bg: [255, 251, 235], fg: [146, 64, 14] };
  return { bg: [239, 246, 255], fg: [30, 64, 175] };
}

export function generateConsultancyProjectPlanPdf(
  project: Project,
  tasks: ProjectTask[] = [],
  specInput?: ProjectPlanDocumentSpec
): GeneratedPdfResult {
  const spec = specInput || buildDeterministicPlanSpec(project, tasks);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  const maxWidth = pageWidth - margin * 2;
  const topSafeY = 64;
  const bottomSafeY = pageHeight - 48;
  let y = topSafeY;

  const ensureSpace = (needed = 40) => {
    if (y + needed > bottomSafeY) {
      doc.addPage();
      y = topSafeY;
    }
  };

  const addSectionHeader = (code: string, title: string) => {
    ensureSpace(56);
    y += 8;
    doc.setFillColor(30, 64, 175);
    doc.roundedRect(margin, y - 12, 24, 18, 3, 3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text(code, margin + 12, y, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(15, 23, 42);
    doc.text(title, margin + 32, y);
    y += 8;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.75);
    doc.line(margin, y, pageWidth - margin, y);
    y += 14;
  };

  const addSubHeading = (text: string) => {
    ensureSpace(26);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(text, margin, y);
    y += 14;
  };

  const addParagraph = (
    text: string,
    opts?: { indent?: number; fontSize?: number; color?: [number, number, number]; bold?: boolean }
  ) => {
    if (!text) return;
    const indent = opts?.indent ?? 0;
    const fontSize = opts?.fontSize ?? 9.5;
    const color = opts?.color ?? [51, 65, 85];
    doc.setFont('helvetica', opts?.bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(color[0], color[1], color[2]);
    const lines = doc.splitTextToSize(text, maxWidth - indent);
    for (const line of lines) {
      ensureSpace(15);
      doc.text(line, margin + indent, y);
      y += fontSize * 1.4;
    }
    y += 3;
  };

  const addPill = (label: string, x: number, currY: number, status: GroundingStatus) => {
    const c = badgeColors(status);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    const w = doc.getTextWidth(label) + 12;
    doc.setFillColor(c.bg[0], c.bg[1], c.bg[2]);
    doc.roundedRect(x, currY - 9, w, 13, 3, 3, 'F');
    doc.setTextColor(c.fg[0], c.fg[1], c.fg[2]);
    doc.text(label, x + 6, currY);
    return w;
  };

  const drawTable = (
    headers: string[],
    rows: string[][],
    colWidths: number[],
    fontSize = 8.5
  ) => {
    const lineH = fontSize * 1.35;
    const padX = 6;
    const padY = 6;

    const renderHeader = () => {
      ensureSpace(32);
      doc.setFillColor(15, 23, 42);
      doc.rect(margin, y, maxWidth, 22, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(255, 255, 255);
      let cx = margin;
      headers.forEach((h, i) => {
        doc.text(h, cx + padX, y + 14);
        cx += colWidths[i];
      });
      y += 22;
    };

    renderHeader();

    rows.forEach((row, rIdx) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(fontSize);
      const cellLines = row.map((cell, cIdx) =>
        doc.splitTextToSize(String(cell || '—'), Math.max(24, colWidths[cIdx] - padX * 2))
      );
      const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
      const rowH = maxLines * lineH + padY * 2;

      if (y + rowH > bottomSafeY) {
        doc.addPage();
        y = topSafeY;
        renderHeader();
      }

      if (rIdx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, maxWidth, rowH, 'F');
      }

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.5);
      doc.rect(margin, y, maxWidth, rowH);

      let cx = margin;
      cellLines.forEach((lines, cIdx) => {
        if (cIdx > 0) {
          doc.line(cx, y, cx, y + rowH);
        }
        doc.setFont('helvetica', cIdx === 0 ? 'bold' : 'normal');
        doc.setFontSize(fontSize);
        doc.setTextColor(cIdx === 0 ? 15 : 51, cIdx === 0 ? 23 : 65, cIdx === 0 ? 42 : 85);
        lines.forEach((ln: string, lIdx: number) => {
          doc.text(ln, cx + padX, y + padY + 8 + lIdx * lineH);
        });
        cx += colWidths[cIdx];
      });

      y += rowH;
    });
    y += 10;
  };

  // =========================================================================
  // COVER PAGE
  // =========================================================================
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 140, 'F');

  doc.setFillColor(30, 64, 175);
  doc.rect(0, 136, pageWidth, 6, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(147, 197, 253);
  doc.text('SOFTWARE CONSULTANCY PROJECT PLAN & ARCHITECTURE SPECIFICATION', margin, 48);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(255, 255, 255);
  const coverTitleLines = doc.splitTextToSize(spec.sectionAOverview.projectName, maxWidth);
  coverTitleLines.slice(0, 2).forEach((ln: string, i: number) => {
    doc.text(ln, margin, 80 + i * 26);
  });

  y = 174;
  // Executive Metadata Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, maxWidth, 124, 6, 6, 'FD');

  const metaLeftX = margin + 16;
  const metaRightX = margin + maxWidth / 2 + 10;
  const drawMetaField = (label: string, val: string, fx: number, fy: number) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(label.toUpperCase(), fx, fy);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    const wrapped = doc.splitTextToSize(val || 'To be confirmed', maxWidth / 2 - 28);
    doc.text(wrapped.slice(0, 2), fx, fy + 13);
  };

  drawMetaField('Client / Organization', spec.sectionAOverview.clientName, metaLeftX, y + 20);
  drawMetaField('Industry & Domain', spec.sectionAOverview.clientBusinessAndIndustry, metaRightX, y + 20);
  drawMetaField('Budget Summary', spec.sectionAOverview.budgetSummary, metaLeftX, y + 60);
  drawMetaField('Timeline / Deadline', spec.sectionAOverview.timelineSummary, metaRightX, y + 60);
  drawMetaField('Scope Version & Status', `${spec.documentVersionLabel} (${project.status})`, metaLeftX, y + 98);
  drawMetaField('Generated Date', new Date(spec.generatedAt).toLocaleDateString(), metaRightX, y + 98);

  y += 144;

  // Accuracy Notice Box
  doc.setFillColor(255, 251, 235);
  doc.setDrawColor(253, 230, 138);
  const accLines = doc.splitTextToSize(spec.accuracyNotice, maxWidth - 28);
  const accH = 28 + accLines.length * 13;
  doc.roundedRect(margin, y, maxWidth, accH, 6, 6, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(146, 64, 14);
  doc.text('ACCURACY & EVIDENCE GOVERNANCE NOTICE', margin + 14, y + 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(120, 53, 15);
  doc.text(accLines, margin + 14, y + 32);

  y += accH + 14;
  // Grounding legend
  let lx = margin;
  lx += addPill('Client Confirmed', lx, y + 8, 'Client Confirmed') + 10;
  lx += addPill('AI Proposed / Assumption', lx, y + 8, 'AI Proposed / Assumption') + 10;
  addPill('Pending Clarification', lx, y + 8, 'Pending Clarification');

  y += 30;
  // Table of Contents
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Document Structure & Sections', margin, y);
  y += 14;

  const toc = [
    ['A. Project Overview', 'G. UI/UX Design & Visual Mockups'],
    ['B. Client Requirement Analysis', 'H. Database Design & ER Diagram'],
    ['C. Missing Information & Clarifications', 'I. Technical Architecture'],
    ['D. Risk Analysis & Mitigation', 'J. 7-Phase Development Roadmap'],
    ['E. Functional Requirements', 'K. Testing & Quality Assurance'],
    ['F. Complete System Workflow & Diagram', 'L. Final Deliverables & Sign-Off'],
  ];
  toc.forEach(([left, right]) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(51, 65, 85);
    doc.text(`•  ${left}`, margin + 6, y);
    doc.text(`•  ${right}`, margin + maxWidth / 2 + 6, y);
    y += 16;
  });

  // Start content on Page 2
  doc.addPage();
  y = topSafeY;

  // =========================================================================
  // SECTION A: PROJECT OVERVIEW
  // =========================================================================
  addSectionHeader('A', 'Project Overview');
  drawTable(
    ['Dimension', 'Client-Specific Specification'],
    [
      ['Project Name', spec.sectionAOverview.projectName],
      ['Client & Industry', `${spec.sectionAOverview.clientName} — ${spec.sectionAOverview.clientBusinessAndIndustry}`],
      ['Business Background', spec.sectionAOverview.businessBackground],
      ['Main Problem', spec.sectionAOverview.mainProblem],
      ['Project Objective', spec.sectionAOverview.projectObjective],
      ['Proposed Solution', spec.sectionAOverview.proposedSolution],
      ['Commercials & Timeline', `Budget: ${spec.sectionAOverview.budgetSummary} | Timeline: ${spec.sectionAOverview.timelineSummary}`],
    ],
    [140, maxWidth - 140],
    9
  );

  // =========================================================================
  // SECTION B: CLIENT REQUIREMENT ANALYSIS
  // =========================================================================
  addSectionHeader('B', 'Client Requirement Analysis');
  drawTable(
    ['Original Requirement', 'Interpreted Requirement', 'Expected Functionality', 'Priority & Status', 'Implementation Approach'],
    spec.sectionBRequirements.map((r) => [
      r.originalRequirement,
      r.interpretedRequirement,
      r.expectedFunctionality,
      `${r.priority}\n[${r.groundingStatus}]`,
      r.implementationApproach,
    ]),
    [108, 108, 108, 72, maxWidth - 396],
    8
  );

  // =========================================================================
  // SECTION C: MISSING INFORMATION & CLARIFICATION
  // =========================================================================
  addSectionHeader('C', 'Missing Information & Clarification');
  if (spec.sectionCMissingAndClarifications.length === 0) {
    addParagraph('No missing requirements, ambiguities, or conflicts remain open.');
  } else {
    drawTable(
      ['Category & Status', 'Issue / Ambiguity / Conflict', 'Impact on Project', 'Clarification Question'],
      spec.sectionCMissingAndClarifications.map((c) => [
        `${c.category}\n(${c.status})`,
        c.issue,
        c.projectImpact,
        c.resolutionAnswer ? `${c.clarificationQuestion}\nResolved: ${c.resolutionAnswer}` : c.clarificationQuestion,
      ]),
      [100, 138, 130, maxWidth - 368],
      8.2
    );
  }

  // =========================================================================
  // SECTION D: RISK ANALYSIS
  // =========================================================================
  addSectionHeader('D', 'Risk Analysis & Mitigation');
  drawTable(
    ['Category', 'Risk & Impact', 'Severity / Likelihood', 'Realistic Mitigation Solution'],
    spec.sectionDRiskAnalysis.map((rk) => [
      rk.category,
      `${rk.riskTitle}: ${rk.impactDescription}`,
      `Severity: ${rk.severity}\nLikelihood: ${rk.likelihood}`,
      rk.mitigationStrategy,
    ]),
    [95, 165, 85, maxWidth - 345],
    8.2
  );

  // =========================================================================
  // SECTION E: FUNCTIONAL REQUIREMENTS
  // =========================================================================
  addSectionHeader('E', 'Functional Requirements');
  spec.sectionEFunctionalRequirements.forEach((feat, idx) => {
    ensureSpace(105);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y - 4, maxWidth, 24, 4, 4, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(`${idx + 1}. ${feat.featureName}`, margin + 8, y + 11);
    const pillW = doc.getTextWidth(feat.groundingStatus) + 14;
    addPill(feat.groundingStatus, pageWidth - margin - pillW - 6, y + 11, feat.groundingStatus);
    y += 28;

    addParagraph(`Purpose: ${feat.purpose}`, { indent: 6, fontSize: 9 });
    addParagraph(`Target Users: ${feat.targetUsers}`, { indent: 6, fontSize: 9 });
    addParagraph(`How It Works: ${feat.howItWorks}`, { indent: 6, fontSize: 9 });
    addParagraph(`Inputs: ${feat.inputs.join(', ') || 'None specified'}   |   Outputs: ${feat.outputs.join(', ') || 'None specified'}`, {
      indent: 6,
      fontSize: 8.6,
      color: [71, 85, 105],
    });
    addParagraph(`Dependencies: ${feat.dependencies.join(', ') || 'None'}`, {
      indent: 6,
      fontSize: 8.6,
      color: [100, 116, 139],
    });
    y += 4;
  });

  // =========================================================================
  // SECTION F: COMPLETE SYSTEM WORKFLOW
  // =========================================================================
  addSectionHeader('F', 'Complete System Workflow');
  addParagraph(spec.sectionFSystemWorkflow.summary);

  try {
    const workflowImg = renderSystemWorkflowDiagram(
      spec.sectionFSystemWorkflow,
      spec.sectionAOverview.projectName
    );
    const imgW = maxWidth;
    const imgH = (imgW * 540) / 1120;
    ensureSpace(imgH + 16);
    doc.addImage(workflowImg, 'PNG', margin, y, imgW, imgH);
    y += imgH + 12;
  } catch {
    addParagraph('Workflow diagram preview unavailable in non-canvas environment.');
  }

  if (spec.sectionFSystemWorkflow.stepByStepFlow.length > 0) {
    addSubHeading('End-to-End Data & Control Flow');
    drawTable(
      ['Step', 'Actor / System Tier', 'Action Performed', 'Data Moved'],
      spec.sectionFSystemWorkflow.stepByStepFlow.map((s) => [
        `Step ${s.stepNumber}`,
        s.actorOrLayer,
        s.action,
        s.dataMoved,
      ]),
      [48, 110, 185, maxWidth - 343],
      8.2
    );
  }

  // =========================================================================
  // SECTION G: UI/UX DESIGN & VISUAL MOCKUPS
  // =========================================================================
  addSectionHeader('G', 'UI/UX Design & Visual Screen Mockups');
  if (spec.sectionGUiUxDesign.designPrinciples.length > 0) {
    addSubHeading('Domain UI/UX Design Principles');
    spec.sectionGUiUxDesign.designPrinciples.forEach((p) => {
      addParagraph(`• ${p}`, { indent: 6, fontSize: 9 });
    });
    y += 4;
  }

  const nonAuthScreens = spec.sectionGUiUxDesign.screens.filter((s) => s.archetype !== 'auth');
  const includedScreens = nonAuthScreens.filter((s) => s.included);
  const excludedScreens = nonAuthScreens.filter((s) => !s.included);

  includedScreens.forEach((screen, idx) => {
    ensureSpace(340);
    addSubHeading(`G.${idx + 1} ${screen.title} (${screen.groundingStatus})`);
    addParagraph(`Purpose: ${screen.purpose}  |  Target Users: ${screen.targetUsers}`, { fontSize: 9 });
    addParagraph(`Layout Structure: ${screen.layoutSummary}`, { fontSize: 8.8, color: [71, 85, 105] });

    try {
      const mockupImg = renderUiMockupImage(
        screen,
        spec.sectionAOverview.projectName,
        spec.sectionAOverview.clientName
      );
      const imgW = maxWidth;
      const imgH = (imgW * 620) / 1080;
      ensureSpace(imgH + 18);
      doc.addImage(mockupImg, 'PNG', margin, y, imgW, imgH);
      y += imgH + 10;
    } catch {
      addParagraph('Visual UI mockup unavailable in non-canvas environment.');
    }

    if (screen.interactions.length > 0) {
      drawTable(
        ['UI Element / Control', 'Type', 'User Interaction & System Behavior'],
        screen.interactions.map((it) => [it.element, it.actionType, it.behavior]),
        [145, 72, maxWidth - 217],
        8.2
      );
    }
  });

  if (excludedScreens.length > 0) {
    addSubHeading('Optional Screens Not Currently Required');
    excludedScreens.forEach((sc) => {
      addParagraph(`• ${sc.title}: ${sc.inclusionReason}`, { indent: 6, fontSize: 8.8, color: [71, 85, 105] });
    });
  }

  // =========================================================================
  // SECTION H: DATABASE DESIGN
  // =========================================================================
  addSectionHeader('H', 'Database Design & Data Model');
  addParagraph(spec.sectionHDatabaseDesign.dataFlowSummary);

  try {
    const erImg = renderErDiagram(
      spec.sectionHDatabaseDesign.entities,
      spec.sectionHDatabaseDesign.relationships
    );
    const imgW = maxWidth;
    const imgH = (imgW * 560) / 1120;
    ensureSpace(imgH + 16);
    doc.addImage(erImg, 'PNG', margin, y, imgW, imgH);
    y += imgH + 12;
  } catch {
    addParagraph('ER diagram unavailable in non-canvas environment.');
  }

  spec.sectionHDatabaseDesign.entities.forEach((ent) => {
    ensureSpace(70);
    addSubHeading(`Table / Collection: ${ent.name} (${ent.groundingStatus})`);
    addParagraph(ent.purpose, { fontSize: 8.8, color: [71, 85, 105] });
    drawTable(
      ['Field Name', 'Data Type', 'Key', 'Constraints / Notes'],
      ent.fields.map((f) => [f.name, f.type, f.keyType, f.constraints]),
      [130, 100, 48, maxWidth - 278],
      8.2
    );
  });

  if (spec.sectionHDatabaseDesign.relationships.length > 0) {
    addSubHeading('Entity Relationships');
    drawTable(
      ['From Entity', 'Cardinality', 'To Entity', 'Relationship Description'],
      spec.sectionHDatabaseDesign.relationships.map((rel) => [
        rel.fromEntity,
        rel.cardinality,
        rel.toEntity,
        rel.description,
      ]),
      [110, 66, 110, maxWidth - 286],
      8.2
    );
  }

  // =========================================================================
  // SECTION I: TECHNICAL ARCHITECTURE
  // =========================================================================
  addSectionHeader('I', 'Technical Architecture');
  try {
    const archImg = renderArchitectureDiagram(
      spec.sectionITechnicalArchitecture,
      spec.sectionAOverview.projectName
    );
    const imgW = maxWidth;
    const imgH = (imgW * 420) / 1120;
    ensureSpace(imgH + 16);
    doc.addImage(archImg, 'PNG', margin, y, imgW, imgH);
    y += imgH + 12;
  } catch {
    addParagraph('Architecture diagram unavailable in non-canvas environment.');
  }

  const archObj = spec.sectionITechnicalArchitecture;
  drawTable(
    ['Architecture Layer', 'Recommended Technology', 'Status', 'Suitability Rationale'],
    [
      ['Frontend', archObj.frontend.recommendation, archObj.frontend.groundingStatus, archObj.frontend.rationale],
      ['Backend', archObj.backend.recommendation, archObj.backend.groundingStatus, archObj.backend.rationale],
      ['Database', archObj.database.recommendation, archObj.database.groundingStatus, archObj.database.rationale],
      [
        'APIs & Integrations',
        archObj.apisAndIntegrations.recommendation,
        archObj.apisAndIntegrations.groundingStatus,
        archObj.apisAndIntegrations.rationale,
      ],
      [
        'Authentication',
        archObj.authentication.recommendation,
        archObj.authentication.groundingStatus,
        archObj.authentication.rationale,
      ],
      [
        'Hosting & Deployment',
        archObj.hostingAndDeployment.recommendation,
        archObj.hostingAndDeployment.groundingStatus,
        archObj.hostingAndDeployment.rationale,
      ],
    ],
    [95, 130, 88, maxWidth - 313],
    8.2
  );

  // =========================================================================
  // SECTION J: DEVELOPMENT ROADMAP (PHASES 1-7)
  // =========================================================================
  addSectionHeader('J', 'Development Roadmap');
  drawTable(
    ['Phase', 'Objective & Key Activities', 'Expected Output', 'Timing & Dependencies'],
    spec.sectionJDevelopmentRoadmap.map((p) => [
      `Phase ${p.phaseNumber}: ${p.phaseName}`,
      `${p.objective}\n${p.keyActivities.map((a) => `• ${a}`).join('\n')}`,
      p.expectedOutput,
      `Timing: ${p.estimatedTimelineNote}\nDepends on: ${p.dependencies}`,
    ]),
    [100, 185, 115, maxWidth - 400],
    8.1
  );

  // =========================================================================
  // SECTION K: TESTING & QUALITY ASSURANCE
  // =========================================================================
  addSectionHeader('K', 'Testing & Quality Assurance');
  const qa = spec.sectionKTestingAndQa;
  drawTable(
    ['QA Discipline', 'Project-Specific Verification Scope'],
    [
      ['Functional Testing', qa.functionalTesting.map((x) => `• ${x}`).join('\n')],
      ['User Acceptance Testing (UAT)', qa.userAcceptanceTesting.map((x) => `• ${x}`).join('\n')],
      ['Security Testing', qa.securityTesting.map((x) => `• ${x}`).join('\n')],
      ['Data Validation', qa.dataValidation.map((x) => `• ${x}`).join('\n')],
      ['Workflow Testing', qa.workflowTesting.map((x) => `• ${x}`).join('\n')],
    ],
    [135, maxWidth - 135],
    8.4
  );

  // =========================================================================
  // SECTION L: FINAL DELIVERABLES
  // =========================================================================
  addSectionHeader('L', 'Final Deliverables');
  if (spec.sectionLFinalDeliverables.length === 0) {
    addParagraph('Deliverables to be confirmed with the client.');
  } else {
    drawTable(
      ['Deliverable', 'Description', 'Acceptance Condition', 'Status'],
      spec.sectionLFinalDeliverables.map((d) => [
        d.title,
        d.description,
        d.acceptanceCondition,
        d.groundingStatus,
      ]),
      [115, 155, 145, maxWidth - 415],
      8.2
    );
  }

  // Optional Active Execution Task Register Appendix
  if (tasks.length > 0) {
    addSubHeading('Appendix: Active Execution Task Register');
    drawTable(
      ['Task', 'Phase', 'Status', 'Role & Estimate'],
      tasks.map((t) => [
        t.title,
        t.phase,
        `${t.status} (${t.priority})`,
        `${t.assigneeRole || 'Freelancer'}${t.estimatedDays ? ` · ${t.estimatedDays}d` : ''}`,
      ]),
      [185, 105, 105, maxWidth - 395],
      8.2
    );
  }

  // =========================================================================
  // RUNNING HEADERS & FOOTERS WITH PAGE NUMBERS
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    if (i > 1) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `${spec.sectionAOverview.projectName.slice(0, 56)} — ${spec.sectionAOverview.clientName}`,
        margin,
        28
      );
      doc.setFont('helvetica', 'normal');
      doc.text(spec.documentVersionLabel, pageWidth - margin, 28, { align: 'right' });
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.5);
      doc.line(margin, 36, pageWidth - margin, 36);
    }

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.5);
    doc.line(margin, pageHeight - 34, pageWidth - margin, pageHeight - 34);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Prepared with BriefReady · Client-Specific Software Project Plan', margin, pageHeight - 20);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 20, { align: 'right' });
  }

  const safeName = project.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  const fileName = `${safeName || 'briefready-project'}-project-plan-v${project.currentScopeVersion}.pdf`;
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

export function generateProjectPlanPdf(
  project: Project,
  tasks: ProjectTask[] = []
): GeneratedPdfResult {
  return generateConsultancyProjectPlanPdf(project, tasks);
}

export function projectPlanToMarkdown(project: Project, spec: ProjectPlanDocumentSpec): string {
  return `# ${spec.sectionAOverview.projectName} — Software Project Plan (v${project.currentScopeVersion})
Client: ${spec.sectionAOverview.clientName} | Industry: ${spec.sectionAOverview.clientBusinessAndIndustry}
Budget: ${spec.sectionAOverview.budgetSummary} | Timeline: ${spec.sectionAOverview.timelineSummary}

> ${spec.accuracyNotice}

## A. Project Overview
- **Business Background:** ${spec.sectionAOverview.businessBackground}
- **Main Problem:** ${spec.sectionAOverview.mainProblem}
- **Project Objective:** ${spec.sectionAOverview.projectObjective}
- **Proposed Solution:** ${spec.sectionAOverview.proposedSolution}

## B. Client Requirement Analysis
${spec.sectionBRequirements
  .map(
    (r) =>
      `- **[${r.priority} · ${r.groundingStatus}]** ${r.originalRequirement} → *${r.interpretedRequirement}* (${r.implementationApproach})`
  )
  .join('\n')}

## C. Missing Information & Clarification
${spec.sectionCMissingAndClarifications
  .map((c) => `- **[${c.category} · ${c.status}]** ${c.issue} — *Impact:* ${c.projectImpact} — *Ask:* ${c.clarificationQuestion}`)
  .join('\n')}

## D. Risk Analysis
${spec.sectionDRiskAnalysis
  .map((r) => `- **[${r.category} · ${r.severity}]** ${r.riskTitle}: ${r.impactDescription} (*Mitigation:* ${r.mitigationStrategy})`)
  .join('\n')}

## E. Functional Requirements
${spec.sectionEFunctionalRequirements
  .map((f) => `### ${f.featureName} (${f.groundingStatus})\n- Purpose: ${f.purpose}\n- Users: ${f.targetUsers}\n- Flow: ${f.howItWorks}`)
  .join('\n\n')}

## F. Complete System Workflow
${spec.sectionFSystemWorkflow.summary}
${spec.sectionFSystemWorkflow.stepByStepFlow
  .map((s) => `${s.stepNumber}. **${s.actorOrLayer}:** ${s.action} *(Data: ${s.dataMoved})*`)
  .join('\n')}

## G. UI/UX Design
${spec.sectionGUiUxDesign.screens
  .filter((s) => s.included && s.archetype !== 'auth')
  .map(
    (s, idx) =>
      `### ${idx + 1}. ${s.title} (${s.groundingStatus})\n- Purpose: ${s.purpose}\n- Layout: ${s.layoutSummary}\n${s.interactions
        .map((i) => `  - **${i.element}** (${i.actionType}): ${i.behavior}`)
        .join('\n')}`
  )
  .join('\n\n')}

## H. Database Design
${spec.sectionHDatabaseDesign.dataFlowSummary}
${spec.sectionHDatabaseDesign.entities
  .map((e) => `- **${e.name}** (${e.groundingStatus}): ${e.fields.map((f) => `${f.name}:${f.type}${f.keyType !== 'None' ? ` [${f.keyType}]` : ''}`).join(', ')}`)
  .join('\n')}

## I. Technical Architecture
- **Frontend:** ${spec.sectionITechnicalArchitecture.frontend.recommendation} — ${spec.sectionITechnicalArchitecture.frontend.rationale}
- **Backend:** ${spec.sectionITechnicalArchitecture.backend.recommendation} — ${spec.sectionITechnicalArchitecture.backend.rationale}
- **Database:** ${spec.sectionITechnicalArchitecture.database.recommendation} — ${spec.sectionITechnicalArchitecture.database.rationale}
- **APIs & Integrations:** ${spec.sectionITechnicalArchitecture.apisAndIntegrations.recommendation}
- **Authentication:** ${spec.sectionITechnicalArchitecture.authentication.recommendation}
- **Hosting:** ${spec.sectionITechnicalArchitecture.hostingAndDeployment.recommendation}

## J. Development Roadmap
${spec.sectionJDevelopmentRoadmap
  .map((p) => `- **Phase ${p.phaseNumber}: ${p.phaseName}** — ${p.objective} (*Expected Output:* ${p.expectedOutput})`)
  .join('\n')}

## K. Testing & Quality Assurance
- **Functional:** ${spec.sectionKTestingAndQa.functionalTesting.join('; ')}
- **UAT:** ${spec.sectionKTestingAndQa.userAcceptanceTesting.join('; ')}
- **Security:** ${spec.sectionKTestingAndQa.securityTesting.join('; ')}
- **Validation:** ${spec.sectionKTestingAndQa.dataValidation.join('; ')}
- **Workflow:** ${spec.sectionKTestingAndQa.workflowTesting.join('; ')}

## L. Final Deliverables
${spec.sectionLFinalDeliverables
  .map((d) => `- **[${d.groundingStatus}] ${d.title}:** ${d.description} *(Acceptance: ${d.acceptanceCondition})*`)
  .join('\n')}
`;
}
