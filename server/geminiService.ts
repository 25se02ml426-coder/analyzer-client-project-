import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AssistantAction,
  AssistantActionType,
  AssistantResponse,
  ChatTurn,
  FeedbackAnalysis,
  FeedbackItem,
  GroundingStatus,
  NextActionRecommendation,
  Project,
  ProjectPlanDocumentSpec,
  ProjectTask,
  ScopeVersion,
  SuggestedTaskInput,
  TaskStatus,
  UiMockupArchetype,
} from '../src/types/project.ts';

function safeParseJson<T = any>(raw: string, contextLabel: string): T {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) {
    throw new Error(`Gemini returned an empty response for ${contextLabel}.`);
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch (err: any) {
    throw new Error(
      `Gemini returned malformed JSON for ${contextLabel}: ${err?.message || 'Parse error'}`
    );
  }
}

export function getConfiguredGeminiApiKey(): string {
  const primary = (process.env.GEMINI_API_KEY || '').trim();
  if (primary && !primary.startsWith('__AI')) {
    return primary;
  }
  const alternate = [
    process.env.Gemini,
    process.env.GEMINI,
    process.env.GOOGLE_API_KEY,
    process.env.GEMINI_KEY,
    process.env.API_KEY,
  ]
    .map((v) => (v || '').trim())
    .find((v) => v.length > 0 && !v.startsWith('__AI'));

  return alternate || primary;
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = getConfiguredGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const PRIMARY_TEXT_MODEL = 'gemini-4-hydrogen';
const FALLBACK_TEXT_MODEL = 'gemini-3.5-flash-lite';

let primaryQuotaCooldownUntil = 0;
let lastObservedApiKey = '';

function isQuotaExhaustedError(err: any): boolean {
  const status = err?.status ?? err?.code;
  const msg = String(err?.message || '');
  return (
    status === 429 ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('GenerateRequestsPerDay') ||
    msg.includes('exceeded your current quota')
  );
}

function buildFallbackParams(
  params: Parameters<GoogleGenAI['models']['generateContent']>[0]
): Parameters<GoogleGenAI['models']['generateContent']>[0] {
  const config = params.config ? { ...params.config } : undefined;
  if (config && 'thinkingConfig' in config) {
    delete (config as Record<string, unknown>).thinkingConfig;
  }
  return {
    ...params,
    model: FALLBACK_TEXT_MODEL,
    ...(config ? { config } : {}),
  };
}

export async function generateContentWithRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0],
  maxAttempts = 3
) {
  const currentKey = getConfiguredGeminiApiKey();
  if (currentKey !== lastObservedApiKey) {
    lastObservedApiKey = currentKey;
    primaryQuotaCooldownUntil = 0;
  }

  const runWithModel = async (
    reqParams: Parameters<GoogleGenAI['models']['generateContent']>[0]
  ) => {
    let lastError: any;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await ai.models.generateContent(reqParams);
      } catch (err: any) {
        lastError = err;
        if (isQuotaExhaustedError(err)) {
          throw err;
        }
        const status = err?.status ?? err?.code;
        const msg = String(err?.message || '');
        const isTransient =
          status === 503 ||
          msg.includes('503') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('high demand');
        if (!isTransient || attempt === maxAttempts) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
    throw lastError;
  };

  if (
    params.model === PRIMARY_TEXT_MODEL &&
    Date.now() < primaryQuotaCooldownUntil
  ) {
    try {
      return await runWithModel(buildFallbackParams(params));
    } catch (fallbackErr: any) {
      if (isQuotaExhaustedError(fallbackErr)) {
        const quotaErr: any = new Error(
          'Gemini API daily quota reached across available models. Please check your Gemini API quota in Settings > Secrets or try again later.'
        );
        quotaErr.status = 429;
        throw quotaErr;
      }
      throw fallbackErr;
    }
  }

  try {
    return await runWithModel(params);
  } catch (err: any) {
    if (isQuotaExhaustedError(err) && params.model !== FALLBACK_TEXT_MODEL) {
      primaryQuotaCooldownUntil = Date.now() + 5 * 60 * 1000;
      console.warn(
        `[geminiService] Primary model ${params.model} quota reached; falling back to ${FALLBACK_TEXT_MODEL}.`
      );
      try {
        return await runWithModel(buildFallbackParams(params));
      } catch (fallbackErr: any) {
        if (isQuotaExhaustedError(fallbackErr)) {
          const quotaErr: any = new Error(
            'Gemini API daily quota reached across available models. Please check your Gemini API quota in Settings > Secrets or try again later.'
          );
          quotaErr.status = 429;
          throw quotaErr;
        }
        throw fallbackErr;
      }
    }
    if (isQuotaExhaustedError(err)) {
      const quotaErr: any = new Error(
        'Gemini API daily quota reached. Please check your Gemini API quota in Settings > Secrets or try again later.'
      );
      quotaErr.status = 429;
      throw quotaErr;
    }
    throw err;
  }
}

function normalizeForMatch(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

function verifyEvidenceAgainstSource(evidence: string, sourceText: string): boolean {
  if (!evidence || !sourceText) return false;
  const normEvidence = normalizeForMatch(evidence);
  const normSource = normalizeForMatch(sourceText);
  if (normEvidence.length < 4) return false;
  if (normSource.includes(normEvidence)) return true;

  // Check if at least 75% of meaningful tokens in the quoted phrase appear in sequence/source
  const cleanSource = normSource.replace(/[^\w\s]/g, ' ');
  const cleanEvidence = normEvidence.replace(/[^\w\s]/g, ' ').trim();
  if (cleanEvidence.length >= 6 && cleanSource.includes(cleanEvidence)) return true;
  return false;
}

export function computeContentHash(text: string): string {
  const normalized = text.trim().toLowerCase().replace(/\s+/g, ' ');
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export interface ProjectAnalysisResult {
  title: string;
  clientName: string;
  summary: string;
  budgetSummary: string;
  timelineSummary: string;
  confirmedRequirements: Array<{
    id: string;
    text: string;
    evidence: string;
    evidenceVerified: boolean;
    category: string;
  }>;
  unclearRequirements: Array<{
    id: string;
    phrase: string;
    evidence: string;
    whyUnclear: string;
    suggestedQuestion: string;
    resolved: boolean;
  }>;
  missingInformation: Array<{
    id: string;
    item: string;
    importance: 'Critical' | 'Recommended';
    question: string;
    status: 'Pending';
  }>;
  contradictions: Array<{
    id: string;
    itemA: string;
    itemB: string;
    explanation: string;
    resolutionPrompt: string;
    resolved: boolean;
  }>;
  clarificationQuestions: Array<{
    id: string;
    question: string;
    reason: string;
    priority: 'High' | 'Medium' | 'Low';
    answered: boolean;
  }>;
  deliverables: Array<{
    id: string;
    title: string;
    description: string;
    source: 'Client Confirmed' | 'AI Suggested';
    confirmed: boolean;
  }>;
  responsibilities: Array<{
    id: string;
    party: 'Client' | 'Freelancer' | 'To Be Confirmed';
    responsibility: string;
    confirmed: boolean;
  }>;
  acceptanceCriteria: Array<{
    id: string;
    criterion: string;
    source: 'Client Confirmed' | 'AI Suggested';
    evidence?: string;
    met: boolean;
  }>;
  workflowPlan: {
    overview: string;
    phases: Array<{
      id: string;
      name: string;
      objective: string;
      source: 'AI Suggested';
      tasks: string[];
      estimatedEffortNote: string;
      estimatedDays: number;
      dependsOnPhases: string[];
      approvalGate: string;
    }>;
    milestones: Array<{
      id: string;
      title: string;
      phase: string;
      exitCriteria: string;
      targetTiming: string;
    }>;
    dependencies: string[];
    deadlineConsiderations: string;
    budgetConsiderations: string;
    pendingDecisions: string[];
    approvedByFreelancer: boolean;
  };
  suggestedTasks: SuggestedTaskInput[];
}

function sanitizePhases(rawPhases: unknown): ProjectAnalysisResult['workflowPlan']['phases'] {
  return (Array.isArray(rawPhases) ? rawPhases : []).slice(0, 12).map((p: any, idx: number) => ({
    id: `phase_${idx + 1}`,
    name: String(p?.name || `Phase ${idx + 1}`).slice(0, 120),
    objective: String(p?.objective || '').slice(0, 500),
    source: 'AI Suggested' as const,
    tasks: (Array.isArray(p?.tasks) ? p.tasks : []).slice(0, 15).map((t: any) => String(t).slice(0, 240)),
    estimatedEffortNote: String(p?.estimatedEffortNote || 'Pending confirmation').slice(0, 300),
    estimatedDays: Math.max(1, Math.min(90, Math.round(Number(p?.estimatedDays) || 3))),
    dependsOnPhases: (Array.isArray(p?.dependsOnPhases) ? p.dependsOnPhases : [])
      .slice(0, 6)
      .map((d: any) => String(d).slice(0, 120)),
    approvalGate: String(p?.approvalGate || '').slice(0, 240),
  }));
}

function sanitizeSuggestedTasks(rawTasks: unknown, defaultPhase: string): SuggestedTaskInput[] {
  return (Array.isArray(rawTasks) ? rawTasks : []).slice(0, 35).map((t: any, idx: number) => {
    const rawStatus = String(t?.initialStatus || 'Todo');
    const initialStatus: TaskStatus =
      rawStatus === 'Waiting for Client'
        ? 'Waiting for Client'
        : rawStatus === 'Blocked'
        ? 'Blocked'
        : 'Todo';

    const rawDays = Number(t?.estimatedDays);
    const estimatedDays =
      Number.isFinite(rawDays) && rawDays > 0 ? Math.min(60, Math.round(rawDays * 2) / 2) : 2;

    const rawRole = String(t?.assigneeRole || 'Freelancer').trim();
    const assigneeRole =
      rawRole === 'Client' || rawRole === 'Freelancer' || rawRole === 'Shared / To be confirmed'
        ? rawRole
        : rawRole.slice(0, 60) || 'Freelancer';

    return {
      taskKey: String(t?.taskKey || `task_${idx + 1}`).slice(0, 60),
      title: String(t?.title || 'Untitled Task').slice(0, 240),
      description: String(t?.description || '').slice(0, 1500),
      phase: String(t?.phase || defaultPhase || 'Discovery').slice(0, 120),
      source:
        t?.source === 'Client Confirmed'
          ? 'Client Confirmed'
          : t?.source === 'Scope Change Approved'
          ? 'Scope Change Approved'
          : 'AI Suggested',
      priority: t?.priority === 'High' || t?.priority === 'Low' ? t.priority : 'Medium',
      initialStatus,
      dependencyNote: String(t?.dependencyNote || '').slice(0, 450),
      dependsOnKeys: (Array.isArray(t?.dependsOnKeys) ? t.dependsOnKeys : [])
        .slice(0, 8)
        .map((k: any) => String(k).slice(0, 60))
        .filter(Boolean),
      subtasks: (Array.isArray(t?.subtasks) ? t.subtasks : [])
        .slice(0, 10)
        .map((s: any) => String(s).trim().slice(0, 200))
        .filter(Boolean),
      requiredInputs: (Array.isArray(t?.requiredInputs) ? t.requiredInputs : [])
        .slice(0, 10)
        .map((r: any) => String(r).trim().slice(0, 200))
        .filter(Boolean),
      estimatedDays,
      durationNote: String(t?.durationNote || `Est. ${estimatedDays} day${estimatedDays === 1 ? '' : 's'}`).slice(0, 180),
      assigneeRole,
      acceptanceCriteria: (Array.isArray(t?.acceptanceCriteria) ? t.acceptanceCriteria : [])
        .slice(0, 8)
        .map((c: any) => String(c).trim().slice(0, 240))
        .filter(Boolean),
      approvalRequired: Boolean(t?.approvalRequired),
      waitingForClientReason: String(t?.waitingForClientReason || '').slice(0, 450),
      blockerReason: String(t?.blockerReason || '').slice(0, 450),
      relatedRequirementText: String(t?.relatedRequirementText || '').slice(0, 450),
    };
  });
}

export async function analyzeProjectRequest(input: {
  rawText: string;
  clientName?: string;
  projectTitle?: string;
}): Promise<ProjectAnalysisResult> {
  const ai = getGeminiClient();

  const prompt = [
    input.projectTitle ? `User-supplied Project Title Hint: ${input.projectTitle}` : '',
    input.clientName ? `User-supplied Client Name Hint: ${input.clientName}` : '',
    'Client Project Request:',
    '---',
    input.rawText,
    '---',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await generateContentWithRetry(ai, {
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `You are BriefReady, an expert project analyst helping freelancers analyze raw client requests.
CRITICAL RULES:
1. NEVER invent client requirements, exact budgets, exact deadlines, or technical commitments that are not in the client's text.
2. If budget or deadline/timeline is not explicitly stated, set budgetSummary or timelineSummary strictly to "To be confirmed".
3. For every item in confirmedRequirements, provide an exact verbatim quote from the client's request in the "evidence" field.
4. Clearly separate confirmed facts from AI suggestions. In deliverables, mark explicitly requested items as "Client Confirmed" and recommended additions (like QA/Handoff) as "AI Suggested".
5. Identify vague/subjective terms and phrases in unclearRequirements (e.g., "modern design", "user-friendly", "ASAP", "high performance", "clean", "scalable", "realistically possible") with exact evidence and explain why clarification is needed.
6. Check missingInformation thoroughly: Budget, Deadline, Target Audience, Required Pages/Screens, Core Features, Content/Asset Responsibilities, Acceptance/Completion Criteria, Hosting/Deployment ownership.
7. Detect any contradictions or conflicts in the client's message (e.g., "launch tomorrow" + "build full custom e-commerce platform", or referencing "within this budget and timeline" when neither budget nor timeline was provided).
8. Keep clarificationQuestions concise, high-impact, and prioritized (max 6 most important questions) with priority "High", "Medium", or "Low".
9. Generate measurable acceptanceCriteria (3 to 8 concrete completion checks), strictly distinguishing "Client Confirmed" (explicitly stated by client with verbatim evidence) from "AI Suggested" (recommended quality/handoff/QA criteria).
10. Generate a practical, phase-by-phase workflowPlan marked as "AI Suggested", marking missing timeline/budget info as "Pending client confirmation" rather than inventing dollar figures or guaranteed dates.
11. For suggestedTasks (8 to 14 actionable execution tasks directly derived from client requirements and missing inputs):
    - Give each task a unique taskKey ("task_1", "task_2", ...), realistic estimatedDays (AI-estimated, e.g. 1, 2, 3), assigneeRole ("Freelancer", "Client", or "Shared / To be confirmed" — NEVER invent named employees), requiredInputs, 2-5 subtasks, and 2-4 testable acceptanceCriteria (Definition of Done).
    - Set dependsOnKeys using prior taskKeys whenever a task logically depends on an earlier task (e.g. Storefront build depends on Asset/Catalogue prep).
    - Set initialStatus to "Waiting for Client" when a task cannot start until missing client info/assets arrive, otherwise "Todo".
    - Set approvalRequired = true for milestone/design/payment/scope sign-off tasks.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'Concise descriptive project title.' },
          clientName: { type: Type.STRING, description: 'Extracted client or company name, or "Client (To be confirmed)".' },
          summary: { type: Type.STRING, description: 'Structured 2-4 sentence executive project brief based strictly on provided info.' },
          budgetSummary: { type: Type.STRING, description: 'Exact stated budget or "To be confirmed".' },
          timelineSummary: { type: Type.STRING, description: 'Exact stated deadline/timeline or "To be confirmed".' },
          confirmedRequirements: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                text: { type: Type.STRING },
                evidence: { type: Type.STRING, description: 'Verbatim quote from client request.' },
                category: { type: Type.STRING },
              },
              required: ['text', 'evidence', 'category'],
            },
          },
          unclearRequirements: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                phrase: { type: Type.STRING },
                evidence: { type: Type.STRING },
                whyUnclear: { type: Type.STRING },
                suggestedQuestion: { type: Type.STRING },
              },
              required: ['phrase', 'evidence', 'whyUnclear', 'suggestedQuestion'],
            },
          },
          missingInformation: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                item: { type: Type.STRING },
                importance: { type: Type.STRING },
                question: { type: Type.STRING },
              },
              required: ['item', 'importance', 'question'],
            },
          },
          contradictions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                itemA: { type: Type.STRING },
                itemB: { type: Type.STRING },
                explanation: { type: Type.STRING },
                resolutionPrompt: { type: Type.STRING },
              },
              required: ['itemA', 'itemB', 'explanation', 'resolutionPrompt'],
            },
          },
          clarificationQuestions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                question: { type: Type.STRING },
                reason: { type: Type.STRING },
                priority: { type: Type.STRING, description: 'High, Medium, or Low' },
              },
              required: ['question', 'reason', 'priority'],
            },
          },
          deliverables: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                source: { type: Type.STRING },
              },
              required: ['title', 'description', 'source'],
            },
          },
          responsibilities: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                party: { type: Type.STRING },
                responsibility: { type: Type.STRING },
                confirmed: { type: Type.BOOLEAN },
              },
              required: ['party', 'responsibility', 'confirmed'],
            },
          },
          acceptanceCriteria: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                criterion: { type: Type.STRING },
                source: { type: Type.STRING, description: 'Client Confirmed or AI Suggested' },
                evidence: { type: Type.STRING },
              },
              required: ['criterion', 'source'],
            },
          },
          workflowPlan: {
            type: Type.OBJECT,
            properties: {
              overview: { type: Type.STRING },
              phases: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    objective: { type: Type.STRING },
                    tasks: { type: Type.ARRAY, items: { type: Type.STRING } },
                    estimatedEffortNote: { type: Type.STRING },
                    estimatedDays: { type: Type.NUMBER },
                    dependsOnPhases: { type: Type.ARRAY, items: { type: Type.STRING } },
                    approvalGate: { type: Type.STRING },
                  },
                  required: ['name', 'objective', 'tasks', 'estimatedEffortNote', 'estimatedDays'],
                },
              },
              milestones: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    phase: { type: Type.STRING },
                    exitCriteria: { type: Type.STRING },
                    targetTiming: { type: Type.STRING },
                  },
                  required: ['title', 'phase', 'exitCriteria', 'targetTiming'],
                },
              },
              dependencies: { type: Type.ARRAY, items: { type: Type.STRING } },
              deadlineConsiderations: { type: Type.STRING },
              budgetConsiderations: { type: Type.STRING },
              pendingDecisions: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'overview',
              'phases',
              'milestones',
              'dependencies',
              'deadlineConsiderations',
              'budgetConsiderations',
              'pendingDecisions',
            ],
          },
          suggestedTasks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                taskKey: { type: Type.STRING },
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                phase: { type: Type.STRING },
                source: { type: Type.STRING, description: 'Client Confirmed or AI Suggested' },
                priority: { type: Type.STRING, description: 'High, Medium, or Low' },
                initialStatus: { type: Type.STRING, description: 'Todo or Waiting for Client' },
                dependsOnKeys: { type: Type.ARRAY, items: { type: Type.STRING } },
                dependencyNote: { type: Type.STRING },
                subtasks: { type: Type.ARRAY, items: { type: Type.STRING } },
                requiredInputs: { type: Type.ARRAY, items: { type: Type.STRING } },
                estimatedDays: { type: Type.NUMBER },
                durationNote: { type: Type.STRING },
                assigneeRole: { type: Type.STRING, description: 'Freelancer, Client, or Shared / To be confirmed' },
                acceptanceCriteria: { type: Type.ARRAY, items: { type: Type.STRING } },
                approvalRequired: { type: Type.BOOLEAN },
                waitingForClientReason: { type: Type.STRING },
                blockerReason: { type: Type.STRING },
                relatedRequirementText: { type: Type.STRING },
              },
              required: [
                'taskKey',
                'title',
                'description',
                'phase',
                'source',
                'priority',
                'initialStatus',
                'estimatedDays',
                'assigneeRole',
                'acceptanceCriteria',
                'approvalRequired',
              ],
            },
          },
        },
        required: [
          'title',
          'clientName',
          'summary',
          'budgetSummary',
          'timelineSummary',
          'confirmedRequirements',
          'unclearRequirements',
          'missingInformation',
          'contradictions',
          'clarificationQuestions',
          'deliverables',
          'responsibilities',
          'acceptanceCriteria',
          'workflowPlan',
          'suggestedTasks',
        ],
      },
    },
  });

  const parsed = safeParseJson(response.text ?? '', 'project analysis');

  // Verify evidence quotes and sanitize shapes
  const confirmedRequirements = (Array.isArray(parsed.confirmedRequirements)
    ? parsed.confirmedRequirements
    : []
  )
    .slice(0, 40)
    .map((item: any, idx: number) => {
      const evidence = String(item?.evidence || '').trim();
      const evidenceVerified = verifyEvidenceAgainstSource(evidence, input.rawText);
      return {
        id: `req_${idx + 1}`,
        text: String(item?.text || '').slice(0, 500),
        evidence: evidence.slice(0, 500),
        evidenceVerified,
        category: String(item?.category || 'General').slice(0, 60),
      };
    });

  const unclearRequirements = (Array.isArray(parsed.unclearRequirements)
    ? parsed.unclearRequirements
    : []
  )
    .slice(0, 40)
    .map((item: any, idx: number) => ({
      id: `unc_${idx + 1}`,
      phrase: String(item?.phrase || '').slice(0, 300),
      evidence: String(item?.evidence || '').slice(0, 500),
      whyUnclear: String(item?.whyUnclear || '').slice(0, 600),
      suggestedQuestion: String(item?.suggestedQuestion || '').slice(0, 500),
      resolved: false,
    }));

  const missingInformation = (Array.isArray(parsed.missingInformation)
    ? parsed.missingInformation
    : []
  )
    .slice(0, 40)
    .map((item: any, idx: number) => ({
      id: `miss_${idx + 1}`,
      item: String(item?.item || '').slice(0, 200),
      importance: item?.importance === 'Critical' ? ('Critical' as const) : ('Recommended' as const),
      question: String(item?.question || '').slice(0, 500),
      status: 'Pending' as const,
    }));

  const contradictions = (Array.isArray(parsed.contradictions) ? parsed.contradictions : [])
    .slice(0, 25)
    .map((item: any, idx: number) => ({
      id: `con_${idx + 1}`,
      itemA: String(item?.itemA || '').slice(0, 400),
      itemB: String(item?.itemB || '').slice(0, 400),
      explanation: String(item?.explanation || '').slice(0, 600),
      resolutionPrompt: String(item?.resolutionPrompt || '').slice(0, 500),
      resolved: false,
    }));

  const clarificationQuestions = (Array.isArray(parsed.clarificationQuestions)
    ? parsed.clarificationQuestions
    : []
  )
    .slice(0, 25)
    .map((item: any, idx: number) => ({
      id: `q_${idx + 1}`,
      question: String(item?.question || '').slice(0, 500),
      reason: String(item?.reason || '').slice(0, 400),
      priority:
        item?.priority === 'High' || item?.priority === 'Low'
          ? (item.priority as 'High' | 'Low')
          : ('Medium' as const),
      answered: false,
    }));

  const deliverables = (Array.isArray(parsed.deliverables) ? parsed.deliverables : [])
    .slice(0, 40)
    .map((item: any, idx: number) => {
      const source = item?.source === 'Client Confirmed' ? 'Client Confirmed' : 'AI Suggested';
      return {
        id: `del_${idx + 1}`,
        title: String(item?.title || '').slice(0, 200),
        description: String(item?.description || '').slice(0, 600),
        source: source as 'Client Confirmed' | 'AI Suggested',
        confirmed: source === 'Client Confirmed',
      };
    });

  const responsibilities = (Array.isArray(parsed.responsibilities) ? parsed.responsibilities : [])
    .slice(0, 25)
    .map((item: any, idx: number) => {
      const party =
        item?.party === 'Client' || item?.party === 'Freelancer'
          ? item.party
          : 'To Be Confirmed';
      return {
        id: `resp_${idx + 1}`,
        party: party as 'Client' | 'Freelancer' | 'To Be Confirmed',
        responsibility: String(item?.responsibility || '').slice(0, 400),
        confirmed: Boolean(item?.confirmed),
      };
    });

  const acceptanceCriteria = (Array.isArray(parsed.acceptanceCriteria) ? parsed.acceptanceCriteria : [])
    .slice(0, 25)
    .map((item: any, idx: number) => {
      const evidence = String(item?.evidence || '').trim();
      const verified = evidence ? verifyEvidenceAgainstSource(evidence, input.rawText) : false;
      const source =
        item?.source === 'Client Confirmed' && verified ? 'Client Confirmed' : 'AI Suggested';
      return {
        id: `ac_${idx + 1}`,
        criterion: String(item?.criterion || '').slice(0, 400),
        source: source as 'Client Confirmed' | 'AI Suggested',
        evidence: evidence ? evidence.slice(0, 400) : undefined,
        met: false,
      };
    })
    .filter((ac: any) => ac.criterion.trim().length > 0);

  const wp = parsed.workflowPlan || {};
  const phases = sanitizePhases(wp.phases);

  const milestones = (Array.isArray(wp.milestones) ? wp.milestones : []).slice(0, 15).map((m: any, idx: number) => ({
    id: `ms_${idx + 1}`,
    title: String(m?.title || `Milestone ${idx + 1}`).slice(0, 180),
    phase: String(m?.phase || 'General').slice(0, 120),
    exitCriteria: String(m?.exitCriteria || '').slice(0, 400),
    targetTiming: String(m?.targetTiming || 'Pending timeline confirmation').slice(0, 200),
  }));

  const suggestedTasks = sanitizeSuggestedTasks(parsed.suggestedTasks, phases[0]?.name || 'Discovery');

  return {
    title: (
      String(input.projectTitle || parsed.title || '').trim() || 'Untitled Client Project'
    ).slice(0, 200),
    clientName: (
      String(input.clientName || parsed.clientName || '').trim() || 'Client (To be confirmed)'
    ).slice(0, 120),
    summary: String(parsed.summary || '').trim().slice(0, 4500),
    budgetSummary: (String(parsed.budgetSummary || '').trim() || 'To be confirmed').slice(0, 450),
    timelineSummary: (String(parsed.timelineSummary || '').trim() || 'To be confirmed').slice(0, 450),
    confirmedRequirements,
    unclearRequirements,
    missingInformation,
    contradictions,
    clarificationQuestions,
    deliverables,
    responsibilities,
    acceptanceCriteria,
    workflowPlan: {
      overview: String(wp.overview || '').slice(0, 2000),
      phases,
      milestones,
      dependencies: (Array.isArray(wp.dependencies) ? wp.dependencies : []).slice(0, 20).map((d: any) => String(d).slice(0, 300)),
      deadlineConsiderations: String(wp.deadlineConsiderations || 'Pending deadline confirmation.').slice(0, 1000),
      budgetConsiderations: String(wp.budgetConsiderations || 'Pending budget confirmation.').slice(0, 1000),
      pendingDecisions: (Array.isArray(wp.pendingDecisions) ? wp.pendingDecisions : []).slice(0, 20).map((d: any) => String(d).slice(0, 300)),
      approvedByFreelancer: false,
    },
    suggestedTasks,
  };
}

export async function generateWorkflowFromProject(input: {
  project: Project;
  existingTasks: ProjectTask[];
}): Promise<{
  workflowPlan: ProjectAnalysisResult['workflowPlan'];
  suggestedTasks: SuggestedTaskInput[];
}> {
  const ai = getGeminiClient();

  const contextPayload = {
    title: input.project.title,
    clientName: input.project.clientName,
    status: input.project.status,
    budgetSummary: input.project.budgetSummary,
    timelineSummary: input.project.timelineSummary,
    confirmedRequirements: input.project.confirmedRequirements,
    unclearRequirements: input.project.unclearRequirements,
    missingInformation: input.project.missingInformation,
    contradictions: input.project.contradictions,
    clarificationQuestions: input.project.clarificationQuestions,
    deliverables: input.project.deliverables,
    responsibilities: input.project.responsibilities,
    existingTasksSummary: input.existingTasks.map((t) => ({
      title: t.title,
      phase: t.phase,
      status: t.status,
    })),
  };

  const response = await generateContentWithRetry(ai, {
    model: 'gemini-4-hydrogen',
    contents: `Generate an actionable Project Execution Plan from this saved project analysis:\n${JSON.stringify(contextPayload, null, 2)}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `You are BriefReady's Project Execution Planner.
Convert the saved project analysis into a realistic, dependency-linked execution plan.
CRITICAL RULES:
1. Build tasks ONLY from actual project requirements, deliverables, missing information, and contradictions.
2. NEVER invent client decisions, named employees, or guaranteed calendar deadlines.
3. Explicitly separate:
   - Client Confirmed tasks (source: "Client Confirmed")
   - AI Suggested tasks (source: "AI Suggested")
   - Tasks waiting on missing client assets/answers (initialStatus: "Waiting for Client" + waitingForClientReason)
   - Tasks requiring client approval (approvalRequired: true)
4. Generate 8 to 14 concrete tasks with taskKey ("task_1"...), dependsOnKeys, requiredInputs, 2-5 subtasks, estimatedDays, assigneeRole ("Freelancer", "Client", or "Shared / To be confirmed"), and 2-4 testable acceptanceCriteria.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          workflowPlan: {
            type: Type.OBJECT,
            properties: {
              overview: { type: Type.STRING },
              phases: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    objective: { type: Type.STRING },
                    tasks: { type: Type.ARRAY, items: { type: Type.STRING } },
                    estimatedEffortNote: { type: Type.STRING },
                    estimatedDays: { type: Type.NUMBER },
                    dependsOnPhases: { type: Type.ARRAY, items: { type: Type.STRING } },
                    approvalGate: { type: Type.STRING },
                  },
                  required: ['name', 'objective', 'tasks', 'estimatedEffortNote', 'estimatedDays'],
                },
              },
              milestones: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    phase: { type: Type.STRING },
                    exitCriteria: { type: Type.STRING },
                    targetTiming: { type: Type.STRING },
                  },
                  required: ['title', 'phase', 'exitCriteria', 'targetTiming'],
                },
              },
              dependencies: { type: Type.ARRAY, items: { type: Type.STRING } },
              deadlineConsiderations: { type: Type.STRING },
              budgetConsiderations: { type: Type.STRING },
              pendingDecisions: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'overview',
              'phases',
              'milestones',
              'dependencies',
              'deadlineConsiderations',
              'budgetConsiderations',
              'pendingDecisions',
            ],
          },
          suggestedTasks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                taskKey: { type: Type.STRING },
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                phase: { type: Type.STRING },
                source: { type: Type.STRING },
                priority: { type: Type.STRING },
                initialStatus: { type: Type.STRING },
                dependsOnKeys: { type: Type.ARRAY, items: { type: Type.STRING } },
                dependencyNote: { type: Type.STRING },
                subtasks: { type: Type.ARRAY, items: { type: Type.STRING } },
                requiredInputs: { type: Type.ARRAY, items: { type: Type.STRING } },
                estimatedDays: { type: Type.NUMBER },
                durationNote: { type: Type.STRING },
                assigneeRole: { type: Type.STRING },
                acceptanceCriteria: { type: Type.ARRAY, items: { type: Type.STRING } },
                approvalRequired: { type: Type.BOOLEAN },
                waitingForClientReason: { type: Type.STRING },
                blockerReason: { type: Type.STRING },
                relatedRequirementText: { type: Type.STRING },
              },
              required: [
                'taskKey',
                'title',
                'description',
                'phase',
                'source',
                'priority',
                'initialStatus',
                'estimatedDays',
                'assigneeRole',
                'acceptanceCriteria',
                'approvalRequired',
              ],
            },
          },
        },
        required: ['workflowPlan', 'suggestedTasks'],
      },
    },
  });

  const parsed = safeParseJson(response.text ?? '', 'workflow generation');
  const wp = parsed.workflowPlan || {};
  const phases = sanitizePhases(wp.phases);
  const milestones = (Array.isArray(wp.milestones) ? wp.milestones : []).slice(0, 15).map((m: any, idx: number) => ({
    id: `ms_${idx + 1}`,
    title: String(m?.title || `Milestone ${idx + 1}`).slice(0, 180),
    phase: String(m?.phase || 'General').slice(0, 120),
    exitCriteria: String(m?.exitCriteria || '').slice(0, 400),
    targetTiming: String(m?.targetTiming || 'Pending timeline confirmation').slice(0, 200),
  }));

  return {
    workflowPlan: {
      overview: String(wp.overview || input.project.workflowPlan?.overview || '').slice(0, 2000),
      phases,
      milestones,
      dependencies: (Array.isArray(wp.dependencies) ? wp.dependencies : []).slice(0, 20).map((d: any) => String(d).slice(0, 300)),
      deadlineConsiderations: String(wp.deadlineConsiderations || 'Pending deadline confirmation.').slice(0, 1000),
      budgetConsiderations: String(wp.budgetConsiderations || 'Pending budget confirmation.').slice(0, 1000),
      pendingDecisions: (Array.isArray(wp.pendingDecisions) ? wp.pendingDecisions : []).slice(0, 20).map((d: any) => String(d).slice(0, 300)),
      approvedByFreelancer: false,
    },
    suggestedTasks: sanitizeSuggestedTasks(parsed.suggestedTasks, phases[0]?.name || 'Discovery'),
  };
}

export async function analyzeNextProjectActions(input: {
  project: Project;
  tasks: ProjectTask[];
  feedback: Array<{
    id: string;
    classification: string;
    approvalStatus: string;
    scopeImpactDetected: boolean;
    rawFeedback: string;
  }>;
}): Promise<NextActionRecommendation[]> {
  const ai = getGeminiClient();

  const payload = {
    project: {
      title: input.project.title,
      clientName: input.project.clientName,
      status: input.project.status,
      budgetSummary: input.project.budgetSummary,
      timelineSummary: input.project.timelineSummary,
      currentScopeVersion: input.project.currentScopeVersion,
      baselineApproved: Boolean(input.project.workflowPlan?.approvedByFreelancer),
      confirmedRequirementsCount: input.project.confirmedRequirements.length,
      unresolvedUnclear: input.project.unclearRequirements.filter((u) => !u.resolved),
      pendingMissingInfo: input.project.missingInformation.filter((m) => m.status === 'Pending'),
      unresolvedContradictions: input.project.contradictions.filter((c) => !c.resolved),
      unansweredQuestions: input.project.clarificationQuestions.filter((q) => !q.answered),
    },
    tasks: input.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      phase: t.phase,
      status: t.status,
      priority: t.priority,
      dependsOnTaskIds: t.dependsOnTaskIds || [],
      requiredInputs: t.requiredInputs || [],
      waitingForClientReason: t.waitingForClientReason || '',
      blockerReason: t.blockerReason || '',
      approvalRequired: Boolean(t.approvalRequired),
      clientApprovalStatus: t.clientApprovalStatus || 'Not Required',
      estimatedDays: t.estimatedDays || 2,
    })),
    pendingFeedback: input.feedback.filter(
      (f) => f.approvalStatus === 'Pending Review' || f.approvalStatus === 'Needs Client Reply'
    ),
  };

  const response = await generateContentWithRetry(ai, {
    model: 'gemini-4-hydrogen',
    contents: `Inspect this live project execution state and recommend the next 3 highest-impact actions:\n${JSON.stringify(payload, null, 2)}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `You are BriefReady's Execution Intelligence Advisor.
Inspect requirements, task statuses, upstream dependencies, pending client questions, missing inputs, blocked tasks, approvals, feedback, and deadlines.
Recommend EXACTLY 3 concrete next actions sorted from highest impact to lowest.
Rules:
1. Reference REAL task titles, task IDs, missing items, or requirements from the JSON context. Never invent items.
2. For each action include: priority ("High"|"Medium"|"Low"), title, whyItMatters, relatedEntity, suggestedAction, expectedOutcome, and optionally targetTaskId + proposedStatus if updating a task status would resolve/flag an issue.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          recommendations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                priority: { type: Type.STRING },
                title: { type: Type.STRING },
                whyItMatters: { type: Type.STRING },
                relatedEntity: { type: Type.STRING },
                suggestedAction: { type: Type.STRING },
                expectedOutcome: { type: Type.STRING },
                targetTaskId: { type: Type.STRING },
                proposedStatus: { type: Type.STRING },
              },
              required: [
                'priority',
                'title',
                'whyItMatters',
                'relatedEntity',
                'suggestedAction',
                'expectedOutcome',
              ],
            },
          },
        },
        required: ['recommendations'],
      },
    },
  });

  const parsed = safeParseJson(response.text ?? '', 'next actions');
  const validTaskIds = new Set(input.tasks.map((t) => t.id));
  const validStatuses: ReadonlySet<TaskStatus> = new Set([
    'Todo',
    'In Progress',
    'Waiting for Client',
    'Blocked',
    'Done',
  ]);

  return (Array.isArray(parsed.recommendations) ? parsed.recommendations : [])
    .slice(0, 3)
    .map((r: any, idx: number) => ({
      id: `next_${idx + 1}`,
      priority: r?.priority === 'High' || r?.priority === 'Low' ? r.priority : 'Medium',
      title: String(r?.title || 'Recommended Next Action').slice(0, 200),
      whyItMatters: String(r?.whyItMatters || '').slice(0, 500),
      relatedEntity: String(r?.relatedEntity || 'Project Scope').slice(0, 240),
      suggestedAction: String(r?.suggestedAction || '').slice(0, 500),
      expectedOutcome: String(r?.expectedOutcome || '').slice(0, 400),
      targetTaskId:
        r?.targetTaskId && validTaskIds.has(String(r.targetTaskId))
          ? String(r.targetTaskId)
          : undefined,
      proposedStatus: validStatuses.has(r?.proposedStatus) ? (r.proposedStatus as TaskStatus) : undefined,
    }));
}

export async function analyzeClientFeedback(input: {
  project: Project;
  rawFeedback: string;
  existingTasks?: Array<{
    id: string;
    title: string;
    phase: string;
    status: string;
  }>;
}): Promise<FeedbackAnalysis> {
  const ai = getGeminiClient();

  const scopeContext = {
    title: input.project.title,
    status: input.project.status,
    currentScopeVersion: input.project.currentScopeVersion,
    budgetSummary: input.project.budgetSummary,
    timelineSummary: input.project.timelineSummary,
    confirmedRequirements: input.project.confirmedRequirements.map((r) => ({
      id: r.id,
      text: r.text,
      category: r.category,
    })),
    deliverables: input.project.deliverables.map((d) => ({
      title: d.title,
      description: d.description,
      confirmed: d.confirmed,
      source: d.source,
    })),
    workflowOverview: input.project.workflowPlan?.overview || '',
    existingTasks: (input.existingTasks || []).slice(0, 40),
  };

  const prompt = `Approved Project Scope Context:
${JSON.stringify(scopeContext, null, 2)}

New Client Feedback Submission:
---
${input.rawFeedback}
---`;

  const response = await generateContentWithRetry(ai, {
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `You are BriefReady's Scope & Feedback Analyst.
Analyze the client feedback strictly against the Approved Project Scope Context.
Rules:
1. Classify the feedback into exactly one of: "Bug", "In-scope Revision", "New Feature", "Clarification", "Contradiction", "Duplicate".
2. Identify which specific approved requirement or deliverable it relates to (or state "No matching item in approved scope").
3. Determine scopeImpactDetected (true if it adds new deliverables/pages/integrations, contradicts agreed requirements, or expands effort beyond agreed scope).
4. Explain concrete impacts on tasks, timeline, and budget (without inventing binding prices if budget is "To be confirmed").
5. In affectedExistingTasks, list any tasks from existingTasks that are impacted by this feedback (use real taskId & taskTitle).
6. Recommend an action for the freelancer (e.g., "Approve as Scope Change (vNext) and quote additional effort", "Handle within current revision budget", "Request clarification").
7. Draft a polite, firm, professional client reply email/message ready for the freelancer to review and edit.
8. Propose tasks if accepted, including estimatedDays, requiredInputs, acceptanceCriteria, and approvalRequired, which will ONLY be added if the freelancer explicitly approves.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          relatedRequirement: { type: Type.STRING },
          classification: { type: Type.STRING },
          scopeImpactDetected: { type: Type.BOOLEAN },
          scopeComparisonNote: { type: Type.STRING },
          taskImpact: { type: Type.STRING },
          timelineImpact: { type: Type.STRING },
          budgetImpact: { type: Type.STRING },
          recommendedAction: { type: Type.STRING },
          draftClientReply: { type: Type.STRING },
          proposedDeliverableTitle: { type: Type.STRING },
          affectedExistingTasks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                taskId: { type: Type.STRING },
                taskTitle: { type: Type.STRING },
                impactReason: { type: Type.STRING },
              },
              required: ['taskId', 'taskTitle', 'impactReason'],
            },
          },
          proposedTasks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                phase: { type: Type.STRING },
                priority: { type: Type.STRING },
                estimatedDays: { type: Type.NUMBER },
                requiredInputs: { type: Type.ARRAY, items: { type: Type.STRING } },
                acceptanceCriteria: { type: Type.ARRAY, items: { type: Type.STRING } },
                approvalRequired: { type: Type.BOOLEAN },
              },
              required: ['title', 'description', 'phase', 'priority'],
            },
          },
        },
        required: [
          'summary',
          'relatedRequirement',
          'classification',
          'scopeImpactDetected',
          'scopeComparisonNote',
          'taskImpact',
          'timelineImpact',
          'budgetImpact',
          'recommendedAction',
          'draftClientReply',
          'proposedTasks',
        ],
      },
    },
  });

  const parsed = safeParseJson(response.text ?? '', 'feedback analysis');

  const validClasses = [
    'Bug',
    'In-scope Revision',
    'New Feature',
    'Clarification',
    'Contradiction',
    'Duplicate',
  ] as const;
  const classification = validClasses.includes(parsed.classification)
    ? parsed.classification
    : 'Clarification';

  const validTaskIds = new Set((input.existingTasks || []).map((t) => t.id));
  const affectedExistingTasks = (Array.isArray(parsed.affectedExistingTasks)
    ? parsed.affectedExistingTasks
    : []
  )
    .filter((t: any) => t?.taskId && validTaskIds.has(String(t.taskId)))
    .slice(0, 12)
    .map((t: any) => ({
      taskId: String(t.taskId),
      taskTitle: String(t.taskTitle || 'Task').slice(0, 200),
      impactReason: String(t.impactReason || '').slice(0, 350),
    }));

  return {
    summary: String(parsed.summary || '').slice(0, 1500),
    relatedRequirement: String(parsed.relatedRequirement || 'No matching approved item').slice(0, 500),
    classification,
    scopeImpactDetected: Boolean(parsed.scopeImpactDetected),
    scopeComparisonNote: String(parsed.scopeComparisonNote || '').slice(0, 1200),
    taskImpact: String(parsed.taskImpact || '').slice(0, 800),
    timelineImpact: String(parsed.timelineImpact || '').slice(0, 800),
    budgetImpact: String(parsed.budgetImpact || '').slice(0, 800),
    recommendedAction: String(parsed.recommendedAction || '').slice(0, 1000),
    draftClientReply: String(parsed.draftClientReply || '').slice(0, 3000),
    proposedDeliverableTitle: parsed.proposedDeliverableTitle
      ? String(parsed.proposedDeliverableTitle).slice(0, 200)
      : undefined,
    affectedExistingTasks,
    proposedTasks: (Array.isArray(parsed.proposedTasks) ? parsed.proposedTasks : [])
      .slice(0, 10)
      .map((t: any) => ({
        title: String(t?.title || 'Follow-up task').slice(0, 240),
        description: String(t?.description || '').slice(0, 1000),
        phase: String(t?.phase || 'Scope Change').slice(0, 120),
        source: parsed.scopeImpactDetected ? 'Scope Change Approved' : 'Manual',
        priority: t?.priority === 'High' || t?.priority === 'Low' ? t.priority : 'Medium',
        estimatedDays: Math.max(1, Math.min(30, Math.round(Number(t?.estimatedDays) || 1))),
        requiredInputs: (Array.isArray(t?.requiredInputs) ? t.requiredInputs : [])
          .slice(0, 6)
          .map((x: any) => String(x).slice(0, 180)),
        acceptanceCriteria: (Array.isArray(t?.acceptanceCriteria) ? t.acceptanceCriteria : [])
          .slice(0, 6)
          .map((x: any) => String(x).slice(0, 220)),
        approvalRequired: Boolean(t?.approvalRequired ?? parsed.scopeImpactDetected),
      })),
  };
}

const ALLOWED_ACTIONS: ReadonlySet<AssistantActionType> = new Set([
  'none',
  'navigate_to_page',
  'open_project',
  'analyse_feedback',
  'analyse_requirements',
  'generate_project_pdf',
  'show_pending_questions',
  'show_pending_requirements',
  'create_task',
  'propose_task_update',
  'compare_scope',
]);

const ALLOWED_PAGES = new Set([
  'dashboard',
  'projects',
  'new-project',
  'project-details',
  'workflow',
  'feedback',
  'history',
  'export',
  'assistant',
  'settings',
]);

function findDownstreamDependentTasks(
  rootTaskId: string,
  tasks: Array<{ id: string; title: string; status: string; dependsOnTaskIds?: string[] }>
): Array<{ taskId: string; title: string; currentStatus: TaskStatus }> {
  const queue = [rootTaskId];
  const visited = new Set<string>([rootTaskId]);
  const downstream: Array<{ taskId: string; title: string; currentStatus: TaskStatus }> = [];

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    for (const candidate of tasks) {
      if (visited.has(candidate.id)) continue;
      const deps = Array.isArray(candidate.dependsOnTaskIds) ? candidate.dependsOnTaskIds : [];
      if (deps.includes(currentId)) {
        visited.add(candidate.id);
        queue.push(candidate.id);
        downstream.push({
          taskId: candidate.id,
          title: candidate.title,
          currentStatus: (candidate.status as TaskStatus) || 'Todo',
        });
      }
    }
  }
  return downstream;
}

export async function runProjectAssistant(input: {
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
    tasks: Array<{
      id: string;
      title: string;
      phase: string;
      status: string;
      priority: string;
      dependsOnTaskIds?: string[];
      requiredInputs?: string[];
      waitingForClientReason?: string;
      blockerReason?: string;
      estimatedDays?: number;
    }>;
    feedback: Array<{
      id: string;
      rawFeedback: string;
      classification: string;
      approvalStatus: string;
      scopeImpactDetected: boolean;
    }>;
  } | null;
}): Promise<AssistantResponse> {
  const ai = getGeminiClient();

  const historyText = input.history
    .slice(-8)
    .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content}`)
    .join('\n');

  const prompt = `User Projects Summary (authorized only):
${JSON.stringify(input.projectsSummary, null, 2)}

Currently Open Project ID: ${input.activeProjectId || 'None'}
${
  input.activeProjectContext
    ? `Active Project Full Context:
${JSON.stringify(
  {
    id: input.activeProjectContext.project.id,
    title: input.activeProjectContext.project.title,
    clientName: input.activeProjectContext.project.clientName,
    status: input.activeProjectContext.project.status,
    budgetSummary: input.activeProjectContext.project.budgetSummary,
    timelineSummary: input.activeProjectContext.project.timelineSummary,
    currentScopeVersion: input.activeProjectContext.project.currentScopeVersion,
    summary: input.activeProjectContext.project.summary,
    confirmedRequirements: input.activeProjectContext.project.confirmedRequirements,
    unclearRequirements: input.activeProjectContext.project.unclearRequirements,
    missingInformation: input.activeProjectContext.project.missingInformation,
    contradictions: input.activeProjectContext.project.contradictions,
    clarificationQuestions: input.activeProjectContext.project.clarificationQuestions,
    deliverables: input.activeProjectContext.project.deliverables,
    acceptanceCriteria: input.activeProjectContext.project.acceptanceCriteria || [],
    workflowPlan: input.activeProjectContext.project.workflowPlan,
    tasks: input.activeProjectContext.tasks,
    feedback: input.activeProjectContext.feedback,
  },
  null,
  2
)}`
    : 'No specific project is currently selected.'
}

Recent Conversation:
${historyText || '(none)'}

Current User Command / Question:
${input.message}`;

  const response = await generateContentWithRetry(ai, {
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `You are the BriefReady AI Project Assistant.
You help freelancers understand their authorized projects, requirements, workflows, feedback, and perform controlled application actions.

STRICT GROUNDING RULES:
1. Answer ONLY using the authorized project context provided. Never invent requirements, dates, budgets, or feedback that are not present in the context. If information is missing or no project is selected when needed, explain clearly.
2. NEVER claim an action succeeded unless it is a valid structured action returned in the "action" object for the app to execute. For "create_task" and "propose_task_update", explicitly explain what change you are proposing (and downstream task/schedule impact) and ask the user to confirm before saving.

SUPPORTED ACTIONS ALLOWLIST (choose one in actionType):
- "none": Pure Q&A or explanation.
- "navigate_to_page": Open a top-level or active-project page (e.g. "Open dashboard", "Open project workflow"). Set page to one of: "dashboard", "projects", "new-project", "project-details", "workflow", "feedback", "history", "export", "assistant", "settings".
- "open_project": Find a project by matching title/client from User Projects Summary (e.g. "Open my Urban Threads project"), set projectId and projectTitle, and optionally page.
- "analyse_feedback": Navigate to feedback analysis or trigger feedback analysis on the active project (or pass feedbackText if user pasted feedback in chat).
- "analyse_requirements": Trigger or open requirement analysis (pass rawText if user pasted a brief in chat, or navigate to "new-project").
- "generate_project_pdf": Trigger PDF export for projectId (active project or matched project).
- "show_pending_questions": Open/scroll to unanswered clarification questions for projectId.
- "show_pending_requirements": Open/scroll to pending, unclear, or missing requirements for projectId (e.g. "Show pending requirements").
- "create_task": Draft a new task for projectId (must set requiresConfirmation = true and fill taskTitle, taskDescription, taskPhase, taskPriority).
- "propose_task_update": When the user reports a real execution blocker or pending client input (e.g. "Product images are still pending", "Client hasn't confirmed payment gateway yet", "Catalog Excel is delayed"), identify the matching task from Active Project tasks, propose changing its status (e.g., suggestedStatus = "Waiting for Client" or "Blocked"), set targetTaskId and targetTaskTitle, explain updateReason and scheduleImpact, and set requiresConfirmation = true.
- "compare_scope": Run or open scope comparison on projectId.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: { type: Type.STRING },
          actionType: { type: Type.STRING },
          requiresConfirmation: { type: Type.BOOLEAN },
          page: { type: Type.STRING },
          projectId: { type: Type.STRING },
          projectTitle: { type: Type.STRING },
          rawText: { type: Type.STRING },
          feedbackText: { type: Type.STRING },
          taskTitle: { type: Type.STRING },
          taskDescription: { type: Type.STRING },
          taskPhase: { type: Type.STRING },
          taskPriority: { type: Type.STRING },
          targetTaskId: { type: Type.STRING },
          targetTaskTitle: { type: Type.STRING },
          suggestedStatus: { type: Type.STRING },
          updateReason: { type: Type.STRING },
          scheduleImpact: { type: Type.STRING },
        },
        required: ['reply', 'actionType', 'requiresConfirmation'],
      },
    },
  });

  const parsed = safeParseJson(response.text ?? '', 'project assistant');

  const requestedType = String(parsed.actionType || 'none') as AssistantActionType;
  const actionType: AssistantActionType = ALLOWED_ACTIONS.has(requestedType)
    ? requestedType
    : 'none';

  const authorizedIds = new Set(input.projectsSummary.map((p) => p.id));
  let resolvedProjectId = parsed.projectId && authorizedIds.has(String(parsed.projectId))
    ? String(parsed.projectId)
    : undefined;

  if (!resolvedProjectId && parsed.projectTitle) {
    const lowerTitle = String(parsed.projectTitle).toLowerCase();
    const matched = input.projectsSummary.find(
      (p) =>
        p.title.toLowerCase().includes(lowerTitle) ||
        p.clientName.toLowerCase().includes(lowerTitle) ||
        lowerTitle.includes(p.title.toLowerCase())
    );
    resolvedProjectId = matched?.id;
  }

  if (!resolvedProjectId && input.activeProjectId && authorizedIds.has(input.activeProjectId)) {
    resolvedProjectId = input.activeProjectId;
  }

  const page =
    parsed.page && ALLOWED_PAGES.has(String(parsed.page)) ? String(parsed.page) : undefined;

  let action: AssistantAction = {
    type: actionType,
    requiresConfirmation: actionType === 'create_task' || actionType === 'propose_task_update',
    page,
    projectId: resolvedProjectId,
    projectTitle: parsed.projectTitle ? String(parsed.projectTitle).slice(0, 200) : undefined,
    rawText: parsed.rawText ? String(parsed.rawText).slice(0, 20000) : undefined,
    feedbackText: parsed.feedbackText ? String(parsed.feedbackText).slice(0, 20000) : undefined,
  };

  if (actionType === 'create_task') {
    if (!resolvedProjectId) {
      return {
        reply:
          'I need an active project selected before drafting a task. Please open a project or tell me which project you want to add the task to.',
        action: { type: 'none', requiresConfirmation: false },
      };
    }
    action.requiresConfirmation = true;
    action.taskDraft = {
      title: String(parsed.taskTitle || 'New Task').slice(0, 240),
      description: String(parsed.taskDescription || '').slice(0, 1000),
      phase: String(parsed.taskPhase || 'Development').slice(0, 120),
      priority:
        parsed.taskPriority === 'High' || parsed.taskPriority === 'Low'
          ? parsed.taskPriority
          : 'Medium',
    };
  }

  if (actionType === 'propose_task_update') {
    const tasks = input.activeProjectContext?.tasks || [];
    const matchedProj = input.projectsSummary.find((p) => p.id === resolvedProjectId);
    const byId = parsed.targetTaskId
      ? tasks.find((t) => t.id === String(parsed.targetTaskId))
      : undefined;
    const targetNameLower = String(parsed.targetTaskTitle || parsed.taskTitle || '').toLowerCase();
    const byTitle =
      !byId && targetNameLower
        ? tasks.find(
            (t) =>
              t.title.toLowerCase().includes(targetNameLower) ||
              targetNameLower.includes(t.title.toLowerCase())
          )
        : undefined;
    const targetTask = byId || byTitle;

    if (!resolvedProjectId || !targetTask) {
      return {
        reply:
          tasks.length === 0
            ? 'Please open the target project first so I can inspect its workflow tasks and dependencies before proposing a status change.'
            : String(parsed.reply || 'I could not match a specific workflow task in the active project. Please name the task or open its workflow first.'),
        action: { type: 'none', requiresConfirmation: false },
      };
    }

    const validStatuses: ReadonlySet<TaskStatus> = new Set([
      'Todo',
      'In Progress',
      'Waiting for Client',
      'Blocked',
      'Done',
    ]);
    const suggestedStatus: TaskStatus = validStatuses.has(parsed.suggestedStatus)
      ? (parsed.suggestedStatus as TaskStatus)
      : 'Waiting for Client';

    const downstream = findDownstreamDependentTasks(targetTask.id, tasks);

    action.requiresConfirmation = true;
    action.taskUpdateProposal = {
      projectId: resolvedProjectId,
      projectTitle: matchedProj?.title || input.activeProjectContext?.project.title || 'Project',
      taskId: targetTask.id,
      taskTitle: targetTask.title,
      currentStatus: (targetTask.status as TaskStatus) || 'Todo',
      suggestedStatus,
      reason: String(parsed.updateReason || input.message).slice(0, 450),
      scheduleImpact: String(
        parsed.scheduleImpact ||
          (downstream.length > 0
            ? `${downstream.length} downstream task(s) depend on "${targetTask.title}" and may slip until it finishes.`
            : 'Delaying this task may push subsequent phase milestones.')
      ).slice(0, 450),
      affectedDownstreamTasks: downstream,
    };
  }

  if (
    [
      'open_project',
      'analyse_feedback',
      'generate_project_pdf',
      'show_pending_questions',
      'show_pending_requirements',
      'compare_scope',
    ].includes(actionType) &&
    !resolvedProjectId
  ) {
    return {
      reply:
        input.projectsSummary.length === 0
          ? 'You do not have any saved projects yet. Would you like to open the New Project analyzer to create one?'
          : 'I could not identify which project you are referring to. Please open a project or name it explicitly.',
      action: { type: 'none', requiresConfirmation: false },
    };
  }

  return {
    reply: String(parsed.reply || 'Done.'),
    action,
  };
}

function sanitizeGroundingStatus(val: unknown): GroundingStatus {
  const s = String(val || '');
  if (s === 'Client Confirmed') return 'Client Confirmed';
  if (s === 'Pending Clarification') return 'Pending Clarification';
  return 'AI Proposed / Assumption';
}

function sanitizeArchetype(val: unknown, fallbackIdx: number): UiMockupArchetype {
  const allowed: UiMockupArchetype[] = [
    'dashboard',
    'workspace',
    'form',
    'table',
    'customer_portal',
    'analytics',
  ];
  const s = String(val || '') as UiMockupArchetype;
  if (allowed.includes(s)) return s;
  return allowed[fallbackIdx % allowed.length];
}

export async function generateComprehensiveProjectPlan(input: {
  project: Project;
  tasks: ProjectTask[];
  feedback?: FeedbackItem[];
  scopeVersions?: ScopeVersion[];
}): Promise<ProjectPlanDocumentSpec> {
  const ai = getGeminiClient();
  const { project, tasks, feedback = [], scopeVersions = [] } = input;

  const contextPayload = {
    project: {
      id: project.id,
      title: project.title,
      clientName: project.clientName,
      sourceChannel: project.sourceChannel,
      status: project.status,
      currentScopeVersion: project.currentScopeVersion,
      budgetSummary: project.budgetSummary,
      timelineSummary: project.timelineSummary,
      originalRequest: project.originalRequest.slice(0, 14000),
      uploadedFileName: project.uploadedFileName || '',
      summary: project.summary,
      confirmedRequirements: project.confirmedRequirements,
      unclearRequirements: project.unclearRequirements,
      missingInformation: project.missingInformation,
      contradictions: project.contradictions,
      clarificationQuestions: project.clarificationQuestions,
      deliverables: project.deliverables,
      responsibilities: project.responsibilities,
      acceptanceCriteria: project.acceptanceCriteria || [],
      workflowPlan: project.workflowPlan,
    },
    tasks: tasks.slice(0, 40).map((t) => ({
      title: t.title,
      phase: t.phase,
      status: t.status,
      priority: t.priority,
      source: t.source,
      estimatedDays: t.estimatedDays,
      assigneeRole: t.assigneeRole,
      requiredInputs: t.requiredInputs || [],
      acceptanceCriteria: (t.acceptanceCriteria || []).map((a) => a.text),
    })),
    approvedOrPendingFeedback: feedback.slice(0, 20).map((f) => ({
      classification: f.classification,
      approvalStatus: f.approvalStatus,
      scopeImpactDetected: f.scopeImpactDetected,
      rawFeedback: f.rawFeedback.slice(0, 800),
    })),
    scopeVersionsCount: scopeVersions.length,
  };

  const response = await generateContentWithRetry(ai, {
    model: 'gemini-4-hydrogen',
    contents: `Analyze this saved BriefReady client project record and generate a complete, consultancy-grade Software Development Project Plan covering Sections A through L:\n${JSON.stringify(contextPayload, null, 2)}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      systemInstruction: `You are a Senior Business Analyst, Software Architect, Project Manager, and Professional UI/UX Designer preparing a formal, client-specific Software Consultancy Project Plan PDF.

STRICT ACCURACY RULES (MANDATORY):
1. Never invent client requirements, budgets, deadlines, policies, or third-party integrations not present in the client's brief.
2. Clearly distinguish confirmed facts from assumptions/recommendations using groundingStatus: "Client Confirmed", "AI Proposed / Assumption", or "Pending Clarification".
3. Mark missing information explicitly as "Pending Clarification" and explain its concrete project impact.
4. Do not present AI-proposed features or deliverables as client-approved features.
5. Do not assume payment gateways, SMS/email providers, ERP/CRM integrations, or business policies without evidence in the request; if unconfirmed, label them "Pending Clarification" or "AI Proposed / Assumption".
6. Every section MUST be tailored specifically to the client's actual industry, business domain, users, and requirements — ZERO generic filler.
7. If essential information (budget, deadline, hosting, compliance, target metrics) is unavailable, explicitly state "To be confirmed / Pending clarification".

SECTION REQUIREMENTS:
- Section A (Project Overview): projectName, clientName, clientBusinessAndIndustry, businessBackground, mainProblem, projectObjective, proposedSolution, budgetSummary, timelineSummary.
- Section B (Client Requirement Analysis): 5 to 14 rows preserving the client's original wording in originalRequirement, plus interpretedRequirement, expectedFunctionality, priority ("High"|"Medium"|"Low"), implementationApproach, groundingStatus, and evidenceQuote.
- Section C (Missing Information & Clarification): cover missing requirements, ambiguous statements, conflicting info, unclear business rules, and questions required before development, each with concrete projectImpact.
- Section D (Risk Analysis): 4 to 8 realistic risks spanning Inconsistent Data, Undefined Business Policy, Technical Limitation, Security Concern, and Integration Dependency, each with severity, likelihood, impactDescription, and practical mitigationStrategy.
- Section E (Functional Requirements): 4 to 10 major features explained individually (featureName, purpose, targetUsers, howItWorks, inputs, outputs, dependencies, groundingStatus).
- Section F (Complete System Workflow): stepByStepFlow (6 to 10 steps) + diagramNodes (6 to 10 nodes across lanes "Users", "Frontend", "Backend", "Database", "External Services") + diagramEdges showing data movement end-to-end.
- Section G (UI/UX Design): designPrinciples (3 to 5 domain-tailored principles) + screens array covering ALL 6 archetypes in order (do NOT include a Login or Registration screen):
  1) "dashboard" (Main Dashboard)
  2) "workspace" (Main Application Screen)
  3) "form" (Forms & Input Section)
  4) "table" (Data Tables & Management Screen)
  5) "customer_portal" (Customer-Facing Screen — set included=true if client requirements involve external customers/clients/buyers/users, else included=false with clear inclusionReason)
  6) "analytics" (Reports & Analytics — set included=true if reporting/KPIs/analytics are needed or requested, else included=false with clear inclusionReason)
  For EVERY screen, provide realistic domain-specific navItems (4-6), primaryActionLabel, secondaryActionLabel, kpis (3-4 when dashboard/analytics), formFields (4-6 when form/customer_portal), tableColumns (4-5) & tableSampleRows (3-4 realistic domain rows when table/workspace/dashboard), chartTitle & chartSeriesLabels (when dashboard/analytics), and 3-5 detailed interactions explaining exact buttons/elements and what happens on user interaction.
- Section H (Database Design): dataFlowSummary + 4 to 8 domain-specific entities with fields (name, type, keyType: "PK"|"FK"|"None", constraints) + relationships ("1:1"|"1:N"|"M:N").
- Section I (Technical Architecture): tailored recommendations & rationale for frontend, backend, database, apisAndIntegrations, authentication, and hostingAndDeployment (no unnecessary tech; mark unconfirmed choices as "AI Proposed / Assumption").
- Section J (Development Roadmap): EXACTLY 7 phases:
  Phase 1: Requirement confirmation
  Phase 2: UI/UX design
  Phase 3: Database and backend development
  Phase 4: Frontend development
  Phase 5: Integration
  Phase 6: Testing
  Phase 7: Deployment
  Each with objective, keyActivities (3-5), expectedOutput, estimatedTimelineNote, and dependencies.
- Section K (Testing & QA): specific checklists for functionalTesting, userAcceptanceTesting, securityTesting, dataValidation, and workflowTesting tailored to the project.
- Section L (Final Deliverables): list of concrete deliverables separating "Client Confirmed" from "AI Proposed / Assumption" with acceptanceCondition.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          accuracyNotice: { type: Type.STRING },
          sectionAOverview: {
            type: Type.OBJECT,
            properties: {
              projectName: { type: Type.STRING },
              clientName: { type: Type.STRING },
              clientBusinessAndIndustry: { type: Type.STRING },
              businessBackground: { type: Type.STRING },
              mainProblem: { type: Type.STRING },
              projectObjective: { type: Type.STRING },
              proposedSolution: { type: Type.STRING },
              budgetSummary: { type: Type.STRING },
              timelineSummary: { type: Type.STRING },
            },
            required: [
              'projectName',
              'clientName',
              'clientBusinessAndIndustry',
              'businessBackground',
              'mainProblem',
              'projectObjective',
              'proposedSolution',
              'budgetSummary',
              'timelineSummary',
            ],
          },
          sectionBRequirements: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                originalRequirement: { type: Type.STRING },
                interpretedRequirement: { type: Type.STRING },
                expectedFunctionality: { type: Type.STRING },
                priority: { type: Type.STRING },
                implementationApproach: { type: Type.STRING },
                groundingStatus: { type: Type.STRING },
                evidenceQuote: { type: Type.STRING },
              },
              required: [
                'originalRequirement',
                'interpretedRequirement',
                'expectedFunctionality',
                'priority',
                'implementationApproach',
                'groundingStatus',
              ],
            },
          },
          sectionCMissingAndClarifications: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                category: { type: Type.STRING },
                issue: { type: Type.STRING },
                projectImpact: { type: Type.STRING },
                clarificationQuestion: { type: Type.STRING },
                status: { type: Type.STRING },
                resolutionAnswer: { type: Type.STRING },
              },
              required: ['category', 'issue', 'projectImpact', 'clarificationQuestion', 'status'],
            },
          },
          sectionDRiskAnalysis: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                category: { type: Type.STRING },
                riskTitle: { type: Type.STRING },
                severity: { type: Type.STRING },
                likelihood: { type: Type.STRING },
                impactDescription: { type: Type.STRING },
                mitigationStrategy: { type: Type.STRING },
              },
              required: [
                'category',
                'riskTitle',
                'severity',
                'likelihood',
                'impactDescription',
                'mitigationStrategy',
              ],
            },
          },
          sectionEFunctionalRequirements: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                featureName: { type: Type.STRING },
                purpose: { type: Type.STRING },
                targetUsers: { type: Type.STRING },
                howItWorks: { type: Type.STRING },
                inputs: { type: Type.ARRAY, items: { type: Type.STRING } },
                outputs: { type: Type.ARRAY, items: { type: Type.STRING } },
                dependencies: { type: Type.ARRAY, items: { type: Type.STRING } },
                groundingStatus: { type: Type.STRING },
              },
              required: [
                'featureName',
                'purpose',
                'targetUsers',
                'howItWorks',
                'inputs',
                'outputs',
                'dependencies',
                'groundingStatus',
              ],
            },
          },
          sectionFSystemWorkflow: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              stepByStepFlow: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    stepNumber: { type: Type.INTEGER },
                    actorOrLayer: { type: Type.STRING },
                    action: { type: Type.STRING },
                    dataMoved: { type: Type.STRING },
                  },
                  required: ['stepNumber', 'actorOrLayer', 'action', 'dataMoved'],
                },
              },
              diagramNodes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    label: { type: Type.STRING },
                    lane: { type: Type.STRING },
                    note: { type: Type.STRING },
                    groundingStatus: { type: Type.STRING },
                  },
                  required: ['id', 'label', 'lane'],
                },
              },
              diagramEdges: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    fromId: { type: Type.STRING },
                    toId: { type: Type.STRING },
                    label: { type: Type.STRING },
                  },
                  required: ['fromId', 'toId', 'label'],
                },
              },
            },
            required: ['summary', 'stepByStepFlow', 'diagramNodes', 'diagramEdges'],
          },
          sectionGUiUxDesign: {
            type: Type.OBJECT,
            properties: {
              designPrinciples: { type: Type.ARRAY, items: { type: Type.STRING } },
              screens: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    screenNumber: { type: Type.INTEGER },
                    title: { type: Type.STRING },
                    archetype: { type: Type.STRING },
                    included: { type: Type.BOOLEAN },
                    inclusionReason: { type: Type.STRING },
                    purpose: { type: Type.STRING },
                    targetUsers: { type: Type.STRING },
                    groundingStatus: { type: Type.STRING },
                    layoutSummary: { type: Type.STRING },
                    navItems: { type: Type.ARRAY, items: { type: Type.STRING } },
                    primaryActionLabel: { type: Type.STRING },
                    secondaryActionLabel: { type: Type.STRING },
                    kpis: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          label: { type: Type.STRING },
                          value: { type: Type.STRING },
                          note: { type: Type.STRING },
                        },
                        required: ['label', 'value'],
                      },
                    },
                    formFields: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          label: { type: Type.STRING },
                          fieldType: { type: Type.STRING },
                          placeholder: { type: Type.STRING },
                          required: { type: Type.BOOLEAN },
                        },
                        required: ['label', 'fieldType', 'placeholder'],
                      },
                    },
                    tableColumns: { type: Type.ARRAY, items: { type: Type.STRING } },
                    tableSampleRows: {
                      type: Type.ARRAY,
                      items: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    chartTitle: { type: Type.STRING },
                    chartSeriesLabels: { type: Type.ARRAY, items: { type: Type.STRING } },
                    highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
                    interactions: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          element: { type: Type.STRING },
                          actionType: { type: Type.STRING },
                          behavior: { type: Type.STRING },
                        },
                        required: ['element', 'actionType', 'behavior'],
                      },
                    },
                  },
                  required: [
                    'screenNumber',
                    'title',
                    'archetype',
                    'included',
                    'inclusionReason',
                    'purpose',
                    'targetUsers',
                    'groundingStatus',
                    'layoutSummary',
                    'navItems',
                    'primaryActionLabel',
                    'interactions',
                  ],
                },
              },
            },
            required: ['designPrinciples', 'screens'],
          },
          sectionHDatabaseDesign: {
            type: Type.OBJECT,
            properties: {
              dataFlowSummary: { type: Type.STRING },
              entities: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    purpose: { type: Type.STRING },
                    groundingStatus: { type: Type.STRING },
                    fields: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          name: { type: Type.STRING },
                          type: { type: Type.STRING },
                          keyType: { type: Type.STRING },
                          constraints: { type: Type.STRING },
                        },
                        required: ['name', 'type', 'keyType', 'constraints'],
                      },
                    },
                  },
                  required: ['name', 'purpose', 'groundingStatus', 'fields'],
                },
              },
              relationships: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    fromEntity: { type: Type.STRING },
                    toEntity: { type: Type.STRING },
                    cardinality: { type: Type.STRING },
                    description: { type: Type.STRING },
                  },
                  required: ['fromEntity', 'toEntity', 'cardinality', 'description'],
                },
              },
            },
            required: ['dataFlowSummary', 'entities', 'relationships'],
          },
          sectionITechnicalArchitecture: {
            type: Type.OBJECT,
            properties: {
              frontend: {
                type: Type.OBJECT,
                properties: {
                  recommendation: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                  groundingStatus: { type: Type.STRING },
                },
                required: ['recommendation', 'rationale', 'groundingStatus'],
              },
              backend: {
                type: Type.OBJECT,
                properties: {
                  recommendation: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                  groundingStatus: { type: Type.STRING },
                },
                required: ['recommendation', 'rationale', 'groundingStatus'],
              },
              database: {
                type: Type.OBJECT,
                properties: {
                  recommendation: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                  groundingStatus: { type: Type.STRING },
                },
                required: ['recommendation', 'rationale', 'groundingStatus'],
              },
              apisAndIntegrations: {
                type: Type.OBJECT,
                properties: {
                  recommendation: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                  groundingStatus: { type: Type.STRING },
                },
                required: ['recommendation', 'rationale', 'groundingStatus'],
              },
              authentication: {
                type: Type.OBJECT,
                properties: {
                  recommendation: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                  groundingStatus: { type: Type.STRING },
                },
                required: ['recommendation', 'rationale', 'groundingStatus'],
              },
              hostingAndDeployment: {
                type: Type.OBJECT,
                properties: {
                  recommendation: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                  groundingStatus: { type: Type.STRING },
                },
                required: ['recommendation', 'rationale', 'groundingStatus'],
              },
            },
            required: [
              'frontend',
              'backend',
              'database',
              'apisAndIntegrations',
              'authentication',
              'hostingAndDeployment',
            ],
          },
          sectionJDevelopmentRoadmap: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                phaseNumber: { type: Type.INTEGER },
                phaseName: { type: Type.STRING },
                objective: { type: Type.STRING },
                keyActivities: { type: Type.ARRAY, items: { type: Type.STRING } },
                expectedOutput: { type: Type.STRING },
                estimatedTimelineNote: { type: Type.STRING },
                dependencies: { type: Type.STRING },
              },
              required: [
                'phaseNumber',
                'phaseName',
                'objective',
                'keyActivities',
                'expectedOutput',
                'estimatedTimelineNote',
                'dependencies',
              ],
            },
          },
          sectionKTestingAndQa: {
            type: Type.OBJECT,
            properties: {
              functionalTesting: { type: Type.ARRAY, items: { type: Type.STRING } },
              userAcceptanceTesting: { type: Type.ARRAY, items: { type: Type.STRING } },
              securityTesting: { type: Type.ARRAY, items: { type: Type.STRING } },
              dataValidation: { type: Type.ARRAY, items: { type: Type.STRING } },
              workflowTesting: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'functionalTesting',
              'userAcceptanceTesting',
              'securityTesting',
              'dataValidation',
              'workflowTesting',
            ],
          },
          sectionLFinalDeliverables: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                acceptanceCondition: { type: Type.STRING },
                groundingStatus: { type: Type.STRING },
              },
              required: ['title', 'description', 'acceptanceCondition', 'groundingStatus'],
            },
          },
        },
        required: [
          'accuracyNotice',
          'sectionAOverview',
          'sectionBRequirements',
          'sectionCMissingAndClarifications',
          'sectionDRiskAnalysis',
          'sectionEFunctionalRequirements',
          'sectionFSystemWorkflow',
          'sectionGUiUxDesign',
          'sectionHDatabaseDesign',
          'sectionITechnicalArchitecture',
          'sectionJDevelopmentRoadmap',
          'sectionKTestingAndQa',
          'sectionLFinalDeliverables',
        ],
      },
    },
  });

  const parsed = safeParseJson(response.text ?? '', 'comprehensive project plan');

  const validLanes = new Set(['Users', 'Frontend', 'Backend', 'Database', 'External Services']);
  const ov = parsed.sectionAOverview || {};
  const sw = parsed.sectionFSystemWorkflow || {};
  const db = parsed.sectionHDatabaseDesign || {};
  const arch = parsed.sectionITechnicalArchitecture || {};
  const qa = parsed.sectionKTestingAndQa || {};

  const sanitizeArchLayer = (layer: any, fallbackTitle: string) => ({
    recommendation: String(layer?.recommendation || fallbackTitle).slice(0, 300),
    rationale: String(layer?.rationale || 'Pending architecture confirmation.').slice(0, 700),
    groundingStatus: sanitizeGroundingStatus(layer?.groundingStatus),
  });

  return {
    generatedAt: new Date().toISOString(),
    documentVersionLabel: `Scope v${project.currentScopeVersion} — Consultancy Project Plan`,
    accuracyNotice: String(
      parsed.accuracyNotice ||
        'Client-confirmed requirements are strictly separated from AI proposals, architectural assumptions, and items pending clarification.'
    ).slice(0, 600),
    sectionAOverview: {
      projectName: String(ov.projectName || project.title).slice(0, 200),
      clientName: String(ov.clientName || project.clientName).slice(0, 120),
      clientBusinessAndIndustry: String(
        ov.clientBusinessAndIndustry || 'Client industry to be confirmed'
      ).slice(0, 300),
      businessBackground: String(ov.businessBackground || project.summary || 'To be confirmed').slice(
        0,
        1500
      ),
      mainProblem: String(ov.mainProblem || 'Core operational problem to be confirmed.').slice(0, 1200),
      projectObjective: String(ov.projectObjective || project.summary || 'To be confirmed').slice(
        0,
        1200
      ),
      proposedSolution: String(
        ov.proposedSolution || project.workflowPlan?.overview || 'Proposed software solution.'
      ).slice(0, 1500),
      budgetSummary: String(ov.budgetSummary || project.budgetSummary || 'To be confirmed').slice(
        0,
        300
      ),
      timelineSummary: String(
        ov.timelineSummary || project.timelineSummary || 'To be confirmed'
      ).slice(0, 300),
    },
    sectionBRequirements: (Array.isArray(parsed.sectionBRequirements)
      ? parsed.sectionBRequirements
      : []
    )
      .slice(0, 20)
      .map((r: any, idx: number) => ({
        id: `req_row_${idx + 1}`,
        originalRequirement: String(r?.originalRequirement || '').slice(0, 400),
        interpretedRequirement: String(r?.interpretedRequirement || '').slice(0, 450),
        expectedFunctionality: String(r?.expectedFunctionality || '').slice(0, 450),
        priority: r?.priority === 'High' || r?.priority === 'Low' ? r.priority : 'Medium',
        implementationApproach: String(r?.implementationApproach || '').slice(0, 450),
        groundingStatus: sanitizeGroundingStatus(r?.groundingStatus),
        evidenceQuote: r?.evidenceQuote ? String(r.evidenceQuote).slice(0, 300) : undefined,
      })),
    sectionCMissingAndClarifications: (Array.isArray(parsed.sectionCMissingAndClarifications)
      ? parsed.sectionCMissingAndClarifications
      : []
    )
      .slice(0, 20)
      .map((c: any, idx: number) => ({
        id: `clar_${idx + 1}`,
        category:
          c?.category === 'Ambiguous Statement' ||
          c?.category === 'Conflicting Information' ||
          c?.category === 'Unclear Business Rule'
            ? c.category
            : 'Missing Requirement',
        issue: String(c?.issue || '').slice(0, 400),
        projectImpact: String(c?.projectImpact || '').slice(0, 450),
        clarificationQuestion: String(c?.clarificationQuestion || '').slice(0, 450),
        status: c?.status === 'Resolved' ? 'Resolved' : 'Pending Clarification',
        resolutionAnswer: c?.resolutionAnswer ? String(c.resolutionAnswer).slice(0, 400) : undefined,
      })),
    sectionDRiskAnalysis: (Array.isArray(parsed.sectionDRiskAnalysis)
      ? parsed.sectionDRiskAnalysis
      : []
    )
      .slice(0, 12)
      .map((rk: any, idx: number) => ({
        id: `risk_${idx + 1}`,
        category:
          rk?.category === 'Undefined Business Policy' ||
          rk?.category === 'Technical Limitation' ||
          rk?.category === 'Security Concern' ||
          rk?.category === 'Integration Dependency'
            ? rk.category
            : 'Inconsistent Data',
        riskTitle: String(rk?.riskTitle || '').slice(0, 200),
        severity: rk?.severity === 'High' || rk?.severity === 'Low' ? rk.severity : 'Medium',
        likelihood: rk?.likelihood === 'High' || rk?.likelihood === 'Low' ? rk.likelihood : 'Medium',
        impactDescription: String(rk?.impactDescription || '').slice(0, 450),
        mitigationStrategy: String(rk?.mitigationStrategy || '').slice(0, 500),
      })),
    sectionEFunctionalRequirements: (Array.isArray(parsed.sectionEFunctionalRequirements)
      ? parsed.sectionEFunctionalRequirements
      : []
    )
      .slice(0, 14)
      .map((f: any, idx: number) => ({
        id: `feat_${idx + 1}`,
        featureName: String(f?.featureName || `Feature ${idx + 1}`).slice(0, 180),
        purpose: String(f?.purpose || '').slice(0, 450),
        targetUsers: String(f?.targetUsers || 'Primary Users').slice(0, 200),
        howItWorks: String(f?.howItWorks || '').slice(0, 700),
        inputs: (Array.isArray(f?.inputs) ? f.inputs : []).slice(0, 8).map((x: any) => String(x).slice(0, 160)),
        outputs: (Array.isArray(f?.outputs) ? f.outputs : []).slice(0, 8).map((x: any) => String(x).slice(0, 160)),
        dependencies: (Array.isArray(f?.dependencies) ? f.dependencies : [])
          .slice(0, 8)
          .map((x: any) => String(x).slice(0, 160)),
        groundingStatus: sanitizeGroundingStatus(f?.groundingStatus),
      })),
    sectionFSystemWorkflow: {
      summary: String(sw.summary || 'End-to-end data and control flow across system tiers.').slice(0, 800),
      stepByStepFlow: (Array.isArray(sw.stepByStepFlow) ? sw.stepByStepFlow : [])
        .slice(0, 12)
        .map((st: any, idx: number) => ({
          stepNumber: Number(st?.stepNumber) || idx + 1,
          actorOrLayer: String(st?.actorOrLayer || 'User').slice(0, 100),
          action: String(st?.action || '').slice(0, 300),
          dataMoved: String(st?.dataMoved || '').slice(0, 240),
        })),
      diagramNodes: (Array.isArray(sw.diagramNodes) ? sw.diagramNodes : [])
        .slice(0, 12)
        .map((n: any, idx: number) => ({
          id: String(n?.id || `n${idx + 1}`).slice(0, 40),
          label: String(n?.label || `Step ${idx + 1}`).slice(0, 80),
          lane: validLanes.has(String(n?.lane))
            ? (n.lane as ProjectPlanDocumentSpec['sectionFSystemWorkflow']['diagramNodes'][0]['lane'])
            : 'Backend',
          note: n?.note ? String(n.note).slice(0, 100) : undefined,
          groundingStatus: sanitizeGroundingStatus(n?.groundingStatus),
        })),
      diagramEdges: (Array.isArray(sw.diagramEdges) ? sw.diagramEdges : [])
        .slice(0, 16)
        .map((e: any) => ({
          fromId: String(e?.fromId || ''),
          toId: String(e?.toId || ''),
          label: String(e?.label || '').slice(0, 80),
        })),
    },
    sectionGUiUxDesign: {
      designPrinciples: (Array.isArray(parsed.sectionGUiUxDesign?.designPrinciples)
        ? parsed.sectionGUiUxDesign.designPrinciples
        : []
      )
        .slice(0, 6)
        .map((p: any) => String(p).slice(0, 220)),
      screens: (Array.isArray(parsed.sectionGUiUxDesign?.screens)
        ? parsed.sectionGUiUxDesign.screens
        : []
      )
        .filter((sc: any) => String(sc?.archetype || '').toLowerCase() !== 'auth')
        .slice(0, 7)
        .map((sc: any, idx: number) => ({
          id: `screen_${idx + 1}`,
          screenNumber: idx + 1,
          title: String(sc?.title || `Screen ${idx + 1}`).slice(0, 140),
          archetype: sanitizeArchetype(sc?.archetype, idx),
          included: sc?.included !== false,
          inclusionReason: String(sc?.inclusionReason || 'Required by project workflow.').slice(0, 300),
          purpose: String(sc?.purpose || '').slice(0, 450),
          targetUsers: String(sc?.targetUsers || 'Workspace Users').slice(0, 160),
          groundingStatus: sanitizeGroundingStatus(sc?.groundingStatus),
          layoutSummary: String(sc?.layoutSummary || '').slice(0, 450),
          navItems: (Array.isArray(sc?.navItems) ? sc.navItems : [])
            .slice(0, 7)
            .map((x: any) => String(x).slice(0, 40)),
          primaryActionLabel: String(sc?.primaryActionLabel || 'Save Changes').slice(0, 50),
          secondaryActionLabel: sc?.secondaryActionLabel
            ? String(sc.secondaryActionLabel).slice(0, 50)
            : undefined,
          kpis: (Array.isArray(sc?.kpis) ? sc.kpis : []).slice(0, 4).map((k: any) => ({
            label: String(k?.label || '').slice(0, 45),
            value: String(k?.value || '—').slice(0, 30),
            note: k?.note ? String(k.note).slice(0, 50) : undefined,
          })),
          formFields: (Array.isArray(sc?.formFields) ? sc.formFields : []).slice(0, 8).map((f: any) => ({
            label: String(f?.label || '').slice(0, 60),
            fieldType: String(f?.fieldType || 'Text').slice(0, 30),
            placeholder: String(f?.placeholder || '').slice(0, 70),
            required: Boolean(f?.required),
          })),
          tableColumns: (Array.isArray(sc?.tableColumns) ? sc.tableColumns : [])
            .slice(0, 6)
            .map((c: any) => String(c).slice(0, 40)),
          tableSampleRows: (Array.isArray(sc?.tableSampleRows) ? sc.tableSampleRows : [])
            .slice(0, 5)
            .map((row: any) =>
              (Array.isArray(row) ? row : []).slice(0, 6).map((cell: any) => String(cell).slice(0, 45))
            ),
          chartTitle: sc?.chartTitle ? String(sc.chartTitle).slice(0, 80) : undefined,
          chartSeriesLabels: (Array.isArray(sc?.chartSeriesLabels) ? sc.chartSeriesLabels : [])
            .slice(0, 8)
            .map((s: any) => String(s).slice(0, 24)),
          highlights: (Array.isArray(sc?.highlights) ? sc.highlights : [])
            .slice(0, 6)
            .map((h: any) => String(h).slice(0, 120)),
          interactions: (Array.isArray(sc?.interactions) ? sc.interactions : [])
            .slice(0, 7)
            .map((it: any) => ({
              element: String(it?.element || 'Action').slice(0, 80),
              actionType:
                it?.actionType === 'Form' ||
                it?.actionType === 'Filter' ||
                it?.actionType === 'Table Row' ||
                it?.actionType === 'Navigation' ||
                it?.actionType === 'Modal' ||
                it?.actionType === 'Link'
                  ? it.actionType
                  : 'Button',
              behavior: String(it?.behavior || '').slice(0, 320),
            })),
        })),
    },
    sectionHDatabaseDesign: {
      dataFlowSummary: String(db.dataFlowSummary || 'Relational/document persistence flow across core entities.').slice(0, 700),
      entities: (Array.isArray(db.entities) ? db.entities : []).slice(0, 9).map((ent: any) => ({
        name: String(ent?.name || 'Entity').slice(0, 60),
        purpose: String(ent?.purpose || '').slice(0, 260),
        groundingStatus: sanitizeGroundingStatus(ent?.groundingStatus),
        fields: (Array.isArray(ent?.fields) ? ent.fields : []).slice(0, 12).map((fld: any) => ({
          name: String(fld?.name || 'id').slice(0, 50),
          type: String(fld?.type || 'string').slice(0, 40),
          keyType: fld?.keyType === 'PK' || fld?.keyType === 'FK' ? fld.keyType : 'None',
          constraints: String(fld?.constraints || '').slice(0, 80),
        })),
      })),
      relationships: (Array.isArray(db.relationships) ? db.relationships : [])
        .slice(0, 14)
        .map((rel: any) => ({
          fromEntity: String(rel?.fromEntity || '').slice(0, 60),
          toEntity: String(rel?.toEntity || '').slice(0, 60),
          cardinality:
            rel?.cardinality === '1:1' || rel?.cardinality === 'M:N' ? rel.cardinality : '1:N',
          description: String(rel?.description || '').slice(0, 220),
        })),
    },
    sectionITechnicalArchitecture: {
      frontend: sanitizeArchLayer(arch.frontend, 'React + TypeScript SPA'),
      backend: sanitizeArchLayer(arch.backend, 'REST API Service'),
      database: sanitizeArchLayer(arch.database, 'Managed Cloud Database'),
      apisAndIntegrations: sanitizeArchLayer(arch.apisAndIntegrations, 'Pending integration confirmation'),
      authentication: sanitizeArchLayer(arch.authentication, 'Role-based Authentication'),
      hostingAndDeployment: sanitizeArchLayer(arch.hostingAndDeployment, 'Managed Cloud Hosting'),
    },
    sectionJDevelopmentRoadmap: (Array.isArray(parsed.sectionJDevelopmentRoadmap)
      ? parsed.sectionJDevelopmentRoadmap
      : []
    )
      .slice(0, 8)
      .map((ph: any, idx: number) => ({
        phaseNumber: Number(ph?.phaseNumber) || idx + 1,
        phaseName: String(ph?.phaseName || `Phase ${idx + 1}`).slice(0, 120),
        objective: String(ph?.objective || '').slice(0, 350),
        keyActivities: (Array.isArray(ph?.keyActivities) ? ph.keyActivities : [])
          .slice(0, 6)
          .map((a: any) => String(a).slice(0, 220)),
        expectedOutput: String(ph?.expectedOutput || '').slice(0, 350),
        estimatedTimelineNote: String(
          ph?.estimatedTimelineNote || 'Pending timeline confirmation'
        ).slice(0, 140),
        dependencies: String(ph?.dependencies || 'None').slice(0, 200),
      })),
    sectionKTestingAndQa: {
      functionalTesting: (Array.isArray(qa.functionalTesting) ? qa.functionalTesting : [])
        .slice(0, 8)
        .map((x: any) => String(x).slice(0, 240)),
      userAcceptanceTesting: (Array.isArray(qa.userAcceptanceTesting) ? qa.userAcceptanceTesting : [])
        .slice(0, 8)
        .map((x: any) => String(x).slice(0, 240)),
      securityTesting: (Array.isArray(qa.securityTesting) ? qa.securityTesting : [])
        .slice(0, 8)
        .map((x: any) => String(x).slice(0, 240)),
      dataValidation: (Array.isArray(qa.dataValidation) ? qa.dataValidation : [])
        .slice(0, 8)
        .map((x: any) => String(x).slice(0, 240)),
      workflowTesting: (Array.isArray(qa.workflowTesting) ? qa.workflowTesting : [])
        .slice(0, 8)
        .map((x: any) => String(x).slice(0, 240)),
    },
    sectionLFinalDeliverables: (Array.isArray(parsed.sectionLFinalDeliverables)
      ? parsed.sectionLFinalDeliverables
      : []
    )
      .slice(0, 16)
      .map((d: any) => ({
        title: String(d?.title || '').slice(0, 180),
        description: String(d?.description || '').slice(0, 400),
        acceptanceCondition: String(d?.acceptanceCondition || '').slice(0, 300),
        groundingStatus: sanitizeGroundingStatus(d?.groundingStatus),
      })),
  };
}

