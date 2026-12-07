export type LegType = 'FLIGHT' | 'TRANSFER' | 'LODGE' | 'PARK_ENTRY';

export type BookingStatus =
  | 'DRAFT'
  | 'VERIFYING_INVENTORY'
  | 'CONFLICT_DETECTED'
  | 'PROPOSING_RESOLUTION'
  | 'AWAITING_HITL'
  | 'VERIFIED'
  | 'ROLLED_BACK';

export type RoomType = 'SINGLE' | 'DOUBLE' | 'TRIPLE' | 'TENT' | 'NA';

export type HoldStatus = 'PENDING' | 'HELD' | 'CONFIRMED' | 'ROLLED_BACK';

export type RuleCode =
  | 'DATE_OVERLAP'
  | 'DOUBLE_BOOKED_SUPPLIER'
  | 'TRANSFER_BUFFER_BREACH'
  | 'PARK_GATE_CURFEW'
  | 'ROOM_CAPACITY_EXCEEDED'
  | 'DEPOSIT_SHORTFALL'
  | 'RATE_CUTOFF_DRIFT';

export interface ItineraryLeg {
  id: string;
  day: number;
  type: LegType;
  title: string;
  supplierId: string;
  location: string;
  startIso: string;
  endIso: string;
  paxCount: number;
  roomsRequested: number;
  roomType: RoomType;
  minTransferBufferMins: number;
  gateCloseTimeEat?: string;
  totalRateUsd: number;
  depositPaidUsd: number;
  requiredDepositPct: number;
  holdStatus: HoldStatus;
}

export interface ConstraintViolation {
  id: string;
  legIds: string[];
  ruleCode: RuleCode;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  deterministicProof: string;
  message: string;
}

export interface ResolutionProposal {
  id: string;
  violationId: string;
  targetLegId: string;
  proposedSupplierId: string;
  proposedTitle: string;
  proposedStartIso: string;
  proposedEndIso: string;
  costDeltaUsd: number;
  rationale: string;
  status: 'PENDING_OPERATOR' | 'APPROVED' | 'REJECTED' | 'OVERRIDDEN';
  operatorNote?: string;
}

export interface TokenTelemetry {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export type AgentRoleName =
  | 'Constraint & Leg Parser'
  | 'Supplier & Inventory Verifier'
  | 'Conflict & Risk Adjudicator'
  | 'Resolution & HITL Router'
  | 'Operator Sign-Off';

export interface AgentStepLog {
  stepIndex: number;
  agentName: AgentRoleName;
  action: string;
  toolCalled?: string;
  stateTransition: string;
  timestampIso: string;
  durationMs: number;
  inputPayload?: unknown;
  outputPayload?: unknown;
  tokens?: TokenTelemetry;
}

export type EvalOutcomeType =
  | 'CAUGHT_CONFLICT'
  | 'HITL_ESCALATION'
  | 'CLEAN_VERIFIED'
  | 'FALSE_POSITIVE'
  | 'SCHEMA_FAILURE';

export interface EvalCaseResult {
  caseId: string;
  title: string;
  category: string;
  expectedStatus: BookingStatus;
  actualStatus: BookingStatus;
  expectedRuleCode: string;
  detectedRuleCodes: string[];
  outcomeType: EvalOutcomeType;
  passed: boolean;
  latencyMs: number;
  notes: string;
}

export interface SupplierRecord {
  supplierId: string;
  name: string;
  type: LegType;
  region: string;
  location: string;
  availableRooms: number;
  maxPaxPerRoom: number;
  supportedRoomTypes: RoomType[];
  rateUsd: number;
  requiredDepositPct: number;
  gateCloseTimeEat?: string;
  cutoffWindowNote?: string;
  doubleBookedDates?: Array<{ startIso: string; endIso: string; conflictRef: string }>;
  doubleBookedStartIso?: string;
  doubleBookedEndIso?: string;
  doubleBookedRef?: string;
  active?: boolean;
  updatedByUid?: string;
  updatedAtIso?: string;
  notes: string;
}

export type UserRole = 'OPERATOR' | 'ADMIN';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAtIso?: string;
  updatedAtIso?: string;
}

export interface RuleConfig {
  configId: string;
  criticalWeight: number;
  highWeight: number;
  maxRiskScore: number;
  rateDriftThresholdPct: number;
  globalMinBufferOverrideMins: number;
  defaultGateCurfewEat: string;
  enforceDepositLock: boolean;
  enforceCurfewLock: boolean;
  autoRollbackOnConflict: boolean;
  updatedByUid?: string;
  updatedAtIso?: string;
}

export type DecisionActionType = 'APPROVED' | 'REJECTED' | 'OVERRIDDEN' | 'ROLLBACK_SNAPSHOT';

export interface DecisionLogEntry {
  logId: string;
  runId: string;
  actorUid: string;
  actorEmail: string;
  decision: DecisionActionType;
  proposalId: string;
  operatorNote: string;
  previousStatus: string;
  nextStatus: string;
  createdAtIso?: string;
}

export interface PersistedVerificationRun {
  runId: string;
  ownerId: string;
  ownerEmail: string;
  scenarioId: string;
  scenarioName: string;
  status: BookingStatus;
  riskScore: number;
  backendLatencyMs: number;
  violationCount: number;
  proposalCount: number;
  totalRateUsd: number;
  exposedUsd: number;
  legs: ItineraryLeg[];
  violations: ConstraintViolation[];
  proposals: ResolutionProposal[];
  stepLogs: AgentStepLog[];
  threadId?: string;
  orchestratorEngine?: string;
  graphPath?: string[];
  checkpointPaused?: boolean;
  createdAtIso?: string;
  updatedAtIso?: string;
}

export interface ScenarioPreset {
  id: string;
  name: string;
  summary: string;
  legs: ItineraryLeg[];
}

export type BackendConnectionState = 'UNCONFIGURED' | 'CONNECTED' | 'OFFLINE' | 'ERROR';

export interface BackendHealthStatus {
  state: BackendConnectionState;
  backendConfigured: boolean;
  backendHost?: string;
  geminiConfigured: boolean;
  latencyMs: number | null;
  httpStatus: number | null;
  checkedAtIso: string;
  error?: string;
  rawHealth?: unknown;
  deploySync?: {
    status: 'UP_TO_DATE' | 'OUTDATED_BACKEND' | 'UNKNOWN';
    engine?: string;
    version?: string;
    checkpointStore?: string;
    geminiNodeReady?: boolean;
    message: string;
  };
}

export interface StateSnapshot {
  snapshotId: string;
  label: string;
  timestampIso: string;
  status: BookingStatus;
  riskScore: number;
  legs: ItineraryLeg[];
  violations: ConstraintViolation[];
  proposals: ResolutionProposal[];
  stepLogs: AgentStepLog[];
}

export type VerificationMode = 'rule_only' | 'model_assisted';

export type ModelRankingStatus =
  | 'APPLIED'
  | 'NO_PROPOSALS'
  | 'UNCONFIGURED_KEY'
  | 'MODEL_ERROR'
  | 'NOT_REQUESTED';

export interface RecoveryRankingResult {
  recommendedProposalId: string | null;
  rankedOptionIds: string[];
  tradeoffRationale: string;
  confidenceScore: number;
  modelRankingStatus: ModelRankingStatus;
  modelName?: string;
  rankingLatencyMs?: number;
  error?: string;
}

export interface RuleVsModelBenchmark {
  runAtIso: string;
  scenarioId: string;
  scenarioName: string;
  ruleOnly: {
    status: BookingStatus;
    riskScore: number;
    backendLatencyMs: number;
    totalLatencyMs: number;
    topProposalId: string | null;
    topCostDeltaUsd: number | null;
    rankedOptionIds: string[];
    violationCodes: string[];
    rolledBackCount: number;
  };
  modelAssisted: {
    status: BookingStatus;
    riskScore: number;
    backendLatencyMs: number;
    rankingLatencyMs: number;
    totalLatencyMs: number;
    recommendedProposalId: string | null;
    topCostDeltaUsd: number | null;
    rankedOptionIds: string[];
    tradeoffRationale: string;
    confidenceScore: number | null;
    modelRankingStatus: ModelRankingStatus;
    modelName?: string;
    error?: string;
    violationCodes: string[];
    rolledBackCount: number;
  };
}

export interface VerificationResponse {
  runId: string;
  backendLatencyMs: number;
  status: BookingStatus;
  riskScore: number;
  legs: ItineraryLeg[];
  violations: ConstraintViolation[];
  proposals: ResolutionProposal[];
  stepLogs: AgentStepLog[];
  verificationMode?: VerificationMode;
  modelRanking?: RecoveryRankingResult;
  orchestratorEngine?: string;
  threadId?: string;
  graphPath?: string[];
  checkpointPaused?: boolean;
}

export interface HitlDecisionResponse {
  runId: string;
  backendLatencyMs: number;
  status: BookingStatus;
  riskScore: number;
  legs: ItineraryLeg[];
  violations: ConstraintViolation[];
  proposals: ResolutionProposal[];
  stepLogs: AgentStepLog[];
  orchestratorEngine?: string;
  threadId?: string;
  graphPath?: string[];
  checkpointPaused?: boolean;
}

export interface EvalSuiteResponse {
  runId: string;
  backendLatencyMs: number;
  totalCases: number;
  passedCases: number;
  passRatePct: number;
  meanLatencyMs: number;
  executedAtIso: string;
  cases: EvalCaseResult[];
}

export interface ExecutiveSummaryResponse {
  headline: string;
  executiveBrief: string;
  recommendedAction: string;
  generatedAtIso: string;
}

export interface SetupProbeResult {
  passed: boolean;
  checkedAtIso: string;
  httpStatus?: number | null;
  latencyMs?: number | null;
  summary: string;
  checks?: Array<{ label: string; ok: boolean; detail: string }>;
  rawPayload?: unknown;
  error?: string;
}

export interface SetupTemplatesResponse {
  mainPy: string;
  requirementsTxt: string;
  renderYaml: string;
  runtimeTxt?: string;
  dockerfile?: string;
  colabScript: string;
  sampleColabJson: string;
}

export type TripRequestStatus = 'NEW' | 'REVIEWING' | 'CONVERTED' | 'CANCELLED';

export interface TripRequestRecord {
  requestId: string;
  ownerId: string;
  ownerEmail: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  startDateIso: string;
  nights: number;
  paxCount: number;
  roomsRequested: number;
  budgetUsd: number;
  targetRegions: string;
  specialNotes: string;
  status: TripRequestStatus;
  convertedRunId?: string;
  createdAtIso?: string;
  updatedAtIso?: string;
}

export interface QuoteLegSummary {
  id: string;
  day: number;
  type: LegType;
  title: string;
  location: string;
  startIso: string;
  endIso: string;
  paxCount: number;
  roomsRequested: number;
  totalRateUsd: number;
  holdStatus: HoldStatus;
}

export interface ShareableQuoteRecord {
  quoteId: string;
  runId: string;
  ownerId: string;
  clientLabel: string;
  title: string;
  status: BookingStatus;
  riskScore: number;
  totalRateUsd: number;
  depositPaidUsd: number;
  requiredDepositUsd: number;
  violationCount: number;
  legs: QuoteLegSummary[];
  createdAtIso?: string;
  updatedAtIso?: string;
}

export type SupplierWebhookEventType =
  | 'ROOM_COUNT_CHANGED'
  | 'TARIFF_UPDATED'
  | 'RESERVATION_CANCELLED'
  | 'EXTERNAL_HOLD_PLACED'
  | 'GATE_CURFEW_CHANGED';

export interface SupplierWebhookEvent {
  eventId: string;
  supplierId: string;
  eventType: SupplierWebhookEventType;
  availableRooms?: number;
  rateUsd?: number;
  requiredDepositPct?: number;
  gateCloseTimeEat?: string;
  doubleBookedStartIso?: string;
  doubleBookedEndIso?: string;
  doubleBookedRef?: string;
  note: string;
  receivedAtIso: string;
  signatureVerified: boolean;
}

export type NotificationEventType =
  | 'CONFLICT_DETECTED'
  | 'QUOTE_ISSUED'
  | 'VERIFIED_SIGNOFF';

export type NotificationChannel = 'email' | 'whatsapp' | 'all';

export type NotificationDeliveryState =
  | 'SENT'
  | 'UNCONFIGURED_CHANNEL'
  | 'PROVIDER_ERROR'
  | 'SKIPPED';

export interface NotificationChannelOutcome {
  status: NotificationDeliveryState;
  detail: string;
  messageId?: string;
}

export interface NotificationDispatchResult {
  ok: boolean;
  eventType: NotificationEventType;
  sentAtIso: string;
  channels: {
    email: NotificationChannelOutcome;
    whatsapp: NotificationChannelOutcome;
  };
}

export interface NotificationChannelStatus {
  emailConfigured: boolean;
  whatsappConfigured: boolean;
  webhookSecretConfigured: boolean;
}
