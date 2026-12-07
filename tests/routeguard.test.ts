import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { DEFAULT_RULE_CONFIG, SCENARIO_PRESETS, SUPPLIER_CATALOG } from '../src/data/scenarios';
import {
  normalizeEvalSuitePayload,
  normalizeRoleName,
  normalizeVerifyPayload,
  SAMPLE_COLAB_EVAL_JSON,
  STARTER_COLAB_SCRIPT,
  STARTER_DOCKERFILE,
  STARTER_MAIN_PY,
  STARTER_RENDER_YAML,
  STARTER_REQUIREMENTS_TXT,
  STARTER_RUNTIME_TXT,
  validateExternalBackendUrl,
} from '../src/server/backendContract';

const ROOT = process.cwd();
const BASE_URL = 'http://127.0.0.1:3000';

test('SSRF and external backend URL validator', () => {
  assert.equal(validateExternalBackendUrl(undefined).url, null);
  assert.equal(validateExternalBackendUrl('').url, null);
  assert.equal(validateExternalBackendUrl('not-a-url').url, null);
  assert.equal(validateExternalBackendUrl('ftp://example.com').url, null);

  for (const blocked of [
    'http://localhost:8000',
    'http://127.0.0.1:8000',
    'http://0.0.0.0:8000',
    'http://169.254.169.254/latest/meta-data',
    'http://10.0.0.5:8000',
    'http://172.16.0.1:8000',
    'http://192.168.1.10:8000',
    'https://verifier.internal',
    'https://service.local',
  ]) {
    const res = validateExternalBackendUrl(blocked);
    assert.equal(res.url, null, `Expected blocked URL: ${blocked}`);
    assert.ok(res.error && res.error.length > 0);
  }

  const validRender = validateExternalBackendUrl('https://routeguard-ops-verifier.onrender.com');
  assert.ok(validRender.url);
  assert.equal(validRender.url?.hostname, 'routeguard-ops-verifier.onrender.com');

  const validColab = validateExternalBackendUrl('https://demo-tunnel.trycloudflare.com');
  assert.ok(validColab.url);
});

test('Payload normalizers handle snake_case & reject invalid schemas', () => {
  assert.throws(() => normalizeVerifyPayload({}, 'RUN-1', [], 10));
  assert.throws(() => normalizeEvalSuitePayload({ cases: [] }, 10));

  const legs = SCENARIO_PRESETS[0].legs;
  const normalized = normalizeVerifyPayload(
    {
      run_id: 'RG-SNAKE',
      status: 'AWAITING_HITL',
      risk_score: 70,
      violations: [
        {
          id: 'V-1',
          leg_ids: ['LEG-M3'],
          rule_code: 'DOUBLE_BOOKED_SUPPLIER',
          severity: 'critical',
          deterministic_proof: 'Overlaps EXT-HOLD-8821',
          message: 'Double booked tent',
        },
      ],
      proposals: [
        {
          id: 'P-1',
          violation_id: 'V-1',
          target_leg_id: 'LEG-M3',
          proposed_supplier_id: 'SUP_MARA_GOVERNORS',
          proposed_title: "Governors' Main Camp",
          proposed_start_iso: '2026-08-10T10:00:00Z',
          proposed_end_iso: '2026-08-12T05:00:00Z',
          cost_delta_usd: 150,
          rationale: '5 open tents',
        },
      ],
      step_logs: [
        {
          step_index: 1,
          agent: 'parser',
          action: 'Parsed legs',
          tool_called: 'parse_and_sort_legs',
          state_transition: 'DRAFT -> VERIFYING_INVENTORY',
          duration_ms: 2,
        },
      ],
      orchestrator_engine: 'langgraph-stategraph',
      thread_id: 'rg-thread-snake',
      graph_path: ['entry_router', 'parse_legs', 'verify_suppliers', 'hitl_gate'],
      checkpoint_paused: true,
    },
    'FALLBACK',
    legs,
    42
  );

  assert.equal(normalized.runId, 'RG-SNAKE');
  assert.equal(normalized.backendLatencyMs, 42);
  assert.equal(normalized.riskScore, 70);
  assert.equal(normalized.orchestratorEngine, 'langgraph-stategraph');
  assert.equal(normalized.threadId, 'rg-thread-snake');
  assert.deepEqual(normalized.graphPath, ['entry_router', 'parse_legs', 'verify_suppliers', 'hitl_gate']);
  assert.equal(normalized.checkpointPaused, true);
  assert.equal(normalized.violations[0].ruleCode, 'DOUBLE_BOOKED_SUPPLIER');
  assert.equal(normalized.violations[0].severity, 'CRITICAL');
  assert.equal(normalized.proposals[0].proposedSupplierId, 'SUP_MARA_GOVERNORS');
  assert.equal(normalized.stepLogs[0].agentName, 'Constraint & Leg Parser');
  assert.equal(normalizeRoleName('operator sign-off'), 'Operator Sign-Off');
});

test('Python FastAPI + LangGraph starter contract & Colab script compile and execute cleanly', () => {
  assert.ok(STARTER_REQUIREMENTS_TXT.includes('pydantic>=2.12.0'));
  assert.ok(STARTER_REQUIREMENTS_TXT.includes('langgraph>='));
  assert.ok(STARTER_REQUIREMENTS_TXT.includes('langchain-core>='));
  assert.ok(STARTER_RUNTIME_TXT.includes('python-3.12'));
  assert.ok(STARTER_RENDER_YAML.includes('PYTHON_VERSION'));
  assert.ok(STARTER_MAIN_PY.includes('version="2.1.0"'));
  assert.ok(STARTER_MAIN_PY.includes('StateGraph'));
  assert.ok(STARTER_MAIN_PY.includes('SqlitePersistentSaver'));
  assert.ok(STARTER_MAIN_PY.includes('LANGGRAPH_CHECKPOINT_DB'));
  assert.ok(STARTER_MAIN_PY.includes('guardrail_sanitize_model_ranking'));
  assert.ok(STARTER_MAIN_PY.includes('EVAL-07'));
  assert.ok(STARTER_MAIN_PY.includes('EVAL-08'));
  assert.ok(STARTER_MAIN_PY.includes('EVAL-09'));
  assert.ok(STARTER_MAIN_PY.includes('interrupt('));
  assert.ok(STARTER_MAIN_PY.includes('Command('));
  assert.ok(STARTER_MAIN_PY.includes('route_after_adjudication'));
  assert.ok(STARTER_MAIN_PY.includes('route_ranking_mode'));
  assert.ok(STARTER_MAIN_PY.includes('route_after_hitl'));
  assert.ok(STARTER_MAIN_PY.includes('apply_proposal'));
  assert.ok(STARTER_MAIN_PY.includes('class RuleConfigModel'));
  assert.ok(STARTER_MAIN_PY.includes('class SupplierOverrideModel'));
  assert.ok(STARTER_MAIN_PY.includes('verificationMode'));
  assert.ok(STARTER_MAIN_PY.includes('rank_proposals_with_gemini'));
  assert.ok(STARTER_MAIN_PY.includes('"checkpointStore"'));
  assert.ok(STARTER_MAIN_PY.includes('"geminiNodeReady"'));
  assert.ok(STARTER_MAIN_PY.includes('"evalCasesCount"'));
  assert.ok(STARTER_MAIN_PY.includes('"edges"'));
  assert.ok(STARTER_MAIN_PY.includes('"legHoldStatuses"'));
  assert.ok(STARTER_MAIN_PY.includes('class SupplierAdapter'));
  assert.ok(STARTER_MAIN_PY.includes('checkAvailability'));
  assert.ok(STARTER_MAIN_PY.includes('placeHold'));
  assert.ok(STARTER_MAIN_PY.includes('confirmHold'));
  assert.ok(STARTER_MAIN_PY.includes('releaseHold'));
  assert.ok(STARTER_MAIN_PY.includes('@app.get("/health")'));
  assert.ok(STARTER_MAIN_PY.includes('@app.post("/verify")'));
  assert.ok(STARTER_MAIN_PY.includes('@app.post("/hitl/resume")'));
  assert.ok(STARTER_MAIN_PY.includes('@app.post("/evals")'));
  assert.ok(STARTER_MAIN_PY.includes('@app.post("/adapter/{action}")'));
  assert.ok(STARTER_DOCKERFILE.includes('uvicorn main:app'));

  const tmpDir = fs.mkdtempSync('/tmp/routeguard-py-');
  const mainPyPath = path.join(tmpDir, 'main.py');
  fs.writeFileSync(mainPyPath, STARTER_MAIN_PY, 'utf8');

  const pyCompile = spawnSync('python3', ['-m', 'py_compile', mainPyPath], { encoding: 'utf8' });
  assert.equal(pyCompile.status, 0, `py_compile failed: ${pyCompile.stderr}`);

  // Execute extracted guardrail_sanitize_model_ranking from main.py to verify hallucination rejection
  const guardrailTestPy = `
import ast, json
from typing import Any, Dict, List
with open(${JSON.stringify(mainPyPath)}, 'r', encoding='utf-8') as f:
    src = f.read()
tree = ast.parse(src)
fn_node = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'guardrail_sanitize_model_ranking')
mod = ast.Module(body=[fn_node], type_ignores=[])
ns = {'Any': Any, 'Dict': Dict, 'List': List}
exec(compile(mod, filename='<guardrail>', mode='exec'), ns)
res = ns['guardrail_sanitize_model_ranking'](
    {'recommendedProposalId': 'PROP-HALLUCINATED-999', 'rankedOptionIds': ['PROP-HALLUCINATED-999', 'PROP-VALID-1'], 'confidenceScore': 95},
    [{'id': 'PROP-VALID-1'}, {'id': 'PROP-VALID-2'}],
    12,
    'gemini-4-hydrogen'
)
print(json.dumps(res))
`;
  const guardrailOut = execFileSync('python3', ['-c', guardrailTestPy], { encoding: 'utf8' });
  const parsedGuardrail = JSON.parse(guardrailOut) as {
    recommendedProposalId: string;
    rankedOptionIds: string[];
    guardrailBlockedHallucination: boolean;
    blockedHallucinatedIds: string[];
  };
  assert.equal(parsedGuardrail.guardrailBlockedHallucination, true);
  assert.ok(parsedGuardrail.blockedHallucinatedIds.includes('PROP-HALLUCINATED-999'));
  assert.equal(parsedGuardrail.recommendedProposalId, 'PROP-VALID-1');
  assert.deepEqual(parsedGuardrail.rankedOptionIds, ['PROP-VALID-1', 'PROP-VALID-2']);

  const colabOutput = execFileSync('python3', ['-c', STARTER_COLAB_SCRIPT], { encoding: 'utf8' });
  const parsedColab = JSON.parse(colabOutput) as {
    totalCases: number;
    passedCases: number;
    passRatePct: number;
    ruleVsModelComparison?: { ruleOnlyPassRatePct: number; modelAssistedPassRatePct: number };
  };
  assert.equal(parsedColab.totalCases, 4);
  assert.equal(parsedColab.passedCases, 4);
  assert.equal(parsedColab.passRatePct, 100.0);
  assert.ok(parsedColab.ruleVsModelComparison);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Firestore rules & config enforce Eight Pillars & RBAC invariants', () => {
  const rulesText = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  assert.ok(rulesText.includes('allow read, write: if false;'));
  assert.ok(rulesText.includes('request.auth.token.email_verified == true'));
  assert.ok(rulesText.includes('davey.king254@gmail.com'));
  assert.ok(rulesText.includes('allow update, delete: if false;')); // immutable decisionLogs
  assert.ok(rulesText.includes('allow update: if false;')); // immutable admin grant docs
  assert.ok(rulesText.includes('existing().ownerId == request.auth.uid || isAdmin()'));
  assert.ok(rulesText.includes('resource.data.ownerId == request.auth.uid || isAdmin()'));
  assert.ok(rulesText.includes('incoming().updatedAt == request.time'));
  assert.ok(rulesText.includes('docId == \'connection\''));
  assert.ok(rulesText.includes('match /tripRequests/{requestId}'));
  assert.ok(rulesText.includes('match /quotes/{quoteId}'));
  assert.ok(rulesText.includes('isValidTripRequest'));
  assert.ok(rulesText.includes('isValidShareableQuote'));
  assert.ok(rulesText.includes("'threadId'"));
  assert.ok(rulesText.includes("'orchestratorEngine'"));
  assert.ok(rulesText.includes("'graphPath'"));
  assert.ok(rulesText.includes("'checkpointPaused'"));

  const fbConfig = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'firebase-applet-config.json'), 'utf8')
  ) as { projectId?: string; firestoreDatabaseId?: string };
  assert.ok(fbConfig.projectId && fbConfig.projectId.length > 0);
  assert.ok(fbConfig.firestoreDatabaseId && fbConfig.firestoreDatabaseId.length > 0);
});

test('Client bundle never references server-only secrets', () => {
  const clientFiles = [
    'src/App.tsx',
    'src/lib/firebase.ts',
    'src/lib/firestoreStore.ts',
    'src/context/AuthContext.tsx',
    'src/components/AdminGovernancePage.tsx',
    'src/components/AgentPipelineCenterPane.tsx',
    'src/components/BoardroomBriefView.tsx',
    'src/components/IntakeQuotesPage.tsx',
    'src/components/RenderColabSetupPage.tsx',
    'src/components/TopControlBar.tsx',
  ];
  for (const rel of clientFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(src.includes('GEMINI_API_KEY'), false, `${rel} must not reference GEMINI_API_KEY`);
    for (const secretName of [
      'GEMINI_API_KEY',
      'RESEND_API_KEY',
      'WHATSAPP_TOKEN',
      'SUPPLIER_WEBHOOK_SECRET',
      'BACKEND_VERIFIER_URL',
    ]) {
      assert.equal(
        src.includes(`process.env.${secretName}`),
        false,
        `${rel} must not access process.env.${secretName}`
      );
      assert.equal(
        src.includes(`import.meta.env.VITE_${secretName}`),
        false,
        `${rel} must not access import.meta.env.VITE_${secretName}`
      );
    }
  }
});

test('Live Express API endpoints enforce strict external-backend contract & validation', async () => {
  // Health & scenarios
  const healthRes = await fetch(`${BASE_URL}/api/backend-health`);
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as { state: string; backendConfigured: boolean };
  assert.ok(['UNCONFIGURED', 'CONNECTED', 'OFFLINE', 'ERROR'].includes(healthJson.state));

  const scenRes = await fetch(`${BASE_URL}/api/scenarios`);
  assert.equal(scenRes.status, 200);
  const scenJson = (await scenRes.json()) as {
    scenarios: typeof SCENARIO_PRESETS;
    suppliers: typeof SUPPLIER_CATALOG;
  };
  assert.equal(scenJson.scenarios.length, 5);
  assert.equal(scenJson.suppliers.length, SUPPLIER_CATALOG.length);

  // /api/verify validation checks
  const badLegsRes = await fetch(`${BASE_URL}/api/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ legs: [] }),
  });
  assert.equal(badLegsRes.status, 400);

  const badRuleRes = await fetch(`${BASE_URL}/api/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      legs: SCENARIO_PRESETS[0].legs,
      ruleConfig: { ...DEFAULT_RULE_CONFIG, criticalWeight: 999 },
    }),
  });
  assert.equal(badRuleRes.status, 400);

  const badCurfewRes = await fetch(`${BASE_URL}/api/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      legs: SCENARIO_PRESETS[0].legs,
      ruleConfig: { ...DEFAULT_RULE_CONFIG, defaultGateCurfewEat: 'bad' },
    }),
  });
  assert.equal(badCurfewRes.status, 400);

  // /api/benchmark validation checks
  const badBenchmarkLegs = await fetch(`${BASE_URL}/api/benchmark`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ legs: [] }),
  });
  assert.equal(badBenchmarkLegs.status, 400);

  const badBenchmarkRule = await fetch(`${BASE_URL}/api/benchmark`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      legs: SCENARIO_PRESETS[0].legs,
      ruleConfig: { ...DEFAULT_RULE_CONFIG, criticalWeight: 999 },
    }),
  });
  assert.equal(badBenchmarkRule.status, 400);

  // Strict no-fallback check when BACKEND_VERIFIER_URL is unset
  if (!healthJson.backendConfigured) {
    const verifyUnconfigured = await fetch(`${BASE_URL}/api/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        runId: 'TEST-STRICT',
        legs: SCENARIO_PRESETS[0].legs,
        verificationMode: 'model_assisted',
        ruleConfig: DEFAULT_RULE_CONFIG,
      }),
    });
    assert.equal(verifyUnconfigured.status, 503);
    const body = (await verifyUnconfigured.json()) as { code?: string };
    assert.equal(body.code, 'BACKEND_UNCONFIGURED');

    const benchmarkUnconfigured = await fetch(`${BASE_URL}/api/benchmark`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        legs: SCENARIO_PRESETS[0].legs,
        ruleConfig: DEFAULT_RULE_CONFIG,
      }),
    });
    assert.equal(benchmarkUnconfigured.status, 503);
    const benchBody = (await benchmarkUnconfigured.json()) as { code?: string };
    assert.equal(benchBody.code, 'BACKEND_UNCONFIGURED');

    const evalsUnconfigured = await fetch(`${BASE_URL}/api/evals`, { method: 'POST' });
    assert.equal(evalsUnconfigured.status, 503);
  }

  // HITL decision validation + deterministic REJECTED rollback
  const hitlShortNote = await fetch(`${BASE_URL}/api/hitl-decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      runId: 'TEST-HITL',
      decision: 'REJECTED',
      proposalId: 'PROP-1',
      operatorNote: 'no',
      legs: SCENARIO_PRESETS[0].legs,
      proposals: [{ id: 'PROP-1', targetLegId: 'LEG-M3', proposedSupplierId: 'SUP_MARA_GOVERNORS', proposedTitle: 'Alt', proposedStartIso: '', proposedEndIso: '', costDeltaUsd: 0, rationale: 'r', status: 'PENDING_OPERATOR', violationId: 'V1' }],
    }),
  });
  assert.equal(hitlShortNote.status, 400);

  const hitlReject = await fetch(`${BASE_URL}/api/hitl-decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      runId: 'TEST-HITL',
      decision: 'REJECTED',
      proposalId: 'PROP-1',
      operatorNote: 'Rejecting option pending client confirmation.',
      legs: SCENARIO_PRESETS[0].legs,
      proposals: [{ id: 'PROP-1', targetLegId: 'LEG-M3', proposedSupplierId: 'SUP_MARA_GOVERNORS', proposedTitle: 'Alt', proposedStartIso: '', proposedEndIso: '', costDeltaUsd: 0, rationale: 'r', status: 'PENDING_OPERATOR', violationId: 'V1' }],
      stepLogs: [],
      violations: [],
    }),
  });
  assert.equal(hitlReject.status, 200);
  const rejectJson = (await hitlReject.json()) as {
    status: string;
    legs: Array<{ holdStatus: string }>;
  };
  assert.equal(rejectJson.status, 'ROLLED_BACK');
  assert.ok(rejectJson.legs.every((l) => l.holdStatus === 'ROLLED_BACK'));

  // Setup endpoints
  const templatesRes = await fetch(`${BASE_URL}/api/setup/templates`);
  assert.equal(templatesRes.status, 200);
  const templatesJson = (await templatesRes.json()) as {
    mainPy: string;
    requirementsTxt: string;
    runtimeTxt?: string;
    dockerfile: string;
  };
  assert.ok(templatesJson.mainPy.includes('RuleConfigModel'));
  assert.ok(templatesJson.mainPy.includes('SupplierAdapter'));
  assert.ok(templatesJson.mainPy.includes('StateGraph'));
  assert.ok(templatesJson.mainPy.includes('SqlitePersistentSaver'));
  assert.ok(templatesJson.mainPy.includes('guardrail_sanitize_model_ranking'));
  assert.ok(templatesJson.mainPy.includes('@app.post("/hitl/resume")'));
  assert.ok(templatesJson.requirementsTxt.includes('langgraph>='));
  assert.ok((templatesJson.runtimeTxt ?? '').includes('python-3.12'));
  assert.ok(templatesJson.dockerfile.includes('uvicorn main:app'));

  const schemaUnchecked = await fetch(`${BASE_URL}/api/setup/validate-schema`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ checklistCompleted: false }),
  });
  assert.equal(schemaUnchecked.status, 200);
  assert.equal(((await schemaUnchecked.json()) as { passed: boolean }).passed, false);

  const schemaChecked = await fetch(`${BASE_URL}/api/setup/validate-schema`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ checklistCompleted: true }),
  });
  assert.equal(schemaChecked.status, 200);
  const schemaCheckedJson = (await schemaChecked.json()) as {
    passed: boolean;
    checks: Array<{ label: string; ok: boolean }>;
  };
  assert.equal(schemaCheckedJson.passed, true);
  assert.ok(
    schemaCheckedJson.checks.some((c) => c.label.includes('LangGraph StateGraph') && c.ok)
  );

  // Live E2E LangGraph roundtrip probe route check
  const roundtripRes = await fetch(`${BASE_URL}/api/setup/probe-langgraph-roundtrip`, {
    method: 'POST',
  });
  if (!healthJson.backendConfigured) {
    assert.equal(roundtripRes.status, 503);
  } else {
    assert.ok([200, 502].includes(roundtripRes.status));
    const rtJson = (await roundtripRes.json()) as { summary: string };
    assert.ok(typeof rtJson.summary === 'string' && rtJson.summary.length > 0);
  }

  const ssrfProbe = await fetch(`${BASE_URL}/api/setup/probe-health`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetUrl: 'http://127.0.0.1:8000' }),
  });
  assert.equal(ssrfProbe.status, 400);

  const badColab = await fetch(`${BASE_URL}/api/setup/validate-colab-json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rawJson: '{bad json' }),
  });
  assert.equal(badColab.status, 400);

  const goodColab = await fetch(`${BASE_URL}/api/setup/validate-colab-json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rawJson: SAMPLE_COLAB_EVAL_JSON }),
  });
  assert.equal(goodColab.status, 200);
  assert.equal(((await goodColab.json()) as { passed: boolean }).passed, true);

  // Webhook receiver & status endpoints
  const webhookEventsRes = await fetch(`${BASE_URL}/api/webhooks/supplier/events`);
  assert.equal(webhookEventsRes.status, 200);
  const webhookEventsJson = (await webhookEventsRes.json()) as {
    webhookSecretConfigured: boolean;
    events: unknown[];
  };
  assert.equal(typeof webhookEventsJson.webhookSecretConfigured, 'boolean');
  assert.ok(Array.isArray(webhookEventsJson.events));

  const webhookUnsignedRes = await fetch(`${BASE_URL}/api/webhooks/supplier`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ supplierId: 'SUP_MARA_SERENA', eventType: 'ROOM_COUNT_CHANGED' }),
  });
  assert.equal(
    webhookUnsignedRes.status,
    webhookEventsJson.webhookSecretConfigured ? 401 : 503
  );

  // Notification channel status & honest unconfigured reporting
  const notifStatusRes = await fetch(`${BASE_URL}/api/notifications/status`);
  assert.equal(notifStatusRes.status, 200);
  const notifStatusJson = (await notifStatusRes.json()) as {
    emailConfigured: boolean;
    whatsappConfigured: boolean;
  };
  assert.equal(typeof notifStatusJson.emailConfigured, 'boolean');
  assert.equal(typeof notifStatusJson.whatsappConfigured, 'boolean');

  const badNotifEventRes = await fetch(`${BASE_URL}/api/notifications/dispatch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ eventType: 'INVALID_EVENT' }),
  });
  assert.equal(badNotifEventRes.status, 400);

  const badNotifEmailRes = await fetch(`${BASE_URL}/api/notifications/dispatch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ eventType: 'QUOTE_ISSUED', recipientEmail: 'not-an-email' }),
  });
  assert.equal(badNotifEmailRes.status, 400);

  const dispatchRes = await fetch(`${BASE_URL}/api/notifications/dispatch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      eventType: 'QUOTE_ISSUED',
      channel: 'all',
      scenarioName: 'Safari Desk Test Trip',
      status: 'AWAITING_HITL',
      runId: 'RG-TEST',
    }),
  });
  assert.equal(dispatchRes.status, 200);
  const dispatchJson = (await dispatchRes.json()) as {
    channels: { email: { status: string }; whatsapp: { status: string } };
  };
  assert.ok(['UNCONFIGURED_CHANNEL', 'SKIPPED'].includes(dispatchJson.channels.email.status));
  assert.ok(['UNCONFIGURED_CHANNEL', 'SKIPPED'].includes(dispatchJson.channels.whatsapp.status));
});
