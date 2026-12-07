import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { AdminGovernancePage } from './components/AdminGovernancePage';
import { AgentPipelineCenterPane, type TraceEvalTab } from './components/AgentPipelineCenterPane';
import { BackendStatusBanner } from './components/BackendStatusBanner';
import { BoardroomBriefView } from './components/BoardroomBriefView';
import { IntakeQuotesPage, ShareableQuoteView } from './components/IntakeQuotesPage';
import { RenderColabSetupPage, type SetupStepId } from './components/RenderColabSetupPage';
import { TopControlBar, type AppPage } from './components/TopControlBar';
import { useAuth } from './context/AuthContext';
import { DEFAULT_RULE_CONFIG, SUPPLIER_CATALOG } from './data/scenarios';
import {
  createShareableQuote,
  loadRuleConfig,
  loadShareableQuote,
  loadSuppliers,
  persistVerificationRun,
  recordDecisionLogBatch,
  updateTripRequestStatus,
} from './lib/firestoreStore';
import type {
  AgentStepLog,
  BackendHealthStatus,
  BookingStatus,
  ConstraintViolation,
  EvalSuiteResponse,
  ExecutiveSummaryResponse,
  HitlDecisionResponse,
  ItineraryLeg,
  NotificationChannelStatus,
  NotificationDispatchResult,
  NotificationEventType,
  PersistedVerificationRun,
  RecoveryRankingResult,
  ResolutionProposal,
  RuleConfig,
  RuleVsModelBenchmark,
  ScenarioPreset,
  SetupProbeResult,
  ShareableQuoteRecord,
  StateSnapshot,
  SupplierRecord,
  TripRequestRecord,
  VerificationMode,
  VerificationResponse,
} from './types/booking';

const INITIAL_HEALTH: BackendHealthStatus = {
  state: 'UNCONFIGURED',
  backendConfigured: false,
  geminiConfigured: false,
  latencyMs: null,
  httpStatus: null,
  checkedAtIso: new Date().toISOString(),
};

export default function App() {
  const { user, profile } = useAuth();
  const [scenarios, setScenarios] = useState<ScenarioPreset[]>([]);
  const [blueprintSuppliers, setBlueprintSuppliers] = useState<SupplierRecord[]>(SUPPLIER_CATALOG);
  const [firestoreSuppliers, setFirestoreSuppliers] = useState<SupplierRecord[]>([]);
  const [ruleConfig, setRuleConfig] = useState<RuleConfig>(DEFAULT_RULE_CONFIG);
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>('double-booked-mara');
  const [legs, setLegs] = useState<ItineraryLeg[]>([]);

  const [runId, setRunId] = useState<string>('RG-INIT');
  const [threadId, setThreadId] = useState<string | undefined>(undefined);
  const [orchestratorEngine, setOrchestratorEngine] = useState<string | undefined>(undefined);
  const [graphPath, setGraphPath] = useState<string[]>([]);
  const [checkpointPaused, setCheckpointPaused] = useState<boolean>(false);
  const [verificationMode, setVerificationMode] = useState<VerificationMode>('model_assisted');
  const [backendHealth, setBackendHealth] = useState<BackendHealthStatus>(INITIAL_HEALTH);
  const [backendLatencyMs, setBackendLatencyMs] = useState<number | null>(null);
  const [status, setStatus] = useState<BookingStatus>('DRAFT');
  const [riskScore, setRiskScore] = useState<number>(0);
  const [violations, setViolations] = useState<ConstraintViolation[]>([]);
  const [proposals, setProposals] = useState<ResolutionProposal[]>([]);
  const [stepLogs, setStepLogs] = useState<AgentStepLog[]>([]);
  const [snapshots, setSnapshots] = useState<StateSnapshot[]>([]);
  const [modelRanking, setModelRanking] = useState<RecoveryRankingResult | null>(null);

  const [apiError, setApiError] = useState<string | undefined>(undefined);
  const [evalError, setEvalError] = useState<string | undefined>(undefined);
  const [benchmarkError, setBenchmarkError] = useState<string | undefined>(undefined);
  const [executiveSummary, setExecutiveSummary] = useState<ExecutiveSummaryResponse | null>(null);
  const [isGeneratingSummary, setIsGeneratingSummary] = useState<boolean>(false);
  const [summaryError, setSummaryError] = useState<string | undefined>(undefined);

  const [activePage, setActivePage] = useState<AppPage>('executive');
  const [presentationFocus, setPresentationFocus] = useState<boolean>(true);
  const [traceEvalTab, setTraceEvalTab] = useState<TraceEvalTab>('pipeline');
  const [evalSuite, setEvalSuite] = useState<EvalSuiteResponse | null>(null);
  const [benchmark, setBenchmark] = useState<RuleVsModelBenchmark | null>(null);

  const [isCheckingHealth, setIsCheckingHealth] = useState<boolean>(false);
  const [isVerifying, setIsVerifying] = useState<boolean>(false);
  const [isRunningEvals, setIsRunningEvals] = useState<boolean>(false);
  const [isRunningBenchmark, setIsRunningBenchmark] = useState<boolean>(false);
  const [isSubmittingHitl, setIsSubmittingHitl] = useState<boolean>(false);

  const [setupSteps, setSetupSteps] = useState<Record<SetupStepId, SetupProbeResult | null>>({
    r1: null,
    r2: null,
    r3: null,
    c1: null,
    c2: null,
  });

  const [notificationStatus, setNotificationStatus] = useState<NotificationChannelStatus | null>(
    null
  );
  const [activeShareQuote, setActiveShareQuote] = useState<ShareableQuoteRecord | null>(null);
  const [loadingShareQuote, setLoadingShareQuote] = useState(false);
  const [shareQuoteError, setShareQuoteError] = useState<string | undefined>(undefined);
  const [customTitleOverride, setCustomTitleOverride] = useState<string | null>(null);
  const [customSummaryOverride, setCustomSummaryOverride] = useState<string | null>(null);

  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [speechProgressPct, setSpeechProgressPct] = useState<number>(0);
  const speechTimerRef = useRef<number | null>(null);

  const stopSpeech = useCallback(() => {
    if (speechTimerRef.current !== null) {
      window.clearInterval(speechTimerRef.current);
      speechTimerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setSpeechProgressPct(0);
  }, []);

  const speakText = useCallback(
    (text: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      stopSpeech();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 0.98;
      utterance.volume = 0.95;

      const totalChars = Math.max(1, text.length);
      const estimatedDurationMs = Math.max(3000, (text.split(/\s+/).length / 2.5) * 1000);
      const startedAt = Date.now();

      utterance.onstart = () => {
        setIsSpeaking(true);
        setSpeechProgressPct(5);
        speechTimerRef.current = window.setInterval(() => {
          const elapsed = Date.now() - startedAt;
          const pct = Math.min(95, (elapsed / estimatedDurationMs) * 100);
          setSpeechProgressPct((prev) => Math.max(prev, pct));
        }, 180);
      };

      utterance.onboundary = (ev) => {
        if (typeof ev.charIndex === 'number') {
          const pct = Math.min(98, Math.max(5, (ev.charIndex / totalChars) * 100));
          setSpeechProgressPct(pct);
        }
      };

      utterance.onend = () => stopSpeech();
      utterance.onerror = () => stopSpeech();
      window.speechSynthesis.speak(utterance);
    },
    [stopSpeech]
  );

  const refreshBackendHealth = useCallback(async () => {
    setIsCheckingHealth(true);
    try {
      const res = await fetch('/api/backend-health');
      if (res.ok) {
        const data = (await res.json()) as BackendHealthStatus;
        setBackendHealth(data);
      }
    } catch (err) {
      setBackendHealth((prev) => ({
        ...prev,
        state: 'OFFLINE',
        checkedAtIso: new Date().toISOString(),
        error: err instanceof Error ? err.message : 'Unable to reach Node proxy.',
      }));
    } finally {
      setIsCheckingHealth(false);
    }
  }, []);

  const refreshGovernanceData = useCallback(async () => {
    if (!user) {
      setFirestoreSuppliers([]);
      setRuleConfig(DEFAULT_RULE_CONFIG);
      return;
    }
    try {
      const [remoteSuppliers, remoteRules] = await Promise.all([
        loadSuppliers(),
        loadRuleConfig(),
      ]);
      setFirestoreSuppliers(remoteSuppliers);
      setRuleConfig(remoteRules);
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Unable to load Firestore governance settings.'
      );
    }
  }, [user]);

  useEffect(() => {
    void refreshGovernanceData();
  }, [refreshGovernanceData]);

  const firestoreOverrideIds = useMemo(
    () => new Set(firestoreSuppliers.map((s) => s.supplierId)),
    [firestoreSuppliers]
  );

  const suppliers = useMemo(() => {
    const byId = new Map<string, SupplierRecord>();
    for (const s of blueprintSuppliers) byId.set(s.supplierId, s);
    for (const s of firestoreSuppliers) byId.set(s.supplierId, s);
    return Array.from(byId.values());
  }, [blueprintSuppliers, firestoreSuppliers]);

  useEffect(() => {
    let mounted = true;
    const params = new URLSearchParams(window.location.search);
    const quoteParam = params.get('quote')?.trim();
    if (quoteParam) {
      setLoadingShareQuote(true);
      loadShareableQuote(quoteParam)
        .then((q) => {
          if (!mounted) return;
          if (!q) {
            setShareQuoteError(`Quote "${quoteParam}" was not found.`);
          } else {
            setActiveShareQuote(q);
          }
        })
        .catch((err) => {
          if (mounted) {
            setShareQuoteError(err instanceof Error ? err.message : 'Unable to load quote.');
          }
        })
        .finally(() => {
          if (mounted) setLoadingShareQuote(false);
        });
    }

    async function bootstrap() {
      try {
        const [healthRes, scenariosRes, notifRes] = await Promise.all([
          fetch('/api/backend-health'),
          fetch('/api/scenarios'),
          fetch('/api/notifications/status'),
        ]);
        if (healthRes.ok && mounted) {
          const healthData = (await healthRes.json()) as BackendHealthStatus;
          setBackendHealth(healthData);
          if (healthData.backendConfigured && healthData.state !== 'CONNECTED') {
            window.setTimeout(() => {
              if (mounted) void refreshBackendHealth();
            }, 1800);
          }
        }
        if (notifRes.ok && mounted) {
          setNotificationStatus((await notifRes.json()) as NotificationChannelStatus);
        }
        if (scenariosRes.ok && mounted) {
          const scenData = await scenariosRes.json();
          if (Array.isArray(scenData.scenarios) && scenData.scenarios.length > 0) {
            setScenarios(scenData.scenarios);
            setBlueprintSuppliers(scenData.suppliers ?? SUPPLIER_CATALOG);
            const first = scenData.scenarios[0] as ScenarioPreset;
            setSelectedScenarioId(first.id);
            setLegs(first.legs.map((l) => ({ ...l })));
          }
        }
      } catch (err) {
        if (mounted) {
          setApiError(err instanceof Error ? err.message : 'Failed to initialize workbench.');
        }
      }
    }
    void bootstrap();
    return () => {
      mounted = false;
      stopSpeech();
    };
  }, [stopSpeech, refreshBackendHealth]);

  const currentScenario = scenarios.find((s) => s.id === selectedScenarioId);

  const captureSnapshot = (
    label: string,
    snapState: {
      status: BookingStatus;
      riskScore: number;
      legs: ItineraryLeg[];
      violations: ConstraintViolation[];
      proposals: ResolutionProposal[];
      stepLogs: AgentStepLog[];
    }
  ) => {
    setSnapshots((prev) => [
      {
        snapshotId: `SNAP-${Date.now().toString(36).slice(-5).toUpperCase()}`,
        label,
        timestampIso: new Date().toISOString(),
        status: snapState.status,
        riskScore: snapState.riskScore,
        legs: snapState.legs.map((l) => ({ ...l })),
        violations: snapState.violations.map((v) => ({ ...v })),
        proposals: snapState.proposals.map((p) => ({ ...p })),
        stepLogs: [...snapState.stepLogs],
      },
      ...prev.slice(0, 9),
    ]);
  };

  const resetToScenario = (scenarioId: string) => {
    const found = scenarios.find((s) => s.id === scenarioId);
    if (!found) return;
    stopSpeech();
    setCustomTitleOverride(null);
    setCustomSummaryOverride(null);
    setSelectedScenarioId(scenarioId);
    setLegs(found.legs.map((l) => ({ ...l })));
    setStatus('DRAFT');
    setRiskScore(0);
    setBackendLatencyMs(null);
    setViolations([]);
    setProposals([]);
    setStepLogs([]);
    setSnapshots([]);
    setModelRanking(null);
    setBenchmark(null);
    setBenchmarkError(undefined);
    setApiError(undefined);
    setExecutiveSummary(null);
    setSummaryError(undefined);
    setRunId(`RG-${Date.now().toString(36).toUpperCase().slice(-6)}`);
    setThreadId(undefined);
    setOrchestratorEngine(undefined);
    setGraphPath([]);
    setCheckpointPaused(false);
  };

  const handleConvertRequestToItinerary = async (req: TripRequestRecord) => {
    const startBase = Date.parse(`${req.startDateIso}T09:00:00Z`) || Date.parse('2026-08-20T09:00:00Z');
    const regionsLower = req.targetRegions.toLowerCase();
    const matchedLodge =
      suppliers.find(
        (s) =>
          s.type === 'LODGE' &&
          regionsLower.split(/[&,]/).some((tok) => {
            const cleaned = tok.trim();
            return cleaned.length > 2 && (s.region.toLowerCase().includes(cleaned) || s.name.toLowerCase().includes(cleaned));
          })
      ) ??
      suppliers.find((s) => s.supplierId === 'SUP_MARA_GOVERNORS') ??
      suppliers.find((s) => s.type === 'LODGE') ??
      suppliers[0];

    const matchedFlight =
      suppliers.find((s) => s.type === 'FLIGHT') ?? {
        supplierId: 'AIR_AMBO_MIDDAY',
        name: 'Wilson -> Safari Airstrip Bush Flight',
        location: 'Nairobi Wilson -> Conservancy',
        rateUsd: 335,
        requiredDepositPct: 1.0,
      };

    const nextRunId = `RG-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const flightEndMs = startBase + 55 * 60 * 1000;
    const lodgeStartMs = startBase + 150 * 60 * 1000;
    const lodgeEndMs = lodgeStartMs + Math.max(1, req.nights) * 24 * 3600 * 1000 - 4 * 3600 * 1000;
    const lodgeRate = matchedLodge?.rateUsd ?? Math.round(req.budgetUsd * 0.75);
    const reqDepPct = matchedLodge?.requiredDepositPct ?? 0.5;

    const generatedLegs: ItineraryLeg[] = [
      {
        id: 'LEG-REQ-F1',
        day: 1,
        type: 'FLIGHT',
        title: matchedFlight.name,
        supplierId: matchedFlight.supplierId,
        location: matchedFlight.location,
        startIso: new Date(startBase).toISOString().slice(0, 19) + 'Z',
        endIso: new Date(flightEndMs).toISOString().slice(0, 19) + 'Z',
        paxCount: req.paxCount,
        roomsRequested: 0,
        roomType: 'NA',
        minTransferBufferMins: 0,
        totalRateUsd: Math.round((matchedFlight.rateUsd || 335) * req.paxCount),
        depositPaidUsd: Math.round((matchedFlight.rateUsd || 335) * req.paxCount),
        requiredDepositPct: 1.0,
        holdStatus: 'PENDING',
      },
      {
        id: 'LEG-REQ-L1',
        day: 1,
        type: 'LODGE',
        title: matchedLodge?.name ?? `${req.targetRegions} Safari Lodge`,
        supplierId: matchedLodge?.supplierId ?? 'SUP_MARA_GOVERNORS',
        location: matchedLodge?.location ?? req.targetRegions,
        startIso: new Date(lodgeStartMs).toISOString().slice(0, 19) + 'Z',
        endIso: new Date(lodgeEndMs).toISOString().slice(0, 19) + 'Z',
        paxCount: req.paxCount,
        roomsRequested: req.roomsRequested,
        roomType: 'TENT',
        minTransferBufferMins: 45,
        totalRateUsd: lodgeRate,
        depositPaidUsd: Math.round(lodgeRate * reqDepPct),
        requiredDepositPct: reqDepPct,
        holdStatus: 'PENDING',
      },
    ];

    await updateTripRequestStatus(req.requestId, 'CONVERTED', nextRunId);
    stopSpeech();
    setRunId(nextRunId);
    setLegs(generatedLegs);
    setStatus('DRAFT');
    setRiskScore(0);
    setBackendLatencyMs(null);
    setViolations([]);
    setProposals([]);
    setStepLogs([]);
    setSnapshots([]);
    setModelRanking(null);
    setThreadId(undefined);
    setOrchestratorEngine(undefined);
    setGraphPath([]);
    setCheckpointPaused(false);
    setCustomTitleOverride(`Client Request: ${req.clientName} (${req.targetRegions})`);
    setCustomSummaryOverride(
      `${req.paxCount} guest(s), ${req.roomsRequested} room(s), ${req.nights} night(s) starting ${req.startDateIso}. Budget $${req.budgetUsd.toLocaleString()}. ${req.specialNotes}`
    );
    setActivePage('executive');
  };

  const handlePublishShareableQuote = async (
    clientLabel: string
  ): Promise<ShareableQuoteRecord | null> => {
    if (!user) {
      setApiError('Sign in with Google to publish a shareable client quote in Cloud Firestore.');
      return null;
    }
    try {
      const created = await createShareableQuote({
        runId,
        ownerId: user.uid,
        clientLabel,
        title: customTitleOverride ?? currentScenario?.name ?? 'Custom Safari Itinerary',
        status,
        riskScore,
        legs,
        violationCount: violations.length,
      });
      return created;
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Unable to publish shareable client quote.'
      );
      return null;
    }
  };

  const handleSendNotification = async (params: {
    eventType: NotificationEventType;
    recipientEmail?: string;
    recipientPhone?: string;
    quoteUrl?: string;
  }): Promise<NotificationDispatchResult | null> => {
    try {
      const res = await fetch('/api/notifications/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...params,
          runId,
          scenarioName: customTitleOverride ?? currentScenario?.name ?? 'Safari Desk Itinerary',
          status,
          summaryText: `${legs.length} legs evaluated. Status ${status} (${violations.length} violation(s), Risk ${riskScore}/100).`,
        }),
      });
      return (await res.json()) as NotificationDispatchResult;
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Notification dispatch failed.');
      return null;
    }
  };

  const handleVerify = async () => {
    if (legs.length === 0) return;
    setIsVerifying(true);
    setApiError(undefined);
    setExecutiveSummary(null);
    setSummaryError(undefined);

    const nextRunId = `RG-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    setRunId(nextRunId);

    captureSnapshot('Pre-Verification Snapshot', {
      status,
      riskScore,
      legs,
      violations,
      proposals,
      stepLogs,
    });

    try {
      const res = await fetch('/api/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId: nextRunId,
          legs,
          verificationMode,
          ruleConfig,
          supplierOverrides: firestoreSuppliers,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setApiError(
          `${data.error ?? 'External verification failed.'}${data.httpStatus ? ` (HTTP ${data.httpStatus})` : ''}`
        );
        void refreshBackendHealth();
        return;
      }

      const payload = data as VerificationResponse;
      setStatus(payload.status);
      setRiskScore(payload.riskScore ?? 0);
      setBackendLatencyMs(payload.backendLatencyMs);
      setLegs(payload.legs);
      setViolations(payload.violations);
      setProposals(payload.proposals);
      setStepLogs(payload.stepLogs);
      setModelRanking(payload.modelRanking ?? null);
      setThreadId(payload.threadId);
      setOrchestratorEngine(payload.orchestratorEngine);
      setGraphPath(payload.graphPath ?? []);
      setCheckpointPaused(Boolean(payload.checkpointPaused));
      void refreshBackendHealth();

      captureSnapshot(
        payload.status === 'VERIFIED' ? 'Verified Clean State' : 'Conflict & HITL Escalation',
        {
          status: payload.status,
          riskScore: payload.riskScore ?? 0,
          legs: payload.legs,
          violations: payload.violations,
          proposals: payload.proposals,
          stepLogs: payload.stepLogs,
        }
      );

      if (user) {
        persistVerificationRun({
          runId: payload.runId,
          ownerId: user.uid,
          ownerEmail: profile?.email ?? user.email ?? `${user.uid}@user.local`,
          scenarioId: selectedScenarioId,
          scenarioName: currentScenario?.name ?? 'Custom Safari Itinerary',
          status: payload.status,
          riskScore: payload.riskScore ?? 0,
          backendLatencyMs: payload.backendLatencyMs ?? 0,
          legs: payload.legs,
          violations: payload.violations,
          proposals: payload.proposals,
          stepLogs: payload.stepLogs,
          threadId: payload.threadId,
          orchestratorEngine: payload.orchestratorEngine,
          graphPath: payload.graphPath,
          checkpointPaused: payload.checkpointPaused,
        }).catch((persistErr) => {
          setApiError(
            persistErr instanceof Error
              ? `Verification succeeded, but Firestore archive failed: ${persistErr.message}`
              : 'Verification succeeded, but Firestore archive failed.'
          );
        });
      }
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Network failure while reaching external verifier.'
      );
    } finally {
      setIsVerifying(false);
    }
  };

  const handleHitlDecision = async (
    proposalId: string,
    decision: 'APPROVED' | 'REJECTED' | 'OVERRIDDEN',
    operatorNote: string
  ) => {
    setIsSubmittingHitl(true);
    setApiError(undefined);
    const previousStatus = status;
    try {
      const res = await fetch('/api/hitl-decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId,
          ...(threadId ? { threadId } : {}),
          decision,
          proposalId,
          operatorNote,
          legs,
          proposals,
          stepLogs,
          violations,
          verificationMode,
          ruleConfig,
          supplierOverrides: firestoreSuppliers,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setApiError(data.error ?? 'Failed to record HITL decision.');
        return;
      }

      const payload = data as HitlDecisionResponse;
      setStatus(payload.status);
      setRiskScore(payload.riskScore ?? 0);
      if (payload.backendLatencyMs > 0) setBackendLatencyMs(payload.backendLatencyMs);
      setLegs(payload.legs);
      setViolations(payload.violations);
      setProposals(payload.proposals);
      setStepLogs(payload.stepLogs);
      if (payload.threadId) setThreadId(payload.threadId);
      if (payload.orchestratorEngine) setOrchestratorEngine(payload.orchestratorEngine);
      if (payload.graphPath) setGraphPath(payload.graphPath);
      setCheckpointPaused(Boolean(payload.checkpointPaused));

      captureSnapshot(
        decision === 'APPROVED' ? 'Post-Approval Re-Verification' : 'Operator Hold / Reject',
        {
          status: payload.status,
          riskScore: payload.riskScore ?? 0,
          legs: payload.legs,
          violations: payload.violations,
          proposals: payload.proposals,
          stepLogs: payload.stepLogs,
        }
      );

      if (user) {
        recordDecisionLogBatch({
          runId: payload.runId || runId,
          actorUid: user.uid,
          actorEmail: profile?.email ?? user.email ?? `${user.uid}@user.local`,
          scenarioId: selectedScenarioId,
          scenarioName: currentScenario?.name ?? 'Custom Safari Itinerary',
          decision,
          proposalId,
          operatorNote,
          previousStatus,
          nextStatus: payload.status,
          riskScore: payload.riskScore ?? 0,
          backendLatencyMs: payload.backendLatencyMs ?? 0,
          legs: payload.legs,
          violations: payload.violations,
          proposals: payload.proposals,
          stepLogs: payload.stepLogs,
          threadId: payload.threadId ?? threadId,
          orchestratorEngine: payload.orchestratorEngine ?? orchestratorEngine,
          graphPath: payload.graphPath ?? graphPath,
          checkpointPaused: Boolean(payload.checkpointPaused),
        }).catch((persistErr) => {
          setApiError(
            persistErr instanceof Error
              ? `HITL decision processed, but audit log write failed: ${persistErr.message}`
              : 'HITL decision processed, but audit log write failed.'
          );
        });
      }
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Network error during HITL sign-off.');
    } finally {
      setIsSubmittingHitl(false);
    }
  };

  const handleRestoreSnapshot = (snapshotId: string) => {
    const snap = snapshots.find((s) => s.snapshotId === snapshotId);
    if (!snap) return;
    setStatus(snap.status);
    setRiskScore(snap.riskScore);
    setLegs(snap.legs.map((l) => ({ ...l })));
    setViolations(snap.violations.map((v) => ({ ...v })));
    setProposals(snap.proposals.map((p) => ({ ...p })));
    setStepLogs([
      ...snap.stepLogs,
      {
        stepIndex: snap.stepLogs.length + 1,
        agentName: 'Operator Sign-Off',
        action: `Rolled back itinerary state to snapshot "${snap.label}".`,
        toolCalled: 'rollback_to_snapshot',
        stateTransition: `RESTORED -> ${snap.status}`,
        timestampIso: new Date().toISOString(),
        durationMs: 1,
        inputPayload: { snapshotId: snap.snapshotId },
        outputPayload: { restoredStatus: snap.status, riskScore: snap.riskScore },
      },
    ]);
  };

  const handleRunEvals = async () => {
    setIsRunningEvals(true);
    setEvalError(undefined);
    setActivePage('trace_evals');
    setTraceEvalTab('evals');
    try {
      const res = await fetch('/api/evals', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setEvalError(
          `${data.error ?? 'External /evals execution failed.'}${data.httpStatus ? ` (HTTP ${data.httpStatus})` : ''}`
        );
        void refreshBackendHealth();
        return;
      }
      setEvalSuite(data as EvalSuiteResponse);
      void refreshBackendHealth();
    } catch (err) {
      setEvalError(
        err instanceof Error ? err.message : 'Network error while reaching external /evals.'
      );
    } finally {
      setIsRunningEvals(false);
    }
  };

  const handleRunBenchmark = async () => {
    if (legs.length === 0) return;
    setIsRunningBenchmark(true);
    setBenchmarkError(undefined);
    setActivePage('trace_evals');
    setTraceEvalTab('benchmark');
    try {
      const res = await fetch('/api/benchmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          legs,
          scenarioId: selectedScenarioId,
          scenarioName: currentScenario?.name ?? 'Custom Safari Itinerary',
          ruleConfig,
          supplierOverrides: firestoreSuppliers,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBenchmarkError(
          `${data.error ?? 'External benchmark execution failed.'}${data.httpStatus ? ` (HTTP ${data.httpStatus})` : ''}`
        );
        void refreshBackendHealth();
        return;
      }
      setBenchmark(data as RuleVsModelBenchmark);
      void refreshBackendHealth();
    } catch (err) {
      setBenchmarkError(
        err instanceof Error ? err.message : 'Network error while running external benchmark.'
      );
    } finally {
      setIsRunningBenchmark(false);
    }
  };

  const handleGenerateExecutiveSummary = async () => {
    setIsGeneratingSummary(true);
    setSummaryError(undefined);
    try {
      const res = await fetch('/api/executive-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId,
          status,
          riskScore,
          scenarioName: currentScenario?.name ?? 'Custom Itinerary',
          legs,
          violations,
          proposals,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSummaryError(data.error ?? 'Unable to generate Gemini briefing summary.');
        return;
      }
      setExecutiveSummary(data as ExecutiveSummaryResponse);
    } catch (err) {
      setSummaryError(
        err instanceof Error ? err.message : 'Network failure while enriching brief.'
      );
    } finally {
      setIsGeneratingSummary(false);
    }
  };

  const handleToggleAudioBrief = () => {
    if (isSpeaking) {
      stopSpeech();
      return;
    }
    const exposed = legs
      .filter((l) => l.holdStatus === 'ROLLED_BACK')
      .reduce((sum, l) => sum + l.totalRateUsd, 0);

    const speechParts: string[] = [
      `Safari Desk executive brief for ${currentScenario?.name ?? 'selected itinerary'}.`,
      `Verification status is ${status}, with a risk score of ${riskScore} out of 100.`,
    ];
    if (violations.length === 0) {
      speechParts.push('Zero constraint violations detected.');
    } else {
      speechParts.push(
        `${violations.length} violation detected, protecting ${exposed} dollars via compensating rollbacks. ${violations[0].message}`
      );
      if (proposals.length > 0) {
        speechParts.push(
          `Recommended HITL resolution: ${proposals[0].proposedTitle}. ${proposals[0].rationale}`
        );
      }
    }
    speakText(speechParts.join(' '));
  };

  const handleDownloadEvalJson = () => {
    if (!evalSuite) return;
    const blob = new Blob([JSON.stringify(evalSuite, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `safari-desk-evals-${evalSuite.runId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const setupVerifiedCount = (Object.values(setupSteps) as Array<SetupProbeResult | null>).filter(
    (r) => r?.passed
  ).length;

  const jumpToSecretGuide = () => {
    setActivePage('setup');
    window.setTimeout(() => {
      document.getElementById('setup-step-r3')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  if (activeShareQuote || loadingShareQuote || shareQuoteError) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-[#090B10] text-[#F8FAFC]">
        <ShareableQuoteView
          quote={
            activeShareQuote ?? {
              quoteId: 'QT-LOAD',
              runId: 'RG-LOAD',
              ownerId: '',
              clientLabel: 'Guest',
              title: 'Safari Quote',
              status: 'DRAFT',
              riskScore: 0,
              totalRateUsd: 0,
              depositPaidUsd: 0,
              requiredDepositUsd: 0,
              violationCount: 0,
              legs: [],
            }
          }
          loading={loadingShareQuote}
          error={shareQuoteError}
          onExitQuoteView={() => {
            setActiveShareQuote(null);
            setShareQuoteError(undefined);
            const url = new URL(window.location.href);
            url.searchParams.delete('quote');
            window.history.replaceState({}, '', url.toString());
          }}
        />
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#090B10] text-[#F8FAFC]">
      <TopControlBar
        scenarios={scenarios}
        selectedScenarioId={selectedScenarioId}
        onSelectScenario={resetToScenario}
        verificationMode={verificationMode}
        onChangeVerificationMode={setVerificationMode}
        onVerify={handleVerify}
        onRunEvals={handleRunEvals}
        onCheckHealth={() => void refreshBackendHealth()}
        isVerifying={isVerifying}
        isRunningEvals={isRunningEvals}
        isCheckingHealth={isCheckingHealth}
        backendHealth={backendHealth}
        presentationFocus={presentationFocus}
        onTogglePresentationFocus={() => setPresentationFocus((v) => !v)}
        isSpeaking={isSpeaking}
        speechProgressPct={speechProgressPct}
        onToggleExecutiveBriefAudio={handleToggleAudioBrief}
        activePage={activePage}
        onChangePage={setActivePage}
        violationCount={violations.length}
        setupVerifiedCount={setupVerifiedCount}
      />

      <BackendStatusBanner
        health={backendHealth}
        presentationFocus={presentationFocus}
        onJumpToSecretGuide={jumpToSecretGuide}
      />

      {apiError && (
        <div className="max-w-[1600px] w-full mx-auto px-4 lg:px-8 pt-4">
          <div className="px-4 py-3 bg-[#F43F5E]/10 border border-[#F43F5E]/35 rounded-lg text-xs text-[#F43F5E] flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{apiError}</span>
            </div>
            <button
              type="button"
              onClick={() => setApiError(undefined)}
              className="underline font-medium cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {activePage === 'executive' && (
        <BoardroomBriefView
          runId={runId}
          backendHealth={backendHealth}
          backendLatencyMs={backendLatencyMs}
          status={status}
          riskScore={riskScore}
          verificationMode={verificationMode}
          modelRanking={modelRanking}
          legs={legs}
          suppliers={suppliers}
          violations={violations}
          proposals={proposals}
          stepLogs={stepLogs}
          snapshots={snapshots}
          scenarioName={customTitleOverride ?? currentScenario?.name ?? 'Custom Safari Itinerary'}
          scenarioSummary={
            customSummaryOverride ??
            currentScenario?.summary ??
            'Custom safari itinerary prepared for external FastAPI verification.'
          }
          presentationFocus={presentationFocus}
          isVerifying={isVerifying}
          isSubmittingHitl={isSubmittingHitl}
          executiveSummary={executiveSummary}
          isGeneratingSummary={isGeneratingSummary}
          summaryError={summaryError}
          onGenerateExecutiveSummary={handleGenerateExecutiveSummary}
          onOpenTracePage={() => {
            setActivePage('trace_evals');
            setTraceEvalTab('pipeline');
          }}
          onUpdateLeg={(updated) => {
            setLegs((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
            setStatus('DRAFT');
            setModelRanking(null);
          }}
          onAddLeg={(newLeg) => {
            setLegs((prev) => [...prev, newLeg]);
            setStatus('DRAFT');
            setModelRanking(null);
          }}
          onDeleteLeg={(legId) => {
            setLegs((prev) => prev.filter((l) => l.id !== legId));
            setStatus('DRAFT');
            setModelRanking(null);
          }}
          onResetScenario={() => resetToScenario(selectedScenarioId)}
          onDecision={handleHitlDecision}
          onRestoreSnapshot={handleRestoreSnapshot}
          onPublishShareableQuote={handlePublishShareableQuote}
          onOpenQuotePreview={(q) => setActiveShareQuote(q)}
          onSendNotification={handleSendNotification}
        />
      )}

      {activePage === 'intake' && (
        <IntakeQuotesPage
          onConvertRequestToItinerary={handleConvertRequestToItinerary}
          onOpenQuotePreview={(q) => setActiveShareQuote(q)}
          notificationStatus={notificationStatus}
        />
      )}

      {activePage === 'setup' && (
        <RenderColabSetupPage
          backendHealth={backendHealth}
          onRefreshBackendHealth={() => void refreshBackendHealth()}
          stepResults={setupSteps}
          onUpdateStepResult={(step, result) =>
            setSetupSteps((prev) => ({ ...prev, [step]: result }))
          }
        />
      )}

      {activePage === 'trace_evals' && (
        <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 lg:px-8 py-6">
          <AgentPipelineCenterPane
            status={status}
            runId={runId}
            riskScore={riskScore}
            backendHealth={backendHealth}
            violations={violations}
            stepLogs={stepLogs}
            modelRanking={modelRanking}
            orchestratorEngine={orchestratorEngine}
            threadId={threadId}
            graphPath={graphPath}
            checkpointPaused={checkpointPaused}
            evalSuite={evalSuite}
            evalError={evalError}
            benchmark={benchmark}
            benchmarkError={benchmarkError}
            activeTab={traceEvalTab}
            onChangeTab={setTraceEvalTab}
            isVerifying={isVerifying}
            isRunningEvals={isRunningEvals}
            isRunningBenchmark={isRunningBenchmark}
            onRunEvals={handleRunEvals}
            onRunBenchmark={() => void handleRunBenchmark()}
            onOpenSetupPage={() => setActivePage('setup')}
            onDownloadEvalJson={handleDownloadEvalJson}
          />
        </main>
      )}

      {activePage === 'admin' && (
        <AdminGovernancePage
          suppliers={suppliers}
          firestoreOverrideIds={firestoreOverrideIds}
          ruleConfig={ruleConfig}
          onRefreshGovernanceData={refreshGovernanceData}
          onRuleConfigSaved={(next) => setRuleConfig(next)}
          onLoadRunIntoBoardroom={(archivedRun: PersistedVerificationRun) => {
            setRunId(archivedRun.runId);
            if (scenarios.some((s) => s.id === archivedRun.scenarioId)) {
              setSelectedScenarioId(archivedRun.scenarioId);
            }
            setStatus(archivedRun.status);
            setRiskScore(archivedRun.riskScore);
            setBackendLatencyMs(archivedRun.backendLatencyMs);
            setLegs(archivedRun.legs);
            setViolations(archivedRun.violations);
            setProposals(archivedRun.proposals);
            setStepLogs(archivedRun.stepLogs);
            setModelRanking(null);
            setThreadId(archivedRun.threadId);
            setOrchestratorEngine(archivedRun.orchestratorEngine);
            setGraphPath(archivedRun.graphPath ?? []);
            setCheckpointPaused(Boolean(archivedRun.checkpointPaused));
            setApiError(undefined);
            setExecutiveSummary(null);
            setActivePage('executive');
          }}
        />
      )}
    </div>
  );
}
