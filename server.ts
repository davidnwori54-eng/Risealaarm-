import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

// Load public Firebase config strictly to verify caller ID tokens via Identity Toolkit.
const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
let firebaseApiKey = '';
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as { apiKey?: string };
    firebaseApiKey = parsed.apiKey ?? '';
  } catch {
    firebaseApiKey = '';
  }
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Lightweight in-memory rate limiter (15 requests per minute per caller key)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string, maxRequests = 15, windowMs = 60_000): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) return false;
  bucket.count += 1;
  return true;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function verifyFirebaseIdToken(idToken: string): Promise<string | null> {
  if (!firebaseApiKey || !idToken || idToken.length > 4096) return null;
  try {
    const url = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { users?: Array<{ localId?: string }> };
    const uid = data.users?.[0]?.localId;
    return typeof uid === 'string' && uid.length > 0 ? uid : null;
  } catch {
    return null;
  }
}

function parseStepsFromText(rawText: string): string[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const steps: string[] = [];
  for (const line of lines) {
    // Prefer numbered or bulleted items, ignoring intro/outro chatter
    const match = line.match(/^(?:\d+[.)]\s*|[-*•]\s+)(.+)$/);
    if (!match) continue;
    const cleaned = match[1]
      .replace(/\*\*/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160);
    if (cleaned.length >= 6) {
      steps.push(cleaned);
    }
    if (steps.length >= 7) break;
  }

  // Fallback: if model returned plain concise lines without numbering
  if (steps.length < 3) {
    const plain = lines
      .map((l) => l.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 160))
      .filter((l) => l.length >= 10 && !l.endsWith(':'));
    for (const item of plain) {
      if (!steps.includes(item)) steps.push(item);
      if (steps.length >= 7) break;
    }
  }

  return steps.slice(0, 7);
}

interface GroundedSource {
  title: string;
  url: string;
}

function extractGroundedSources(interaction: {
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      annotations?: Array<{ type?: string; url?: string; title?: string }>;
    }>;
  }>;
}): GroundedSource[] {
  const byUrl = new Map<string, GroundedSource>();
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && ann.url && isSafeHttpUrl(ann.url)) {
              const safeUrl = ann.url.slice(0, 500);
              if (!byUrl.has(safeUrl)) {
                let fallbackTitle = 'Web source';
                try {
                  fallbackTitle = new URL(safeUrl).hostname.replace(/^www\./, '');
                } catch {
                  // Ignore
                }
                const title = (ann.title ?? fallbackTitle).trim().slice(0, 120) || fallbackTitle;
                byUrl.set(safeUrl, { title, url: safeUrl });
              }
            }
          }
        }
      }
    }
  }
  return Array.from(byUrl.values()).slice(0, 8);
}

function getErrorSummary(err: unknown): { status?: number; name: string; message: string } {
  const errObj = (err && typeof err === 'object' ? err : {}) as {
    status?: unknown;
    statusCode?: unknown;
    name?: unknown;
    message?: unknown;
  };
  const status =
    typeof errObj.status === 'number'
      ? errObj.status
      : typeof errObj.statusCode === 'number'
      ? errObj.statusCode
      : undefined;
  const name = typeof errObj.name === 'string' ? errObj.name : 'Error';
  const message =
    err instanceof Error
      ? err.message
      : typeof errObj.message === 'string'
      ? errObj.message
      : 'Unknown Gemini error';
  return { status, name, message };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Strict origin allowlist so the Capacitor Android app can call /api/* over HTTPS
  // without opening wildcard CORS on authenticated endpoints.
  const defaultAllowedOrigins = [
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'https://risealaarm.ai.studio',
    'https://ais-pre-wptlasyp5bty7irpyuiy4n-782718205555.europe-west1.run.app',
    'https://ais-dev-wptlasyp5bty7irpyuiy4n-782718205555.europe-west1.run.app',
  ];
  const envAllowedOrigins = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const allowedOrigins = new Set([...defaultAllowedOrigins, ...envAllowedOrigins]);

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Max-Age', '86400');
    }
    if (req.method === 'OPTIONS') {
      res.status(origin && allowedOrigins.has(origin) ? 204 : 403).end();
      return;
    }
    next();
  });

  const smallJsonParser = express.json({ limit: '16kb' });
  const photoJsonParser = express.json({ limit: '5mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/verify-read-photo') {
      next();
      return;
    }
    smallJsonParser(req, res, next);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Stateless reading-page photo verification (photos are never stored on disk, DB, or Gemini servers).
  app.post(
    '/api/verify-read-photo',
    photoJsonParser,
    async (req: Request, res: Response) => {
      const authHeader = req.headers.authorization ?? '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const uid = await verifyFirebaseIdToken(token);
      if (!uid) {
        res.status(401).json({
          error: 'Please sign in to verify your reading photo.',
          fallbackRecommended: true,
        });
        return;
      }

      if (!checkRateLimit(`photo:${uid}`, 12, 60_000)) {
        res.status(429).json({
          error: 'Too many photo checks in a minute. Wait a moment or use timer and taps.',
          fallbackRecommended: true,
        });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'Photo check is unavailable right now. Please use timer and taps.',
          fallbackRecommended: true,
        });
        return;
      }

      const body = (req.body ?? {}) as {
        imageBase64?: unknown;
        mimeType?: unknown;
        habitName?: unknown;
        habitNotes?: unknown;
      };
      const habitName =
        typeof body.habitName === 'string' ? body.habitName.trim().slice(0, 50) : '';
      const habitNotes =
        typeof body.habitNotes === 'string' ? body.habitNotes.trim().slice(0, 200) : '';
      const rawMime = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
      const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
      if (!allowedMimes.has(rawMime)) {
        res.status(400).json({
          error: 'Unsupported image format. Please use a JPEG, PNG, or WebP photo.',
          fallbackRecommended: true,
        });
        return;
      }

      let cleanBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
      const dataUriPrefix = /^data:image\/(?:jpeg|jpg|png|webp);base64,/i;
      if (dataUriPrefix.test(cleanBase64)) {
        cleanBase64 = cleanBase64.replace(dataUriPrefix, '');
      }
      // Remove any whitespace/newlines
      cleanBase64 = cleanBase64.replace(/\s+/g, '');

      if (!cleanBase64 || cleanBase64.length < 100 || !/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
        res.status(400).json({
          error: 'Invalid photo data. Please retake the photo or use timer and taps.',
          fallbackRecommended: true,
        });
        return;
      }

      // Limit decoded size to ~3.5 MB
      const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
      if (approxBytes > 3.5 * 1024 * 1024) {
        res.status(413).json({
          error: 'Photo is too large. Please try another shot or use timer and taps.',
          fallbackRecommended: true,
        });
        return;
      }

      const isCustomHabitCheck = habitName.length >= 2;
      const promptText = isCustomHabitCheck
        ? `Decide if this is a clear, genuine photo matching the user's morning habit: "${habitName}"${
            habitNotes ? ` (context: "${habitNotes}")` : ''
          }. Accept realistic visual evidence showing the relevant object, setup, or activity (for example: glass of water for hydrate, open notebook/pen for journal, tidy bed for make bed, mat for yoga, toothbrush for brush teeth, etc.). Reject blank walls, ceilings, pitch-dark or severely blurry frames, or completely unrelated objects. If rejecting, give a short, specific, friendly 1-sentence reason. Respond strictly with the requested JSON schema.`
        : 'Decide if this is a clear photo of any real book page with readable words. ACCEPT: novels, textbooks, printed articles, magazines, journals, workbooks, newspapers, e-reader pages, AND children\'s storybooks, picture books, comic/graphic novel pages, or illustrated books — even if a large illustration covers most of the page and there are only one or two readable sentences. REJECT: blank walls, ceilings, beds, selfies, blank/empty pages, dark or severely blurry frames, pets, random objects, or any photo with no readable text. If rejecting, give a short, specific, friendly 1-sentence reason saying what is missing or wrong. Respond strictly with the requested JSON schema.';

      const systemInstructionText = isCustomHabitCheck
        ? 'You verify morning habit check-in photos. Be fair about morning lighting and casual framing, but confirm the photo genuinely relates to the stated habit.'
        : 'You verify morning reading habit check-in photos. Accept any real book or reading page that shows readable words — including illustrated children\'s storybooks with large pictures and only one or two sentences. Be fair about morning lighting, slight angles, and partial framing, while strictly rejecting walls, blank pages, and photos with no readable text.';

      try {
        const interaction = await ai.interactions.create(
          {
            model: 'gemini-helium',
            input: [
              {
                type: 'image',
                mime_type: rawMime,
                data: cleanBase64,
              },
              {
                type: 'text',
                text: promptText,
              },
            ],
            system_instruction: systemInstructionText,
            generation_config: { thinking_level: 'low' },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  isPage: {
                    type: 'boolean',
                    description: isCustomHabitCheck
                      ? 'True if the photo genuinely matches the specified morning habit. False for blank walls, dark/blurry frames, or unrelated objects.'
                      : 'True if the photo clearly shows any real book/reading page with readable words (including picture books or storybooks with just 1-2 sentences). False for walls, blank pages, or photos with no readable text.',
                  },
                  reason: {
                    type: 'string',
                    description:
                      'Short, friendly 1-sentence explanation of why the photo was accepted or rejected.',
                  },
                },
                required: ['isPage', 'reason'],
              },
            },
            store: false,
          },
          {
            timeout_ms: 14_000,
            retries: { strategy: 'none' },
          }
        );

        const rawJson = (interaction.output_text ?? '').trim();
        let parsed: { isPage?: unknown; reason?: unknown } = {};
        try {
          parsed = JSON.parse(rawJson) as { isPage?: unknown; reason?: unknown };
        } catch {
          res.status(502).json({
            error: 'Could not interpret the photo check result. Please retry or use timer and taps.',
            fallbackRecommended: true,
          });
          return;
        }

        const isPage = Boolean(parsed.isPage);
        const reason =
          typeof parsed.reason === 'string' && parsed.reason.trim().length > 0
            ? parsed.reason.trim().slice(0, 180)
            : isPage
            ? 'Looks like a reading page!'
            : 'We could not clearly see a page with text. Try taking a closer, brighter photo.';

        res.json({ isPage, reason });
      } catch (err) {
        const info = getErrorSummary(err);
        console.warn(
          `Gemini read-photo check failed (${info.status ?? info.name}): ${info.message.slice(0, 200)}`
        );
        res.status(info.status === 429 ? 429 : 502).json({
          error:
            info.status === 429
              ? 'Photo check quota reached right now. Please switch to timer and taps.'
              : 'Photo check failed right now. Please try again or switch to timer and taps.',
          fallbackRecommended: true,
        });
      }
    }
  );

  // Remember when Google Search grounding hit a quota error so we avoid hammering it for a few minutes.
  let searchGroundingCooldownUntil = 0;
  const SEARCH_QUOTA_COOLDOWN_MS = 5 * 60_000;

  function classifyHabitStepsError(
    info: { status?: number; name: string; message: string },
    timedOut: boolean
  ): { status: number; reason: string; error: string } {
    const lower = info.message.toLowerCase();
    if (timedOut || info.name === 'APIConnectionTimeoutError' || lower.includes('timed out') || lower.includes('timeout')) {
      return {
        status: 504,
        reason: 'timeout',
        error:
          'Stopped waiting after 15 seconds. Tap Retry, use simple default steps, or type your own below.',
      };
    }
    if (info.status === 429 || lower.includes('quota') || lower.includes('resource_exhausted')) {
      return {
        status: 429,
        reason: 'quota',
        error:
          'AI quota is temporarily full (no billing needed). Tap Retry in a moment, use default steps, or type your own below.',
      };
    }
    if (
      info.status === 401 ||
      info.status === 403 ||
      lower.includes('api_key_invalid') ||
      lower.includes('api key not valid') ||
      lower.includes('permission_denied')
    ) {
      return {
        status: 502,
        reason: 'api_key',
        error:
          'The server AI key was rejected. Tap Retry later, use default steps, or type your own below.',
      };
    }
    if (info.status === 404 || lower.includes('not_found')) {
      return {
        status: 502,
        reason: 'model',
        error:
          'The AI model is unavailable right now. Tap Retry, use default steps, or type your own below.',
      };
    }
    if (
      info.status === 503 ||
      lower.includes('high demand') ||
      lower.includes('overloaded') ||
      lower.includes('unavailable')
    ) {
      return {
        status: 503,
        reason: 'busy',
        error:
          'The AI service is busy right now. Tap Retry in a moment, use default steps, or type your own below.',
      };
    }
    return {
      status: 502,
      reason: 'unknown',
      error:
        'Could not get AI steps right now. Tap Retry, use simple default steps, or type your own below.',
    };
  }

  app.post('/api/habit-steps', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const uid = await verifyFirebaseIdToken(token);
    if (!uid) {
      res.status(401).json({ error: 'Please sign in to generate habit steps.' });
      return;
    }

    if (!checkRateLimit(`steps:${uid}`)) {
      res.status(429).json({
        error: 'Too many requests. Please wait a minute, or use simple default steps or type your own below.',
        reason: 'quota',
        mode: 'failed',
      });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      console.warn('POST /api/habit-steps failed: GEMINI_API_KEY is not set.');
      res.status(503).json({
        error: 'AI steps are not configured right now. Use simple default steps or type your own below.',
        reason: 'api_key',
        mode: 'failed',
      });
      return;
    }

    const body = (req.body ?? {}) as { habitName?: unknown; notes?: unknown };
    const habitName = typeof body.habitName === 'string' ? body.habitName.trim().slice(0, 50) : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 200) : '';

    if (habitName.length < 2) {
      res.status(400).json({ error: 'Please enter a habit name first (at least 2 characters).' });
      return;
    }

    // Strict total server budget under the client's 15-second timeout.
    const TOTAL_BUDGET_MS = 13_500;
    const SEARCH_BUDGET_MS = 4_500;
    const startedAt = Date.now();
    const remainingMs = () => TOTAL_BUDGET_MS - (Date.now() - startedAt);

    const prompt = notes
      ? `Create 3 to 7 simple, safe, beginner-friendly starter steps to do right after waking up for the morning habit: "${habitName}". Context from user: "${notes}". Output ONLY a numbered list (1. ... 2. ...), one clear short action per line, each under 140 characters. Avoid medical diagnosis or risky advice.`
      : `Create 3 to 7 simple, safe, beginner-friendly starter steps to do right after waking up for the morning habit: "${habitName}". Output ONLY a numbered list (1. ... 2. ...), one clear short action per line, each under 140 characters. Avoid medical diagnosis or risky advice.`;

    const systemInstruction =
      'You help people start healthy, safe morning habits right after waking up. Always return 3 to 7 short, practical, numbered steps with no extra intro or outro text.';

    // 1) Try Gemini with Google Search grounding first (skipped briefly after a 429 quota error).
    if (Date.now() >= searchGroundingCooldownUntil) {
      try {
        const searchInteraction = await ai.interactions.create(
          {
            model: 'gemini-helium',
            input: prompt,
            system_instruction: `${systemInstruction} Ground your guidance in trustworthy web sources using Google Search.`,
            tools: [{ type: 'google_search' }],
            generation_config: { thinking_level: 'low' },
            store: false,
          },
          {
            timeout_ms: Math.min(SEARCH_BUDGET_MS, remainingMs()),
            retries: { strategy: 'none' },
          }
        );

        const searchSteps = parseStepsFromText(searchInteraction.output_text ?? '');
        const sources = extractGroundedSources(
          searchInteraction as unknown as Parameters<typeof extractGroundedSources>[0]
        );

        if (searchSteps.length >= 3) {
          if (sources.length > 0) {
            res.json({
              steps: searchSteps,
              sources,
              grounded: true,
              mode: 'search',
            });
            return;
          }
          // Search ran but returned no source citations — label honestly.
          res.json({
            steps: searchSteps,
            sources: [],
            grounded: false,
            mode: 'ai_no_search',
            notice: 'AI suggestions, not from web search',
          });
          return;
        }
        console.warn('Gemini search grounding (gemini-helium) returned fewer than 3 steps; trying non-search fallback.');
      } catch (err) {
        const info = getErrorSummary(err);
        if (info.status === 429 || info.message.toLowerCase().includes('quota')) {
          searchGroundingCooldownUntil = Date.now() + SEARCH_QUOTA_COOLDOWN_MS;
        }
        console.warn(
          `Gemini search grounding (gemini-helium) failed (${info.status ?? info.name}): ${info.message.slice(0, 200)}`
        );
      }
    }

    // 2) Fallback: Free-tier Gemini models without Google Search grounding.
    //    Try gemini-3.5-flash-lite first (fast and reliable when gemini-helium hits 503 high demand),
    //    then fall back to gemini-helium if time remains.
    const fallbackModels: Array<{ model: string; thinkingLevel: 'minimal' | 'low'; maxMs: number }> = [
      { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', maxMs: 7_500 },
      { model: 'gemini-helium', thinkingLevel: 'low', maxMs: 5_500 },
    ];

    let lastError: { status?: number; name: string; message: string } | null = null;
    let sawEmptyOutput = false;

    for (const candidate of fallbackModels) {
      const budget = Math.min(candidate.maxMs, remainingMs());
      if (budget < 1_500) {
        if (!lastError) {
          const classified = classifyHabitStepsError({ name: 'Timeout', message: 'timed out' }, true);
          res.status(classified.status).json({
            error: classified.error,
            reason: classified.reason,
            mode: 'failed',
          });
          return;
        }
        break;
      }

      try {
        const fallbackInteraction = await ai.interactions.create(
          {
            model: candidate.model,
            input: prompt,
            system_instruction: systemInstruction,
            generation_config: { thinking_level: candidate.thinkingLevel },
            store: false,
          },
          {
            timeout_ms: budget,
            retries: { strategy: 'none' },
          }
        );

        const aiSteps = parseStepsFromText(fallbackInteraction.output_text ?? '');
        if (aiSteps.length >= 3) {
          res.json({
            steps: aiSteps,
            sources: [],
            grounded: false,
            mode: 'ai_no_search',
            notice: 'AI suggestions, not from web search',
          });
          return;
        }

        sawEmptyOutput = true;
        console.warn(`Gemini non-search fallback (${candidate.model}) returned fewer than 3 steps.`);
      } catch (err) {
        const info = getErrorSummary(err);
        lastError = info;
        console.warn(
          `Gemini non-search fallback (${candidate.model}) failed (${info.status ?? info.name}): ${info.message.slice(0, 200)}`
        );
      }
    }

    if (lastError) {
      const classified = classifyHabitStepsError(lastError, remainingMs() < 500);
      res.status(classified.status).json({
        error: classified.error,
        reason: classified.reason,
        mode: 'failed',
      });
      return;
    }

    if (sawEmptyOutput) {
      res.status(502).json({
        error: 'AI did not return clear steps this time. Tap Retry, use simple default steps, or type your own below.',
        reason: 'empty',
        mode: 'failed',
      });
      return;
    }

    res.status(502).json({
      error: 'Could not get AI steps right now. Tap Retry, use simple default steps, or type your own below.',
      reason: 'unknown',
      mode: 'failed',
    });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patched = result.code
          .replace(
            /transport\.connect\(createHMRHandler\(handleMessage\)\);/g,
            '/* HMR WebSocket disabled */'
          )
          .replace(
            /else throw new SendBeforeConnectError\("send was called before connect"\);/g,
            'else return;'
          )
          .replace(
            /else throw new SendBeforeConnectError\("invoke was called before connect"\);/g,
            'else return;'
          );
        res.setHeader('Cache-Control', 'no-store');
        res.type('application/javascript').send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RiseUp server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start RiseUp server:', err);
  process.exit(1);
});
