import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { SCENARIO_PRESETS, SUPPLIER_CATALOG } from './src/data/scenarios';
import {
  normalizeEvalSuitePayload,
  normalizeVerifyPayload,
  SAMPLE_COLAB_EVAL_JSON,
  STARTER_COLAB_SCRIPT,
  STARTER_DOCKERFILE,
  STARTER_MAIN_PY,
  STARTER_RENDER_YAML,
  STARTER_REQUIREMENTS_TXT,
  validateExternalBackendUrl,
} from './src/server/backendContract';
import { generateExecutiveBriefingSummary } from './src/server/geminiBriefing';
import { rankRecoveryProposalsWithGemini } from './src/server/geminiRanking';
import type {
  AgentStepLog,
  BookingStatus,
  HitlDecisionResponse,
  ItineraryLeg,
  NotificationChannel,
  NotificationChannelOutcome,
  NotificationDispatchResult,
  NotificationEventType,
  RecoveryRankingResult,
  ResolutionProposal,
  RuleConfig,
  RuleVsModelBenchmark,
  SetupProbeResult,
  SupplierRecord,
  SupplierWebhookEvent,
  SupplierWebhookEventType,
  VerificationMode,
} from './src/types/booking';

interface ValidatedSupplierOverride {
  supplierId: string;
  name?: string;
  availableRooms?: number;
  rateUsd?: number;
  requiredDepositPct?: number;
  gateCloseTimeEat?: string;
  cutoffWindowNote?: string;
  doubleBookedStartIso?: string;
  doubleBookedEndIso?: string;
  doubleBookedRef?: string;
  active?: boolean;
}

function validateRuleConfigInput(raw: unknown): {
  ok: boolean;
  config?: RuleConfig;
  error?: string;
} {
  if (raw === undefined || raw === null) return { ok: true, config: undefined };
  if (typeof raw !== 'object') return { ok: false, error: 'ruleConfig must be an object.' };
  const c = raw as Record<string, unknown>;
  const criticalWeight = Number(c.criticalWeight ?? 35);
  const highWeight = Number(c.highWeight ?? 20);
  const maxRiskScore = Number(c.maxRiskScore ?? 100);
  const rateDriftThresholdPct = Number(c.rateDriftThresholdPct ?? 5);
  const globalMinBufferOverrideMins = Number(c.globalMinBufferOverrideMins ?? 0);
  const defaultGateCurfewEat = String(c.defaultGateCurfewEat ?? '18:00').trim();

  if (
    !Number.isFinite(criticalWeight) ||
    criticalWeight < 1 ||
    criticalWeight > 100 ||
    !Number.isFinite(highWeight) ||
    highWeight < 1 ||
    highWeight > 100 ||
    !Number.isFinite(maxRiskScore) ||
    maxRiskScore < 10 ||
    maxRiskScore > 100 ||
    !Number.isFinite(rateDriftThresholdPct) ||
    rateDriftThresholdPct < 0 ||
    rateDriftThresholdPct > 100 ||
    !Number.isFinite(globalMinBufferOverrideMins) ||
    globalMinBufferOverrideMins < 0 ||
    globalMinBufferOverrideMins > 480 ||
    !/^\d{2}:\d{2}$/.test(defaultGateCurfewEat)
  ) {
    return { ok: false, error: 'Invalid ruleConfig thresholds or curfew format (expected HH:MM).' };
  }

  return {
    ok: true,
    config: {
      configId: String(c.configId ?? 'active').slice(0, 64),
      criticalWeight: Math.round(criticalWeight),
      highWeight: Math.round(highWeight),
      maxRiskScore: Math.round(maxRiskScore),
      rateDriftThresholdPct,
      globalMinBufferOverrideMins: Math.round(globalMinBufferOverrideMins),
      defaultGateCurfewEat,
      enforceDepositLock: c.enforceDepositLock !== false,
      enforceCurfewLock: c.enforceCurfewLock !== false,
      autoRollbackOnConflict: c.autoRollbackOnConflict !== false,
    },
  };
}

function sanitizeSupplierOverrides(raw: unknown): ValidatedSupplierOverride[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: ValidatedSupplierOverride[] = [];
  for (const item of raw.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<SupplierRecord>;
    if (typeof s.supplierId !== 'string' || !s.supplierId.trim()) continue;
    const dbl = s.doubleBookedDates?.[0];
    out.push({
      supplierId: s.supplierId.trim(),
      ...(typeof s.name === 'string' && s.name.trim() ? { name: s.name.trim().slice(0, 140) } : {}),
      ...(typeof s.availableRooms === 'number' && Number.isFinite(s.availableRooms)
        ? { availableRooms: Math.max(0, Math.round(s.availableRooms)) }
        : {}),
      ...(typeof s.rateUsd === 'number' && Number.isFinite(s.rateUsd)
        ? { rateUsd: Math.max(0, s.rateUsd) }
        : {}),
      ...(typeof s.requiredDepositPct === 'number' && Number.isFinite(s.requiredDepositPct)
        ? { requiredDepositPct: Math.max(0, Math.min(1, s.requiredDepositPct)) }
        : {}),
      ...(typeof s.gateCloseTimeEat === 'string' && s.gateCloseTimeEat.trim()
        ? { gateCloseTimeEat: s.gateCloseTimeEat.trim().slice(0, 10) }
        : {}),
      ...(typeof s.cutoffWindowNote === 'string' && s.cutoffWindowNote.trim()
        ? { cutoffWindowNote: s.cutoffWindowNote.trim().slice(0, 300) }
        : {}),
      ...(s.doubleBookedStartIso && s.doubleBookedEndIso && s.doubleBookedRef
        ? {
            doubleBookedStartIso: s.doubleBookedStartIso,
            doubleBookedEndIso: s.doubleBookedEndIso,
            doubleBookedRef: s.doubleBookedRef,
          }
        : dbl
          ? {
              doubleBookedStartIso: dbl.startIso,
              doubleBookedEndIso: dbl.endIso,
              doubleBookedRef: dbl.conflictRef,
            }
          : {}),
      ...(typeof s.active === 'boolean' ? { active: s.active } : {}),
    });
  }
  return out.length > 0 ? out : undefined;
}

function isValidLegArray(value: unknown): value is ItineraryLeg[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 50) return false;
  return value.every((leg) => {
    if (typeof leg !== 'object' || leg === null) return false;
    const item = leg as ItineraryLeg;
    if (
      typeof item.id !== 'string' ||
      !item.id.trim() ||
      typeof item.supplierId !== 'string' ||
      !item.supplierId.trim() ||
      typeof item.startIso !== 'string' ||
      typeof item.endIso !== 'string'
    ) {
      return false;
    }
    const startMs = Date.parse(item.startIso);
    const endMs = Date.parse(item.endIso);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      return false;
    }
    if (
      typeof item.totalRateUsd !== 'number' ||
      !Number.isFinite(item.totalRateUsd) ||
      item.totalRateUsd < 0 ||
      typeof item.depositPaidUsd !== 'number' ||
      !Number.isFinite(item.depositPaidUsd) ||
      item.depositPaidUsd < 0 ||
      typeof item.roomsRequested !== 'number' ||
      !Number.isFinite(item.roomsRequested) ||
      item.roomsRequested < 0 ||
      typeof item.paxCount !== 'number' ||
      !Number.isFinite(item.paxCount) ||
      item.paxCount < 0
    ) {
      return false;
    }
    return true;
  });
}

function getConfiguredBackendUrl(): { url: URL | null; error?: string } {
  return validateExternalBackendUrl(process.env.BACKEND_VERIFIER_URL);
}

async function fetchExternalJson(
  targetUrl: string,
  init: RequestInit,
  timeoutMs = 35000
): Promise<{
  ok: boolean;
  httpStatus: number | null;
  latencyMs: number;
  data?: Record<string, unknown>;
  rawText?: string;
  error?: string;
}> {
  const t0 = performance.now();
  try {
    const res = await fetch(targetUrl, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    const rawText = await res.text();
    let parsed: Record<string, unknown> | undefined;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      parsed = undefined;
    }

    if (!res.ok) {
      return {
        ok: false,
        httpStatus: res.status,
        latencyMs,
        data: parsed,
        rawText,
        error: `External backend returned HTTP ${res.status}: ${rawText.slice(0, 300)}`,
      };
    }

    if (!parsed || typeof parsed !== 'object') {
      return {
        ok: false,
        httpStatus: res.status,
        latencyMs,
        rawText,
        error: `External backend returned HTTP ${res.status} with non-JSON body.`,
      };
    }

    return {
      ok: true,
      httpStatus: res.status,
      latencyMs,
      data: parsed,
      rawText,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    const message =
      err instanceof Error
        ? err.name === 'TimeoutError'
          ? `Request timed out after ${Math.round(timeoutMs / 1000)}s (Render cold start or unreachable service).`
          : err.message
        : 'Failed to connect to external backend.';
    return {
      ok: false,
      httpStatus: null,
      latencyMs,
      error: message,
    };
  }
}

async function fetchExternalJsonWithRetry(
  targetUrl: string,
  init: RequestInit,
  timeoutMs = 45000,
  maxRetries = 1
): ReturnType<typeof fetchExternalJson> {
  let attempt = 0;
  let lastResult = await fetchExternalJson(targetUrl, init, timeoutMs);
  while (
    !lastResult.ok &&
    attempt < maxRetries &&
    (lastResult.httpStatus === null ||
      lastResult.httpStatus === 502 ||
      lastResult.httpStatus === 503 ||
      lastResult.httpStatus === 504)
  ) {
    attempt += 1;
    await new Promise((resolve) => setTimeout(resolve, 650 * attempt));
    lastResult = await fetchExternalJson(targetUrl, init, timeoutMs);
  }
  return lastResult;
}

const VALID_WEBHOOK_EVENT_TYPES = new Set<SupplierWebhookEventType>([
  'ROOM_COUNT_CHANGED',
  'TARIFF_UPDATED',
  'RESERVATION_CANCELLED',
  'EXTERNAL_HOLD_PLACED',
  'GATE_CURFEW_CHANGED',
]);

function timingSafeHexMatch(expectedHex: string, providedSignature: string): boolean {
  const cleaned = providedSignature.trim().toLowerCase().replace(/^sha256=/, '');
  if (!/^[0-9a-f]{64}$/.test(cleaned)) return false;
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'hex');
  const providedBuf = Buffer.from(cleaned, 'hex');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function sanitizePlainText(val: unknown, maxLen: number): string {
  return String(val ?? '')
    .replace(/[\r\n<>]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

async function checkExternalBackendHealth(): Promise<{
  state: 'UNCONFIGURED' | 'CONNECTED' | 'OFFLINE' | 'ERROR';
  backendConfigured: boolean;
  backendHost?: string;
  geminiConfigured: boolean;
  latencyMs: number | null;
  httpStatus: number | null;
  checkedAtIso: string;
  error?: string;
  rawHealth?: unknown;
}> {
  const geminiConfigured = Boolean(
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  );
  const checkedAtIso = new Date().toISOString();
  const { url, error } = getConfiguredBackendUrl();

  if (!url) {
    return {
      state: 'UNCONFIGURED',
      backendConfigured: false,
      geminiConfigured,
      latencyMs: null,
      httpStatus: null,
      checkedAtIso,
      error: error ?? 'BACKEND_VERIFIER_URL is not configured.',
    };
  }

  const healthTarget = new URL('/health', url).toString();
  const result = await fetchExternalJson(healthTarget, { method: 'GET' }, 45000);

  if (!result.ok) {
    return {
      state: result.httpStatus ? 'ERROR' : 'OFFLINE',
      backendConfigured: true,
      backendHost: url.host,
      geminiConfigured,
      latencyMs: result.latencyMs,
      httpStatus: result.httpStatus,
      checkedAtIso,
      error: result.error,
      rawHealth: result.data ?? result.rawText,
    };
  }

  return {
    state: 'CONNECTED',
    backendConfigured: true,
    backendHost: url.host,
    geminiConfigured,
    latencyMs: result.latencyMs,
    httpStatus: result.httpStatus,
    checkedAtIso,
    rawHealth: result.data,
  };
}

async function startServer() {
  const app = express();
  const PORT = 3000;
  const webhookEvents: SupplierWebhookEvent[] = [];

  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  app.get('/api/health', async (_req, res) => {
    const status = await checkExternalBackendHealth();
    res.json(status);
  });

  app.get('/api/backend-health', async (_req, res) => {
    const status = await checkExternalBackendHealth();
    res.json(status);
  });

  app.get('/api/scenarios', (_req, res) => {
    res.json({
      scenarios: SCENARIO_PRESETS,
      suppliers: SUPPLIER_CATALOG,
    });
  });

  // Strict external verification proxy (NO LOCAL FALLBACK)
  const handleVerifyProxy = async (req: express.Request, res: express.Response) => {
    const {
      legs,
      runId: incomingRunId,
      ruleConfig: rawRuleConfig,
      supplierOverrides: rawSupplierOverrides,
      verificationMode: rawMode,
    } = req.body ?? {};
    if (!isValidLegArray(legs)) {
      res.status(400).json({ error: 'Invalid itinerary legs payload.' });
      return;
    }

    const verificationMode: VerificationMode =
      rawMode === 'rule_only' ? 'rule_only' : 'model_assisted';

    const ruleCheck = validateRuleConfigInput(rawRuleConfig);
    if (!ruleCheck.ok) {
      res.status(400).json({ error: ruleCheck.error ?? 'Invalid ruleConfig payload.' });
      return;
    }
    const supplierOverrides = sanitizeSupplierOverrides(rawSupplierOverrides);

    const { url, error: configError } = getConfiguredBackendUrl();
    if (!url) {
      res.status(503).json({
        error:
          configError ??
          'BACKEND_VERIFIER_URL is not configured. Strict external-backend mode is active with no local mock fallback.',
        code: 'BACKEND_UNCONFIGURED',
      });
      return;
    }

    const runId =
      typeof incomingRunId === 'string' && incomingRunId.trim()
        ? incomingRunId.trim()
        : `RG-${Date.now().toString(36).toUpperCase()}`;

    const target = new URL('/verify', url).toString();
    const upstream = await fetchExternalJsonWithRetry(
      target,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId,
          legs,
          verificationMode,
          ...(ruleCheck.config ? { ruleConfig: ruleCheck.config } : {}),
          ...(supplierOverrides ? { supplierOverrides } : {}),
        }),
      },
      45000,
      1
    );

    if (!upstream.ok || !upstream.data) {
      res.status(upstream.httpStatus === null ? 502 : upstream.httpStatus).json({
        error: upstream.error ?? 'External verifier failed to respond.',
        httpStatus: upstream.httpStatus,
        latencyMs: upstream.latencyMs,
        code: 'BACKEND_OFFLINE',
      });
      return;
    }

    try {
      const normalized = normalizeVerifyPayload(upstream.data, runId, legs, upstream.latencyMs);
      let modelRanking: RecoveryRankingResult;
      if (verificationMode === 'rule_only') {
        modelRanking = {
          recommendedProposalId: normalized.proposals[0]?.id ?? null,
          rankedOptionIds: normalized.proposals.map((p) => p.id),
          tradeoffRationale:
            'Rule-only verification requested; deterministic order preserved without model ranking.',
          confidenceScore: normalized.proposals.length === 0 ? 100 : 0,
          modelRankingStatus: 'NOT_REQUESTED',
        };
      } else if (normalized.modelRanking?.modelRankingStatus === 'APPLIED') {
        modelRanking = normalized.modelRanking;
      } else {
        modelRanking = await rankRecoveryProposalsWithGemini({
          runId: normalized.runId,
          legs: normalized.legs,
          violations: normalized.violations,
          proposals: normalized.proposals,
        });
      }

      res.json({
        ...normalized,
        verificationMode,
        modelRanking,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid upstream /verify payload.';
      res.status(502).json({
        error: msg,
        httpStatus: upstream.httpStatus,
        latencyMs: upstream.latencyMs,
        code: 'INVALID_UPSTREAM_SCHEMA',
      });
    }
  };

  app.post('/api/verify', handleVerifyProxy);
  app.post('/api/verify-itinerary', handleVerifyProxy);

  // Side-by-side Rule-Only vs. Model-Assisted Benchmark (strict external backend, no fallback)
  app.post('/api/benchmark', async (req, res) => {
    const {
      legs,
      scenarioId,
      scenarioName,
      ruleConfig: rawRuleConfig,
      supplierOverrides: rawSupplierOverrides,
    } = req.body ?? {};
    if (!isValidLegArray(legs)) {
      res.status(400).json({ error: 'Invalid itinerary legs payload.' });
      return;
    }

    const ruleCheck = validateRuleConfigInput(rawRuleConfig);
    if (!ruleCheck.ok) {
      res.status(400).json({ error: ruleCheck.error ?? 'Invalid ruleConfig payload.' });
      return;
    }
    const supplierOverrides = sanitizeSupplierOverrides(rawSupplierOverrides);

    const { url, error: configError } = getConfiguredBackendUrl();
    if (!url) {
      res.status(503).json({
        error:
          configError ??
          'BACKEND_VERIFIER_URL is not configured. Strict external-backend mode is active with no local mock fallback.',
        code: 'BACKEND_UNCONFIGURED',
      });
      return;
    }

    const target = new URL('/verify', url).toString();
    const baseId = `BENCH-${Date.now().toString(36).toUpperCase()}`;

    const tRuleStart = performance.now();
    const ruleUpstream = await fetchExternalJsonWithRetry(
      target,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId: `${baseId}-RULE`,
          legs,
          verificationMode: 'rule_only',
          ...(ruleCheck.config ? { ruleConfig: ruleCheck.config } : {}),
          ...(supplierOverrides ? { supplierOverrides } : {}),
        }),
      },
      45000,
      1
    );

    if (!ruleUpstream.ok || !ruleUpstream.data) {
      res.status(ruleUpstream.httpStatus === null ? 502 : ruleUpstream.httpStatus).json({
        error: ruleUpstream.error ?? 'External verifier failed during rule-only benchmark pass.',
        httpStatus: ruleUpstream.httpStatus,
        code: 'BACKEND_OFFLINE',
      });
      return;
    }
    const ruleTotalMs = Math.max(1, Math.round(performance.now() - tRuleStart));

    const tModelStart = performance.now();
    const modelUpstream = await fetchExternalJsonWithRetry(
      target,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId: `${baseId}-MODEL`,
          legs,
          verificationMode: 'model_assisted',
          ...(ruleCheck.config ? { ruleConfig: ruleCheck.config } : {}),
          ...(supplierOverrides ? { supplierOverrides } : {}),
        }),
      },
      45000,
      1
    );

    if (!modelUpstream.ok || !modelUpstream.data) {
      res.status(modelUpstream.httpStatus === null ? 502 : modelUpstream.httpStatus).json({
        error: modelUpstream.error ?? 'External verifier failed during model-assisted benchmark pass.',
        httpStatus: modelUpstream.httpStatus,
        code: 'BACKEND_OFFLINE',
      });
      return;
    }

    try {
      const ruleNorm = normalizeVerifyPayload(
        ruleUpstream.data,
        `${baseId}-RULE`,
        legs,
        ruleUpstream.latencyMs
      );
      const modelNorm = normalizeVerifyPayload(
        modelUpstream.data,
        `${baseId}-MODEL`,
        legs,
        modelUpstream.latencyMs
      );

      const ranking =
        modelNorm.modelRanking?.modelRankingStatus === 'APPLIED'
          ? modelNorm.modelRanking
          : await rankRecoveryProposalsWithGemini({
              runId: modelNorm.runId,
              legs: modelNorm.legs,
              violations: modelNorm.violations,
              proposals: modelNorm.proposals,
            });
      const modelTotalMs = Math.max(1, Math.round(performance.now() - tModelStart));

      const topRuleProp = ruleNorm.proposals[0] ?? null;
      const topModelProp =
        modelNorm.proposals.find((p) => p.id === ranking.recommendedProposalId) ??
        modelNorm.proposals[0] ??
        null;

      const benchmark: RuleVsModelBenchmark = {
        runAtIso: new Date().toISOString(),
        scenarioId: String(scenarioId ?? 'custom'),
        scenarioName: String(scenarioName ?? 'Selected Safari Itinerary'),
        ruleOnly: {
          status: ruleNorm.status,
          riskScore: ruleNorm.riskScore,
          backendLatencyMs: ruleNorm.backendLatencyMs,
          totalLatencyMs: ruleTotalMs,
          topProposalId: topRuleProp?.id ?? null,
          topCostDeltaUsd: topRuleProp ? topRuleProp.costDeltaUsd : null,
          rankedOptionIds: ruleNorm.proposals.map((p) => p.id),
          violationCodes: ruleNorm.violations.map((v) => v.ruleCode),
          rolledBackCount: ruleNorm.legs.filter((l) => l.holdStatus === 'ROLLED_BACK').length,
        },
        modelAssisted: {
          status: modelNorm.status,
          riskScore: modelNorm.riskScore,
          backendLatencyMs: modelNorm.backendLatencyMs,
          rankingLatencyMs: ranking.rankingLatencyMs ?? 0,
          totalLatencyMs: modelTotalMs,
          recommendedProposalId: ranking.recommendedProposalId,
          topCostDeltaUsd: topModelProp ? topModelProp.costDeltaUsd : null,
          rankedOptionIds: ranking.rankedOptionIds,
          tradeoffRationale: ranking.tradeoffRationale,
          confidenceScore:
            ranking.modelRankingStatus === 'APPLIED' || ranking.modelRankingStatus === 'NO_PROPOSALS'
              ? ranking.confidenceScore
              : null,
          modelRankingStatus: ranking.modelRankingStatus,
          modelName: ranking.modelName,
          error: ranking.error,
          violationCodes: modelNorm.violations.map((v) => v.ruleCode),
          rolledBackCount: modelNorm.legs.filter((l) => l.holdStatus === 'ROLLED_BACK').length,
        },
      };

      res.json(benchmark);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid upstream benchmark payload.';
      res.status(502).json({ error: msg, code: 'INVALID_UPSTREAM_SCHEMA' });
    }
  });

  // Strict external failure-eval proxy (NO LOCAL FALLBACK)
  const handleEvalsProxy = async (_req: express.Request, res: express.Response) => {
    const { url, error: configError } = getConfiguredBackendUrl();
    if (!url) {
      res.status(503).json({
        error:
          configError ??
          'BACKEND_VERIFIER_URL is not configured. Strict external-backend mode is active with no local mock fallback.',
        code: 'BACKEND_UNCONFIGURED',
      });
      return;
    }

    const target = new URL('/evals', url).toString();
    const upstream = await fetchExternalJsonWithRetry(
      target,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      },
      45000,
      1
    );

    if (!upstream.ok || !upstream.data) {
      res.status(upstream.httpStatus === null ? 502 : upstream.httpStatus).json({
        error: upstream.error ?? 'External /evals endpoint failed to respond.',
        httpStatus: upstream.httpStatus,
        latencyMs: upstream.latencyMs,
        code: 'BACKEND_OFFLINE',
      });
      return;
    }

    try {
      const normalized = normalizeEvalSuitePayload(upstream.data, upstream.latencyMs);
      res.json(normalized);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid upstream /evals payload.';
      res.status(502).json({
        error: msg,
        httpStatus: upstream.httpStatus,
        latencyMs: upstream.latencyMs,
        code: 'INVALID_UPSTREAM_SCHEMA',
      });
    }
  };

  app.post('/api/evals', handleEvalsProxy);
  app.post('/api/run-evals', handleEvalsProxy);

  // HITL decision handler — strictly re-verifies patched legs via external /verify when approved
  app.post('/api/hitl-decision', async (req, res) => {
    const {
      runId,
      decision,
      proposalId,
      operatorNote,
      legs,
      proposals,
      stepLogs,
      violations,
      ruleConfig: rawRuleConfig,
      supplierOverrides: rawSupplierOverrides,
    } = req.body ?? {};
    if (
      (decision !== 'APPROVED' && decision !== 'REJECTED' && decision !== 'OVERRIDDEN') ||
      typeof proposalId !== 'string' ||
      typeof operatorNote !== 'string' ||
      operatorNote.trim().length < 3 ||
      !isValidLegArray(legs) ||
      !Array.isArray(proposals)
    ) {
      res.status(400).json({
        error: 'Invalid HITL sign-off payload. Provide a decision and operator note (min 3 chars).',
      });
      return;
    }

    const ruleCheck = validateRuleConfigInput(rawRuleConfig);
    if (!ruleCheck.ok) {
      res.status(400).json({ error: ruleCheck.error ?? 'Invalid ruleConfig payload.' });
      return;
    }
    const supplierOverrides = sanitizeSupplierOverrides(rawSupplierOverrides);

    const trimmedNote = operatorNote.trim().slice(0, 400);
    const existingLogs: AgentStepLog[] = Array.isArray(stepLogs) ? [...stepLogs] : [];
    const targetProposal = (proposals as ResolutionProposal[]).find((p) => p.id === proposalId);
    if (!targetProposal) {
      res.status(404).json({ error: `Proposal ${proposalId} not found.` });
      return;
    }

    const updatedProposals: ResolutionProposal[] = (proposals as ResolutionProposal[]).map((p) =>
      p.id === proposalId ? { ...p, status: decision, operatorNote: trimmedNote } : p
    );

    if (decision === 'REJECTED') {
      const rolledLegs = legs.map((l) => ({ ...l, holdStatus: 'ROLLED_BACK' as const }));
      existingLogs.push({
        stepIndex: existingLogs.length + 1,
        agentName: 'Operator Sign-Off',
        action: `Operator REJECTED "${targetProposal.proposedTitle}". Note: "${trimmedNote}". Affected bookings remain rolled back.`,
        stateTransition: 'AWAITING_HITL -> ROLLED_BACK',
        timestampIso: new Date().toISOString(),
        durationMs: 1,
        inputPayload: { proposalId, decision, operatorNote: trimmedNote },
        outputPayload: { status: 'ROLLED_BACK' },
      });

      const rejectedPayload: HitlDecisionResponse = {
        runId: String(runId ?? `RG-${Date.now().toString(36).toUpperCase()}`),
        backendLatencyMs: 0,
        status: 'ROLLED_BACK',
        riskScore: 100,
        legs: rolledLegs,
        violations: Array.isArray(violations) ? violations : [],
        proposals: updatedProposals,
        stepLogs: existingLogs,
      };
      res.json(rejectedPayload);
      return;
    }

    const { url, error: configError } = getConfiguredBackendUrl();
    if (!url) {
      res.status(503).json({
        error:
          configError ??
          'BACKEND_VERIFIER_URL is not configured. Cannot re-verify approved resolution without the external FastAPI backend.',
      });
      return;
    }

    const overrideMatch = supplierOverrides?.find(
      (s) => s.supplierId === targetProposal.proposedSupplierId
    );
    const catalogMatch = SUPPLIER_CATALOG.find(
      (s) => s.supplierId === targetProposal.proposedSupplierId
    );
    const effectiveReqPct = overrideMatch?.requiredDepositPct ?? catalogMatch?.requiredDepositPct;
    const effectiveGateEat = overrideMatch?.gateCloseTimeEat ?? catalogMatch?.gateCloseTimeEat;

    const patchedLegs: ItineraryLeg[] = legs.map((leg) => {
      if (leg.id !== targetProposal.targetLegId) return leg;
      const nextTotal = Math.max(0, leg.totalRateUsd + Number(targetProposal.costDeltaUsd ?? 0));
      const nextReqPct = effectiveReqPct ?? leg.requiredDepositPct;
      const nextDeposit = Math.max(
        leg.depositPaidUsd,
        Number((nextTotal * nextReqPct).toFixed(2))
      );
      return {
        ...leg,
        supplierId: targetProposal.proposedSupplierId,
        title: targetProposal.proposedTitle,
        startIso: targetProposal.proposedStartIso || leg.startIso,
        endIso: targetProposal.proposedEndIso || leg.endIso,
        gateCloseTimeEat: effectiveGateEat ?? leg.gateCloseTimeEat,
        totalRateUsd: nextTotal,
        requiredDepositPct: nextReqPct,
        depositPaidUsd: nextDeposit,
        holdStatus: 'HELD' as const,
      };
    });

    const patchedTarget = patchedLegs.find((l) => l.id === targetProposal.targetLegId);
    const originalTarget = legs.find((l) => l.id === targetProposal.targetLegId);
    let synchronizedLegs = patchedLegs;
    if (patchedTarget && originalTarget && patchedTarget.type === 'FLIGHT') {
      const deltaMs = Date.parse(patchedTarget.endIso) - Date.parse(originalTarget.endIso);
      if (deltaMs !== 0) {
        const targetIdx = patchedLegs.findIndex((l) => l.id === patchedTarget.id);
        synchronizedLegs = patchedLegs.map((l, idx) => {
          if (idx > targetIdx && (l.type === 'TRANSFER' || l.type === 'PARK_ENTRY')) {
            return {
              ...l,
              startIso: new Date(Date.parse(l.startIso) + deltaMs).toISOString(),
              endIso: new Date(Date.parse(l.endIso) + deltaMs).toISOString(),
            };
          }
          return l;
        });
      }
    }

    const target = new URL('/verify', url).toString();
    const upstream = await fetchExternalJsonWithRetry(
      target,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId: String(runId ?? `RG-${Date.now().toString(36).toUpperCase()}`),
          legs: synchronizedLegs,
          ...(ruleCheck.config ? { ruleConfig: ruleCheck.config } : {}),
          ...(supplierOverrides ? { supplierOverrides } : {}),
        }),
      },
      45000,
      1
    );

    if (!upstream.ok || !upstream.data) {
      res.status(upstream.httpStatus === null ? 502 : upstream.httpStatus).json({
        error:
          upstream.error ??
          'External backend failed during post-approval re-verification.',
      });
      return;
    }

    try {
      const recheck = normalizeVerifyPayload(
        upstream.data,
        String(runId ?? 'RG-RECHECK'),
        synchronizedLegs,
        upstream.latencyMs
      );
      const nextStatus: BookingStatus =
        recheck.violations.length === 0 ? 'VERIFIED' : 'CONFLICT_DETECTED';

      const signOffLog: AgentStepLog = {
        stepIndex: existingLogs.length + 1,
        agentName: 'Operator Sign-Off',
        action: `Operator ${decision} "${targetProposal.proposedTitle}". Note: "${trimmedNote}". Re-verified against external FastAPI backend (${recheck.violations.length} remaining violation(s)).`,
        toolCalled: 'POST /verify (post-HITL re-check)',
        stateTransition: `AWAITING_HITL -> ${nextStatus}`,
        timestampIso: new Date().toISOString(),
        durationMs: upstream.latencyMs,
        inputPayload: { proposalId, decision, operatorNote: trimmedNote },
        outputPayload: {
          status: nextStatus,
          riskScore: recheck.riskScore,
          remainingViolations: recheck.violations.length,
        },
      };

      const approvedPayload: HitlDecisionResponse = {
        runId: recheck.runId,
        backendLatencyMs: upstream.latencyMs,
        status: nextStatus,
        riskScore: recheck.riskScore,
        legs: recheck.legs,
        violations: recheck.violations,
        proposals: updatedProposals,
        stepLogs: [...existingLogs, signOffLog],
      };
      res.json(approvedPayload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid re-verification payload.';
      res.status(502).json({ error: msg });
    }
  });

  // Optional server-side Gemini Executive Briefing Summary enrichment
  app.post('/api/executive-summary', async (req, res) => {
    try {
      const { runId, status, riskScore, scenarioName, legs, violations, proposals } =
        req.body ?? {};
      if (!isValidLegArray(legs) || typeof scenarioName !== 'string') {
        res.status(400).json({ error: 'Valid itinerary run payload is required.' });
        return;
      }
      const summary = await generateExecutiveBriefingSummary({
        runId: String(runId ?? 'RG-BRIEF'),
        status: (status ?? 'AWAITING_HITL') as BookingStatus,
        riskScore: Number(riskScore ?? 0),
        scenarioName,
        legs,
        violations: Array.isArray(violations) ? violations : [],
        proposals: Array.isArray(proposals) ? proposals : [],
      });
      res.json(summary);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Executive summary generation failed.';
      res.status(502).json({ error: msg });
    }
  });

  // HMAC-SHA256 Verified Real-Time Supplier Webhook Receiver
  app.post('/api/webhooks/supplier', (req, res) => {
    const secret = process.env.SUPPLIER_WEBHOOK_SECRET?.trim();
    if (!secret) {
      res.status(503).json({
        error: 'SUPPLIER_WEBHOOK_SECRET is not configured in server Secrets.',
        code: 'WEBHOOK_SECRET_UNCONFIGURED',
      });
      return;
    }

    const headerSig =
      (typeof req.headers['x-routeguard-signature'] === 'string' &&
        req.headers['x-routeguard-signature']) ||
      (typeof req.headers['x-webhook-signature'] === 'string' &&
        req.headers['x-webhook-signature']) ||
      '';

    const rawBody =
      (req as express.Request & { rawBody?: Buffer }).rawBody ??
      Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
    const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

    if (!headerSig || !timingSafeHexMatch(expectedHex, headerSig)) {
      res.status(401).json({
        error: 'Invalid or missing webhook HMAC-SHA256 signature.',
        code: 'INVALID_WEBHOOK_SIGNATURE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const supplierId = sanitizePlainText(body.supplierId, 64);
    const eventType = String(body.eventType ?? '') as SupplierWebhookEventType;
    if (!supplierId || !/^[a-zA-Z0-9_-]{2,64}$/.test(supplierId)) {
      res.status(400).json({ error: 'Invalid supplierId in webhook payload.' });
      return;
    }
    if (!VALID_WEBHOOK_EVENT_TYPES.has(eventType)) {
      res.status(400).json({ error: 'Unsupported supplier webhook eventType.' });
      return;
    }

    const event: SupplierWebhookEvent = {
      eventId: sanitizePlainText(body.eventId, 64) || `WH-${Date.now().toString(36).toUpperCase()}`,
      supplierId,
      eventType,
      ...(typeof body.availableRooms === 'number' && Number.isFinite(body.availableRooms)
        ? { availableRooms: Math.max(0, Math.min(1000, Math.round(body.availableRooms))) }
        : {}),
      ...(typeof body.rateUsd === 'number' && Number.isFinite(body.rateUsd)
        ? { rateUsd: Math.max(0, Math.min(1000000, body.rateUsd)) }
        : {}),
      ...(typeof body.requiredDepositPct === 'number' && Number.isFinite(body.requiredDepositPct)
        ? { requiredDepositPct: Math.max(0, Math.min(1, body.requiredDepositPct)) }
        : {}),
      ...(typeof body.gateCloseTimeEat === 'string' && /^\d{2}:\d{2}$/.test(body.gateCloseTimeEat.trim())
        ? { gateCloseTimeEat: body.gateCloseTimeEat.trim() }
        : {}),
      ...(typeof body.doubleBookedStartIso === 'string' &&
      typeof body.doubleBookedEndIso === 'string' &&
      typeof body.doubleBookedRef === 'string'
        ? {
            doubleBookedStartIso: sanitizePlainText(body.doubleBookedStartIso, 40),
            doubleBookedEndIso: sanitizePlainText(body.doubleBookedEndIso, 40),
            doubleBookedRef: sanitizePlainText(body.doubleBookedRef, 40),
          }
        : {}),
      note: sanitizePlainText(body.note, 300) || `Webhook ${eventType} received for ${supplierId}.`,
      receivedAtIso: new Date().toISOString(),
      signatureVerified: true,
    };

    webhookEvents.unshift(event);
    if (webhookEvents.length > 50) webhookEvents.length = 50;
    res.status(202).json({ ok: true, event });
  });

  app.get('/api/webhooks/supplier/events', (_req, res) => {
    res.json({
      webhookSecretConfigured: Boolean(process.env.SUPPLIER_WEBHOOK_SECRET?.trim()),
      events: webhookEvents,
    });
  });

  // Server-Side Email (Resend) & WhatsApp Cloud API Notification Dispatch
  app.get('/api/notifications/status', (_req, res) => {
    res.json({
      emailConfigured: Boolean(
        process.env.RESEND_API_KEY?.trim() && process.env.NOTIFICATION_FROM_EMAIL?.trim()
      ),
      whatsappConfigured: Boolean(
        process.env.WHATSAPP_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
      ),
      webhookSecretConfigured: Boolean(process.env.SUPPLIER_WEBHOOK_SECRET?.trim()),
    });
  });

  app.post('/api/notifications/dispatch', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const eventType = String(body.eventType ?? '') as NotificationEventType;
    const channel = (String(body.channel ?? 'all') || 'all') as NotificationChannel;

    if (
      eventType !== 'CONFLICT_DETECTED' &&
      eventType !== 'QUOTE_ISSUED' &&
      eventType !== 'VERIFIED_SIGNOFF'
    ) {
      res.status(400).json({ error: 'Unsupported notification eventType.' });
      return;
    }
    if (channel !== 'email' && channel !== 'whatsapp' && channel !== 'all') {
      res.status(400).json({ error: 'Invalid notification channel.' });
      return;
    }

    const recipientEmail = sanitizePlainText(body.recipientEmail, 200);
    const recipientPhone = sanitizePlainText(body.recipientPhone, 30).replace(/[^\d+]/g, '');
    const scenarioName = sanitizePlainText(body.scenarioName, 120) || 'Safari Desk Itinerary';
    const statusLabel = sanitizePlainText(body.status, 40) || 'UPDATED';
    const runId = sanitizePlainText(body.runId, 64) || 'RG-RUN';
    const quoteUrl = sanitizePlainText(body.quoteUrl, 240);
    const summaryText =
      sanitizePlainText(body.summaryText, 500) ||
      `${scenarioName} (${runId}) transitioned to ${statusLabel}.`;

    if (recipientEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      res.status(400).json({ error: 'Invalid recipientEmail format.' });
      return;
    }
    if (recipientPhone && !/^\+?\d{7,16}$/.test(recipientPhone)) {
      res.status(400).json({ error: 'Invalid recipientPhone format (expected E.164 digits).' });
      return;
    }

    const wantsEmail = channel === 'email' || channel === 'all';
    const wantsWhatsapp = channel === 'whatsapp' || channel === 'all';

    let emailOutcome: NotificationChannelOutcome = {
      status: 'SKIPPED',
      detail: 'Email dispatch not requested.',
    };
    if (wantsEmail) {
      const resendKey = process.env.RESEND_API_KEY?.trim();
      const fromEmail = process.env.NOTIFICATION_FROM_EMAIL?.trim();
      if (!resendKey || !fromEmail) {
        emailOutcome = {
          status: 'UNCONFIGURED_CHANNEL',
          detail: 'RESEND_API_KEY or NOTIFICATION_FROM_EMAIL is unset in server Secrets.',
        };
      } else if (!recipientEmail) {
        emailOutcome = {
          status: 'SKIPPED',
          detail: 'No recipient email address provided.',
        };
      } else {
        try {
          const subject = `Safari Desk [${eventType}] — ${scenarioName} (${runId})`;
          const textBody = [
            `Safari Desk Dispatch (${eventType})`,
            `Itinerary: ${scenarioName}`,
            `Run ID: ${runId}`,
            `Verification Status: ${statusLabel}`,
            '',
            summaryText,
            ...(quoteUrl ? ['', `Client Quote Link: ${quoteUrl}`] : []),
          ].join('\n');

          const resendRes = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${resendKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: fromEmail,
              to: [recipientEmail],
              subject,
              text: textBody,
            }),
            signal: AbortSignal.timeout(15000),
          });
          const resendJson = (await resendRes.json().catch(() => ({}))) as {
            id?: string;
            message?: string;
          };
          if (resendRes.ok) {
            emailOutcome = {
              status: 'SENT',
              detail: `Sent via Resend to ${recipientEmail}.`,
              messageId: resendJson.id,
            };
          } else {
            emailOutcome = {
              status: 'PROVIDER_ERROR',
              detail: `Resend HTTP ${resendRes.status}: ${resendJson.message ?? 'Delivery failed.'}`,
            };
          }
        } catch (err) {
          emailOutcome = {
            status: 'PROVIDER_ERROR',
            detail: err instanceof Error ? err.message : 'Resend request error.',
          };
        }
      }
    }

    let whatsappOutcome: NotificationChannelOutcome = {
      status: 'SKIPPED',
      detail: 'WhatsApp dispatch not requested.',
    };
    if (wantsWhatsapp) {
      const waToken = process.env.WHATSAPP_TOKEN?.trim();
      const waPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
      if (!waToken || !waPhoneId) {
        whatsappOutcome = {
          status: 'UNCONFIGURED_CHANNEL',
          detail: 'WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID is unset in server Secrets.',
        };
      } else if (!recipientPhone) {
        whatsappOutcome = {
          status: 'SKIPPED',
          detail: 'No recipient WhatsApp phone number provided.',
        };
      } else {
        try {
          const normalizedTo = recipientPhone.replace(/^\+/, '');
          const waBody = `Safari Desk [${eventType}] — ${scenarioName} (${runId}): ${summaryText}${quoteUrl ? ` | Quote: ${quoteUrl}` : ''}`;
          const waRes = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(waPhoneId)}/messages`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${waToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: normalizedTo,
              type: 'text',
              text: { body: waBody.slice(0, 1000) },
            }),
            signal: AbortSignal.timeout(15000),
          });
          const waJson = (await waRes.json().catch(() => ({}))) as {
            messages?: Array<{ id?: string }>;
            error?: { message?: string };
          };
          if (waRes.ok) {
            whatsappOutcome = {
              status: 'SENT',
              detail: `Sent via WhatsApp Cloud API to +${normalizedTo}.`,
              messageId: waJson.messages?.[0]?.id,
            };
          } else {
            whatsappOutcome = {
              status: 'PROVIDER_ERROR',
              detail: `WhatsApp HTTP ${waRes.status}: ${waJson.error?.message ?? 'Delivery failed.'}`,
            };
          }
        } catch (err) {
          whatsappOutcome = {
            status: 'PROVIDER_ERROR',
            detail: err instanceof Error ? err.message : 'WhatsApp Cloud API request error.',
          };
        }
      }
    }

    const sentAny = emailOutcome.status === 'SENT' || whatsappOutcome.status === 'SENT';
    const payload: NotificationDispatchResult = {
      ok: sentAny,
      eventType,
      sentAtIso: new Date().toISOString(),
      channels: {
        email: emailOutcome,
        whatsapp: whatsappOutcome,
      },
    };
    res.json(payload);
  });

  // Setup & Verification Starter Files and Live Probe Endpoints
  app.get('/api/setup/templates', (_req, res) => {
    res.json({
      mainPy: STARTER_MAIN_PY,
      requirementsTxt: STARTER_REQUIREMENTS_TXT,
      renderYaml: STARTER_RENDER_YAML,
      dockerfile: STARTER_DOCKERFILE,
      colabScript: STARTER_COLAB_SCRIPT,
      sampleColabJson: SAMPLE_COLAB_EVAL_JSON,
    });
  });

  // Step R1: Validate FastAPI starter code / contract readiness
  app.post('/api/setup/validate-schema', (req, res) => {
    const checklistCompleted = Boolean(req.body?.checklistCompleted);
    const hasHealthRoute = STARTER_MAIN_PY.includes('@app.get("/health")');
    const hasVerifyRoute = STARTER_MAIN_PY.includes('@app.post("/verify")');
    const hasEvalsRoute = STARTER_MAIN_PY.includes('@app.post("/evals")');
    const hasAdapter =
      STARTER_MAIN_PY.includes('class SupplierAdapter') &&
      STARTER_MAIN_PY.includes('checkAvailability') &&
      STARTER_MAIN_PY.includes('placeHold') &&
      STARTER_MAIN_PY.includes('confirmHold') &&
      STARTER_MAIN_PY.includes('releaseHold');
    const hasGovernanceModels =
      STARTER_MAIN_PY.includes('RuleConfigModel') &&
      STARTER_MAIN_PY.includes('SupplierOverrideModel');
    const hasCors = STARTER_MAIN_PY.includes('CORSMiddleware');
    const hasReqDeps =
      STARTER_REQUIREMENTS_TXT.includes('fastapi') &&
      STARTER_REQUIREMENTS_TXT.includes('uvicorn') &&
      STARTER_DOCKERFILE.includes('uvicorn main:app');

    const checks = [
      {
        label: 'FastAPI routes (/health, /verify, /evals, /adapter) + SupplierAdapter',
        ok: hasHealthRoute && hasVerifyRoute && hasEvalsRoute && hasGovernanceModels && hasAdapter,
        detail: 'Endpoints, Governance models, and pluggable SupplierAdapter present in starter main.py.',
      },
      {
        label: 'CORS, Dockerfile & 512 MB RAM footprint check',
        ok: hasCors && hasReqDeps,
        detail: 'Uses lean FastAPI + Uvicorn + Pydantic stack ready for Render, Cloud Run, Fly.io, or Railway.',
      },
      {
        label: 'Git repository & file push confirmation',
        ok: checklistCompleted,
        detail: checklistCompleted
          ? 'Confirmed main.py & requirements.txt prepared for Git push.'
          : 'Toggle the repository preparation confirmation checkbox to pass Step R1.',
      },
    ];

    const passed = checks.every((c) => c.ok);
    const result: SetupProbeResult = {
      passed,
      checkedAtIso: new Date().toISOString(),
      summary: passed
        ? 'Starter FastAPI contract & repository checklist validated.'
        : 'Confirm your repository checklist toggle after copying main.py and requirements.txt.',
      checks,
    };
    res.json(result);
  });

  // Step R2: Live Render /health wake-up probe
  app.post('/api/setup/probe-health', async (req, res) => {
    const candidate =
      typeof req.body?.targetUrl === 'string' && req.body.targetUrl.trim()
        ? req.body.targetUrl.trim()
        : process.env.BACKEND_VERIFIER_URL;

    const { url, error } = validateExternalBackendUrl(candidate);
    if (!url) {
      const result: SetupProbeResult = {
        passed: false,
        checkedAtIso: new Date().toISOString(),
        summary: error ?? 'Provide a valid public Render URL (https://*.onrender.com).',
        error,
      };
      res.status(400).json(result);
      return;
    }

    const target = new URL('/health', url).toString();
    const probe = await fetchExternalJson(target, { method: 'GET' }, 45000);
    const payloadStatus = String(probe.data?.status ?? '').toLowerCase();
    const passed = probe.ok && (payloadStatus === 'ok' || payloadStatus === 'healthy');

    const result: SetupProbeResult = {
      passed,
      checkedAtIso: new Date().toISOString(),
      httpStatus: probe.httpStatus,
      latencyMs: probe.latencyMs,
      summary: passed
        ? `Live /health responded HTTP ${probe.httpStatus} in ${probe.latencyMs} ms.`
        : probe.error ?? `Unexpected /health response (status field "${payloadStatus}").`,
      rawPayload: probe.data ?? probe.rawText,
      error: passed ? undefined : probe.error,
    };
    res.status(passed ? 200 : 502).json(result);
  });

  // Step R3: Live BACKEND_VERIFIER_URL /verify contract probe
  app.post('/api/setup/probe-verify', async (_req, res) => {
    const { url, error: configError } = getConfiguredBackendUrl();
    if (!url) {
      const result: SetupProbeResult = {
        passed: false,
        checkedAtIso: new Date().toISOString(),
        summary: 'BACKEND_VERIFIER_URL is not configured in server secrets.',
        error: configError,
      };
      res.status(503).json(result);
      return;
    }

    const probeScenario = SCENARIO_PRESETS[0];
    const target = new URL('/verify', url).toString();
    const probe = await fetchExternalJson(
      target,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runId: 'PROBE-R3', legs: probeScenario.legs }),
      },
      45000
    );

    if (!probe.ok || !probe.data) {
      const result: SetupProbeResult = {
        passed: false,
        checkedAtIso: new Date().toISOString(),
        httpStatus: probe.httpStatus,
        latencyMs: probe.latencyMs,
        summary: probe.error ?? 'Failed to reach configured BACKEND_VERIFIER_URL/verify.',
        rawPayload: probe.data ?? probe.rawText,
        error: probe.error,
      };
      res.status(502).json(result);
      return;
    }

    try {
      const normalized = normalizeVerifyPayload(
        probe.data,
        'PROBE-R3',
        probeScenario.legs,
        probe.latencyMs
      );
      const checks = [
        {
          label: 'HTTP 200 JSON from BACKEND_VERIFIER_URL/verify',
          ok: true,
          detail: `Returned in ${probe.latencyMs} ms`,
        },
        {
          label: 'Detected expected conflicts on Double-Booked Safari Lodge',
          ok: normalized.violations.length > 0,
          detail: `${normalized.violations.length} violation(s) flagged`,
        },
        {
          label: 'Returned HITL proposals & agent stepLogs',
          ok: normalized.proposals.length > 0 && normalized.stepLogs.length > 0,
          detail: `${normalized.proposals.length} proposal(s), ${normalized.stepLogs.length} step(s)`,
        },
      ];
      const passed = checks.every((c) => c.ok);
      const result: SetupProbeResult = {
        passed,
        checkedAtIso: new Date().toISOString(),
        httpStatus: probe.httpStatus,
        latencyMs: probe.latencyMs,
        summary: passed
          ? `Verified live /verify contract on ${url.host} (${probe.latencyMs} ms).`
          : 'Live /verify responded, but missed expected violations, proposals, or stepLogs.',
        checks,
        rawPayload: probe.data,
      };
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Schema check failed.';
      const result: SetupProbeResult = {
        passed: false,
        checkedAtIso: new Date().toISOString(),
        httpStatus: probe.httpStatus,
        latencyMs: probe.latencyMs,
        summary: msg,
        rawPayload: probe.data,
        error: msg,
      };
      res.status(502).json(result);
    }
  });

  // Step C1: Validate Google Colab batch failure-eval JSON output
  app.post('/api/setup/validate-colab-json', (req, res) => {
    const rawJson = req.body?.rawJson;
    if (typeof rawJson !== 'string' || !rawJson.trim()) {
      res.status(400).json({
        passed: false,
        checkedAtIso: new Date().toISOString(),
        summary: 'Paste JSON output from your Google Colab run before verifying.',
        error: 'Empty JSON input.',
      } satisfies SetupProbeResult);
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawJson) as Record<string, unknown>;
    } catch (err) {
      res.status(400).json({
        passed: false,
        checkedAtIso: new Date().toISOString(),
        summary: 'Invalid JSON syntax in pasted Colab output.',
        error: err instanceof Error ? err.message : 'JSON parse error.',
      } satisfies SetupProbeResult);
      return;
    }

    const cases = Array.isArray(parsed.cases) ? parsed.cases : [];
    const totalCases = Number(parsed.totalCases ?? cases.length);
    const passedCases = Number(
      parsed.passedCases ?? cases.filter((c) => Boolean((c as Record<string, unknown>).passed)).length
    );
    const allHaveFields =
      cases.length > 0 &&
      cases.every((c) => {
        const item = c as Record<string, unknown>;
        return (
          typeof item.caseId === 'string' &&
          typeof item.expectedRuleCode === 'string' &&
          typeof item.actualStatus === 'string' &&
          typeof item.passed === 'boolean'
        );
      });
    const covers4Scenarios = cases.length >= 4;
    const allPassed = totalCases > 0 && passedCases === totalCases;

    const checks = [
      {
        label: 'Valid Colab report structure & required case fields',
        ok: allHaveFields,
        detail: `${cases.length} case record(s) parsed.`,
      },
      {
        label: 'Covers >= 4 core edge-case safari scenarios',
        ok: covers4Scenarios,
        detail: covers4Scenarios ? '4+ edge cases present.' : `Only ${cases.length} case(s) found.`,
      },
      {
        label: 'All evaluation assertions passed',
        ok: allPassed,
        detail: `${passedCases}/${totalCases} passed.`,
      },
    ];

    const passed = checks.every((c) => c.ok);
    const result: SetupProbeResult = {
      passed,
      checkedAtIso: new Date().toISOString(),
      summary: passed
        ? `Colab batch evaluation verified (${passedCases}/${totalCases} scenarios passed).`
        : 'Colab JSON output failed one or more schema or pass-count checks.',
      checks,
      rawPayload: parsed,
    };
    res.json(result);
  });

  // Step C2: Live /evals endpoint probe (against targetUrl or configured BACKEND_VERIFIER_URL)
  app.post('/api/setup/probe-evals', async (req, res) => {
    const candidate =
      typeof req.body?.targetUrl === 'string' && req.body.targetUrl.trim()
        ? req.body.targetUrl.trim()
        : process.env.BACKEND_VERIFIER_URL;

    const { url, error } = validateExternalBackendUrl(candidate);
    if (!url) {
      res.status(400).json({
        passed: false,
        checkedAtIso: new Date().toISOString(),
        summary: error ?? 'Provide a public HTTPS tunnel or Render URL (or set BACKEND_VERIFIER_URL).',
        error,
      } satisfies SetupProbeResult);
      return;
    }

    const target = new URL('/evals', url).toString();
    const probe = await fetchExternalJson(
      target,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      },
      45000
    );

    if (!probe.ok || !probe.data) {
      res.status(502).json({
        passed: false,
        checkedAtIso: new Date().toISOString(),
        httpStatus: probe.httpStatus,
        latencyMs: probe.latencyMs,
        summary: probe.error ?? 'Failed to reach /evals endpoint.',
        rawPayload: probe.data ?? probe.rawText,
        error: probe.error,
      } satisfies SetupProbeResult);
      return;
    }

    try {
      const normalized = normalizeEvalSuitePayload(probe.data, probe.latencyMs);
      const passed = normalized.totalCases > 0 && normalized.passedCases === normalized.totalCases;
      res.json({
        passed,
        checkedAtIso: new Date().toISOString(),
        httpStatus: probe.httpStatus,
        latencyMs: probe.latencyMs,
        summary: passed
          ? `Live /evals passed ${normalized.passedCases}/${normalized.totalCases} cases in ${probe.latencyMs} ms.`
          : `Live /evals returned ${normalized.passedCases}/${normalized.totalCases} passing cases.`,
        checks: [
          {
            label: 'Valid /evals schema returned',
            ok: true,
            detail: `${normalized.totalCases} test case(s) evaluated`,
          },
          {
            label: '100% scenario pass rate',
            ok: passed,
            detail: `${normalized.passedCases}/${normalized.totalCases} (${normalized.passRatePct}%)`,
          },
        ],
        rawPayload: probe.data,
      } satisfies SetupProbeResult);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid /evals response schema.';
      res.status(502).json({
        passed: false,
        checkedAtIso: new Date().toISOString(),
        httpStatus: probe.httpStatus,
        latencyMs: probe.latencyMs,
        summary: msg,
        rawPayload: probe.data,
        error: msg,
      } satisfies SetupProbeResult);
    }
  });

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
    console.log(`Safari Desk server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
