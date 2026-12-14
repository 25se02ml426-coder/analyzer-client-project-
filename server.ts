import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { getApps, getApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createServer as createViteServer } from 'vite';
import { extractDocumentText } from './server/fileParser.ts';
import {
  analyzeClientFeedback,
  analyzeNextProjectActions,
  analyzeProjectRequest,
  computeContentHash,
  generateComprehensiveProjectPlan,
  generateWorkflowFromProject,
  runProjectAssistant,
} from './server/geminiService.ts';

const GUEST_UID = 'guest_workspace';

interface AuthenticatedRequest extends Request {
  uid?: string;
  userEmail?: string;
}

const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
let firebaseProjectId = '';
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const rawConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'));
    if (rawConfig.projectId && rawConfig.projectId !== 'remixed-project-id') {
      firebaseProjectId = rawConfig.projectId;
    }
  } catch (err) {
    console.error('Failed to read firebase-applet-config.json:', err);
  }
}

const adminApp =
  getApps().length > 0
    ? getApp()
    : initializeApp(firebaseProjectId ? { projectId: firebaseProjectId } : {});
const adminAuth = getAuth(adminApp);

async function attachWorkspaceAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    req.uid = GUEST_UID;
    next();
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    req.uid = GUEST_UID;
    next();
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.uid || decoded.email_verified !== true) {
      res.status(401).json({ error: 'Verified account required.' });
      return;
    }
    req.uid = decoded.uid;
    req.userEmail = decoded.email;
    next();
  } catch (err) {
    console.error('ID token verification failed:', err);
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
}

function isAuthorizedProjectOwner(project: any, reqUid?: string): boolean {
  if (!project || typeof project.id !== 'string') return false;
  return project.ownerId === reqUid || reqUid === GUEST_UID;
}

function resolveGeminiRouteError(
  err: any,
  fallbackMessage: string
): { status: number; message: string } {
  const rawMessage = String(err?.message || '').trim();
  let parsedMessage = rawMessage;
  let parsedCode: number | undefined = typeof err?.status === 'number' ? err.status : undefined;
  let parsedStatusText = '';

  if (rawMessage.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMessage);
      const inner = parsed?.error || parsed;
      if (typeof inner?.message === 'string' && inner.message.trim()) {
        parsedMessage = inner.message.trim();
      }
      if (typeof inner?.code === 'number') {
        parsedCode = inner.code;
      }
      if (typeof inner?.status === 'string') {
        parsedStatusText = inner.status;
      }
    } catch {
      // Keep raw message if JSON parsing fails
    }
  }

  const combined = `${parsedMessage} ${parsedStatusText}`.toLowerCase();

  if (parsedMessage.includes('GEMINI_API_KEY is not configured')) {
    return { status: 503, message: parsedMessage };
  }

  if (
    parsedCode === 400 &&
    (combined.includes('api key not valid') ||
      combined.includes('api_key_invalid') ||
      combined.includes('invalid argument'))
  ) {
    return {
      status: 400,
      message:
        'The configured Gemini API key is invalid. Please update GEMINI_API_KEY in Settings > Secrets with a valid Google AI Studio key starting with AIza.',
    };
  }

  if (
    combined.includes('free tier is not available') ||
    combined.includes('upgrade to the paid tier') ||
    combined.includes('set up billing')
  ) {
    return {
      status: 403,
      message:
        'Google disabled the Gemini free tier on the current Default Gemini Key. In Settings > Secrets, set GEMINI_API_KEY to a free-tier AIza key from a personal @gmail.com Google AI Studio account (or a billing-enabled key).',
    };
  }

  if (
    parsedCode === 403 ||
    parsedStatusText === 'PERMISSION_DENIED' ||
    combined.includes('reported as leaked') ||
    combined.includes('unregistered callers') ||
    combined.includes('permission denied')
  ) {
    return {
      status: 403,
      message:
        'Gemini API access was rejected (403). Please update GEMINI_API_KEY in Settings > Secrets with an active Google AI Studio API key.',
    };
  }

  if (
    parsedCode === 429 ||
    parsedStatusText === 'RESOURCE_EXHAUSTED' ||
    combined.includes('quota') ||
    combined.includes('rate limit')
  ) {
    return {
      status: 429,
      message:
        'Gemini API quota reached. Please try again shortly or check your API key plan in Settings > Secrets.',
    };
  }

  if (
    parsedCode === 503 ||
    parsedStatusText === 'UNAVAILABLE' ||
    combined.includes('high demand') ||
    combined.includes('temporarily unavailable')
  ) {
    return {
      status: 503,
      message: 'Gemini AI is temporarily busy. Please try again in a few moments.',
    };
  }

  if (combined.includes('malformed json') || combined.includes('empty response')) {
    return {
      status: 502,
      message: parsedMessage,
    };
  }

  const safeStatus =
    typeof parsedCode === 'number' && parsedCode >= 400 && parsedCode < 600 ? parsedCode : 500;
  return {
    status: safeStatus,
    message: parsedMessage || fallbackMessage,
  };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 8 * 1024 * 1024, // 8 MB max
    files: 1,
  },
});

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'BriefReady API' });
  });

  app.post(
    '/api/extract-document',
    attachWorkspaceAuth,
    (req, res, next) => {
      upload.single('file')(req, res, (err: any) => {
        if (err) {
          const message =
            err?.code === 'LIMIT_FILE_SIZE'
              ? 'File exceeds the 8 MB upload limit.'
              : err?.message || 'File upload failed.';
          res.status(400).json({ error: message });
          return;
        }
        next();
      });
    },
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        if (!req.file) {
          res.status(400).json({ error: 'No document uploaded.' });
          return;
        }
        const extracted = await extractDocumentText(
          req.file.buffer,
          req.file.originalname,
          req.file.mimetype
        );
        res.json(extracted);
      } catch (err: any) {
        const msg = String(err?.message || '');
        if (
          msg.includes('Unsupported file format') ||
          msg.includes('uploaded file is empty') ||
          msg.includes('MIME type') ||
          msg.includes('Invalid DOCX') ||
          msg.includes('Invalid PDF') ||
          msg.includes('No readable text')
        ) {
          res.status(400).json({ error: msg });
          return;
        }
        const resolved = resolveGeminiRouteError(err, 'Failed to extract document text.');
        res.status(resolved.status).json({ error: resolved.message });
      }
    }
  );

  app.post(
    '/api/ai/analyse-project',
    attachWorkspaceAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const startedAt = Date.now();
      try {
        const { rawText, clientName, projectTitle } = req.body ?? {};
        if (typeof rawText !== 'string' || rawText.trim().length < 10) {
          res.status(400).json({
            error: 'Please provide at least a short client request (minimum 10 characters).',
          });
          return;
        }
        if (rawText.length > 40000) {
          res.status(400).json({ error: 'Client request exceeds 40,000 characters.' });
          return;
        }

        console.log(
          `[/api/ai/analyse-project] Starting Gemini analysis for uid=${req.uid} (chars=${rawText.trim().length})`
        );

        const result = await analyzeProjectRequest({
          rawText: rawText.trim(),
          clientName: typeof clientName === 'string' ? clientName : undefined,
          projectTitle: typeof projectTitle === 'string' ? projectTitle : undefined,
        });

        console.log(
          `[/api/ai/analyse-project] Completed in ${Date.now() - startedAt}ms title="${result.title}"`
        );
        res.json(result);
      } catch (err: any) {
        console.error(`[/api/ai/analyse-project] Failed after ${Date.now() - startedAt}ms:`, err);
        const resolved = resolveGeminiRouteError(
          err,
          'Failed to analyse client request with Gemini.'
        );
        res.status(resolved.status).json({ error: resolved.message });
      }
    }
  );

  app.post(
    '/api/ai/analyse-feedback',
    attachWorkspaceAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { project, rawFeedback, existingHashes, existingTasks } = req.body ?? {};
        if (!isAuthorizedProjectOwner(project, req.uid)) {
          res.status(403).json({ error: 'Not authorized to analyse feedback for this project.' });
          return;
        }
        if (typeof rawFeedback !== 'string' || rawFeedback.trim().length < 3) {
          res.status(400).json({ error: 'Feedback text is required.' });
          return;
        }

        const contentHash = computeContentHash(rawFeedback);
        const hashes = Array.isArray(existingHashes) ? existingHashes : [];
        if (hashes.includes(contentHash)) {
          res.json({
            isDuplicate: true,
            contentHash,
            analysis: {
              summary: 'This feedback matches a previously submitted message on this project.',
              relatedRequirement: 'Duplicate submission',
              classification: 'Duplicate',
              scopeImpactDetected: false,
              scopeComparisonNote: 'Duplicate feedback detected via content hash check.',
              taskImpact: 'No new tasks required.',
              timelineImpact: 'No timeline impact.',
              budgetImpact: 'No budget impact.',
              recommendedAction: 'Archive as duplicate or reference the original feedback record.',
              draftClientReply:
                'Thank you for following up! We already logged this item in our review queue and are keeping track of it.',
              affectedExistingTasks: [],
              proposedTasks: [],
            },
          });
          return;
        }

        const analysis = await analyzeClientFeedback({
          project,
          rawFeedback: rawFeedback.trim(),
          existingTasks: Array.isArray(existingTasks) ? existingTasks : [],
        });

        res.json({
          isDuplicate: false,
          contentHash,
          analysis,
        });
      } catch (err: any) {
        console.error('Error in /api/ai/analyse-feedback:', err);
        const resolved = resolveGeminiRouteError(err, 'Failed to analyse feedback with Gemini.');
        res.status(resolved.status).json({ error: resolved.message });
      }
    }
  );

  app.post(
    '/api/ai/generate-workflow',
    attachWorkspaceAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { project, existingTasks } = req.body ?? {};
        if (!isAuthorizedProjectOwner(project, req.uid)) {
          res.status(403).json({ error: 'Not authorized to generate workflow for this project.' });
          return;
        }
        const result = await generateWorkflowFromProject({
          project,
          existingTasks: Array.isArray(existingTasks) ? existingTasks : [],
        });
        res.json(result);
      } catch (err: any) {
        console.error('Error in /api/ai/generate-workflow:', err);
        const resolved = resolveGeminiRouteError(
          err,
          'Failed to generate execution workflow from saved analysis.'
        );
        res.status(resolved.status).json({ error: resolved.message });
      }
    }
  );

  app.post(
    '/api/ai/generate-project-plan',
    attachWorkspaceAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const startedAt = Date.now();
      try {
        const { project, tasks, feedback, scopeVersions } = req.body ?? {};
        if (!isAuthorizedProjectOwner(project, req.uid)) {
          res.status(403).json({ error: 'Not authorized to generate project plan for this project.' });
          return;
        }

        console.log(
          `[/api/ai/generate-project-plan] Starting consultancy blueprint for project=${project.id} uid=${req.uid}`
        );

        const plan = await generateComprehensiveProjectPlan({
          project,
          tasks: Array.isArray(tasks) ? tasks : [],
          feedback: Array.isArray(feedback) ? feedback : [],
          scopeVersions: Array.isArray(scopeVersions) ? scopeVersions : [],
        });

        console.log(
          `[/api/ai/generate-project-plan] Completed in ${Date.now() - startedAt}ms screens=${plan.sectionGUiUxDesign.screens.length}`
        );
        res.json(plan);
      } catch (err: any) {
        console.error(
          `[/api/ai/generate-project-plan] Failed after ${Date.now() - startedAt}ms:`,
          err
        );
        const resolved = resolveGeminiRouteError(
          err,
          'Failed to generate client-specific project plan.'
        );
        res.status(resolved.status).json({ error: resolved.message });
      }
    }
  );

  app.post(
    '/api/ai/next-actions',
    attachWorkspaceAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { project, tasks, feedback } = req.body ?? {};
        if (!isAuthorizedProjectOwner(project, req.uid)) {
          res.status(403).json({ error: 'Not authorized to inspect this project.' });
          return;
        }
        const recommendations = await analyzeNextProjectActions({
          project,
          tasks: Array.isArray(tasks) ? tasks : [],
          feedback: Array.isArray(feedback) ? feedback : [],
        });
        res.json({ recommendations });
      } catch (err: any) {
        console.error('Error in /api/ai/next-actions:', err);
        const resolved = resolveGeminiRouteError(
          err,
          'Failed to compute execution recommendations.'
        );
        res.status(resolved.status).json({ error: resolved.message });
      }
    }
  );

  app.post(
    '/api/ai/assistant',
    attachWorkspaceAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { message, history, activeProjectId, projectsSummary, activeProjectContext } =
          req.body ?? {};

        if (typeof message !== 'string' || !message.trim()) {
          res.status(400).json({ error: 'Message is required.' });
          return;
        }

        const safeSummary = Array.isArray(projectsSummary)
          ? projectsSummary.filter((p: any) => p && typeof p.id === 'string')
          : [];

        if (
          activeProjectContext &&
          activeProjectContext.project &&
          !isAuthorizedProjectOwner(activeProjectContext.project, req.uid)
        ) {
          res.status(403).json({ error: 'Not authorized to access the selected project.' });
          return;
        }

        const result = await runProjectAssistant({
          message: message.trim().slice(0, 4000),
          history: Array.isArray(history) ? history : [],
          activeProjectId: typeof activeProjectId === 'string' ? activeProjectId : undefined,
          projectsSummary: safeSummary,
          activeProjectContext: activeProjectContext || null,
        });

        res.json(result);
      } catch (err: any) {
        console.error('Error in /api/ai/assistant:', err);
        const resolved = resolveGeminiRouteError(err, 'Assistant failed to process request.');
        res.status(resolved.status).json({ error: resolved.message });
      }
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BriefReady server running on http://localhost:${PORT}`);
  });
}

startServer();
