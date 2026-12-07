import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  FlaskConical,
  GitCompare,
  Play,
  ServerOff,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type {
  AgentRoleName,
  AgentStepLog,
  BackendHealthStatus,
  BookingStatus,
  ConstraintViolation,
  EvalSuiteResponse,
  ModelRankingStatus,
  RecoveryRankingResult,
  RuleVsModelBenchmark,
} from '../types/booking';

export type TraceEvalTab = 'pipeline' | 'evals' | 'benchmark';

interface AgentPipelineCenterPaneProps {
  status: BookingStatus;
  runId: string;
  riskScore: number;
  backendHealth: BackendHealthStatus;
  violations: ConstraintViolation[];
  stepLogs: AgentStepLog[];
  modelRanking?: RecoveryRankingResult | null;
  orchestratorEngine?: string;
  threadId?: string;
  graphPath?: string[];
  checkpointPaused?: boolean;
  evalSuite: EvalSuiteResponse | null;
  evalError?: string;
  benchmark: RuleVsModelBenchmark | null;
  benchmarkError?: string;
  activeTab: TraceEvalTab;
  onChangeTab: (tab: TraceEvalTab) => void;
  isVerifying: boolean;
  isRunningEvals: boolean;
  isRunningBenchmark: boolean;
  onRunEvals: () => void;
  onRunBenchmark: () => void;
  onOpenSetupPage: () => void;
  onDownloadEvalJson: () => void;
}

function getStatusBadge(status: BookingStatus): { label: string; classes: string } {
  switch (status) {
    case 'VERIFIED':
      return {
        label: 'VERIFIED',
        classes: 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30',
      };
    case 'CONFLICT_DETECTED':
    case 'ROLLED_BACK':
      return {
        label: status,
        classes: 'bg-[#F43F5E]/15 text-[#F43F5E] border-[#F43F5E]/30',
      };
    case 'AWAITING_HITL':
    case 'PROPOSING_RESOLUTION':
      return {
        label: status,
        classes: 'bg-[#F59E0B]/15 text-[#FBBF24] border-[#F59E0B]/30',
      };
    case 'VERIFYING_INVENTORY':
      return {
        label: 'VERIFYING',
        classes: 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/30',
      };
    default:
      return {
        label: 'DRAFT',
        classes: 'bg-white/[0.04] text-[#94A3B8] border-white/10',
      };
  }
}

function getRankingStatusBadge(rankingStatus: ModelRankingStatus): string {
  switch (rankingStatus) {
    case 'APPLIED':
      return 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30';
    case 'UNCONFIGURED_KEY':
      return 'bg-[#F59E0B]/15 text-[#FBBF24] border-[#F59E0B]/30';
    case 'MODEL_ERROR':
      return 'bg-[#F43F5E]/15 text-[#F43F5E] border-[#F43F5E]/30';
    case 'NO_PROPOSALS':
      return 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/30';
    default:
      return 'bg-white/[0.04] text-[#94A3B8] border-white/10';
  }
}

type NodeState = 'idle' | 'active' | 'passed' | 'conflict' | 'awaiting';

function computeNodeStates(
  status: BookingStatus,
  hasViolations: boolean,
  isVerifying: boolean
): Record<Exclude<AgentRoleName, 'Operator Sign-Off'>, NodeState> {
  if (isVerifying) {
    return {
      'Constraint & Leg Parser': 'passed',
      'Supplier & Inventory Verifier': 'active',
      'Conflict & Risk Adjudicator': 'idle',
      'Resolution & HITL Router': 'idle',
    };
  }
  if (status === 'DRAFT') {
    return {
      'Constraint & Leg Parser': 'idle',
      'Supplier & Inventory Verifier': 'idle',
      'Conflict & Risk Adjudicator': 'idle',
      'Resolution & HITL Router': 'idle',
    };
  }
  if (status === 'VERIFIED') {
    return {
      'Constraint & Leg Parser': 'passed',
      'Supplier & Inventory Verifier': 'passed',
      'Conflict & Risk Adjudicator': 'passed',
      'Resolution & HITL Router': 'passed',
    };
  }
  if (status === 'ROLLED_BACK') {
    return {
      'Constraint & Leg Parser': 'passed',
      'Supplier & Inventory Verifier': 'passed',
      'Conflict & Risk Adjudicator': 'conflict',
      'Resolution & HITL Router': 'conflict',
    };
  }
  if (status === 'AWAITING_HITL' || status === 'PROPOSING_RESOLUTION') {
    return {
      'Constraint & Leg Parser': 'passed',
      'Supplier & Inventory Verifier': 'passed',
      'Conflict & Risk Adjudicator': 'conflict',
      'Resolution & HITL Router': 'awaiting',
    };
  }
  return {
    'Constraint & Leg Parser': 'passed',
    'Supplier & Inventory Verifier': 'passed',
    'Conflict & Risk Adjudicator': hasViolations ? 'conflict' : 'passed',
    'Resolution & HITL Router': hasViolations ? 'awaiting' : 'idle',
  };
}

function nodeAppearance(state: NodeState): { box: string; tag: string; label: string } {
  switch (state) {
    case 'passed':
      return {
        box: 'border-[#10B981]/30 bg-[#10B981]/[0.06]',
        tag: 'text-[#10B981]',
        label: 'Complete',
      };
    case 'conflict':
      return {
        box: 'border-[#F43F5E]/30 bg-[#F43F5E]/[0.06]',
        tag: 'text-[#F43F5E]',
        label: 'Conflict',
      };
    case 'awaiting':
      return {
        box: 'border-[#F59E0B]/35 bg-[#F59E0B]/[0.08]',
        tag: 'text-[#FBBF24]',
        label: 'HITL Queue',
      };
    case 'active':
      return {
        box: 'border-[#38BDF8]/40 bg-[#38BDF8]/[0.08]',
        tag: 'text-[#38BDF8]',
        label: 'Running',
      };
    default:
      return {
        box: 'border-white/[0.08] bg-[#161B26]',
        tag: 'text-[#64748B]',
        label: 'Idle',
      };
  }
}

export function AgentPipelineCenterPane({
  status,
  runId,
  riskScore,
  backendHealth,
  violations,
  stepLogs,
  modelRanking = null,
  orchestratorEngine,
  threadId,
  graphPath = [],
  checkpointPaused = false,
  evalSuite,
  evalError,
  benchmark,
  benchmarkError,
  activeTab,
  onChangeTab,
  isVerifying,
  isRunningEvals,
  isRunningBenchmark,
  onRunEvals,
  onRunBenchmark,
  onOpenSetupPage,
  onDownloadEvalJson,
}: AgentPipelineCenterPaneProps) {
  const statusBadge = getStatusBadge(status);
  const nodeStates = computeNodeStates(status, violations.length > 0, isVerifying);
  const orderedLogs = [...stepLogs].sort((a, b) => a.stepIndex - b.stepIndex);

  const pipelineNodes: Array<{
    name: Exclude<AgentRoleName, 'Operator Sign-Off'>;
    title: string;
    subtitle: string;
  }> = [
    {
      name: 'Constraint & Leg Parser',
      title: '01. Constraint & Leg Parser',
      subtitle: 'Normalizes UTC legs & builds sequential dependency edges',
    },
    {
      name: 'Supplier & Inventory Verifier',
      title: '02. Supplier & Inventory Verifier',
      subtitle: 'Checks room capacity, external blocks, deposits & EAT curfews',
    },
    {
      name: 'Conflict & Risk Adjudicator',
      title: '03. Conflict & Risk Adjudicator',
      subtitle: 'Enforces intervals, buffers & compensating hold rollbacks',
    },
    {
      name: 'Resolution & HITL Router',
      title: '04. Resolution & HITL Router',
      subtitle: 'Synthesizes alternatives & routes escalations for sign-off',
    },
  ];

  return (
    <section className="flex-1 min-w-0 flex flex-col gap-4">
      {/* 4-Stage Multi-Agent State Machine */}
      <div className="exec-card rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold text-[#F8FAFC]">
              Multi-Agent Execution Pipeline (LangGraph StateGraph)
            </h2>
            <span className="text-xs font-mono text-[#64748B] tabular-nums">Run {runId}</span>
            {orchestratorEngine && (
              <span className="px-2 py-0.5 rounded bg-[#38BDF8]/10 border border-[#38BDF8]/30 font-mono text-[10px] text-[#38BDF8]">
                {orchestratorEngine}
              </span>
            )}
            <span className="text-xs font-mono text-[#94A3B8] tabular-nums">
              Risk:{' '}
              <strong
                className={
                  riskScore >= 50
                    ? 'text-[#F43F5E]'
                    : riskScore > 0
                      ? 'text-[#FBBF24]'
                      : 'text-[#10B981]'
                }
              >
                {riskScore}/100
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            {checkpointPaused && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#F59E0B]/10 border border-[#F59E0B]/30 text-[#FBBF24]">
                interrupt() paused
              </span>
            )}
            <span
              className={`text-xs font-mono font-medium px-2.5 py-0.5 border rounded ${statusBadge.classes}`}
            >
              {statusBadge.label}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {pipelineNodes.map((node) => {
            const state = nodeStates[node.name];
            const style = nodeAppearance(state);
            const matchedStep = orderedLogs.find((s) => s.agentName === node.name);
            return (
              <div
                key={node.name}
                className={`border rounded-md p-3.5 flex flex-col justify-between gap-2 transition-colors ${style.box}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F8FAFC]">{node.title}</span>
                  <span className={`text-[11px] font-mono font-medium ${style.tag}`}>
                    {style.label}
                  </span>
                </div>
                <p className="text-[11px] text-[#94A3B8] leading-relaxed">{node.subtitle}</p>
                {matchedStep && (
                  <div className="pt-1.5 border-t border-white/[0.06] flex items-center justify-between text-[10px] font-mono text-[#94A3B8] tabular-nums">
                    <span className="truncate text-[#38BDF8]">{matchedStep.toolCalled}</span>
                    <span className="shrink-0">{matchedStep.durationMs}ms</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {(graphPath.length > 0 || threadId) && (
          <div className="mt-3 pt-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <div className="flex flex-wrap items-center gap-1.5 text-[#94A3B8]">
              <span className="text-[#64748B]">Graph Path:</span>
              {graphPath.map((node, i) => (
                <span key={`${node}-${i}`} className="inline-flex items-center gap-1">
                  <span className="px-1.5 py-0.5 rounded bg-[#090B10] border border-white/10 text-[#38BDF8]">
                    {node}
                  </span>
                  {i < graphPath.length - 1 && <span className="text-[#64748B]">→</span>}
                </span>
              ))}
            </div>
            {threadId && (
              <span className="text-[#64748B]">
                thread_id: <span className="text-[#94A3B8]">{threadId}</span>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Tab Switcher: Execution Trace vs Failure Evaluation Matrix vs Rule vs Model Benchmark */}
      <div className="exec-card rounded-lg flex-1 flex flex-col overflow-hidden">
        <div className="px-5 py-3 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#090B10] border border-white/[0.06] rounded-md">
            <button
              type="button"
              onClick={() => onChangeTab('pipeline')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'pipeline'
                  ? 'bg-[#161B26] text-[#F8FAFC]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              Agent Step Trace ({orderedLogs.length})
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('evals')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'evals'
                  ? 'bg-[#161B26] text-[#F8FAFC]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              Failure Eval Matrix
              {evalSuite ? ` (${evalSuite.passedCases}/${evalSuite.totalCases})` : ''}
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('benchmark')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                activeTab === 'benchmark'
                  ? 'bg-[#161B26] text-[#FBBF24]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5" />
              Rule vs. Model Benchmark
            </button>
          </div>

          {activeTab === 'evals' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRunEvals}
                disabled={isRunningEvals}
                className="px-3 py-1.5 text-xs font-semibold text-[#090B10] bg-[#F59E0B] hover:bg-[#FBBF24] rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <FlaskConical className="w-3.5 h-3.5" />
                {isRunningEvals ? 'Running POST /evals...' : 'Run Failure Eval Suite'}
              </button>
              {evalSuite && (
                <button
                  type="button"
                  onClick={onDownloadEvalJson}
                  className="px-3 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] bg-[#161B26] border border-white/10 rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export JSON
                </button>
              )}
            </div>
          )}

          {activeTab === 'benchmark' && (
            <button
              type="button"
              onClick={onRunBenchmark}
              disabled={isRunningBenchmark}
              className="px-3 py-1.5 text-xs font-semibold text-[#090B10] bg-[#F59E0B] hover:bg-[#FBBF24] rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Play className="w-3 h-3 fill-current" />
              {isRunningBenchmark ? 'Running Benchmark...' : 'Run Rule vs. Model Benchmark'}
            </button>
          )}
        </div>

        {activeTab === 'pipeline' && (
          <div className="p-5 space-y-5">
            {modelRanking && (
              <div className="p-4 bg-[#161B26] border border-white/[0.08] rounded-md space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#FBBF24]" />
                    Gemini Structured Recovery Ranking (Stage 04 Adjudication)
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[10px] tabular-nums">
                    <span
                      className={`px-2 py-0.5 border rounded ${getRankingStatusBadge(
                        modelRanking.modelRankingStatus
                      )}`}
                    >
                      {modelRanking.modelRankingStatus}
                    </span>
                    <span className="text-[#94A3B8]">
                      Confidence:{' '}
                      <strong className="text-[#F8FAFC]">
                        {modelRanking.modelRankingStatus === 'APPLIED' ||
                        modelRanking.modelRankingStatus === 'NO_PROPOSALS'
                          ? `${Math.round(modelRanking.confidenceScore)}%`
                          : 'N/A'}
                      </strong>
                    </span>
                    {typeof modelRanking.rankingLatencyMs === 'number' && (
                      <span className="text-[#38BDF8]">{modelRanking.rankingLatencyMs}ms</span>
                    )}
                  </div>
                </div>
                <p className="text-[#94A3B8] leading-relaxed">{modelRanking.tradeoffRationale}</p>
                {modelRanking.rankedOptionIds.length > 0 && (
                  <div className="text-[11px] font-mono text-[#94A3B8]">
                    Recommended: <span className="text-[#10B981]">{modelRanking.recommendedProposalId ?? 'N/A'}</span> · Ranked Order:{' '}
                    <span className="text-[#F8FAFC]">{modelRanking.rankedOptionIds.join(' -> ')}</span>
                  </div>
                )}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-2.5">
                <h3 className="text-xs font-semibold text-[#94A3B8] tracking-wide">
                  Constraint Violations Returned by FastAPI
                </h3>
                <span className="text-xs text-[#64748B] font-mono tabular-nums">
                  {violations.length} violation(s)
                </span>
              </div>

              {status === 'DRAFT' && !isVerifying ? (
                <div className="p-6 border border-dashed border-white/10 rounded-md text-center">
                  <p className="text-xs text-[#94A3B8]">
                    Click <strong className="text-[#F8FAFC]">Run Verification</strong> to inspect all
                    4 agent steps and payloads from your external FastAPI backend.
                  </p>
                </div>
              ) : violations.length === 0 ? (
                <div className="p-4 bg-[#10B981]/10 border border-[#10B981]/30 rounded-md flex items-center gap-3">
                  <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                  <div className="text-xs text-[#F8FAFC]">
                    <span className="font-semibold text-[#10B981]">Zero violations detected.</span>{' '}
                    All itinerary legs passed external constraint verification.
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {violations.map((v) => (
                    <div
                      key={v.id}
                      className="p-3.5 border border-[#F43F5E]/30 bg-[#F43F5E]/[0.06] rounded-md space-y-1.5"
                    >
                      <div className="flex items-center gap-2 font-mono text-xs text-[#F43F5E]">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        <span>{v.ruleCode}</span>
                        <span>·</span>
                        <span>{v.severity}</span>
                      </div>
                      <p className="text-xs text-[#F8FAFC]">{v.message}</p>
                      <div className="px-2.5 py-1.5 bg-[#090B10] border border-white/[0.08] rounded font-mono text-[11px] text-[#94A3B8]">
                        Proof: {v.deterministicProof}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-2.5">
                <h3 className="text-xs font-semibold text-[#94A3B8] tracking-wide">
                  Agent Execution Step Trace &amp; Full Payloads (All 4 Stages Visible)
                </h3>
                <span className="text-xs text-[#64748B] font-mono tabular-nums">
                  {orderedLogs.length} step(s)
                </span>
              </div>

              {orderedLogs.length === 0 ? (
                <div className="p-4 border border-white/[0.08] bg-[#161B26] rounded-md text-xs text-[#94A3B8]">
                  No agent step logs recorded yet. Click <strong className="text-[#F8FAFC]">Run Verification</strong> to trace all 4 stages.
                </div>
              ) : (
                <div className="space-y-3">
                  {orderedLogs.map((log) => (
                    <div
                      key={`${log.stepIndex}-${log.agentName}-${log.timestampIso}`}
                      className="p-4 border border-white/[0.08] bg-[#161B26] rounded-md text-xs space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-mono text-[11px] font-semibold text-[#FBBF24] bg-[#F59E0B]/10 border border-[#F59E0B]/25 px-2 py-0.5 rounded tabular-nums">
                            Step {String(log.stepIndex).padStart(2, '0')}
                          </span>
                          <span className="font-semibold text-[#F8FAFC]">{log.agentName}</span>
                          <span className="font-mono text-[11px] text-[#38BDF8] bg-[#38BDF8]/10 border border-[#38BDF8]/25 px-2 py-0.5 rounded">
                            {log.toolCalled}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] font-mono text-[#94A3B8] tabular-nums">
                          <span className="inline-flex items-center gap-1 text-[#10B981]">
                            <ArrowRight className="w-3 h-3" />
                            {log.stateTransition}
                          </span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {log.durationMs}ms
                          </span>
                        </div>
                      </div>

                      <p className="text-[#94A3B8] leading-relaxed">{log.action}</p>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        <div>
                          <div className="text-[11px] font-semibold text-[#94A3B8] mb-1">
                            Input Payload
                          </div>
                          <pre className="p-2.5 bg-[#090B10] border border-white/[0.08] text-[#F8FAFC] rounded font-mono text-[10px] overflow-x-auto">
                            <code>{JSON.stringify(log.inputPayload ?? {}, null, 2)}</code>
                          </pre>
                        </div>
                        <div>
                          <div className="text-[11px] font-semibold text-[#94A3B8] mb-1">
                            Output Payload
                          </div>
                          <pre className="p-2.5 bg-[#090B10] border border-white/[0.08] text-[#F8FAFC] rounded font-mono text-[10px] overflow-x-auto">
                            <code>{JSON.stringify(log.outputPayload ?? {}, null, 2)}</code>
                          </pre>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'evals' && (
          <div className="p-5 space-y-4">
            {evalError && (
              <div className="p-4 bg-[#F43F5E]/10 border border-[#F43F5E]/35 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="flex items-start gap-2.5 text-[#F43F5E]">
                  <ServerOff className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-[#F8FAFC]">External /evals Request Failed</div>
                    <p className="mt-0.5">{evalError}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenSetupPage}
                  className="px-3 py-1.5 text-xs font-semibold text-[#090B10] bg-[#F59E0B] hover:bg-[#FBBF24] rounded whitespace-nowrap cursor-pointer"
                >
                  Open Setup &amp; Verification
                </button>
              </div>
            )}

            {!evalSuite ? (
              <div className="p-8 border border-dashed border-white/10 rounded-md text-center space-y-3">
                <p className="text-xs text-[#94A3B8] max-w-2xl mx-auto leading-relaxed">
                  Executes <code className="font-mono text-[#F8FAFC]">POST /evals</code> directly
                  against your configured external FastAPI backend (
                  <code className="font-mono text-[#F8FAFC]">
                    {backendHealth.backendHost ?? 'BACKEND_VERIFIER_URL unset'}
                  </code>
                  ). No local mock eval results are generated when disconnected.
                </p>
                <button
                  type="button"
                  onClick={onRunEvals}
                  disabled={isRunningEvals}
                  className="px-4 py-2 text-xs font-semibold text-[#090B10] bg-[#F59E0B] hover:bg-[#FBBF24] rounded-md cursor-pointer disabled:opacity-60"
                >
                  {isRunningEvals ? 'Running External /evals...' : 'Run Failure Eval Suite'}
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3.5 bg-[#161B26] border border-white/[0.08] rounded-md">
                    <div className="text-[11px] text-[#64748B]">Pass Rate</div>
                    <div className="text-lg font-bold font-mono text-[#10B981] tabular-nums mt-0.5">
                      {evalSuite.passedCases}/{evalSuite.totalCases} ({evalSuite.passRatePct}%)
                    </div>
                  </div>
                  <div className="p-3.5 bg-[#161B26] border border-white/[0.08] rounded-md">
                    <div className="text-[11px] text-[#64748B]">Proxy Round-Trip</div>
                    <div className="text-lg font-bold font-mono text-[#38BDF8] tabular-nums mt-0.5">
                      {evalSuite.backendLatencyMs} ms
                    </div>
                  </div>
                  <div className="p-3.5 bg-[#161B26] border border-white/[0.08] rounded-md">
                    <div className="text-[11px] text-[#64748B]">Mean Case Latency</div>
                    <div className="text-lg font-bold font-mono text-[#F8FAFC] tabular-nums mt-0.5">
                      {evalSuite.meanLatencyMs} ms
                    </div>
                  </div>
                  <div className="p-3.5 bg-[#161B26] border border-white/[0.08] rounded-md">
                    <div className="text-[11px] text-[#64748B]">Executed At</div>
                    <div className="text-xs font-mono text-[#94A3B8] tabular-nums mt-1.5 truncate">
                      {evalSuite.executedAtIso.slice(0, 19).replace('T', ' ')} UTC
                    </div>
                  </div>
                </div>

                <div className="border border-white/[0.08] rounded-md overflow-x-auto bg-[#161B26]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#0D1017] border-b border-white/[0.08] text-[11px] text-[#64748B] font-medium">
                        <th className="py-2.5 px-3">Case</th>
                        <th className="py-2.5 px-3">Scenario &amp; Proof</th>
                        <th className="py-2.5 px-3">Expected vs Actual</th>
                        <th className="py-2.5 px-3">Rule Detected</th>
                        <th className="py-2.5 px-3 text-right">Latency</th>
                        <th className="py-2.5 px-3 text-right">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {evalSuite.cases.map((c) => (
                        <tr key={c.caseId} className="hover:bg-white/[0.02]">
                          <td className="py-2.5 px-3 font-mono text-[11px] text-[#F8FAFC] whitespace-nowrap">
                            {c.caseId}
                          </td>
                          <td className="py-2.5 px-3 text-[#94A3B8]">
                            <div className="font-medium text-[#F8FAFC]">{c.title}</div>
                            <div className="text-[11px] text-[#64748B] truncate max-w-[300px]">
                              {c.notes}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-[#94A3B8] whitespace-nowrap">
                            {c.expectedStatus} / {c.actualStatus}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-[#94A3B8] whitespace-nowrap">
                            {c.expectedRuleCode}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-[#94A3B8] text-right tabular-nums whitespace-nowrap">
                            {c.latencyMs}ms
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {c.passed ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-[#10B981]">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                PASS
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-[#F43F5E]">
                                <XCircle className="w-3.5 h-3.5" />
                                FAIL
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'benchmark' && (
          <div className="p-5 space-y-5">
            {benchmarkError && (
              <div className="p-4 bg-[#F43F5E]/10 border border-[#F43F5E]/35 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="flex items-start gap-2.5 text-[#F43F5E]">
                  <ServerOff className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-[#F8FAFC]">
                      External Benchmark Failed (Strict Mode)
                    </div>
                    <p className="mt-0.5">{benchmarkError}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenSetupPage}
                  className="px-3 py-1.5 text-xs font-semibold text-[#090B10] bg-[#F59E0B] hover:bg-[#FBBF24] rounded whitespace-nowrap cursor-pointer"
                >
                  Open Setup &amp; Verification
                </button>
              </div>
            )}

            {!benchmark ? (
              <div className="p-8 border border-dashed border-white/10 rounded-md text-center space-y-3">
                <p className="text-xs text-[#94A3B8] max-w-2xl mx-auto leading-relaxed">
                  Executes the active scenario sequentially against{' '}
                  <code className="font-mono text-[#F8FAFC]">POST /verify</code> in{' '}
                  <strong className="text-[#38BDF8]">Rule-Only</strong> mode and{' '}
                  <strong className="text-[#FBBF24]">Model-Assisted</strong> mode (adding
                  server-side Gemini structured recovery ranking), proving identical hard constraint
                  enforcement alongside latency, top cost delta, and rationale trade-offs.
                </p>
                <button
                  type="button"
                  onClick={onRunBenchmark}
                  disabled={isRunningBenchmark}
                  className="px-4 py-2 text-xs font-semibold text-[#090B10] bg-[#F59E0B] hover:bg-[#FBBF24] rounded-md cursor-pointer disabled:opacity-60"
                >
                  {isRunningBenchmark ? 'Running Rule vs. Model Benchmark...' : 'Run Rule vs. Model Benchmark'}
                </button>
              </div>
            ) : (() => {
              const ruleCodes = [...benchmark.ruleOnly.violationCodes].sort().join(',');
              const modelCodes = [...benchmark.modelAssisted.violationCodes].sort().join(',');
              const identicalHardConstraints =
                ruleCodes === modelCodes &&
                benchmark.ruleOnly.rolledBackCount === benchmark.modelAssisted.rolledBackCount;

              const columns = [
                {
                  key: 'ruleOnly',
                  title: 'Baseline: Rule-Only Mode',
                  subtitle: 'Pure deterministic FastAPI verifier without Gemini ranking',
                  accent: 'border-[#38BDF8]/30',
                  rankingStatus: 'NOT_REQUESTED' as ModelRankingStatus,
                  status: benchmark.ruleOnly.status,
                  riskScore: benchmark.ruleOnly.riskScore,
                  backendLatencyMs: benchmark.ruleOnly.backendLatencyMs,
                  totalLatencyMs: benchmark.ruleOnly.totalLatencyMs,
                  rolledBackCount: benchmark.ruleOnly.rolledBackCount,
                  violationCodes: benchmark.ruleOnly.violationCodes,
                  topProposalId: benchmark.ruleOnly.topProposalId,
                  topCostDeltaUsd: benchmark.ruleOnly.topCostDeltaUsd,
                  rankedOptionIds: benchmark.ruleOnly.rankedOptionIds,
                  confidenceDisplay: 'N/A',
                  rationale:
                    'Rule-only baseline uses deterministic FastAPI proposal ordering without LLM scoring.',
                },
                {
                  key: 'modelAssisted',
                  title: 'Augmented: Model-Assisted Mode',
                  subtitle: 'Deterministic FastAPI rules + Gemini structured recovery ranking',
                  accent: 'border-[#F59E0B]/35',
                  rankingStatus: benchmark.modelAssisted.modelRankingStatus,
                  status: benchmark.modelAssisted.status,
                  riskScore: benchmark.modelAssisted.riskScore,
                  backendLatencyMs: benchmark.modelAssisted.backendLatencyMs,
                  totalLatencyMs: benchmark.modelAssisted.totalLatencyMs,
                  rolledBackCount: benchmark.modelAssisted.rolledBackCount,
                  violationCodes: benchmark.modelAssisted.violationCodes,
                  topProposalId: benchmark.modelAssisted.recommendedProposalId,
                  topCostDeltaUsd: benchmark.modelAssisted.topCostDeltaUsd,
                  rankedOptionIds: benchmark.modelAssisted.rankedOptionIds,
                  confidenceDisplay:
                    benchmark.modelAssisted.confidenceScore !== null &&
                    (benchmark.modelAssisted.modelRankingStatus === 'APPLIED' ||
                      benchmark.modelAssisted.modelRankingStatus === 'NO_PROPOSALS')
                      ? `${Math.round(benchmark.modelAssisted.confidenceScore)}%`
                      : 'N/A',
                  rationale: benchmark.modelAssisted.tradeoffRationale,
                },
              ];

              return (
                <div className="space-y-4">
                  <div className="p-4 bg-[#161B26] border border-white/[0.08] rounded-md flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-semibold text-[#F8FAFC]">{benchmark.scenarioName}</div>
                      <div className="text-[11px] font-mono text-[#64748B]">
                        Scenario {benchmark.scenarioId} · {benchmark.runAtIso.slice(0, 19).replace('T', ' ')} UTC
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                      <span
                        className={`px-2.5 py-1 rounded border ${
                          identicalHardConstraints
                            ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30'
                            : 'bg-[#F43F5E]/15 text-[#F43F5E] border-[#F43F5E]/30'
                        }`}
                      >
                        {identicalHardConstraints
                          ? 'Hard Constraint Invariants Identical'
                          : 'Hard Constraint Delta'}
                      </span>
                      <span className="px-2.5 py-1 rounded border border-white/10 bg-[#090B10] text-[#94A3B8] tabular-nums">
                        Added Gemini Overhead:{' '}
                        <strong className="text-[#FBBF24]">
                          {benchmark.modelAssisted.rankingLatencyMs} ms
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {columns.map((col) => (
                      <div
                        key={col.key}
                        className={`p-4 bg-[#161B26] border ${col.accent} rounded-md space-y-3 text-xs`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-[#F8FAFC]">{col.title}</div>
                            <div className="text-[11px] text-[#94A3B8]">{col.subtitle}</div>
                          </div>
                          <span
                            className={`text-[10px] font-mono px-2 py-0.5 border rounded ${getRankingStatusBadge(
                              col.rankingStatus
                            )}`}
                          >
                            {col.rankingStatus}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                          <div className="p-2.5 bg-[#090B10] border border-white/[0.06] rounded">
                            <div className="text-[10px] text-[#64748B]">Backend Latency</div>
                            <div className="text-[#38BDF8] font-semibold mt-0.5">
                              {col.backendLatencyMs} ms
                            </div>
                          </div>
                          <div className="p-2.5 bg-[#090B10] border border-white/[0.06] rounded">
                            <div className="text-[10px] text-[#64748B]">Total Latency</div>
                            <div className="text-[#F8FAFC] font-semibold mt-0.5">
                              {col.totalLatencyMs} ms
                            </div>
                          </div>
                          <div className="p-2.5 bg-[#090B10] border border-white/[0.06] rounded">
                            <div className="text-[10px] text-[#64748B]">Rolled-Back Legs</div>
                            <div className="text-[#F43F5E] font-semibold mt-0.5">
                              {col.rolledBackCount} legs
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1.5 text-[11px]">
                          <div className="flex justify-between gap-2">
                            <span className="text-[#64748B]">Status / Risk:</span>
                            <span className="font-mono text-[#F8FAFC]">
                              {col.status} ({col.riskScore}/100)
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-[#64748B]">Hard Rule Codes:</span>
                            <span className="font-mono text-[#F43F5E] text-right">
                              {col.violationCodes.length > 0
                                ? col.violationCodes.join(', ')
                                : 'NONE'}
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-[#64748B]">Top Proposal &amp; Cost Delta:</span>
                            <span className="font-mono text-[#10B981] text-right">
                              {col.topProposalId ?? 'None'}{' '}
                              {col.topCostDeltaUsd !== null
                                ? `(${col.topCostDeltaUsd >= 0 ? '+' : '-'}$${Math.abs(col.topCostDeltaUsd)})`
                                : ''}
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-[#64748B]">Confidence Score:</span>
                            <span className="font-mono text-[#F8FAFC]">
                              {col.confidenceDisplay}
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-[#64748B]">Proposal Order:</span>
                            <span className="font-mono text-[#F8FAFC] text-right">
                              {col.rankedOptionIds.length > 0
                                ? col.rankedOptionIds.join(' -> ')
                                : 'None'}
                            </span>
                          </div>
                        </div>

                        <div className="p-2.5 bg-[#090B10] border border-white/[0.06] rounded text-[11px] text-[#94A3B8] leading-relaxed">
                          <span className="font-semibold text-[#F8FAFC]">Tradeoff Rationale: </span>
                          {col.rationale}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>
    </section>
  );
}
