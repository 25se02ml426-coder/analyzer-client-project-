import { auth } from './firebase';
import type {
  AssistantResponse,
  ChatTurn,
  FeedbackAnalysis,
  NextActionRecommendation,
  Project,
  ProjectPlanDocumentSpec,
  ProjectTask,
  FeedbackItem,
  ScopeVersion,
  SuggestedTaskInput,
} from '../types/project';

const DEFAULT_TIMEOUT_MS = 120000;

async function getOptionalAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...(extra || {}) };
  const user = auth.currentUser;
  if (user) {
    try {
      const token = await user.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Fall back to guest workspace request if no active Firebase session token is available
    }
  }
  return headers;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('The request timed out. Please try again.');
    }
    throw new Error(err?.message || 'Network error while contacting the server.');
  } finally {
    window.clearTimeout(timer);
  }
}

async function readJsonResponse<T = any>(res: Response, fallbackMessage: string): Promise<T> {
  const text = await res.text().catch(() => '');
  let parsed: any = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = {};
    }
  }

  if (!res.ok) {
    if (typeof parsed?.error === 'string' && parsed.error.trim()) {
      throw new Error(parsed.error.trim());
    }
    const cleanText = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    throw new Error(cleanText ? cleanText.slice(0, 260) : fallbackMessage);
  }

  return parsed as T;
}

export interface ProjectAnalysisApiResponse {
  title: string;
  clientName: string;
  summary: string;
  budgetSummary: string;
  timelineSummary: string;
  confirmedRequirements: Project['confirmedRequirements'];
  unclearRequirements: Project['unclearRequirements'];
  missingInformation: Project['missingInformation'];
  contradictions: Project['contradictions'];
  clarificationQuestions: Project['clarificationQuestions'];
  deliverables: Project['deliverables'];
  responsibilities: Project['responsibilities'];
  acceptanceCriteria?: Project['acceptanceCriteria'];
  workflowPlan: Project['workflowPlan'];
  suggestedTasks: SuggestedTaskInput[];
}

export async function uploadAndExtractDocument(
  file: File
): Promise<{ fileName: string; text: string; charCount: number }> {
  const headers = await getOptionalAuthHeaders();
  const formData = new FormData();
  formData.append('file', file);

  const res = await fetchWithTimeout('/api/extract-document', {
    method: 'POST',
    headers,
    body: formData,
  });

  return readJsonResponse(res, 'Failed to extract document text.');
}

export async function analyzeProjectWithGemini(payload: {
  rawText: string;
  clientName?: string;
  projectTitle?: string;
}): Promise<ProjectAnalysisApiResponse> {
  const headers = await getOptionalAuthHeaders({ 'Content-Type': 'application/json' });
  const res = await fetchWithTimeout('/api/ai/analyse-project', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const data = await readJsonResponse<ProjectAnalysisApiResponse>(
    res,
    'Failed to analyse project request.'
  );
  if (
    !data ||
    typeof data.title !== 'string' ||
    !Array.isArray(data.confirmedRequirements) ||
    !Array.isArray(data.unclearRequirements) ||
    !Array.isArray(data.missingInformation) ||
    !Array.isArray(data.contradictions) ||
    !Array.isArray(data.clarificationQuestions) ||
    !Array.isArray(data.deliverables) ||
    !data.workflowPlan ||
    typeof data.workflowPlan !== 'object' ||
    !Array.isArray(data.suggestedTasks)
  ) {
    throw new Error('Server returned an incomplete project analysis response.');
  }
  return data;
}

export async function analyzeFeedbackWithGemini(payload: {
  project: Project;
  rawFeedback: string;
  existingHashes: string[];
  existingTasks?: Array<{
    id: string;
    title: string;
    phase: string;
    status: string;
  }>;
}): Promise<{
  isDuplicate: boolean;
  contentHash: string;
  analysis: FeedbackAnalysis;
}> {
  const headers = await getOptionalAuthHeaders({ 'Content-Type': 'application/json' });
  const res = await fetchWithTimeout('/api/ai/analyse-feedback', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  return readJsonResponse(res, 'Failed to analyse client feedback.');
}

export interface GeneratedWorkflowApiResponse {
  workflowPlan: Project['workflowPlan'];
  suggestedTasks: SuggestedTaskInput[];
}

export async function generateWorkflowWithGemini(payload: {
  project: Project;
  existingTasks: ProjectTask[];
}): Promise<GeneratedWorkflowApiResponse> {
  const headers = await getOptionalAuthHeaders({ 'Content-Type': 'application/json' });
  const res = await fetchWithTimeout('/api/ai/generate-workflow', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  return readJsonResponse(res, 'Failed to generate execution plan.');
}

export async function fetchNextActionsWithGemini(payload: {
  project: Project;
  tasks: ProjectTask[];
  feedback: FeedbackItem[];
}): Promise<NextActionRecommendation[]> {
  const headers = await getOptionalAuthHeaders({ 'Content-Type': 'application/json' });
  const res = await fetchWithTimeout('/api/ai/next-actions', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const data = await readJsonResponse<{ recommendations?: NextActionRecommendation[] }>(
    res,
    'Failed to generate next action recommendations.'
  );
  return Array.isArray(data.recommendations) ? data.recommendations : [];
}

export async function sendAssistantMessage(payload: {
  message: string;
  history: ChatTurn[];
  activeProjectId?: string;
  projectsSummary: Array<{
    id: string;
    title: string;
    clientName: string;
    status: string;
    pendingQuestionsCount: number;
    unresolvedFeedbackCount: number;
    budgetSummary: string;
    timelineSummary: string;
  }>;
  activeProjectContext?: {
    project: Project;
    tasks: ProjectTask[];
    feedback: FeedbackItem[];
  } | null;
}): Promise<AssistantResponse> {
  const headers = await getOptionalAuthHeaders({ 'Content-Type': 'application/json' });
  const res = await fetchWithTimeout('/api/ai/assistant', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  return readJsonResponse(res, 'AI Assistant could not process your request.');
}

export async function generateProjectPlanBlueprint(payload: {
  project: Project;
  tasks: ProjectTask[];
  feedback?: FeedbackItem[];
  scopeVersions?: ScopeVersion[];
}): Promise<ProjectPlanDocumentSpec> {
  const headers = await getOptionalAuthHeaders({ 'Content-Type': 'application/json' });
  const res = await fetchWithTimeout(
    '/api/ai/generate-project-plan',
    {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    },
    180000
  );

  return readJsonResponse<ProjectPlanDocumentSpec>(
    res,
    'Failed to generate complete project plan blueprint.'
  );
}
