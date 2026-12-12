import { auth } from './firebase';
import type {
  AssistantResponse,
  ChatTurn,
  FeedbackAnalysis,
  NextActionRecommendation,
  Project,
  ProjectTask,
  FeedbackItem,
  SuggestedTaskInput,
} from '../types/project';

const DEFAULT_TIMEOUT_MS = 120000;

async function getAuthToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to run AI analysis.');
  }
  return user.getIdToken();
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
  const token = await getAuthToken();
  const formData = new FormData();
  formData.append('file', file);

  const res = await fetchWithTimeout('/api/extract-document', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to extract document text.');
  }
  return data;
}

export async function analyzeProjectWithGemini(payload: {
  rawText: string;
  clientName?: string;
  projectTitle?: string;
}): Promise<ProjectAnalysisApiResponse> {
  const token = await getAuthToken();
  const res = await fetchWithTimeout('/api/ai/analyse-project', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to analyse project request.');
  }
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
  const token = await getAuthToken();
  const res = await fetchWithTimeout('/api/ai/analyse-feedback', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to analyse client feedback.');
  }
  return data;
}

export interface GeneratedWorkflowApiResponse {
  workflowPlan: Project['workflowPlan'];
  suggestedTasks: SuggestedTaskInput[];
}

export async function generateWorkflowWithGemini(payload: {
  project: Project;
  existingTasks: ProjectTask[];
}): Promise<GeneratedWorkflowApiResponse> {
  const token = await getAuthToken();
  const res = await fetchWithTimeout('/api/ai/generate-workflow', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to generate execution plan.');
  }
  return data;
}

export async function fetchNextActionsWithGemini(payload: {
  project: Project;
  tasks: ProjectTask[];
  feedback: FeedbackItem[];
}): Promise<NextActionRecommendation[]> {
  const token = await getAuthToken();
  const res = await fetchWithTimeout('/api/ai/next-actions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to generate next action recommendations.');
  }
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
  const token = await getAuthToken();
  const res = await fetchWithTimeout('/api/ai/assistant', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'AI Assistant could not process your request.');
  }
  return data;
}
