import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load Firebase projectId for ID token verification (requires zero IAM)
let firebaseProjectId = '';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
    if (raw.projectId && raw.projectId !== 'remixed-project-id') {
      firebaseProjectId = raw.projectId;
    }
  }
} catch (err) {
  console.error('Failed to read firebase-applet-config.json:', err);
}

const adminApp = firebaseProjectId
  ? getApps().length
    ? getApp()
    : initializeApp({ projectId: firebaseProjectId })
  : null;

const geminiApiKey = process.env.GEMINI_API_KEY;
const ai = geminiApiKey
  ? new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

interface AuthenticatedRequest extends Request {
  decodedUser?: DecodedIdToken;
}

// Simple per-IP rate limiting for API protection
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const bucket = rateLimitBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment before retrying.' });
    }
    bucket.count += 1;
    return next();
  };
}

// Verify Firebase ID token middleware
async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!adminApp) {
    return res.status(503).json({ error: 'Firebase authentication is not configured yet.' });
  }
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({ error: 'Missing Authorization Bearer token.' });
  }
  try {
    const decoded = await getAuth(adminApp).verifyIdToken(match[1]);
    if (!decoded.email_verified) {
      return res.status(403).json({ error: 'Verified email is required for this operation.' });
    }
    req.decodedUser = decoded;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

// Concurrent draw execution lock per campaign
const activeDrawLocks = new Set<string>();

export interface DrawParticipantPayload {
  customerId: string;
  customerName: string;
  contactMasked?: string;
  standardEntries?: number;
  bonusEntries?: number;
  totalEntries: number;
}

/**
 * Cryptographically secure weighted random sampling without replacement
 * at the CUSTOMER level, selecting exactly 4 unique winners.
 */
export function selectFourUniqueWinnersCSPRNG(
  participants: DrawParticipantPayload[],
  prizes: string[],
  campaignId: string,
  drawId: string
) {
  const validPool = participants
    .filter((p) => Number.isInteger(p.totalEntries) && p.totalEntries >= 1 && p.customerId && p.customerName)
    .map((p) => ({
      customerId: String(p.customerId),
      customerName: String(p.customerName),
      contactMasked: String(p.contactMasked || '****'),
      standardEntries: Math.max(0, Math.floor(Number(p.standardEntries) || 0)),
      bonusEntries: Math.max(0, Math.floor(Number(p.bonusEntries) || 0)),
      totalEntries: Math.floor(Number(p.totalEntries)),
    }));

  // Deduplicate by customerId defensively
  const uniqueMap = new Map<string, (typeof validPool)[number]>();
  for (const item of validPool) {
    if (!uniqueMap.has(item.customerId)) {
      uniqueMap.set(item.customerId, item);
    }
  }
  const deduplicatedPool = Array.from(uniqueMap.values());

  if (deduplicatedPool.length < 4) {
    throw new Error(
      `Draw blocked: At least 4 unique eligible customers are required, but only ${deduplicatedPool.length} found.`
    );
  }

  const totalEligibleEntries = deduplicatedPool.reduce((sum, p) => sum + p.totalEntries, 0);
  if (totalEligibleEntries < 4) {
    throw new Error('Draw blocked: Total eligible entries must be at least 4.');
  }

  const snapshots = deduplicatedPool.map((p) => ({
    snapshotId: `${drawId}_${p.customerId}`,
    customerId: p.customerId,
    customerName: p.customerName,
    standardEntries: p.standardEntries,
    bonusEntries: p.bonusEntries,
    totalEntries: p.totalEntries,
    probabilityPct: Number(((p.totalEntries / totalEligibleEntries) * 100).toFixed(2)),
  }));

  const remainingPool = [...deduplicatedPool];
  const winners: Array<{
    winnerId: string;
    position: number;
    customerId: string;
    customerName: string;
    contactMasked: string;
    prize: string;
    entriesAtDraw: number;
    probabilityPct: number;
    selectionSeedHash: string;
  }> = [];

  for (let pos = 1; pos <= 4; pos++) {
    const remainingWeight = remainingPool.reduce((sum, item) => sum + item.totalEntries, 0);
    const ticket = crypto.randomInt(0, remainingWeight);
    let cumulative = 0;
    let chosenIndex = 0;
    for (let i = 0; i < remainingPool.length; i++) {
      cumulative += remainingPool[i].totalEntries;
      if (ticket < cumulative) {
        chosenIndex = i;
        break;
      }
    }

    const chosen = remainingPool.splice(chosenIndex, 1)[0];
    const nonce = crypto.randomBytes(16).toString('hex');
    const selectionSeedHash = crypto
      .createHash('sha256')
      .update(`${drawId}:${campaignId}:pos=${pos}:ticket=${ticket}/${remainingWeight}:${chosen.customerId}:${nonce}`)
      .digest('hex')
      .slice(0, 32);

    winners.push({
      winnerId: `${drawId}_W${pos}`,
      position: pos,
      customerId: chosen.customerId,
      customerName: chosen.customerName,
      contactMasked: chosen.contactMasked,
      prize: String(prizes[pos - 1] || `Prize #${pos}`),
      entriesAtDraw: chosen.totalEntries,
      probabilityPct: Number(((chosen.totalEntries / totalEligibleEntries) * 100).toFixed(2)),
      selectionSeedHash,
    });
  }

  const selectionProof = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        drawId,
        campaignId,
        algorithmVersion: 'weighted-csprng-without-replacement-v1',
        totalEligibleCustomers: deduplicatedPool.length,
        totalEligibleEntries,
        winners: winners.map((w) => ({
          pos: w.position,
          id: w.customerId,
          hash: w.selectionSeedHash,
        })),
      })
    )
    .digest('hex');

  return {
    drawId,
    drawReference: `DRW-${drawId.slice(-6).toUpperCase()}`,
    algorithmVersion: 'weighted-csprng-without-replacement-v1',
    totalEligibleCustomers: deduplicatedPool.length,
    totalEligibleEntries,
    selectionProof,
    snapshots,
    winners,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'malacanang-vices-rewards' });
  });

  // Server-authoritative Four-Winner CSPRNG Draw Engine
  app.post('/api/draw/execute', rateLimit(15, 60_000), requireAuth, async (req: AuthenticatedRequest, res) => {
    const { campaignId, campaignName, prizes, participants } = req.body ?? {};

    if (typeof campaignId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(campaignId)) {
      return res.status(400).json({ error: 'Invalid campaignId.' });
    }
    if (!Array.isArray(prizes) || prizes.length !== 4) {
      return res.status(400).json({ error: 'Exactly 4 prize definitions are required.' });
    }
    if (!Array.isArray(participants)) {
      return res.status(400).json({ error: 'Participants array is required.' });
    }

    if (activeDrawLocks.has(campaignId)) {
      return res.status(409).json({ error: 'A draw is already in progress for this campaign.' });
    }

    activeDrawLocks.add(campaignId);
    try {
      const drawId = `draw_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const result = selectFourUniqueWinnersCSPRNG(
        participants,
        prizes.map((p) => String(p || '').trim() || 'Official Reward'),
        campaignId,
        drawId
      );

      return res.json({
        ...result,
        campaignId,
        campaignName: typeof campaignName === 'string' ? campaignName : campaignId,
        executedBy: req.decodedUser?.uid || '',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Draw execution failed.';
      return res.status(400).json({ error: msg });
    } finally {
      activeDrawLocks.delete(campaignId);
    }
  });

  // Purchase Rewards Intelligence — Grounded Admin AI Assistant
  app.post('/api/ai/assistant', rateLimit(25, 60_000), requireAuth, async (req: AuthenticatedRequest, res) => {
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
    }

    const { question, contextSnapshot, history } = req.body ?? {};
    if (typeof question !== 'string' || !question.trim() || question.length > 1500) {
      return res.status(400).json({ error: 'Please provide a valid question under 1500 characters.' });
    }

    const systemInstruction = `You are PURCHASE REWARDS INTELLIGENCE, the official administrative AI analyst for the Malacañang Vices (Buong N.E. — Trusted Plug) Purchase Rewards & Smart Spin Wheel System.

CRITICAL OPERATING AND SECURITY RULES:
1. Answer ONLY using the authorized database context snapshot provided below. NEVER invent customers, purchases, bonus entries, or winners.
2. If a requested detail is missing from the provided context, clearly state that it is not present in the current authorized records.
3. You are an analytical and explanatory assistant ONLY. You MUST NEVER claim to modify database records, approve/reject purchases, issue bonuses, or select/change draw winners.
4. Default Baguigold qualification rule unless a campaign specifies otherwise: ₱1,000 worth of verified, paid Baguigold purchases = 1 standard spin entry.
5. Only purchases with paymentStatus='paid' AND verificationStatus='verified' count toward standard entries. Pending, rejected, refunded, or cancelled transactions earn 0 entries.
6. Keep responses clear, concise, structured with bullet points or tables when helpful, and formatted with Philippine Peso (₱) values.`;

    const sanitizedContext = JSON.stringify(contextSnapshot || {}, null, 2).slice(0, 45000);
    const priorHistory = Array.isArray(history)
      ? history
          .slice(-6)
          .map((m: { role?: string; text?: string }) => `${m.role === 'assistant' ? 'Assistant' : 'Administrator'}: ${String(m.text || '').slice(0, 800)}`)
          .join('\n')
      : '';

    const fullPrompt = `AUTHORIZED DATABASE CONTEXT SNAPSHOT:
${sanitizedContext}

${priorHistory ? `RECENT CONVERSATION:\n${priorHistory}\n\n` : ''}ADMINISTRATOR QUESTION:
${question.trim()}`;

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: fullPrompt,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });

      const answer = interaction.output_text?.trim();
      if (!answer) {
        return res.status(502).json({ error: 'The AI assistant returned an empty response.' });
      }
      return res.json({ answer });
    } catch (err) {
      console.error('Gemini assistant error:', err);
      const message = err instanceof Error ? err.message : 'Failed to reach Purchase Rewards Intelligence.';
      return res.status(502).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Malacañang Vices Purchase Rewards server listening on port ${port}`);
  });
}

// Only start server automatically when executed directly (allows unit-testing exported helpers cleanly)
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}
