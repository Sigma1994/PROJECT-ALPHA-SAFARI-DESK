import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  History,
  Link2,
  Mail,
  Pencil,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AgentStepLog,
  BackendHealthStatus,
  BookingStatus,
  ConstraintViolation,
  ExecutiveSummaryResponse,
  ItineraryLeg,
  LegType,
  ModelRankingStatus,
  NotificationDispatchResult,
  NotificationEventType,
  RecoveryRankingResult,
  ResolutionProposal,
  RoomType,
  ShareableQuoteRecord,
  StateSnapshot,
  SupplierRecord,
  VerificationMode,
} from '../types/booking';

interface BoardroomBriefViewProps {
  runId: string;
  backendHealth: BackendHealthStatus;
  backendLatencyMs: number | null;
  status: BookingStatus;
  riskScore: number;
  verificationMode?: VerificationMode;
  modelRanking?: RecoveryRankingResult | null;
  legs: ItineraryLeg[];
  suppliers: SupplierRecord[];
  violations: ConstraintViolation[];
  proposals: ResolutionProposal[];
  stepLogs: AgentStepLog[];
  snapshots: StateSnapshot[];
  scenarioName: string;
  scenarioSummary: string;
  presentationFocus: boolean;
  isVerifying: boolean;
  isSubmittingHitl: boolean;
  executiveSummary: ExecutiveSummaryResponse | null;
  isGeneratingSummary: boolean;
  summaryError?: string;
  onGenerateExecutiveSummary: () => void;
  onOpenTracePage?: () => void;
  onUpdateLeg: (updated: ItineraryLeg) => void;
  onAddLeg: (newLeg: ItineraryLeg) => void;
  onDeleteLeg: (legId: string) => void;
  onResetScenario: () => void;
  onDecision: (
    proposalId: string,
    decision: 'APPROVED' | 'REJECTED' | 'OVERRIDDEN',
    operatorNote: string
  ) => void;
  onRestoreSnapshot: (snapshotId: string) => void;
  onPublishShareableQuote?: (clientLabel: string) => Promise<ShareableQuoteRecord | null>;
  onOpenQuotePreview?: (quote: ShareableQuoteRecord) => void;
  onSendNotification?: (params: {
    eventType: NotificationEventType;
    recipientEmail?: string;
    recipientPhone?: string;
    quoteUrl?: string;
  }) => Promise<NotificationDispatchResult | null>;
}

function formatEatRange(startIso: string, endIso: string): string {
  const sMs = Date.parse(startIso);
  const eMs = Date.parse(endIso);
  if (Number.isNaN(sMs) || Number.isNaN(eMs)) return `${startIso} -> ${endIso}`;
  const s = new Date(sMs + 3 * 3600 * 1000);
  const e = new Date(eMs + 3 * 3600 * 1000);
  const fmtDate = (d: Date) =>
    `${d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} ${String(d.getUTCDate()).padStart(2, '0')}`;
  const fmtTime = (d: Date) =>
    `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  if (fmtDate(s) === fmtDate(e)) {
    return `${fmtDate(s)} · ${fmtTime(s)}–${fmtTime(e)} EAT`;
  }
  return `${fmtDate(s)} ${fmtTime(s)} -> ${fmtDate(e)} ${fmtTime(e)} EAT`;
}

function formatLegType(type: LegType): string {
  switch (type) {
    case 'FLIGHT':
      return 'Bush Flight';
    case 'TRANSFER':
      return 'Road Transfer';
    case 'PARK_ENTRY':
      return 'Park Gate';
    case 'LODGE':
      return 'Safari Lodge';
  }
}

function formatHoldBadge(hold: ItineraryLeg['holdStatus']): {
  label: string;
  className: string;
} {
  switch (hold) {
    case 'CONFIRMED':
      return {
        label: 'Confirmed',
        className: 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30',
      };
    case 'ROLLED_BACK':
      return {
        label: 'Rolled Back',
        className: 'bg-[#F43F5E]/15 text-[#F43F5E] border-[#F43F5E]/30',
      };
    case 'HELD':
      return {
        label: 'Held',
        className: 'bg-[#F59E0B]/15 text-[#FBBF24] border-[#F59E0B]/30',
      };
    default:
      return {
        label: 'Draft',
        className: 'bg-white/[0.04] text-[#94A3B8] border-white/10',
      };
  }
}

function buildAuditMarkdown(props: {
  runId: string;
  status: BookingStatus;
  riskScore: number;
  scenarioName: string;
  legs: ItineraryLeg[];
  violations: ConstraintViolation[];
  proposals: ResolutionProposal[];
}): string {
  return [
    `# Safari Desk — Executive Verification Briefing`,
    `- **Scenario**: ${props.scenarioName}`,
    `- **Run ID**: ${props.runId}`,
    `- **Status**: ${props.status} (Risk Score: ${props.riskScore}/100)`,
    '',
    `## Itinerary Legs (${props.legs.length})`,
    ...props.legs.map(
      (l) =>
        `- Day ${l.day} (${formatLegType(l.type)}): **${l.title}** — ${formatEatRange(l.startIso, l.endIso)} · $${l.totalRateUsd.toLocaleString()} USD · Hold: **${l.holdStatus}**`
    ),
    '',
    `## Constraint Violations (${props.violations.length})`,
    ...(props.violations.length === 0
      ? ['- None — all constraint checks passed.']
      : props.violations.map((v) => `- [${v.ruleCode}] ${v.message} (${v.deterministicProof})`)),
    '',
    `## HITL Resolutions (${props.proposals.length})`,
    ...(props.proposals.length === 0
      ? ['- No resolution changes required.']
      : props.proposals.map(
          (p) =>
            `- **${p.proposedTitle}** [${p.status}] (${p.costDeltaUsd >= 0 ? '+' : ''}$${p.costDeltaUsd} USD)${p.operatorNote ? ` — Note: "${p.operatorNote}"` : ''}: ${p.rationale}`
        )),
  ].join('\n');
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function rankingStatusAppearance(status: ModelRankingStatus): {
  label: string;
  classes: string;
} {
  switch (status) {
    case 'APPLIED':
      return {
        label: 'APPLIED',
        classes: 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30',
      };
    case 'UNCONFIGURED_KEY':
      return {
        label: 'UNCONFIGURED_KEY',
        classes: 'bg-[#F59E0B]/15 text-[#FBBF24] border-[#F59E0B]/30',
      };
    case 'MODEL_ERROR':
      return {
        label: 'MODEL_ERROR',
        classes: 'bg-[#F43F5E]/15 text-[#F43F5E] border-[#F43F5E]/30',
      };
    case 'NO_PROPOSALS':
      return {
        label: 'NO_PROPOSALS',
        classes: 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/30',
      };
    default:
      return {
        label: 'NOT_REQUESTED',
        classes: 'bg-white/[0.04] text-[#94A3B8] border-white/10',
      };
  }
}

function summarizeOutputPayload(payload?: unknown): string {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return 'No payload fields';
  }
  const obj = payload as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length === 0) return 'No payload fields';
  return keys
    .slice(0, 3)
    .map((k) => {
      const val = obj[k];
      if (Array.isArray(val)) return `${k}: [${val.length}]`;
      if (typeof val === 'object' && val !== null) return `${k}: {...}`;
      return `${k}: ${String(val)}`;
    })
    .join(' · ');
}

export function BoardroomBriefView({
  runId,
  backendHealth,
  backendLatencyMs,
  status,
  riskScore,
  verificationMode = 'model_assisted',
  modelRanking = null,
  legs,
  suppliers,
  violations,
  proposals,
  stepLogs,
  snapshots,
  scenarioName,
  scenarioSummary,
  presentationFocus,
  isVerifying,
  isSubmittingHitl,
  executiveSummary,
  isGeneratingSummary,
  summaryError,
  onGenerateExecutiveSummary,
  onOpenTracePage,
  onUpdateLeg,
  onAddLeg,
  onDeleteLeg,
  onResetScenario,
  onDecision,
  onRestoreSnapshot,
  onPublishShareableQuote,
  onOpenQuotePreview,
  onSendNotification,
}: BoardroomBriefViewProps) {
  const [notesByProposal, setNotesByProposal] = useState<Record<string, string>>({});
  const [noteErrors, setNoteErrors] = useState<Record<string, string>>({});
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [editingLegId, setEditingLegId] = useState<string | null>(null);
  const [draftLeg, setDraftLeg] = useState<ItineraryLeg | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [clientLabelInput, setClientLabelInput] = useState('Safari Guest Party');
  const [publishedQuote, setPublishedQuote] = useState<ShareableQuoteRecord | null>(null);
  const [publishingQuote, setPublishingQuote] = useState(false);
  const [notifyEmailInput, setNotifyEmailInput] = useState('');
  const [notifyPhoneInput, setNotifyPhoneInput] = useState('');
  const [sendingNotify, setSendingNotify] = useState(false);
  const [lastNotifyResult, setLastNotifyResult] = useState<NotificationDispatchResult | null>(null);

  const totalBookingValue = legs.reduce((sum, l) => sum + l.totalRateUsd, 0);
  const totalDepositPaid = legs.reduce((sum, l) => sum + l.depositPaidUsd, 0);
  const exposedUsd = legs
    .filter((l) => l.holdStatus === 'ROLLED_BACK')
    .reduce((sum, l) => sum + l.totalRateUsd, 0);
  const hasSlaCurfewRisk = violations.some(
    (v) => v.ruleCode === 'PARK_GATE_CURFEW' || v.ruleCode === 'TRANSFER_BUFFER_BREACH'
  );

  const totalRules = 7;
  const violatedRuleSet = new Set(violations.map((v) => v.ruleCode));
  const passedRulesCount = Math.max(0, totalRules - violatedRuleSet.size);

  const verdictHeadline = isVerifying
    ? 'Verifying via FastAPI...'
    : status === 'VERIFIED'
      ? 'Verified & Confirmed'
      : status === 'ROLLED_BACK'
        ? 'Rolled Back / Held'
        : violations.length > 0
          ? `${violations.length} Conflict${violations.length > 1 ? 's' : ''} — Awaiting HITL`
          : 'Draft Pending Verification';

  const verdictColor = isVerifying
    ? 'text-[#38BDF8]'
    : status === 'VERIFIED'
      ? 'text-[#10B981]'
      : violations.length > 0 || status === 'ROLLED_BACK'
        ? 'text-[#F43F5E]'
        : 'text-[#F8FAFC]';

  const decisionLogs = stepLogs.filter((s) => s.agentName === 'Operator Sign-Off');
  const pipelineStages = stepLogs
    .filter((s) => s.agentName !== 'Operator Sign-Off')
    .slice(0, 4);

  const orderedProposals =
    modelRanking?.modelRankingStatus === 'APPLIED' && modelRanking.rankedOptionIds.length > 0
      ? [...proposals].sort((a, b) => {
          const idxA = modelRanking.rankedOptionIds.indexOf(a.id);
          const idxB = modelRanking.rankedOptionIds.indexOf(b.id);
          const rankA = idxA === -1 ? Number.MAX_SAFE_INTEGER : idxA;
          const rankB = idxB === -1 ? Number.MAX_SAFE_INTEGER : idxB;
          return rankA - rankB;
        })
      : proposals;

  const submitDecision = (
    proposalId: string,
    decision: 'APPROVED' | 'REJECTED' | 'OVERRIDDEN'
  ) => {
    const note = (notesByProposal[proposalId] ?? '').trim();
    if (note.length < 3) {
      setNoteErrors((prev) => ({
        ...prev,
        [proposalId]: 'Enter an operator note (minimum 3 characters) for the audit log.',
      }));
      return;
    }
    setNoteErrors((prev) => ({ ...prev, [proposalId]: '' }));
    onDecision(proposalId, decision, note);
  };

  const handleCopyBrief = async () => {
    const md = buildAuditMarkdown({
      runId,
      status,
      riskScore,
      scenarioName,
      legs,
      violations,
      proposals,
    });
    try {
      await navigator.clipboard.writeText(md);
      setCopiedBrief(true);
      setTimeout(() => setCopiedBrief(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const startEdit = (leg: ItineraryLeg) => {
    setIsAdding(false);
    setEditingLegId(leg.id);
    setDraftLeg({ ...leg });
  };

  const startAdd = () => {
    const lastLeg = legs[legs.length - 1];
    const nextDay = lastLeg ? lastLeg.day + 1 : 1;
    const baseStart = lastLeg
      ? new Date(Date.parse(lastLeg.endIso) + 3600000)
      : new Date('2026-08-20T09:00:00Z');
    const baseEnd = new Date(baseStart.getTime() + 48 * 3600000);
    const defaultSup = suppliers.find((s) => s.type === 'LODGE') ?? suppliers[0];

    setEditingLegId(null);
    setIsAdding(true);
    setDraftLeg({
      id: `LEG-EX-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      day: nextDay,
      type: defaultSup?.type ?? 'LODGE',
      title: defaultSup?.name ?? 'Custom Safari Leg',
      supplierId: defaultSup?.supplierId ?? 'SUP_MARA_GOVERNORS',
      location: defaultSup?.location ?? 'Masai Mara',
      startIso: baseStart.toISOString().slice(0, 19) + 'Z',
      endIso: baseEnd.toISOString().slice(0, 19) + 'Z',
      paxCount: 4,
      roomsRequested: 2,
      roomType: 'TENT',
      minTransferBufferMins: 30,
      totalRateUsd: defaultSup?.rateUsd ?? 1600,
      depositPaidUsd: 800,
      requiredDepositPct: defaultSup?.requiredDepositPct ?? 0.5,
      holdStatus: 'PENDING',
    });
  };

  const saveDraft = () => {
    if (!draftLeg) return;
    if (isAdding) {
      onAddLeg(draftLeg);
      setIsAdding(false);
    } else {
      onUpdateLeg(draftLeg);
      setEditingLegId(null);
    }
    setDraftLeg(null);
  };

  return (
    <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 lg:px-8 pt-4 pb-16 space-y-4">
      {/* Top 4-Card KPI Strip */}
      <section aria-label="Executive KPI strip" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="exec-card rounded-lg p-4 flex flex-col justify-between gap-1.5">
          <div className="text-xs font-medium text-[#94A3B8]">Overall Verification Status</div>
          <div className={`${presentationFocus ? 'text-lg' : 'text-base'} font-bold tracking-tight ${verdictColor}`}>
            {verdictHeadline}
          </div>
          <div className="text-xs text-[#94A3B8]">
            Run <span className="font-mono text-[#F8FAFC] tabular-nums">{runId}</span> · Risk{' '}
            <span className="font-mono tabular-nums">{riskScore}/100</span>
          </div>
        </div>

        <div className="exec-card rounded-lg p-4 flex flex-col justify-between gap-1.5">
          <div className="text-xs font-medium text-[#94A3B8]">Financial &amp; SLA Exposure</div>
          <div
            className={`${presentationFocus ? 'text-2xl' : 'text-xl'} font-bold font-mono tabular-nums ${
              exposedUsd > 0 ? 'text-[#FBBF24]' : 'text-[#F8FAFC]'
            }`}
          >
            {exposedUsd > 0
              ? `$${exposedUsd.toLocaleString()} Protected`
              : `$${totalBookingValue.toLocaleString()} Total`}
          </div>
          <div className="text-xs text-[#94A3B8]">
            Deposits Paid{' '}
            <span className="font-mono tabular-nums text-[#F8FAFC]">
              ${totalDepositPaid.toLocaleString()}
            </span>{' '}
            ·{' '}
            <span className={hasSlaCurfewRisk ? 'text-[#F43F5E] font-medium' : 'text-[#10B981]'}>
              {hasSlaCurfewRisk ? 'SLA / Curfew At Risk' : 'SLA Timing Nominal'}
            </span>
          </div>
        </div>

        <div className="exec-card rounded-lg p-4 flex flex-col justify-between gap-1.5">
          <div className="text-xs font-medium text-[#94A3B8]">Constraint Checks &amp; Escalations</div>
          <div className={`${presentationFocus ? 'text-2xl' : 'text-xl'} font-bold font-mono text-[#F8FAFC] tabular-nums`}>
            {status === 'DRAFT' ? '0 / 7 Executed' : `${passedRulesCount} / ${totalRules} Passed`}
          </div>
          <div className="text-xs text-[#94A3B8]">
            {status === 'DRAFT' ? (
              'Click Run Verification to inspect all legs'
            ) : (
              <span className="tabular-nums">
                {violations.length} violation(s) ·{' '}
                {proposals.filter((p) => p.status === 'PENDING_OPERATOR').length} HITL pending
              </span>
            )}
          </div>
        </div>

        <div className="exec-card rounded-lg p-4 flex flex-col justify-between gap-1.5">
          <div className="text-xs font-medium text-[#94A3B8]">Live Backend Latency</div>
          <div
            className={`${presentationFocus ? 'text-2xl' : 'text-xl'} font-bold tabular-nums ${
              backendHealth.state === 'CONNECTED'
                ? 'font-mono text-[#38BDF8]'
                : backendHealth.state === 'UNCONFIGURED'
                  ? 'text-[#FBBF24]'
                  : 'text-[#F43F5E]'
            }`}
          >
            {backendLatencyMs !== null
              ? `${backendLatencyMs} ms`
              : backendHealth.latencyMs !== null
                ? `${backendHealth.latencyMs} ms`
                : backendHealth.state === 'UNCONFIGURED'
                  ? 'Awaiting Backend'
                  : 'Offline'}
          </div>
          <div className="text-xs text-[#94A3B8] truncate">
            {backendHealth.backendHost ? (
              <span className="font-mono">{backendHealth.backendHost}</span>
            ) : (
              <>
                Set <code className="font-mono text-[#F8FAFC]">BACKEND_VERIFIER_URL</code> in Secrets
              </>
            )}
          </div>
        </div>
      </section>

      {/* Compact 4-Stage Pipeline Strip when trace details are visible */}
      {!presentationFocus && pipelineStages.length > 0 && (
        <section
          aria-label="4-stage verification pipeline trace"
          className="exec-card rounded-lg p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <h2 className="text-xs font-semibold text-[#F8FAFC] tracking-wide">
                4-Stage FastAPI Pipeline Trace
              </h2>
              <span className="font-mono text-[11px] text-[#38BDF8] tabular-nums">
                {pipelineStages.length}/4 Stages Executed · Mode: {verificationMode}
              </span>
            </div>
            {onOpenTracePage && (
              <button
                type="button"
                onClick={onOpenTracePage}
                className="text-[11px] font-medium text-[#FBBF24] hover:text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
              >
                Inspect Full Payloads &amp; Benchmark
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
            {pipelineStages.map((stage) => (
              <div
                key={`${stage.stepIndex}-${stage.agentName}`}
                className="p-3 bg-[#161B26] border border-white/[0.08] rounded-md space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-[#FBBF24] tabular-nums">
                    Stage {String(stage.stepIndex).padStart(2, '0')}
                  </span>
                  <span className="font-mono text-[10px] text-[#94A3B8] tabular-nums">
                    {stage.durationMs} ms
                  </span>
                </div>
                <div className="font-semibold text-[#F8FAFC] truncate">{stage.agentName}</div>
                <div className="font-mono text-[10px] text-[#38BDF8] truncate">
                  {stage.toolCalled} · {stage.stateTransition}
                </div>
                <div className="text-[11px] font-mono text-[#94A3B8] truncate">
                  {summarizeOutputPayload(stage.outputPayload)}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Main 2-Zone Boardroom Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Zone (Primary — Itinerary Timeline & Conflict Resolution Diff) */}
        <section className="lg:col-span-8 exec-card rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 flex-1 min-w-[260px]">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-base font-bold text-[#F8FAFC] tracking-tight">
                  Itinerary Timeline &amp; Conflict Resolution Diff
                </h2>
                <span className="text-xs font-mono text-[#94A3B8] tabular-nums">
                  {legs.length} Legs
                </span>
              </div>
              <p className="text-xs text-[#94A3B8] leading-relaxed">{scenarioSummary}</p>
            </div>

            {!presentationFocus && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onResetScenario}
                  className="px-3 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] bg-[#161B26] border border-white/10 rounded-md inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
                <button
                  type="button"
                  onClick={startAdd}
                  className="px-3 py-1.5 text-xs font-semibold text-[#090B10] bg-[#F8FAFC] hover:bg-white rounded-md inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Leg
                </button>
              </div>
            )}
          </div>

          {!presentationFocus && (isAdding || editingLegId) && draftLeg && (
            <div className="p-5 bg-[#161B26] border-b border-white/[0.08] space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#F8FAFC]">
                  {isAdding ? `Add Leg (${draftLeg.id})` : `Edit Leg (${draftLeg.id})`}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={saveDraft}
                    className="px-3 py-1.5 bg-[#10B981] text-[#090B10] rounded font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" /> Save
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAdding(false);
                      setEditingLegId(null);
                      setDraftLeg(null);
                    }}
                    className="px-3 py-1.5 bg-[#11151E] border border-white/10 text-[#94A3B8] hover:text-[#F8FAFC] rounded font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" /> Cancel
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Day</span>
                  <input
                    type="number"
                    min={1}
                    value={draftLeg.day}
                    onChange={(e) => setDraftLeg({ ...draftLeg, day: Number(e.target.value) || 1 })}
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded font-mono text-xs"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Type</span>
                  <select
                    value={draftLeg.type}
                    onChange={(e) => setDraftLeg({ ...draftLeg, type: e.target.value as LegType })}
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded text-xs"
                  >
                    <option value="FLIGHT">Bush Flight</option>
                    <option value="TRANSFER">Road Transfer</option>
                    <option value="PARK_ENTRY">Park Gate</option>
                    <option value="LODGE">Safari Lodge</option>
                  </select>
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-[11px] text-[#94A3B8]">Supplier</span>
                  <select
                    value={draftLeg.supplierId}
                    onChange={(e) => {
                      const sup = suppliers.find((s) => s.supplierId === e.target.value);
                      setDraftLeg({
                        ...draftLeg,
                        supplierId: e.target.value,
                        title: sup ? sup.name : draftLeg.title,
                        requiredDepositPct: sup ? sup.requiredDepositPct : draftLeg.requiredDepositPct,
                      });
                    }}
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded font-mono text-xs"
                  >
                    {suppliers.map((s) => (
                      <option key={s.supplierId} value={s.supplierId}>
                        {s.supplierId} — {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Title</span>
                  <input
                    type="text"
                    value={draftLeg.title}
                    onChange={(e) => setDraftLeg({ ...draftLeg, title: e.target.value })}
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded text-xs"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Start (UTC ISO)</span>
                  <input
                    type="text"
                    value={draftLeg.startIso}
                    onChange={(e) => setDraftLeg({ ...draftLeg, startIso: e.target.value })}
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded font-mono text-[11px]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">End (UTC ISO)</span>
                  <input
                    type="text"
                    value={draftLeg.endIso}
                    onChange={(e) => setDraftLeg({ ...draftLeg, endIso: e.target.value })}
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded font-mono text-[11px]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Rooms</span>
                  <input
                    type="number"
                    min={0}
                    value={draftLeg.roomsRequested}
                    onChange={(e) =>
                      setDraftLeg({ ...draftLeg, roomsRequested: Number(e.target.value) || 0 })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded font-mono text-xs"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Room Type</span>
                  <select
                    value={draftLeg.roomType}
                    onChange={(e) =>
                      setDraftLeg({ ...draftLeg, roomType: e.target.value as RoomType })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded text-xs"
                  >
                    <option value="TENT">TENT</option>
                    <option value="DOUBLE">DOUBLE</option>
                    <option value="TRIPLE">TRIPLE</option>
                    <option value="SINGLE">SINGLE</option>
                    <option value="NA">NA</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Min Buffer (m)</span>
                  <input
                    type="number"
                    min={0}
                    value={draftLeg.minTransferBufferMins}
                    onChange={(e) =>
                      setDraftLeg({
                        ...draftLeg,
                        minTransferBufferMins: Number(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded font-mono text-xs"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Rate ($)</span>
                  <input
                    type="number"
                    min={0}
                    value={draftLeg.totalRateUsd}
                    onChange={(e) =>
                      setDraftLeg({ ...draftLeg, totalRateUsd: Number(e.target.value) || 0 })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded font-mono text-xs"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Deposit Paid ($)</span>
                  <input
                    type="number"
                    min={0}
                    value={draftLeg.depositPaidUsd}
                    onChange={(e) =>
                      setDraftLeg({ ...draftLeg, depositPaidUsd: Number(e.target.value) || 0 })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded font-mono text-xs"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Itinerary Leg Cards */}
          <div className="p-6 space-y-3">
            {legs.map((leg) => {
              const badge = formatHoldBadge(leg.holdStatus);
              const isImpacted = violations.some((v) => v.legIds.includes(leg.id));

              return (
                <div
                  key={leg.id}
                  className={`rounded-lg p-4 border transition-colors ${
                    isImpacted
                      ? 'bg-[#F43F5E]/[0.06] border-[#F43F5E]/30'
                      : 'bg-[#161B26] border-white/[0.08] hover:border-white/15'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
                        <span className="font-mono font-semibold text-[#FBBF24] tabular-nums">
                          Day {leg.day}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatLegType(leg.type)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[11px] text-[#64748B]">{leg.supplierId}</span>
                        <span aria-hidden="true">·</span>
                        <span>{leg.location}</span>
                      </div>
                      <h3 className={`${presentationFocus ? 'text-base' : 'text-sm'} font-semibold text-[#F8FAFC]`}>
                        {leg.title}
                      </h3>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-sm font-semibold text-[#F8FAFC]">
                          ${leg.totalRateUsd.toLocaleString()}
                        </div>
                        <div className="text-[11px] text-[#64748B]">
                          ${leg.depositPaidUsd.toLocaleString()} paid ({Math.round(leg.requiredDepositPct * 100)}% req)
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded text-[11px] font-medium border whitespace-nowrap ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      {!presentationFocus && (
                        <div className="flex items-center gap-1 ml-1">
                          <button
                            type="button"
                            onClick={() => startEdit(leg)}
                            className="p-1.5 text-[#64748B] hover:text-[#F8FAFC] cursor-pointer"
                            title={`Edit ${leg.title}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {legs.length > 1 && (
                            <button
                              type="button"
                              onClick={() => onDeleteLeg(leg.id)}
                              className="p-1.5 text-[#64748B] hover:text-[#F43F5E] cursor-pointer"
                              title={`Remove ${leg.title}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
                      <span className="text-[#F8FAFC]">{formatEatRange(leg.startIso, leg.endIso)}</span>
                      {leg.gateCloseTimeEat && (
                        <>
                          <span className="text-[#64748B]">·</span>
                          <span className="text-[#FBBF24]">Gate Cutoff {leg.gateCloseTimeEat} EAT</span>
                        </>
                      )}
                      {leg.minTransferBufferMins > 0 && (
                        <>
                          <span className="text-[#64748B]">·</span>
                          <span>Min Buffer {leg.minTransferBufferMins}m</span>
                        </>
                      )}
                    </div>
                    <div className="text-xs text-[#94A3B8] tabular-nums">
                      {leg.paxCount} pax
                      {leg.roomsRequested > 0 ? ` · ${leg.roomsRequested} ${leg.roomType}` : ''}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Conflict Violations & Current State vs Proposed Resolution Diff */}
          <div className="px-6 py-5 border-t border-white/[0.08] bg-[#0D1017] space-y-5">
            {status === 'DRAFT' && !isVerifying ? (
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#94A3B8]">
                <span>
                  Click <strong className="text-[#F8FAFC]">Run Verification</strong> to send these
                  legs to the external FastAPI verifier (<code className="font-mono">POST /verify</code>).
                </span>
                <span className="font-mono text-[11px] text-[#64748B]">No local mock fallback</span>
              </div>
            ) : violations.length === 0 && !isVerifying ? (
              <div className="p-4 bg-[#10B981]/10 border border-[#10B981]/30 rounded-lg flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#10B981] shrink-0" />
                <div className={`${presentationFocus ? 'text-sm' : 'text-xs'} text-[#F8FAFC]`}>
                  <strong className="font-semibold text-[#10B981]">Verification Passed:</strong> Zero
                  constraint violations detected by the external backend. All holds confirmed.
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-[#94A3B8] tracking-wide">
                    Detected Constraint Violations ({violations.length})
                  </h3>
                  <div className="space-y-2.5">
                    {violations.map((v) => (
                      <div
                        key={v.id}
                        className="p-4 bg-[#161B26] border border-[#F43F5E]/30 rounded-lg flex items-start justify-between gap-4"
                      >
                        <div className="flex items-start gap-3">
                          <ShieldAlert className="w-4 h-4 text-[#F43F5E] shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <div className="text-[11px] font-mono text-[#F43F5E]">{v.ruleCode}</div>
                            <div className={`${presentationFocus ? 'text-sm' : 'text-xs'} font-semibold text-[#F8FAFC]`}>
                              {v.message}
                            </div>
                            <div className="text-[11px] font-mono text-[#94A3B8]">
                              {v.deterministicProof}
                            </div>
                          </div>
                        </div>
                        <span className="text-[11px] font-mono font-semibold text-[#F43F5E] whitespace-nowrap shrink-0">
                          {v.severity}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {orderedProposals.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-[#94A3B8] tracking-wide">
                        Current State vs. Proposed Resolution
                      </h3>
                      <span className="text-[11px] font-mono text-[#64748B]">
                        Mode: {verificationMode === 'model_assisted' ? 'Model-Assisted' : 'Rule-Only'}
                      </span>
                    </div>

                    {modelRanking && (
                      <div className="p-3.5 bg-[#161B26] border border-white/[0.08] rounded-md space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-1.5 font-semibold text-[#F8FAFC]">
                            <Sparkles className="w-3.5 h-3.5 text-[#FBBF24]" />
                            Gemini Structured Recovery Ranking
                          </div>
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] tabular-nums">
                            <span
                              className={`px-2 py-0.5 border rounded ${
                                rankingStatusAppearance(modelRanking.modelRankingStatus).classes
                              }`}
                            >
                              {rankingStatusAppearance(modelRanking.modelRankingStatus).label}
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
                              <span className="text-[#38BDF8]">{modelRanking.rankingLatencyMs} ms</span>
                            )}
                          </div>
                        </div>
                        <p className="text-[#94A3B8] leading-relaxed">
                          {modelRanking.tradeoffRationale}
                        </p>
                        {modelRanking.rankedOptionIds.length > 0 && (
                          <div className="text-[11px] font-mono text-[#94A3B8]">
                            Ranked Order:{' '}
                            <span className="text-[#F8FAFC]">
                              {modelRanking.rankedOptionIds.join(' -> ')}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {orderedProposals.map((prop, propIdx) => {
                      const currentLeg = legs.find((l) => l.id === prop.targetLegId);
                      const isRecommended =
                        modelRanking?.modelRankingStatus === 'APPLIED' &&
                        modelRanking.recommendedProposalId === prop.id;
                      const deltaStr =
                        prop.costDeltaUsd === 0
                          ? '$0 Delta'
                          : `${prop.costDeltaUsd > 0 ? '+' : '-'}$${Math.abs(prop.costDeltaUsd).toLocaleString()} USD`;
                      return (
                        <div
                          key={prop.id}
                          className={`bg-[#11151E] border rounded-lg p-4 space-y-3 ${
                            isRecommended ? 'border-[#10B981]/45' : 'border-white/[0.08]'
                          }`}
                        >
                          {isRecommended && (
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-mono font-semibold text-[#10B981] bg-[#10B981]/15 border border-[#10B981]/30 px-2 py-0.5 rounded">
                                #1 Recommended (Rank #{propIdx + 1})
                              </span>
                              <span className="font-mono text-[#64748B]">{prop.id}</span>
                            </div>
                          )}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="p-3.5 bg-[#F43F5E]/[0.06] border border-[#F43F5E]/25 rounded-md space-y-1.5">
                              <div className="text-[11px] font-semibold text-[#F43F5E]">
                                Current State ({currentLeg?.holdStatus ?? 'ROLLED_BACK'})
                              </div>
                              <div className="text-sm font-semibold text-[#F8FAFC]">
                                {currentLeg?.title ?? prop.targetLegId}
                              </div>
                              <div className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                                {currentLeg
                                  ? formatEatRange(currentLeg.startIso, currentLeg.endIso)
                                  : 'N/A'}
                              </div>
                              <div className="text-xs text-[#94A3B8] font-mono tabular-nums">
                                Rate: ${currentLeg?.totalRateUsd.toLocaleString() ?? '0'} USD
                              </div>
                            </div>

                            <div className="p-3.5 bg-[#10B981]/[0.07] border border-[#10B981]/30 rounded-md space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-[#10B981] inline-flex items-center gap-1">
                                  Proposed Resolution
                                  <ArrowRight className="w-3 h-3" />
                                </span>
                                <span className="font-mono text-[11px] font-semibold text-[#FBBF24] tabular-nums">
                                  {deltaStr}
                                </span>
                              </div>
                              <div className="text-sm font-semibold text-[#F8FAFC]">
                                {prop.proposedTitle}
                              </div>
                              <div className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                                {formatEatRange(prop.proposedStartIso, prop.proposedEndIso)}
                              </div>
                              <div className="text-xs font-mono text-[#10B981]">
                                Supplier {prop.proposedSupplierId}
                              </div>
                            </div>
                          </div>

                          <p className={`${presentationFocus ? 'text-sm' : 'text-xs'} text-[#94A3B8] leading-relaxed`}>
                            {prop.rationale}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Optional Server-Side Gemini Executive Briefing Enrichment */}
            {status !== 'DRAFT' && (
              <div className="pt-4 border-t border-white/[0.08] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#FBBF24]" />
                      Server-Side Gemini Executive Briefing Enrichment (Optional)
                    </div>
                    <p className="text-[11px] text-[#64748B]">
                      Uses server-side <code className="font-mono">@google/genai</code> to synthesize boardroom narrative from the verified external backend output.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onGenerateExecutiveSummary}
                    disabled={isGeneratingSummary}
                    className="h-8 px-3 text-xs font-medium text-[#F8FAFC] bg-[#161B26] hover:bg-white/10 border border-white/15 rounded-md inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#FBBF24]" />
                    {isGeneratingSummary ? 'Generating Brief...' : 'Enrich Executive Brief'}
                  </button>
                </div>

                {summaryError && (
                  <div className="p-3 bg-[#F43F5E]/10 border border-[#F43F5E]/30 rounded-md text-xs text-[#F43F5E] flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{summaryError}</span>
                  </div>
                )}

                {executiveSummary && (
                  <div className="p-4 exec-inset rounded-lg space-y-2 text-xs">
                    <div className="font-semibold text-[#F8FAFC] text-sm">
                      {executiveSummary.headline}
                    </div>
                    <p className="text-[#94A3B8] leading-relaxed">{executiveSummary.executiveBrief}</p>
                    <div className="pt-1 text-[#FBBF24] font-medium">
                      Recommended Action: {executiveSummary.recommendedAction}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Right Zone (Governance — Human-in-the-Loop Approval & Rollback) */}
        <aside className="lg:col-span-4 exec-card rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#F8FAFC] tracking-tight leading-snug">
                Human-in-the-Loop Sign-Off
              </h2>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                Approval &amp; rollback governance before supplier changes
              </p>
            </div>
            {status === 'VERIFIED' && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#10B981] shrink-0">
                <ShieldCheck className="w-4 h-4" />
                Signed Off
              </span>
            )}
          </div>

          <div className="p-5 space-y-5">
            <div className="p-3.5 bg-[#161B26] border border-white/[0.08] rounded-md space-y-2 text-xs">
              <div className="font-semibold text-[#F8FAFC]">Why Human Sign-Off Is Required</div>
              <ul className="space-y-1.5 text-[#94A3B8]">
                <li className="flex items-start gap-2">
                  <span className="text-[#10B981] font-mono">01.</span>
                  <span>Compensating rollbacks pause downstream legs immediately so partial bookings never strand guests.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-[#FBBF24] font-mono">02.</span>
                  <span>Supplier substitutions, tariff deltas, and gate changes require an operator audit note.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-[#38BDF8] font-mono">03.</span>
                  <span>Approving a resolution re-runs <code className="font-mono text-[#F8FAFC]">POST /verify</code> on the external backend before confirming.</span>
                </li>
              </ul>
            </div>

            {orderedProposals.length === 0 ? (
              <div className="p-5 border border-dashed border-white/10 rounded-md text-center text-xs text-[#94A3B8] space-y-1.5">
                {status === 'VERIFIED' ? (
                  <>
                    <div className="font-semibold text-[#10B981]">No Escalation Required</div>
                    <p>External verifier confirmed zero constraint breaches.</p>
                  </>
                ) : (
                  <>
                    <div className="font-semibold text-[#F8FAFC]">Awaiting Verification Run</div>
                    <p>HITL proposals from the external backend appear here when conflicts are flagged.</p>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {orderedProposals.map((prop) => {
                  const currentNote = notesByProposal[prop.id] ?? '';
                  const noteErr = noteErrors[prop.id];
                  const isRecommended =
                    modelRanking?.modelRankingStatus === 'APPLIED' &&
                    modelRanking.recommendedProposalId === prop.id;
                  const costDeltaStr =
                    prop.costDeltaUsd === 0
                      ? '$0 USD'
                      : `${prop.costDeltaUsd > 0 ? '+' : '-'}$${Math.abs(prop.costDeltaUsd).toLocaleString()} USD`;

                  return (
                    <div
                      key={prop.id}
                      className={`bg-[#161B26] border rounded-lg p-4 space-y-3 ${
                        isRecommended ? 'border-[#10B981]/40' : 'border-white/[0.08]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-[#64748B] tabular-nums">
                            <span>
                              {prop.id} · Delta {costDeltaStr}
                            </span>
                            {isRecommended && (
                              <span className="text-[10px] font-semibold text-[#10B981] bg-[#10B981]/15 border border-[#10B981]/30 px-1.5 py-0.5 rounded">
                                #1 Recommended
                              </span>
                            )}
                          </div>
                          <h3 className="text-sm font-semibold text-[#F8FAFC] mt-0.5">
                            {prop.proposedTitle}
                          </h3>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-medium px-2 py-0.5 border rounded whitespace-nowrap shrink-0 ${
                            prop.status === 'APPROVED' || prop.status === 'OVERRIDDEN'
                              ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30'
                              : prop.status === 'REJECTED'
                                ? 'bg-[#F43F5E]/15 text-[#F43F5E] border-[#F43F5E]/30'
                                : 'bg-[#F59E0B]/15 text-[#FBBF24] border-[#F59E0B]/30'
                          }`}
                        >
                          {prop.status}
                        </span>
                      </div>

                      {prop.operatorNote && (
                        <div className="p-2.5 bg-[#11151E] border border-white/[0.08] rounded text-xs text-[#94A3B8]">
                          <span className="font-semibold text-[#F8FAFC]">Operator Note: </span>
                          {prop.operatorNote}
                        </div>
                      )}

                      {prop.status === 'PENDING_OPERATOR' && (
                        <div className="space-y-3 pt-1">
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <label htmlFor={`exec-note-${prop.id}`} className="text-[11px] font-medium text-[#F8FAFC]">
                                Operator Approval / Override Note
                              </label>
                              <button
                                type="button"
                                onClick={() =>
                                  setNotesByProposal((prev) => ({
                                    ...prev,
                                    [prop.id]:
                                      'Approved alternative supplier & schedule delta after guest sign-off.',
                                  }))
                                }
                                className="text-[11px] text-[#FBBF24] hover:text-[#F8FAFC] underline cursor-pointer"
                              >
                                Insert standard note
                              </button>
                            </div>
                            <input
                              id={`exec-note-${prop.id}`}
                              type="text"
                              placeholder="Enter operator audit note..."
                              value={currentNote}
                              onChange={(e) => {
                                setNotesByProposal((prev) => ({
                                  ...prev,
                                  [prop.id]: e.target.value,
                                }));
                                if (noteErr) setNoteErrors((prev) => ({ ...prev, [prop.id]: '' }));
                              }}
                              className="w-full px-3 py-2 text-xs bg-[#090B10] border border-white/10 text-[#F8FAFC] placeholder:text-[#64748B] rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]"
                            />
                            {noteErr && <p className="text-[11px] text-[#F43F5E] mt-1">{noteErr}</p>}
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={isSubmittingHitl}
                              onClick={() => submitDecision(prop.id, 'APPROVED')}
                              className="px-3 py-2 text-xs font-semibold text-[#090B10] bg-[#10B981] hover:bg-emerald-400 disabled:opacity-50 rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Approve Resolution
                            </button>
                            <button
                              type="button"
                              disabled={isSubmittingHitl}
                              onClick={() => submitDecision(prop.id, 'REJECTED')}
                              className="px-3 py-2 text-xs font-medium text-[#F43F5E] bg-[#F43F5E]/10 hover:bg-[#F43F5E]/20 border border-[#F43F5E]/30 disabled:opacity-50 rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <X className="w-3.5 h-3.5" />
                              Hold / Reject
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Rollback to Snapshot */}
            {snapshots.length > 0 && (
              <div className="pt-4 border-t border-white/[0.08] space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-[#38BDF8]" />
                    Rollback to Snapshot
                  </h3>
                  <span className="text-[11px] font-mono text-[#64748B] tabular-nums">
                    {snapshots.length} saved
                  </span>
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {snapshots.map((snap) => (
                    <div
                      key={snap.snapshotId}
                      className="flex items-center justify-between gap-2 px-3 py-2 bg-[#161B26] border border-white/[0.08] rounded-md text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[#F8FAFC] truncate">{snap.label}</div>
                        <div className="text-[11px] font-mono text-[#64748B] tabular-nums">
                          {snap.timestampIso.slice(11, 19)} UTC · {snap.status}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRestoreSnapshot(snap.snapshotId)}
                        className="px-2.5 py-1 text-[11px] font-medium text-[#F8FAFC] bg-[#11151E] hover:bg-white/10 border border-white/10 rounded shrink-0 cursor-pointer"
                      >
                        Rollback
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Immutable Decision Log */}
            <div className="pt-4 border-t border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#F8FAFC]">Immutable Decision Log</h3>
                <span className="text-[11px] font-mono text-[#64748B] tabular-nums">
                  {decisionLogs.length} entry(s)
                </span>
              </div>
              {decisionLogs.length === 0 ? (
                <p className="text-[11px] text-[#64748B]">
                  No operator approvals or holds recorded for this run yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {decisionLogs.map((log) => (
                    <div
                      key={`${log.stepIndex}-${log.timestampIso}`}
                      className="p-2.5 bg-[#161B26] border border-white/[0.08] rounded text-[11px] space-y-1"
                    >
                      <div className="flex items-center justify-between font-mono text-[#64748B] tabular-nums">
                        <span>{log.stateTransition}</span>
                        <span>{log.timestampIso.slice(11, 19)} UTC</span>
                      </div>
                      <p className="text-[#94A3B8] leading-relaxed">{log.action}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Shareable Client Quote & Notifications */}
            {!presentationFocus && (onPublishShareableQuote || onSendNotification) && (
              <div className="pt-4 border-t border-white/[0.08] space-y-3 text-xs">
                <div className="font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[#10B981]" />
                  Client Quote &amp; Alert Dispatch
                </div>

                {onPublishShareableQuote && (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={clientLabelInput}
                        onChange={(e) => setClientLabelInput(e.target.value)}
                        placeholder="Client party label"
                        className="flex-1 px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded text-xs"
                      />
                      <button
                        type="button"
                        disabled={publishingQuote}
                        onClick={async () => {
                          setPublishingQuote(true);
                          try {
                            const created = await onPublishShareableQuote(clientLabelInput);
                            if (created) setPublishedQuote(created);
                          } finally {
                            setPublishingQuote(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded bg-[#10B981] hover:bg-emerald-400 text-[#090B10] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        {publishingQuote ? 'Publishing...' : 'Publish Quote'}
                      </button>
                    </div>
                    {publishedQuote && (
                      <div className="p-2.5 bg-[#10B981]/10 border border-[#10B981]/30 rounded flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-[#10B981] truncate">
                          {publishedQuote.quoteId}
                        </span>
                        {onOpenQuotePreview && (
                          <button
                            type="button"
                            onClick={() => onOpenQuotePreview(publishedQuote)}
                            className="text-[#F8FAFC] underline cursor-pointer shrink-0"
                          >
                            Open Client View
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {onSendNotification && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="email"
                        value={notifyEmailInput}
                        onChange={(e) => setNotifyEmailInput(e.target.value)}
                        placeholder="Email (Resend)"
                        className="px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded text-[11px]"
                      />
                      <input
                        type="text"
                        value={notifyPhoneInput}
                        onChange={(e) => setNotifyPhoneInput(e.target.value)}
                        placeholder="WhatsApp (+254...)"
                        className="px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded font-mono text-[11px]"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={sendingNotify}
                      onClick={async () => {
                        setSendingNotify(true);
                        try {
                          const evType: NotificationEventType =
                            status === 'VERIFIED'
                              ? 'VERIFIED_SIGNOFF'
                              : violations.length > 0
                                ? 'CONFLICT_DETECTED'
                                : 'QUOTE_ISSUED';
                          const quoteUrl = publishedQuote
                            ? `${window.location.origin}${window.location.pathname}?quote=${encodeURIComponent(publishedQuote.quoteId)}`
                            : undefined;
                          const out = await onSendNotification({
                            eventType: evType,
                            recipientEmail: notifyEmailInput.trim() || undefined,
                            recipientPhone: notifyPhoneInput.trim() || undefined,
                            quoteUrl,
                          });
                          if (out) setLastNotifyResult(out);
                        } finally {
                          setSendingNotify(false);
                        }
                      }}
                      className="w-full py-1.5 rounded bg-[#161B26] hover:bg-white/10 border border-white/10 text-[#F8FAFC] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Mail className="w-3.5 h-3.5 text-[#38BDF8]" />
                      {sendingNotify ? 'Sending Alert...' : 'Notify Client / Ops'}
                    </button>
                    {lastNotifyResult && (
                      <div className="p-2 bg-[#161B26] border border-white/[0.08] rounded text-[10px] font-mono text-[#94A3B8] space-y-0.5">
                        <div>Email: {lastNotifyResult.channels.email.status}</div>
                        <div>WhatsApp: {lastNotifyResult.channels.whatsapp.status}</div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Export Audit Record */}
            <div className="pt-4 border-t border-white/[0.08] space-y-2.5">
              <div className="text-xs font-semibold text-[#F8FAFC]">Export Audit Record</div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={handleCopyBrief}
                  className="px-2.5 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] bg-[#161B26] border border-white/10 rounded-md inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copiedBrief ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      `safari-desk-brief-${runId}.md`,
                      buildAuditMarkdown({
                        runId,
                        status,
                        riskScore,
                        scenarioName,
                        legs,
                        violations,
                        proposals,
                      }),
                      'text/markdown'
                    )
                  }
                  className="px-2.5 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] bg-[#161B26] border border-white/10 rounded-md inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Markdown
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      `safari-desk-trace-${runId}.json`,
                      JSON.stringify(
                        { runId, status, riskScore, legs, violations, proposals, stepLogs },
                        null,
                        2
                      ),
                      'application/json'
                    )
                  }
                  className="px-2.5 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] bg-[#161B26] border border-white/10 rounded-md inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  JSON
                </button>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}
