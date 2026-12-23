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
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Stateless reading-page photo verification (photos are never stored on disk, DB, or Gemini servers).
  app.post(
    '/api/verify-read-photo',
    express.json({ limit: '5mb' }),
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

      const body = (req.body ?? {}) as { imageBase64?: unknown; mimeType?: unknown };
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
                text: 'Decide if this is a photo of an open book page, printed article, magazine, journal, workbook, newspaper, or e-reader page showing readable text. Reject blank walls, ceilings, beds, selfies, dark/unreadable frames, pets, or random objects. Respond strictly with the requested JSON schema.',
              },
            ],
            system_instruction:
              'You verify morning reading habit check-in photos. Be fair and practical about morning lighting, but require a clearly recognizable page with text.',
            generation_config: { thinking_level: 'low' },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  isPage: {
                    type: 'boolean',
                    description: 'True only if the photo clearly shows a book or reading page with text.',
                  },
                  reason: {
                    type: 'string',
                    description: 'Short, friendly 1-sentence explanation for the user.',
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
        error: 'Too many requests. Please wait a minute, or use simple default steps or manual typing.',
        mode: 'failed',
      });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'AI steps are unavailable right now. Use simple default steps or type your own below.',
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
    const SEARCH_BUDGET_MS = 6_500;
    const startedAt = Date.now();
    const remainingMs = () => TOTAL_BUDGET_MS - (Date.now() - startedAt);

    const prompt = notes
      ? `Create 3 to 7 simple, safe, beginner-friendly starter steps to do right after waking up for the morning habit: "${habitName}". Context from user: "${notes}". Output ONLY a numbered list (1. ... 2. ...), one clear short action per line, each under 140 characters. Avoid medical diagnosis or risky advice.`
      : `Create 3 to 7 simple, safe, beginner-friendly starter steps to do right after waking up for the morning habit: "${habitName}". Output ONLY a numbered list (1. ... 2. ...), one clear short action per line, each under 140 characters. Avoid medical diagnosis or risky advice.`;

    const systemInstruction =
      'You help people start healthy, safe morning habits right after waking up. Always return 3 to 7 short, practical, numbered steps with no extra intro or outro text.';

    // 1) Try Gemini with Google Search grounding first (no retries so 429 falls back immediately).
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
      console.warn('Gemini search grounding returned fewer than 3 steps; trying non-search fallback.');
    } catch (err) {
      const info = getErrorSummary(err);
      console.warn(
        `Gemini search grounding failed (${info.status ?? info.name}): ${info.message.slice(0, 200)}`
      );
    }

    // 2) Fallback: Gemini without Google Search grounding (uses remaining time budget).
    const fallbackTimeout = remainingMs();
    if (fallbackTimeout < 1500) {
      res.status(504).json({
        error: 'Timed out after 15 seconds. Use simple default steps or type your own below.',
        mode: 'failed',
      });
      return;
    }

    try {
      const fallbackInteraction = await ai.interactions.create(
        {
          model: 'gemini-helium',
          input: prompt,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: 'low' },
          store: false,
        },
        {
          timeout_ms: fallbackTimeout,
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

      console.warn('Gemini non-search fallback returned fewer than 3 steps.');
      res.status(502).json({
        error: 'Could not generate clear steps right now. Use simple default steps or type your own below.',
        mode: 'failed',
      });
    } catch (err) {
      const info = getErrorSummary(err);
      console.warn(
        `Gemini non-search fallback failed (${info.status ?? info.name}): ${info.message.slice(0, 200)}`
      );
      res.status(info.status === 429 ? 429 : 502).json({
        error:
          'Could not get steps from search or AI right now. Use simple default steps or type your own below.',
        mode: 'failed',
      });
    }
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
