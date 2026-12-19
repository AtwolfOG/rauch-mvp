import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import Anthropic from '@anthropic-ai/sdk';
import {
  CLINICAL_DRAFT_SYSTEM_PROMPT,
  getAnthropicErrorReason,
  isClinicalDraft,
} from './consultation.js';

const app = express();
const PORT = process.env.PORT ?? 3001;
const MAX_TRANSCRIPT_LENGTH = 50_000;
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL ?? 'claude-haiku-4-5';

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Unified error shape matching the Python backend contract. */
function errorResponse(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(cors({ origin: ['http://localhost:5173', 'http://127.0.0.1:5173'] }));
app.use(express.json({ limit: '1mb' }));

// ── POST /api/process-consultation ───────────────────────────────────────────
app.all('/api/process-consultation', async (req, res) => {
  if (req.method !== 'POST') {
    res.set('Allow', 'POST');
    return errorResponse(res, 405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
  }

  const transcript = req.body?.transcript;

  if (typeof transcript !== 'string' || transcript.trim().length === 0) {
    return errorResponse(res, 400, 'INVALID_INPUT', 'Transcript is required and must be a non-empty string.');
  }

  if (transcript.length > MAX_TRANSCRIPT_LENGTH) {
    return errorResponse(res, 413, 'TRANSCRIPT_TOO_LONG', 'Transcript exceeds the maximum length of 50,000 characters.');
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return errorResponse(res, 500, 'INTERNAL_ERROR', 'AI service is not configured. Please contact the administrator.');
  }

  try {
    const anthropic = new Anthropic({ apiKey });
    const message = await anthropic.messages.create({
      model: ANTHROPIC_MODEL,
      max_tokens: 4096,
      system: CLINICAL_DRAFT_SYSTEM_PROMPT,
      messages: [{ role: 'user', content: transcript }],
    });

    // R-11: check stop_reason for truncation; retry with more tokens if needed
    if (message.stop_reason === 'max_tokens') {
      const retry = await anthropic.messages.create({
        model: ANTHROPIC_MODEL,
        max_tokens: 8192,
        system: CLINICAL_DRAFT_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: transcript }],
      });
      if (retry.stop_reason === 'max_tokens') {
        return errorResponse(res, 502, 'DRAFT_INCOMPLETE', 'AI response was truncated. Please try again with a shorter transcript.');
      }
      return handleDraftResponse(res, retry);
    }

    return handleDraftResponse(res, message);
  } catch (err) {
    if (err instanceof Anthropic.APIError) {
      console.error('Anthropic request failed.', {
        status: err.status,
        errorType: err.type,
        requestId: err.requestID,
        reason: getAnthropicErrorReason(err),
      });

      if (err.status === 401 || err.status === 403) {
        return errorResponse(res, 502, 'DRAFT_FAILED', 'The AI service credentials are invalid. Please contact the administrator.');
      }
      if (err.status === 400 || err.status === 404) {
        return errorResponse(res, 502, 'DRAFT_FAILED', 'The AI service rejected the configured model or request. Check the server configuration and try again.');
      }
      if (err.status === 402) {
        return errorResponse(res, 502, 'DRAFT_FAILED', 'The AI service account needs attention. Please contact the administrator.');
      }
      if (err.status === 429) {
        return errorResponse(res, 429, 'RATE_LIMITED', 'The AI service is busy. Please wait a moment and try again.');
      }
      if (err.status === 529 || err.status === 503) {
        return errorResponse(res, 503, 'DRAFT_UNAVAILABLE', 'The AI service is temporarily unavailable. Please try again shortly.');
      }

      return errorResponse(res, 502, 'DRAFT_FAILED', 'The AI service could not process the consultation. Please try again.');
    }

    console.error('Unexpected consultation processing failure.');
    return errorResponse(res, 500, 'INTERNAL_ERROR', 'An unexpected error occurred while processing the consultation.');
  }
});

function handleDraftResponse(res, message) {
  const textBlock = message.content.find((block) => block.type === 'text');
  if (!textBlock) {
    return errorResponse(res, 502, 'DRAFT_FAILED', 'AI returned an empty response. Please try again.');
  }

  // R-11: strip code fences before parsing
  const raw = textBlock.text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();

  let draft;
  try {
    draft = JSON.parse(raw);
  } catch {
    return errorResponse(res, 502, 'DRAFT_FAILED', 'AI response could not be parsed. Please try again.');
  }

  if (!isClinicalDraft(draft)) {
    return errorResponse(res, 502, 'DRAFT_INCOMPLETE', 'AI response was missing required clinical sections. Please try regenerating.');
  }

  return res.json({ draft });
}

// ── Error middleware ──────────────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.too.large') {
    return errorResponse(res, 413, 'REQUEST_TOO_LARGE', 'Request payload is too large.');
  }
  if (err instanceof SyntaxError && 'body' in err) {
    return errorResponse(res, 400, 'INVALID_JSON', 'Request body must contain valid JSON.');
  }
  console.error('Request parsing failed.');
  return errorResponse(res, 400, 'BAD_REQUEST', 'The request could not be processed.');
});

// ── Health check ──────────────────────────────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// Vercel imports the handler; local development keeps its standalone listener.
export default app;

if (!process.env.VERCEL) {
  app.listen(PORT, '127.0.0.1', () => {
    console.log(`Ruach server running on http://localhost:${PORT}`);
  });
}
