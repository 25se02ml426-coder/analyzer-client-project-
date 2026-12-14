export type SourceChannel = 'Fiverr' | 'Email' | 'Upwork' | 'Document' | 'Other';

export type ProjectStatus =
  | 'Draft'
  | 'In Review'
  | 'Approved'
  | 'Active'
  | 'Scope Change Pending'
  | 'Completed';

export type TaskStatus = 'Todo' | 'In Progress' | 'Waiting for Client' | 'Blocked' | 'Done';
export type TaskSource = 'Client Confirmed' | 'AI Suggested' | 'Scope Change Approved' | 'Manual';
export type TaskPriority = 'Low' | 'Medium' | 'High';
export type ClientApprovalStatus = 'Not Required' | 'Pending Client Approval' | 'Approved';

export type FeedbackClassification =
  | 'Pending Analysis'
  | 'Bug'
  | 'In-scope Revision'
  | 'New Feature'
  | 'Clarification'
  | 'Contradiction'
  | 'Duplicate';

export type FeedbackApprovalStatus =
  | 'Pending Review'
  | 'Approved In-Scope'
  | 'Approved Scope Change'
  | 'Declined'
  | 'Needs Client Reply';

export interface ConfirmedRequirement {
  id: string;
  text: string;
  evidence: string;
  evidenceVerified?: boolean;
  category: string;
  editableNote?: string;
}

export interface UnclearRequirement {
  id: string;
  phrase: string;
  evidence: string;
  whyUnclear: string;
  suggestedQuestion: string;
  resolved?: boolean;
}

export interface MissingInformationItem {
  id: string;
  item: string;
  importance: 'Critical' | 'Recommended';
  question: string;
  status: 'Pending' | 'Answered';
  answer?: string;
}

export interface ContradictionItem {
  id: string;
  itemA: string;
  itemB: string;
  explanation: string;
  resolutionPrompt: string;
  resolved: boolean;
  resolutionNote?: string;
}

export interface ClarificationQuestion {
  id: string;
  question: string;
  reason: string;
  priority?: 'High' | 'Medium' | 'Low';
  answered: boolean;
  answer?: string;
}

export interface AcceptanceCriterion {
  id: string;
  criterion: string;
  source: 'Client Confirmed' | 'AI Suggested';
  evidence?: string;
  met: boolean;
}

export interface DeliverableItem {
  id: string;
  title: string;
  description: string;
  source: 'Client Confirmed' | 'AI Suggested' | 'Scope Change Approved';
  confirmed: boolean;
}

export interface ResponsibilityItem {
  id: string;
  party: 'Client' | 'Freelancer' | 'To Be Confirmed';
  responsibility: string;
  confirmed: boolean;
}

export interface WorkflowPhase {
  id: string;
  name: string;
  objective: string;
  source: 'AI Suggested' | 'Client Approved';
  tasks: string[];
  estimatedEffortNote: string;
  estimatedDays?: number;
  dependsOnPhases?: string[];
  approvalGate?: string;
}

export interface WorkflowMilestone {
  id: string;
  title: string;
  phase: string;
  exitCriteria: string;
  targetTiming: string;
}

export interface WorkflowPlan {
  overview: string;
  phases: WorkflowPhase[];
  milestones: WorkflowMilestone[];
  dependencies: string[];
  deadlineConsiderations: string;
  budgetConsiderations: string;
  pendingDecisions: string[];
  approvedByFreelancer: boolean;
  approvedAt?: string;
}

export interface TaskSubtask {
  id: string;
  title: string;
  completed: boolean;
}

export interface TaskAcceptanceCriterion {
  id: string;
  text: string;
  approved: boolean;
  completed: boolean;
}

export interface ProjectTaskStats {
  total: number;
  todo: number;
  inProgress: number;
  waitingForClient: number;
  blocked: number;
  done: number;
  pendingApprovals: number;
}

export interface SuggestedTaskInput {
  taskKey?: string;
  title: string;
  description: string;
  phase: string;
  source: TaskSource;
  priority: TaskPriority;
  initialStatus?: TaskStatus;
  dependencyNote?: string;
  dependsOnKeys?: string[];
  subtasks?: string[];
  requiredInputs?: string[];
  estimatedDays?: number;
  durationNote?: string;
  assigneeRole?: string;
  acceptanceCriteria?: string[];
  approvalRequired?: boolean;
  waitingForClientReason?: string;
  blockerReason?: string;
  relatedRequirementText?: string;
}

export interface Project {
  id: string;
  ownerId: string;
  title: string;
  clientName: string;
  sourceChannel: SourceChannel;
  status: ProjectStatus;
  originalRequest: string;
  uploadedFileName?: string;
  summary: string;
  budgetSummary: string;
  timelineSummary: string;
  currentScopeVersion: number;
  pendingQuestionsCount: number;
  unresolvedFeedbackCount: number;
  deliverablesCount: number;
  taskStats?: ProjectTaskStats;
  confirmedRequirements: ConfirmedRequirement[];
  unclearRequirements: UnclearRequirement[];
  missingInformation: MissingInformationItem[];
  contradictions: ContradictionItem[];
  clarificationQuestions: ClarificationQuestion[];
  deliverables: DeliverableItem[];
  responsibilities: ResponsibilityItem[];
  acceptanceCriteria?: AcceptanceCriterion[];
  workflowPlan: WorkflowPlan;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectTask {
  id: string;
  ownerId: string;
  projectId: string;
  title: string;
  description: string;
  phase: string;
  status: TaskStatus;
  source: TaskSource;
  priority: TaskPriority;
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
  createdAt: string;
  updatedAt: string;
}

export interface NextActionRecommendation {
  id: string;
  priority: TaskPriority;
  title: string;
  whyItMatters: string;
  relatedEntity: string;
  suggestedAction: string;
  expectedOutcome: string;
  targetTaskId?: string;
  proposedStatus?: TaskStatus;
}

export interface FeedbackAnalysis {
  summary: string;
  relatedRequirement: string;
  classification: Exclude<FeedbackClassification, 'Pending Analysis'>;
  scopeImpactDetected: boolean;
  scopeComparisonNote: string;
  taskImpact: string;
  timelineImpact: string;
  budgetImpact: string;
  recommendedAction: string;
  draftClientReply: string;
  proposedDeliverableTitle?: string;
  affectedExistingTasks?: Array<{
    taskId: string;
    taskTitle: string;
    impactReason: string;
  }>;
  proposedTasks: SuggestedTaskInput[];
}

export interface FeedbackItem {
  id: string;
  ownerId: string;
  projectId: string;
  rawFeedback: string;
  contentHash: string;
  submissionMethod: 'Freelancer Paste' | 'Document Upload' | 'Client Portal Link';
  submittedByLabel: string;
  classification: FeedbackClassification;
  approvalStatus: FeedbackApprovalStatus;
  scopeImpactDetected: boolean;
  analysis: FeedbackAnalysis | Record<string, never>;
  decisionNote?: string;
  resultingScopeVersion?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ScopeVersion {
  id: string;
  ownerId: string;
  projectId: string;
  versionNumber: number;
  changeSummary: string;
  reason: string;
  approvedBy: string;
  snapshot: {
    summary: string;
    budgetSummary: string;
    timelineSummary: string;
    deliverables: DeliverableItem[];
    confirmedRequirements: ConfirmedRequirement[];
    workflowOverview: string;
  };
  createdAt: string;
}

export interface ActivityRecord {
  id: string;
  ownerId: string;
  projectId: string;
  projectTitle: string;
  actionType: string;
  summary: string;
  createdAt: string;
}

export interface FeedbackPortal {
  id: string;
  ownerId: string;
  projectId: string;
  projectTitle: string;
  clientName: string;
  approvedSummary: string;
  deliverablesList: string[];
  active: boolean;
  accessCode?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClientSubmission {
  id: string;
  portalId: string;
  projectId: string;
  accessCode: string;
  clientLabel: string;
  rawFeedback: string;
  contentHash: string;
  imported: boolean;
  createdAt: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  role: 'freelancer';
  companyName?: string;
  defaultCurrency?: string;
  defaultHourlyRate?: number;
  createdAt: string;
  updatedAt: string;
}

export type AssistantActionType =
  | 'none'
  | 'navigate_to_page'
  | 'open_project'
  | 'analyse_feedback'
  | 'analyse_requirements'
  | 'generate_project_pdf'
  | 'show_pending_questions'
  | 'show_pending_requirements'
  | 'create_task'
  | 'propose_task_update'
  | 'compare_scope';

export interface AssistantTaskUpdateProposal {
  projectId: string;
  projectTitle: string;
  taskId: string;
  taskTitle: string;
  currentStatus?: TaskStatus;
  suggestedStatus: TaskStatus;
  reason: string;
  scheduleImpact: string;
  affectedDownstreamTasks: Array<{
    taskId: string;
    title: string;
    currentStatus: TaskStatus;
  }>;
}

export interface AssistantAction {
  type: AssistantActionType;
  requiresConfirmation: boolean;
  page?: string;
  projectId?: string;
  projectTitle?: string;
  rawText?: string;
  feedbackText?: string;
  taskDraft?: {
    title: string;
    description: string;
    phase: string;
    priority: TaskPriority;
  };
  taskUpdateProposal?: AssistantTaskUpdateProposal;
}

export interface AssistantResponse {
  reply: string;
  action: AssistantAction;
}

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  action?: AssistantAction;
  actionExecuted?: boolean;
  actionStatusText?: string;
  createdAt: string;
}

export type GroundingStatus =
  | 'Client Confirmed'
  | 'AI Proposed / Assumption'
  | 'Pending Clarification';

export type UiMockupArchetype =
  | 'dashboard'
  | 'auth'
  | 'workspace'
  | 'form'
  | 'table'
  | 'customer_portal'
  | 'analytics';

export interface ProjectPlanUiInteraction {
  element: string;
  actionType: 'Button' | 'Form' | 'Filter' | 'Table Row' | 'Navigation' | 'Modal' | 'Link';
  behavior: string;
}

export interface ProjectPlanUiScreenSpec {
  id: string;
  screenNumber: number;
  title: string;
  archetype: UiMockupArchetype;
  included: boolean;
  inclusionReason: string;
  purpose: string;
  targetUsers: string;
  groundingStatus: GroundingStatus;
  layoutSummary: string;
  navItems: string[];
  primaryActionLabel: string;
  secondaryActionLabel?: string;
  kpis?: Array<{ label: string; value: string; note?: string }>;
  formFields?: Array<{ label: string; fieldType: string; placeholder: string; required?: boolean }>;
  tableColumns?: string[];
  tableSampleRows?: string[][];
  chartTitle?: string;
  chartSeriesLabels?: string[];
  highlights?: string[];
  interactions: ProjectPlanUiInteraction[];
}

export interface ProjectPlanDiagramNode {
  id: string;
  label: string;
  lane: 'Users' | 'Frontend' | 'Backend' | 'Database' | 'External Services';
  note?: string;
  groundingStatus?: GroundingStatus;
}

export interface ProjectPlanDiagramEdge {
  fromId: string;
  toId: string;
  label: string;
}

export interface ProjectPlanDatabaseEntity {
  name: string;
  purpose: string;
  groundingStatus: GroundingStatus;
  fields: Array<{
    name: string;
    type: string;
    keyType: 'PK' | 'FK' | 'None';
    constraints: string;
  }>;
}

export interface ProjectPlanDatabaseRelationship {
  fromEntity: string;
  toEntity: string;
  cardinality: '1:1' | '1:N' | 'M:N';
  description: string;
}

export interface ProjectPlanDocumentSpec {
  generatedAt: string;
  documentVersionLabel: string;
  accuracyNotice: string;
  sectionAOverview: {
    projectName: string;
    clientName: string;
    clientBusinessAndIndustry: string;
    businessBackground: string;
    mainProblem: string;
    projectObjective: string;
    proposedSolution: string;
    budgetSummary: string;
    timelineSummary: string;
  };
  sectionBRequirements: Array<{
    id: string;
    originalRequirement: string;
    interpretedRequirement: string;
    expectedFunctionality: string;
    priority: 'High' | 'Medium' | 'Low';
    implementationApproach: string;
    groundingStatus: GroundingStatus;
    evidenceQuote?: string;
  }>;
  sectionCMissingAndClarifications: Array<{
    id: string;
    category:
      | 'Missing Requirement'
      | 'Ambiguous Statement'
      | 'Conflicting Information'
      | 'Unclear Business Rule';
    issue: string;
    projectImpact: string;
    clarificationQuestion: string;
    status: 'Pending Clarification' | 'Resolved';
    resolutionAnswer?: string;
  }>;
  sectionDRiskAnalysis: Array<{
    id: string;
    category:
      | 'Inconsistent Data'
      | 'Undefined Business Policy'
      | 'Technical Limitation'
      | 'Security Concern'
      | 'Integration Dependency';
    riskTitle: string;
    severity: 'High' | 'Medium' | 'Low';
    likelihood: 'High' | 'Medium' | 'Low';
    impactDescription: string;
    mitigationStrategy: string;
  }>;
  sectionEFunctionalRequirements: Array<{
    id: string;
    featureName: string;
    purpose: string;
    targetUsers: string;
    howItWorks: string;
    inputs: string[];
    outputs: string[];
    dependencies: string[];
    groundingStatus: GroundingStatus;
  }>;
  sectionFSystemWorkflow: {
    summary: string;
    stepByStepFlow: Array<{
      stepNumber: number;
      actorOrLayer: string;
      action: string;
      dataMoved: string;
    }>;
    diagramNodes: ProjectPlanDiagramNode[];
    diagramEdges: ProjectPlanDiagramEdge[];
  };
  sectionGUiUxDesign: {
    designPrinciples: string[];
    screens: ProjectPlanUiScreenSpec[];
  };
  sectionHDatabaseDesign: {
    dataFlowSummary: string;
    entities: ProjectPlanDatabaseEntity[];
    relationships: ProjectPlanDatabaseRelationship[];
  };
  sectionITechnicalArchitecture: {
    frontend: { recommendation: string; rationale: string; groundingStatus: GroundingStatus };
    backend: { recommendation: string; rationale: string; groundingStatus: GroundingStatus };
    database: { recommendation: string; rationale: string; groundingStatus: GroundingStatus };
    apisAndIntegrations: {
      recommendation: string;
      rationale: string;
      groundingStatus: GroundingStatus;
    };
    authentication: { recommendation: string; rationale: string; groundingStatus: GroundingStatus };
    hostingAndDeployment: {
      recommendation: string;
      rationale: string;
      groundingStatus: GroundingStatus;
    };
  };
  sectionJDevelopmentRoadmap: Array<{
    phaseNumber: number;
    phaseName: string;
    objective: string;
    keyActivities: string[];
    expectedOutput: string;
    estimatedTimelineNote: string;
    dependencies: string;
  }>;
  sectionKTestingAndQa: {
    functionalTesting: string[];
    userAcceptanceTesting: string[];
    securityTesting: string[];
    dataValidation: string[];
    workflowTesting: string[];
  };
  sectionLFinalDeliverables: Array<{
    title: string;
    description: string;
    acceptanceCondition: string;
    groundingStatus: GroundingStatus;
  }>;
}

