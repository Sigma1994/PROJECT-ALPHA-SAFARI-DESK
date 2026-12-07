import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  FileCode2,
  FlaskConical,
  Link2,
  Play,
  Terminal,
  XCircle,
} from 'lucide-react';
import type {
  BackendHealthStatus,
  SetupProbeResult,
  SetupTemplatesResponse,
} from '../types/booking';

export type SetupStepId = 'r1' | 'r2' | 'r3' | 'c1' | 'c2';

interface RenderColabSetupPageProps {
  backendHealth: BackendHealthStatus;
  onRefreshBackendHealth: () => void;
  stepResults: Record<SetupStepId, SetupProbeResult | null>;
  onUpdateStepResult: (step: SetupStepId, result: SetupProbeResult) => void;
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="px-2.5 py-1 text-[11px] font-medium text-[#F8FAFC] bg-[#161B26] hover:bg-white/10 border border-white/10 rounded inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
    >
      {copied ? <Check className="w-3 h-3 text-[#10B981]" /> : <Copy className="w-3 h-3" />}
      {copied ? 'Copied' : label}
    </button>
  );
}

function ResultCard({
  result,
  passLabel = 'PASS',
  failLabel = 'FAIL',
}: {
  result: SetupProbeResult | null;
  passLabel?: string;
  failLabel?: string;
}) {
  if (!result) return null;

  return (
    <div
      className={`mt-4 rounded-md border p-4 space-y-3 text-xs ${
        result.passed
          ? 'bg-[#10B981]/[0.07] border-[#10B981]/35'
          : 'bg-[#F43F5E]/[0.07] border-[#F43F5E]/35'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {result.passed ? (
            <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
          ) : (
            <XCircle className="w-4 h-4 text-[#F43F5E] shrink-0" />
          )}
          <span
            className={`font-mono font-semibold text-xs ${
              result.passed ? 'text-[#10B981]' : 'text-[#F43F5E]'
            }`}
          >
            {result.passed ? passLabel : failLabel}
          </span>
          <span className="text-[#F8FAFC] font-medium">{result.summary}</span>
        </div>

        <div className="flex items-center gap-3 font-mono text-[11px] text-[#94A3B8] tabular-nums">
          {result.httpStatus !== undefined && result.httpStatus !== null && (
            <span>HTTP {result.httpStatus}</span>
          )}
          {result.latencyMs !== undefined && result.latencyMs !== null && (
            <span className="text-[#38BDF8]">{result.latencyMs} ms</span>
          )}
          <span>{result.checkedAtIso.slice(11, 19)} UTC</span>
        </div>
      </div>

      {result.checks && result.checks.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          {result.checks.map((c) => (
            <div
              key={c.label}
              className="p-2.5 bg-[#090B10] border border-white/[0.08] rounded space-y-1"
            >
              <div className="flex items-center gap-1.5 font-medium text-[#F8FAFC]">
                {c.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 text-[#F43F5E] shrink-0" />
                )}
                <span>{c.label}</span>
              </div>
              <p className="text-[11px] text-[#94A3B8]">{c.detail}</p>
            </div>
          ))}
        </div>
      )}

      {result.error && !result.passed && (
        <div className="p-2.5 bg-[#090B10] border border-[#F43F5E]/30 rounded font-mono text-[11px] text-[#F43F5E] break-words">
          {result.error}
        </div>
      )}

      {result.rawPayload !== undefined && (
        <details className="group">
          <summary className="cursor-pointer text-[11px] font-medium text-[#94A3B8] hover:text-[#F8FAFC]">
            View raw JSON / endpoint response
          </summary>
          <pre className="mt-2 p-3 bg-[#090B10] border border-white/[0.08] rounded font-mono text-[11px] text-[#94A3B8] overflow-x-auto max-h-56">
            <code>
              {typeof result.rawPayload === 'string'
                ? result.rawPayload
                : JSON.stringify(result.rawPayload, null, 2)}
            </code>
          </pre>
        </details>
      )}
    </div>
  );
}

export function RenderColabSetupPage({
  backendHealth,
  onRefreshBackendHealth,
  stepResults,
  onUpdateStepResult,
}: RenderColabSetupPageProps) {
  const [templates, setTemplates] = useState<SetupTemplatesResponse | null>(null);
  const [activeFileTab, setActiveFileTab] = useState<
    'mainPy' | 'requirementsTxt' | 'runtimeTxt' | 'renderYaml' | 'dockerfile'
  >('mainPy');
  const [r1ChecklistDone, setR1ChecklistDone] = useState<boolean>(false);
  const [renderTargetUrl, setRenderTargetUrl] = useState<string>(
    backendHealth.backendHost ? `https://${backendHealth.backendHost}` : ''
  );
  const [colabJsonInput, setColabJsonInput] = useState<string>('');
  const [tunnelTargetUrl, setTunnelTargetUrl] = useState<string>('');
  const [runningStep, setRunningStep] = useState<SetupStepId | null>(null);
  const [runningRoundtrip, setRunningRoundtrip] = useState<boolean>(false);
  const [roundtripResult, setRoundtripResult] = useState<SetupProbeResult | null>(null);

  useEffect(() => {
    let mounted = true;
    fetch('/api/setup/templates')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SetupTemplatesResponse | null) => {
        if (mounted && data) setTemplates(data);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!renderTargetUrl && backendHealth.backendHost) {
      setRenderTargetUrl(`https://${backendHealth.backendHost}`);
    }
  }, [backendHealth.backendHost, renderTargetUrl]);

  const verifiedCount = (Object.values(stepResults) as Array<SetupProbeResult | null>).filter(
    (r) => r?.passed
  ).length;
  const progressPct = Math.round((verifiedCount / 5) * 100);

  const runR1Check = async () => {
    setRunningStep('r1');
    try {
      const res = await fetch('/api/setup/validate-schema', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checklistCompleted: r1ChecklistDone }),
      });
      const data = (await res.json()) as SetupProbeResult;
      onUpdateStepResult('r1', data);
    } catch (err) {
      onUpdateStepResult('r1', {
        passed: false,
        checkedAtIso: new Date().toISOString(),
        summary: 'Failed to run schema check.',
        error: err instanceof Error ? err.message : 'Network error',
      });
    } finally {
      setRunningStep(null);
    }
  };

  const runR2HealthProbe = async () => {
    setRunningStep('r2');
    try {
      const res = await fetch('/api/setup/probe-health', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUrl: renderTargetUrl.trim() }),
      });
      const data = (await res.json()) as SetupProbeResult;
      onUpdateStepResult('r2', data);
    } catch (err) {
      onUpdateStepResult('r2', {
        passed: false,
        checkedAtIso: new Date().toISOString(),
        summary: 'Network failure during Render /health wake-up probe.',
        error: err instanceof Error ? err.message : 'Network error',
      });
    } finally {
      setRunningStep(null);
    }
  };

  const runR3VerifyProbe = async () => {
    setRunningStep('r3');
    try {
      const res = await fetch('/api/setup/probe-verify', { method: 'POST' });
      const data = (await res.json()) as SetupProbeResult;
      onUpdateStepResult('r3', data);
      onRefreshBackendHealth();
    } catch (err) {
      onUpdateStepResult('r3', {
        passed: false,
        checkedAtIso: new Date().toISOString(),
        summary: 'Network failure while probing BACKEND_VERIFIER_URL/verify.',
        error: err instanceof Error ? err.message : 'Network error',
      });
    } finally {
      setRunningStep(null);
    }
  };

  const runR3RoundtripProbe = async () => {
    setRunningRoundtrip(true);
    try {
      const res = await fetch('/api/setup/probe-langgraph-roundtrip', { method: 'POST' });
      const data = (await res.json()) as SetupProbeResult;
      setRoundtripResult(data);
      onRefreshBackendHealth();
    } catch (err) {
      setRoundtripResult({
        passed: false,
        checkedAtIso: new Date().toISOString(),
        summary: 'Network failure during live LangGraph interrupt/resume roundtrip.',
        error: err instanceof Error ? err.message : 'Network error',
      });
    } finally {
      setRunningRoundtrip(false);
    }
  };

  const runC1ValidateColabJson = async (overrideJson?: string) => {
    setRunningStep('c1');
    const payloadJson = overrideJson ?? colabJsonInput;
    try {
      const res = await fetch('/api/setup/validate-colab-json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawJson: payloadJson }),
      });
      const data = (await res.json()) as SetupProbeResult;
      onUpdateStepResult('c1', data);
    } catch (err) {
      onUpdateStepResult('c1', {
        passed: false,
        checkedAtIso: new Date().toISOString(),
        summary: 'Failed to validate Colab JSON.',
        error: err instanceof Error ? err.message : 'Network error',
      });
    } finally {
      setRunningStep(null);
    }
  };

  const runC2EvalsProbe = async () => {
    setRunningStep('c2');
    try {
      const res = await fetch('/api/setup/probe-evals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUrl: tunnelTargetUrl.trim() }),
      });
      const data = (await res.json()) as SetupProbeResult;
      onUpdateStepResult('c2', data);
    } catch (err) {
      onUpdateStepResult('c2', {
        passed: false,
        checkedAtIso: new Date().toISOString(),
        summary: 'Failed to probe live /evals endpoint.',
        error: err instanceof Error ? err.message : 'Network error',
      });
    } finally {
      setRunningStep(null);
    }
  };

  const activeFileContent = templates
    ? activeFileTab === 'mainPy'
      ? templates.mainPy
      : activeFileTab === 'requirementsTxt'
        ? templates.requirementsTxt
        : activeFileTab === 'runtimeTxt'
          ? (templates.runtimeTxt ?? 'python-3.12.8')
          : activeFileTab === 'renderYaml'
            ? templates.renderYaml
            : (templates.dockerfile ?? 'FROM python:3.12-slim\n...')
    : 'Loading starter template...';

  const gitCliSnippet = `mkdir routeguard-ops-verifier && cd routeguard-ops-verifier
# Save main.py, requirements.txt, runtime.txt, render.yaml, and Dockerfile from the tabs below
git init -b main
git add main.py requirements.txt runtime.txt render.yaml Dockerfile
git commit -m "Add Safari Desk LangGraph v2.1.0 verifier"
git remote add origin https://github.com/<YOUR_USERNAME>/routeguard-ops-verifier.git
git push -u origin main`;

  const colabTunnelSnippet = `!pip install -q fastapi uvicorn pydantic langgraph langchain-core
# 1. Save main.py in Colab (or write it with %%writefile main.py), then start uvicorn in background:
!nohup uvicorn main:app --host 0.0.0.0 --port 8000 >/tmp/uvicorn.log 2>&1 &
# 2. Download cloudflared and open a temporary public HTTPS tunnel:
!wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O /tmp/cloudflared && chmod +x /tmp/cloudflared
!/tmp/cloudflared tunnel --url http://localhost:8000`;

  return (
    <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 lg:px-8 pt-5 pb-16 space-y-6">
      {/* Header & Setup Readiness Progress Bar */}
      <section className="exec-card rounded-lg p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <h2 className="text-xl font-bold text-[#F8FAFC] tracking-tight">
              Render &amp; Colab Setup &amp; Verification
            </h2>
            <p className="text-xs text-[#94A3B8] max-w-3xl leading-relaxed">
              Follow these five steps in order to deploy the Python FastAPI + LangGraph verifier on Render&apos;s
              Free Web Service, connect{' '}
              <code className="font-mono text-[#F8FAFC]">BACKEND_VERIFIER_URL</code>, and validate
              batch failure checks in Google Colab. Each verification button only passes after a real
              HTTP/JSON check.
            </p>
          </div>

          <div className="min-w-[260px] p-4 exec-inset rounded-lg space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#94A3B8]">Setup Readiness</span>
              <span className="font-mono font-bold text-[#F8FAFC] tabular-nums">
                {verifiedCount} / 5 Checks Verified
              </span>
            </div>
            <div className="w-full h-2 bg-[#090B10] rounded-full overflow-hidden border border-white/[0.06]">
              <div
                className={`h-full transition-all duration-300 ${
                  verifiedCount === 5 ? 'bg-[#10B981]' : 'bg-[#F59E0B]'
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="text-[11px] text-[#64748B] font-mono tabular-nums">
              {backendHealth.state === 'CONNECTED'
                ? `Active target: ${backendHealth.backendHost} (${backendHealth.latencyMs}ms)`
                : 'No active external backend connected'}
            </div>
          </div>
        </div>

        {/* Deploy Sync Drift Callout */}
        {backendHealth.state === 'CONNECTED' && backendHealth.deploySync && (
          <div
            className={`p-3.5 rounded-md border flex items-start gap-2.5 text-xs ${
              backendHealth.deploySync.status === 'UP_TO_DATE'
                ? 'bg-[#10B981]/[0.07] border-[#10B981]/30'
                : 'bg-[#F59E0B]/[0.08] border-[#F59E0B]/35'
            }`}
          >
            {backendHealth.deploySync.status === 'UP_TO_DATE' ? (
              <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-[#FBBF24] shrink-0 mt-0.5" />
            )}
            <div className="space-y-1 text-[#94A3B8] leading-relaxed">
              <div className="font-semibold text-[#F8FAFC]">
                {backendHealth.deploySync.status === 'UP_TO_DATE'
                  ? `External Backend Sync Verified (${backendHealth.deploySync.version ?? 'v2.1.0'} · ${backendHealth.deploySync.checkpointStore ?? 'sqlite+memory'})`
                  : 'External Backend Outdated — Step R1 Redeploy Needed'}
              </div>
              <p>{backendHealth.deploySync.message}</p>
            </div>
          </div>
        )}

        {/* Repository Clarification Callout */}
        <div className="p-3.5 rounded-md bg-[#38BDF8]/[0.07] border border-[#38BDF8]/25 flex items-start gap-2.5 text-xs">
          <AlertTriangle className="w-4 h-4 text-[#38BDF8] shrink-0 mt-0.5" />
          <div className="space-y-1 text-[#94A3B8] leading-relaxed">
            <div className="font-semibold text-[#F8FAFC]">
              Do I need a separate Git repository from this React/Node app? Yes (recommended).
            </div>
            <p>
              Keep this React + Express web app in its own repository (or hosted here in AI Studio),
              and create a <strong className="text-[#F8FAFC]">separate, Python-only GitHub repository</strong>{' '}
              (for example <code className="font-mono text-[#F8FAFC]">routeguard-ops-verifier</code>)
              for the FastAPI backend. Putting only <code className="font-mono text-[#F8FAFC]">main.py</code>,{' '}
              <code className="font-mono text-[#F8FAFC]">requirements.txt</code>,{' '}
              <code className="font-mono text-[#F8FAFC]">runtime.txt</code>, and{' '}
              <code className="font-mono text-[#F8FAFC]">render.yaml</code> in a dedicated repo lets
              Render pin Python 3.12.8 and auto-detect Python cleanly without seeing Node&apos;s{' '}
              <code className="font-mono text-[#F8FAFC]">package.json</code>.
            </p>
          </div>
        </div>
      </section>

      {/* Step R1 — Prepare FastAPI Code & Git Repository */}
      <section className="exec-card rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono text-[#38BDF8]">
              <FileCode2 className="w-4 h-4" />
              <span>Step R1 · Render Deployment Prep (v2.1.0)</span>
            </div>
            <h3 className="text-base font-bold text-[#F8FAFC]">
              Prepare LangGraph + FastAPI Code &amp; New Python Git Repository
            </h3>
            <p className="text-xs text-[#94A3B8] max-w-3xl">
              Create or update your Python Git repository with <code className="font-mono text-[#F8FAFC]">main.py</code>{' '}
              (compiled LangGraph <code className="font-mono text-[#F8FAFC]">StateGraph</code> with durable{' '}
              <code className="font-mono text-[#F8FAFC]">SqlitePersistentSaver</code>,{' '}
              <code className="font-mono text-[#F8FAFC]">interrupt()/Command</code>, native Python{' '}
              <code className="font-mono text-[#F8FAFC]">rank_with_gemini</code> guardrail, and 9-case{' '}
              <code className="font-mono text-[#F8FAFC]">POST /evals</code>),{' '}
              <code className="font-mono text-[#F8FAFC]">requirements.txt</code>,{' '}
              <code className="font-mono text-[#F8FAFC]">runtime.txt</code> (<code className="font-mono text-[#F8FAFC]">python-3.12.8</code>), and{' '}
              <code className="font-mono text-[#F8FAFC]">render.yaml</code> /{' '}
              <code className="font-mono text-[#F8FAFC]">Dockerfile</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={runR1Check}
            disabled={runningStep === 'r1'}
            className="h-9 px-4 text-xs font-semibold text-[#090B10] bg-[#F59E0B] hover:bg-[#FBBF24] rounded-md inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {runningStep === 'r1' ? 'Validating...' : 'Verify Code & Payload Schema'}
          </button>
        </div>

        {/* Two ways to create & push the Git repo */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
          <div className="p-4 exec-inset rounded-md space-y-2">
            <div className="font-semibold text-[#F8FAFC]">
              Option A: Create Repo in GitHub Browser (Fastest, No Git CLI)
            </div>
            <ol className="list-decimal list-inside space-y-1.5 text-[#94A3B8] leading-relaxed">
              <li>
                Open <span className="font-mono text-[#F8FAFC]">github.com/new</span> and name it{' '}
                <code className="font-mono text-[#F8FAFC]">routeguard-ops-verifier</code> (Public or Private).
              </li>
              <li>
                Commit <code className="font-mono text-[#F8FAFC]">main.py</code>,{' '}
                <code className="font-mono text-[#F8FAFC]">requirements.txt</code>, and{' '}
                <code className="font-mono text-[#F8FAFC]">runtime.txt</code> to branch{' '}
                <code className="font-mono text-[#F8FAFC]">main</code> using the tabs below.
              </li>
              <li>
                Optionally add <code className="font-mono text-[#F8FAFC]">render.yaml</code> and{' '}
                <code className="font-mono text-[#F8FAFC]">Dockerfile</code>, and set your server Gemini API secret in Render env vars so the Python{' '}
                <code className="font-mono text-[#F8FAFC]">rank_with_gemini</code> node runs natively.
              </li>
            </ol>
          </div>

          <div className="p-4 exec-inset rounded-md space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#F8FAFC]">
                Option B: Push from Local Terminal (Git CLI)
              </span>
              <CopyButton text={gitCliSnippet} label="Copy Git Commands" />
            </div>
            <pre className="p-2.5 bg-[#090B10] border border-white/[0.08] rounded font-mono text-[11px] text-[#94A3B8] overflow-x-auto leading-relaxed">
              <code>{gitCliSnippet}</code>
            </pre>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#090B10] border border-white/[0.08] rounded-md">
            {(
              [
                ['mainPy', 'main.py'],
                ['requirementsTxt', 'requirements.txt'],
                ['runtimeTxt', 'runtime.txt'],
                ['renderYaml', 'render.yaml'],
                ['dockerfile', 'Dockerfile'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveFileTab(key)}
                className={`px-3 py-1.5 text-xs font-mono rounded transition-colors cursor-pointer whitespace-nowrap ${
                  activeFileTab === key
                    ? 'bg-[#161B26] text-[#F8FAFC]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-[#F8FAFC] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={r1ChecklistDone}
                onChange={(e) => setR1ChecklistDone(e.target.checked)}
                className="w-4 h-4 accent-[#10B981] rounded cursor-pointer"
              />
              <span>I committed main.py, requirements.txt &amp; runtime.txt</span>
            </label>
            <CopyButton
              text={activeFileContent}
              label={`Copy ${
                activeFileTab === 'mainPy'
                  ? 'main.py'
                  : activeFileTab === 'requirementsTxt'
                    ? 'requirements.txt'
                    : activeFileTab === 'runtimeTxt'
                      ? 'runtime.txt'
                      : activeFileTab === 'renderYaml'
                        ? 'render.yaml'
                        : 'Dockerfile'
              }`}
            />
          </div>
        </div>

        <pre className="p-4 bg-[#090B10] border border-white/[0.08] rounded-md font-mono text-[11px] text-[#94A3B8] overflow-x-auto max-h-72 leading-relaxed">
          <code>{activeFileContent}</code>
        </pre>

        <ResultCard result={stepResults.r1} />
      </section>

      {/* Step R2 — Deploy Free Web Service on Render */}
      <section id="setup-step-r2" className="exec-card rounded-lg p-6 space-y-4 scroll-mt-28">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-mono text-[#38BDF8]">
            <Cloud className="w-4 h-4" />
            <span>Step R2 · Free Render Web Service</span>
          </div>
          <h3 className="text-base font-bold text-[#F8FAFC]">
            Deploy Free Web Service on Render &amp; Test Live /health
          </h3>
          <p className="text-xs text-[#94A3B8] max-w-3xl leading-relaxed">
            In Render Dashboard (<span className="font-mono text-[#F8FAFC]">dashboard.render.com</span>),
            deploy the Python repository from Step R1 on the <strong className="text-[#F8FAFC]">Free plan</strong>{' '}
            (no credit card required · 512 MB RAM · sleeps after 15 minutes idle):
          </p>
        </div>

        <ol className="p-4 exec-inset rounded-md list-decimal list-inside space-y-1.5 text-xs text-[#94A3B8] leading-relaxed">
          <li>
            Click <strong className="text-[#F8FAFC]">New + → Web Service</strong> and connect your{' '}
            <code className="font-mono text-[#F8FAFC]">routeguard-ops-verifier</code> repository (leave{' '}
            <strong className="text-[#F8FAFC]">Root Directory</strong> blank unless you placed the files inside a subfolder like{' '}
            <code className="font-mono text-[#F8FAFC]">backend</code>).
          </li>
          <li>
            Set <strong className="text-[#F8FAFC]">Language</strong> to <code className="font-mono text-[#F8FAFC]">Python 3</code>,{' '}
            <strong className="text-[#F8FAFC]">Branch</strong> to <code className="font-mono text-[#F8FAFC]">main</code>, and{' '}
            <strong className="text-[#F8FAFC]">Instance Type</strong> to <strong className="text-[#F8FAFC]">Free ($0/month)</strong>.
          </li>
          <li>
            Enter the exact Build and Start commands below, optionally add your server Gemini API secret in Render Environment Variables for native Python ranking, set Health Check Path to{' '}
            <code className="font-mono text-[#F8FAFC]">/health</code>, and click{' '}
            <strong className="text-[#F8FAFC]">Deploy Web Service</strong>.
          </li>
          <li>
            Once the deploy log shows <strong className="text-[#10B981]">Live</strong> (about 1–2 minutes), copy the generated{' '}
            <code className="font-mono text-[#F8FAFC]">https://*.onrender.com</code> URL from the top of the Render page, paste it below, and click{' '}
            <strong className="text-[#F8FAFC]">Test Live /health &amp; Wake Up</strong>.
          </li>
        </ol>

        <div className="p-3 exec-inset rounded-md text-xs text-[#94A3B8] leading-relaxed">
          <strong className="text-[#F8FAFC]">Python 3.12.8 Runtime Pin:</strong> Commit{' '}
          <code className="font-mono text-[#F8FAFC]">runtime.txt</code> (<code className="font-mono text-[#F8FAFC]">python-3.12.8</code>) alongside{' '}
          <code className="font-mono text-[#F8FAFC]">render.yaml</code> (<code className="font-mono text-[#F8FAFC]">PYTHON_VERSION=3.12.8</code>) so Render builds precompiled wheels for{' '}
          <code className="font-mono text-[#F8FAFC]">langgraph</code> and <code className="font-mono text-[#F8FAFC]">pydantic</code> without Python 3.14 drift.
        </div>

        <div className="p-3.5 exec-inset rounded-md space-y-1.5 text-xs text-[#94A3B8]">
          <div className="font-semibold text-[#F8FAFC]">
            Containerized Cloud Run / Fly.io / Railway Option (Zero App Code Changes)
          </div>
          <p className="leading-relaxed">
            Prefer always-on or zero-cold-start container hosting? Include the{' '}
            <code className="font-mono text-[#F8FAFC]">Dockerfile</code> from Step R1 and deploy directly to{' '}
            <strong className="text-[#F8FAFC]">Google Cloud Run</strong> (
            <code className="font-mono text-[#F8FAFC]">
              gcloud run deploy safari-desk-verifier --source . --port 8080
            </code>
            ), <strong className="text-[#F8FAFC]">Fly.io</strong> (
            <code className="font-mono text-[#F8FAFC]">fly launch</code>), or{' '}
            <strong className="text-[#F8FAFC]">Railway</strong>—then set{' '}
            <code className="font-mono text-[#F8FAFC]">BACKEND_VERIFIER_URL</code> to that HTTPS URL.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 exec-inset rounded-md space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[#64748B] font-medium">Build Command</span>
              <CopyButton text="pip install -r requirements.txt" />
            </div>
            <code className="block font-mono text-[#F8FAFC]">pip install -r requirements.txt</code>
          </div>
          <div className="p-3.5 exec-inset rounded-md space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[#64748B] font-medium">Start Command</span>
              <CopyButton text="uvicorn main:app --host 0.0.0.0 --port $PORT" />
            </div>
            <code className="block font-mono text-[#F8FAFC]">
              uvicorn main:app --host 0.0.0.0 --port $PORT
            </code>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
          <label className="flex-1 block">
            <span className="text-xs font-medium text-[#94A3B8]">
              Target Render Service URL (e.g. https://routeguard-ops-verifier.onrender.com)
            </span>
            <input
              type="url"
              value={renderTargetUrl}
              onChange={(e) => setRenderTargetUrl(e.target.value)}
              placeholder="https://your-service.onrender.com"
              className="mt-1.5 w-full h-9 px-3 bg-[#090B10] border border-white/15 rounded-md font-mono text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8]"
            />
          </label>
          <button
            type="button"
            onClick={runR2HealthProbe}
            disabled={runningStep === 'r2'}
            className="h-9 px-4 text-xs font-semibold text-[#090B10] bg-[#38BDF8] hover:bg-sky-300 rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {runningStep === 'r2' ? 'Waking & Pinging (up to 45s)...' : 'Test Live /health & Wake Up'}
          </button>
        </div>

        <ResultCard result={stepResults.r2} passLabel="VERIFIED" failLabel="FAILED" />
      </section>

      {/* Step R3 — Wire BACKEND_VERIFIER_URL & Test Live /verify + E2E Roundtrip */}
      <section id="setup-step-r3" className="exec-card rounded-lg p-6 space-y-4 scroll-mt-28">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono text-[#38BDF8]">
              <Link2 className="w-4 h-4" />
              <span>Step R3 · Server Environment Secret &amp; LangGraph E2E Roundtrip</span>
            </div>
            <h3 className="text-base font-bold text-[#F8FAFC]">
              Wire BACKEND_VERIFIER_URL &amp; Test Live /verify
            </h3>
            <p className="text-xs text-[#94A3B8] max-w-3xl leading-relaxed">
              Connect this Express server to your live Render service so verification runs and multi-turn{' '}
              <code className="font-mono text-[#F8FAFC]">interrupt()/Command(resume=...)</code> checkpoints proxy safely without browser CORS issues:
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={runR3VerifyProbe}
              disabled={runningStep === 'r3'}
              className="h-9 px-4 text-xs font-semibold text-[#090B10] bg-[#10B981] hover:bg-emerald-400 rounded-md inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {runningStep === 'r3' ? 'Probing /verify...' : 'Run Live /verify Probe'}
            </button>
            <button
              type="button"
              onClick={runR3RoundtripProbe}
              disabled={runningRoundtrip}
              className="h-9 px-4 text-xs font-semibold text-[#F8FAFC] bg-[#161B26] hover:bg-white/10 border border-white/15 rounded-md inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Play className="w-3.5 h-3.5 text-[#FBBF24]" />
              {runningRoundtrip ? 'Running E2E Roundtrip...' : 'Run Live E2E LangGraph Roundtrip'}
            </button>
          </div>
        </div>

        <ol className="p-4 exec-inset rounded-md list-decimal list-inside space-y-1.5 text-xs text-[#94A3B8] leading-relaxed">
          <li>
            In AI Studio, open <strong className="text-[#F8FAFC]">Settings (gear icon) → Secrets</strong>{' '}
            (or add it to your local <code className="font-mono text-[#F8FAFC]">.env</code> file).
          </li>
          <li>
            Add secret Name <code className="font-mono text-[#F8FAFC]">BACKEND_VERIFIER_URL</code> with Value set to your Render URL{' '}
            <strong className="text-[#F8FAFC]">without a trailing slash</strong> (for example{' '}
            <code className="font-mono text-[#F8FAFC]">https://routeguard-ops-verifier.onrender.com</code>).
          </li>
          <li>
            Click <strong className="text-[#F8FAFC]">Run Live /verify Probe</strong> to pass Step R3, and click{' '}
            <strong className="text-[#F8FAFC]">Run Live E2E LangGraph Roundtrip</strong> to verify real{' '}
            <code className="font-mono text-[#F8FAFC]">/verify → interrupt() → /hitl/resume → VERIFIED</code> checkpoint persistence end-to-end.
          </li>
        </ol>

        <div className="p-3.5 exec-inset rounded-md flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <span className="text-[#64748B]">Server Env Status: </span>
            <span className="font-mono font-semibold text-[#F8FAFC]">
              {backendHealth.backendConfigured
                ? `Configured (${backendHealth.backendHost})`
                : 'Unset (BACKEND_VERIFIER_URL empty)'}
            </span>
          </div>
          <span className="text-[11px] text-[#94A3B8]">
            Probes <code className="font-mono text-[#F8FAFC]">/api/setup/probe-verify</code> &amp;{' '}
            <code className="font-mono text-[#F8FAFC]">/api/setup/probe-langgraph-roundtrip</code>
          </span>
        </div>

        <ResultCard result={stepResults.r3} />
        <ResultCard result={roundtripResult} passLabel="ROUNDTRIP PASS" failLabel="ROUNDTRIP FAIL" />
      </section>

      {/* Step C1 — Run Multi-Scenario Failure Evals in Google Colab */}
      <section className="exec-card rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono text-[#FBBF24]">
              <FlaskConical className="w-4 h-4" />
              <span>Step C1 · Google Colab Batch Evaluations</span>
            </div>
            <h3 className="text-base font-bold text-[#F8FAFC]">
              Run Multi-Scenario Failure Evals in Google Colab
            </h3>
            <p className="text-xs text-[#94A3B8] max-w-3xl leading-relaxed">
              <strong className="text-[#F8FAFC]">Why Colab here:</strong> Google Colab is for interactive notebooks, batch edge-case evaluations, and heavier Python experiments—not permanent always-on API hosting (Render handles always-on API traffic).
            </p>
          </div>
          {templates && <CopyButton text={templates.colabScript} label="Copy Colab Script" />}
        </div>

        <ol className="p-4 exec-inset rounded-md list-decimal list-inside space-y-1.5 text-xs text-[#94A3B8] leading-relaxed">
          <li>
            Open <span className="font-mono text-[#F8FAFC]">colab.research.google.com</span> and choose{' '}
            <strong className="text-[#F8FAFC]">+ New notebook</strong> (standard free CPU runtime works—no extra installs needed).
          </li>
          <li>
            Click <strong className="text-[#F8FAFC]">Copy Colab Script</strong> above, paste it into cell 1, and press{' '}
            <strong className="text-[#F8FAFC]">Shift + Enter</strong> (or the Play icon).
          </li>
          <li>
            Copy the full JSON report printed below the cell (from <code className="font-mono text-[#F8FAFC]">{'{'}</code> to{' '}
            <code className="font-mono text-[#F8FAFC]">{'}'}</code>), paste it into the input box below, and click{' '}
            <strong className="text-[#F8FAFC]">Verify Pasted Colab JSON</strong>.
          </li>
        </ol>

        <pre className="p-4 bg-[#090B10] border border-white/[0.08] rounded-md font-mono text-[11px] text-[#94A3B8] overflow-x-auto max-h-60 leading-relaxed">
          <code>{templates?.colabScript ?? 'Loading Colab evaluation script...'}</code>
        </pre>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="colab-json-input" className="text-xs font-medium text-[#F8FAFC]">
              Paste / Load Colab JSON Output &amp; Verify
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {templates && (
                <button
                  type="button"
                  onClick={() => {
                    setColabJsonInput(templates.sampleColabJson);
                    void runC1ValidateColabJson(templates.sampleColabJson);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-[#F8FAFC] bg-[#161B26] hover:bg-white/10 border border-white/10 rounded cursor-pointer whitespace-nowrap"
                >
                  Validate Sample Colab JSON
                </button>
              )}
              <button
                type="button"
                onClick={() => void runC1ValidateColabJson()}
                disabled={runningStep === 'c1'}
                className="px-3.5 py-1.5 text-xs font-semibold text-[#090B10] bg-[#F59E0B] hover:bg-[#FBBF24] rounded cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                {runningStep === 'c1' ? 'Verifying JSON...' : 'Verify Pasted Colab JSON'}
              </button>
            </div>
          </div>

          <textarea
            id="colab-json-input"
            rows={6}
            value={colabJsonInput}
            onChange={(e) => setColabJsonInput(e.target.value)}
            placeholder='Paste the JSON output printed by your Google Colab notebook (or click "Validate Sample Colab JSON" to verify the expected schema)...'
            className="w-full p-3 bg-[#090B10] border border-white/15 rounded-md font-mono text-[11px] text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]"
          />
        </div>

        <ResultCard result={stepResults.c1} />
      </section>

      {/* Step C2 — Optional Colab Tunnel Test (POST /evals) */}
      <section className="exec-card rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono text-[#FBBF24]">
              <Terminal className="w-4 h-4" />
              <span>Step C2 · Live /evals Endpoint Probe (Render or Temporary Colab Tunnel)</span>
            </div>
            <h3 className="text-base font-bold text-[#F8FAFC]">
              Test Live POST /evals Endpoint (Render or Optional Colab Tunnel)
            </h3>
            <p className="text-xs text-[#94A3B8] max-w-3xl leading-relaxed">
              Test the 9-case live <code className="font-mono text-[#F8FAFC]">POST /evals</code> suite (including adversarial hallucination, prompt-injection, and cyclical HITL roundtrip evals) on your Render service—or optionally expose a temporary HTTPS tunnel from Colab.
            </p>
          </div>
          <CopyButton text={colabTunnelSnippet} label="Copy Tunnel Commands" />
        </div>

        <ol className="p-4 exec-inset rounded-md list-decimal list-inside space-y-1.5 text-xs text-[#94A3B8] leading-relaxed">
          <li>
            <strong className="text-[#F8FAFC]">Using Render (Recommended):</strong> Leave the URL box below blank to test your wired{' '}
            <code className="font-mono text-[#F8FAFC]">BACKEND_VERIFIER_URL/evals</code>, then click{' '}
            <strong className="text-[#F8FAFC]">Test Live /evals Endpoint</strong>.
          </li>
          <li>
            <strong className="text-[#F8FAFC]">Using a Temporary Colab Tunnel (Optional):</strong> Paste{' '}
            <code className="font-mono text-[#F8FAFC]">main.py</code> into Colab using{' '}
            <code className="font-mono text-[#F8FAFC]">%%writefile main.py</code>, run the tunnel snippet below, copy the{' '}
            <code className="font-mono text-[#F8FAFC]">https://*.trycloudflare.com</code> URL printed by cloudflared, paste it below, and click{' '}
            <strong className="text-[#F8FAFC]">Test Live /evals Endpoint</strong>.
          </li>
        </ol>

        <pre className="p-3.5 bg-[#090B10] border border-white/[0.08] rounded-md font-mono text-[11px] text-[#94A3B8] overflow-x-auto leading-relaxed">
          <code>{colabTunnelSnippet}</code>
        </pre>

        <div className="p-3 exec-inset rounded-md flex items-start gap-2.5 text-xs text-[#94A3B8]">
          <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
          <span>
            Colab tunnel URLs are ephemeral and shut down when the notebook sleeps. Always use Render from Step R2 for permanent{' '}
            <code className="font-mono text-[#F8FAFC]">BACKEND_VERIFIER_URL</code> hosting.
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
          <label className="flex-1 block">
            <span className="text-xs font-medium text-[#94A3B8]">
              Optional Tunnel or Render URL Override (leave empty to test BACKEND_VERIFIER_URL)
            </span>
            <input
              type="url"
              value={tunnelTargetUrl}
              onChange={(e) => setTunnelTargetUrl(e.target.value)}
              placeholder="https://example.trycloudflare.com (or leave blank for BACKEND_VERIFIER_URL)"
              className="mt-1.5 w-full h-9 px-3 bg-[#090B10] border border-white/15 rounded-md font-mono text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8]"
            />
          </label>
          <button
            type="button"
            onClick={runC2EvalsProbe}
            disabled={runningStep === 'c2'}
            className="h-9 px-4 text-xs font-semibold text-[#090B10] bg-[#10B981] hover:bg-emerald-400 rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {runningStep === 'c2' ? 'Testing /evals...' : 'Test Live /evals Endpoint'}
          </button>
        </div>

        <ResultCard result={stepResults.c2} />
      </section>
    </main>
  );
}
