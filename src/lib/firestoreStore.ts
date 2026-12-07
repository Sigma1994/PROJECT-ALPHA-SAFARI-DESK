import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_RULE_CONFIG, SUPPLIER_CATALOG } from '../data/scenarios';
import type {
  AgentStepLog,
  BookingStatus,
  ConstraintViolation,
  DecisionActionType,
  DecisionLogEntry,
  ItineraryLeg,
  PersistedVerificationRun,
  QuoteLegSummary,
  ResolutionProposal,
  RoomType,
  RuleConfig,
  ShareableQuoteRecord,
  SupplierRecord,
  TripRequestRecord,
  TripRequestStatus,
  UserProfile,
} from '../types/booking';
import { auth, db } from './firebase';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'davey.king254@gmail.com';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function timestampToIso(val: unknown): string | undefined {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return undefined;
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120) || `ID-${Date.now()}`;
}

export function defaultRoomTypesForLegType(type: SupplierRecord['type']): RoomType[] {
  return type === 'LODGE' ? ['TENT', 'DOUBLE'] : ['NA'];
}

export async function syncUserProfile(user: User): Promise<{
  profile: UserProfile;
  isAdmin: boolean;
}> {
  const userPath = `users/${user.uid}`;
  const adminPath = `admins/${user.uid}`;
  try {
    const [userSnap, adminSnap] = await Promise.all([
      getDoc(doc(db, 'users', user.uid)),
      getDoc(doc(db, 'admins', user.uid)),
    ]);

    const isBootstrapped =
      Boolean(user.emailVerified) &&
      user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
    const isAdmin = isBootstrapped || adminSnap.exists();
    const effectiveRole: UserProfile['role'] = isAdmin ? 'ADMIN' : 'OPERATOR';
    const safeEmail = (user.email ?? `${user.uid}@local.user`).slice(0, 200);
    const safeName = (user.displayName ?? safeEmail.split('@')[0] ?? 'Operator').slice(0, 120);

    if (!userSnap.exists()) {
      await setDoc(doc(db, 'users', user.uid), {
        uid: user.uid,
        email: safeEmail,
        displayName: safeName,
        role: isBootstrapped ? 'ADMIN' : 'OPERATOR',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        profile: {
          uid: user.uid,
          email: safeEmail,
          displayName: safeName,
          role: effectiveRole,
          createdAtIso: new Date().toISOString(),
          updatedAtIso: new Date().toISOString(),
        },
        isAdmin,
      };
    }

    const existingData = userSnap.data();
    if (isAdmin && existingData.role !== 'ADMIN') {
      await updateDoc(doc(db, 'users', user.uid), {
        displayName: safeName,
        email: safeEmail,
        role: 'ADMIN',
        updatedAt: serverTimestamp(),
      });
    } else if (existingData.displayName !== safeName || existingData.email !== safeEmail) {
      await updateDoc(doc(db, 'users', user.uid), {
        displayName: safeName,
        email: safeEmail,
        updatedAt: serverTimestamp(),
      });
    }

    return {
      profile: {
        uid: user.uid,
        email: safeEmail,
        displayName: safeName,
        role: effectiveRole,
        createdAtIso: timestampToIso(existingData.createdAt),
        updatedAtIso: timestampToIso(existingData.updatedAt),
      },
      isAdmin,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath || adminPath);
  }
}

export async function loadSuppliers(): Promise<SupplierRecord[]> {
  const path = 'suppliers';
  try {
    const snap = await getDocs(collection(db, path));
    if (snap.empty) {
      return [];
    }
    return snap.docs.map((d) => {
      const data = d.data();
      const catalogMatch = SUPPLIER_CATALOG.find((s) => s.supplierId === data.supplierId);
      const startIso = typeof data.doubleBookedStartIso === 'string' ? data.doubleBookedStartIso : undefined;
      const endIso = typeof data.doubleBookedEndIso === 'string' ? data.doubleBookedEndIso : undefined;
      const conflictRef = typeof data.doubleBookedRef === 'string' ? data.doubleBookedRef : undefined;

      return {
        supplierId: String(data.supplierId),
        name: String(data.name),
        type: data.type as SupplierRecord['type'],
        region: String(data.region ?? ''),
        location: String(data.location ?? ''),
        availableRooms: Number(data.availableRooms ?? 0),
        maxPaxPerRoom: Number(data.maxPaxPerRoom ?? 2),
        supportedRoomTypes: catalogMatch?.supportedRoomTypes ?? defaultRoomTypesForLegType(data.type),
        rateUsd: Number(data.rateUsd ?? 0),
        requiredDepositPct: Number(data.requiredDepositPct ?? 0.5),
        gateCloseTimeEat: typeof data.gateCloseTimeEat === 'string' ? data.gateCloseTimeEat : undefined,
        cutoffWindowNote: typeof data.cutoffWindowNote === 'string' ? data.cutoffWindowNote : undefined,
        doubleBookedStartIso: startIso,
        doubleBookedEndIso: endIso,
        doubleBookedRef: conflictRef,
        doubleBookedDates:
          startIso && endIso && conflictRef
            ? [{ startIso, endIso, conflictRef }]
            : undefined,
        active: typeof data.active === 'boolean' ? data.active : true,
        updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : undefined,
        updatedAtIso: timestampToIso(data.updatedAt),
        notes: String(data.notes ?? ''),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveSupplier(supplier: SupplierRecord, actorUid: string): Promise<void> {
  const safeId = sanitizeId(supplier.supplierId);
  const path = `suppliers/${safeId}`;
  try {
    const dbl = supplier.doubleBookedDates?.[0];
    const startIso = supplier.doubleBookedStartIso?.trim() || dbl?.startIso?.trim();
    const endIso = supplier.doubleBookedEndIso?.trim() || dbl?.endIso?.trim();
    const refStr = supplier.doubleBookedRef?.trim() || dbl?.conflictRef?.trim();

    const payload: Record<string, unknown> = {
      supplierId: safeId,
      name: supplier.name.trim().slice(0, 140),
      type: supplier.type,
      region: supplier.region.trim().slice(0, 80),
      location: supplier.location.trim().slice(0, 120),
      availableRooms: Math.max(0, Math.min(1000, Math.round(Number(supplier.availableRooms) || 0))),
      maxPaxPerRoom: Math.max(1, Math.min(100, Math.round(Number(supplier.maxPaxPerRoom) || 2))),
      rateUsd: Math.max(0, Math.min(1000000, Number(supplier.rateUsd) || 0)),
      requiredDepositPct: Math.max(0, Math.min(1, Number(supplier.requiredDepositPct) || 0)),
      notes: (supplier.notes || 'Managed supplier record.').trim().slice(0, 400),
      active: supplier.active !== false,
      updatedByUid: actorUid,
      updatedAt: serverTimestamp(),
    };

    if (supplier.gateCloseTimeEat?.trim()) {
      payload.gateCloseTimeEat = supplier.gateCloseTimeEat.trim().slice(0, 10);
    }
    if (supplier.cutoffWindowNote?.trim()) {
      payload.cutoffWindowNote = supplier.cutoffWindowNote.trim().slice(0, 300);
    }
    if (startIso && endIso && refStr) {
      payload.doubleBookedStartIso = startIso.slice(0, 40);
      payload.doubleBookedEndIso = endIso.slice(0, 40);
      payload.doubleBookedRef = refStr.slice(0, 40);
    }

    await setDoc(doc(db, 'suppliers', safeId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteSupplier(supplierId: string): Promise<void> {
  const safeId = sanitizeId(supplierId);
  const path = `suppliers/${safeId}`;
  try {
    await deleteDoc(doc(db, 'suppliers', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function seedDefaultSuppliers(
  defaults: SupplierRecord[],
  actorUid: string
): Promise<void> {
  const path = 'suppliers';
  try {
    const batch = writeBatch(db);
    for (const sup of defaults) {
      const safeId = sanitizeId(sup.supplierId);
      const payload: Record<string, unknown> = {
        supplierId: safeId,
        name: sup.name.trim().slice(0, 140),
        type: sup.type,
        region: sup.region.trim().slice(0, 80),
        location: sup.location.trim().slice(0, 120),
        availableRooms: Math.max(0, Math.min(1000, Math.round(sup.availableRooms))),
        maxPaxPerRoom: Math.max(1, Math.min(100, Math.round(sup.maxPaxPerRoom))),
        rateUsd: Math.max(0, Math.min(1000000, sup.rateUsd)),
        requiredDepositPct: Math.max(0, Math.min(1, sup.requiredDepositPct)),
        notes: sup.notes.trim().slice(0, 400),
        active: true,
        updatedByUid: actorUid,
        updatedAt: serverTimestamp(),
      };
      if (sup.gateCloseTimeEat?.trim()) {
        payload.gateCloseTimeEat = sup.gateCloseTimeEat.trim().slice(0, 10);
      }
      if (sup.cutoffWindowNote?.trim()) {
        payload.cutoffWindowNote = sup.cutoffWindowNote.trim().slice(0, 300);
      }
      if (sup.supplierId === 'SUP_MARA_RIVER') {
        payload.doubleBookedStartIso = '2026-08-10T10:00:00Z';
        payload.doubleBookedEndIso = '2026-08-12T07:00:00Z';
        payload.doubleBookedRef = 'EXT-HOLD-8821';
      }
      batch.set(doc(db, 'suppliers', safeId), payload);
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadRuleConfig(): Promise<RuleConfig> {
  const path = 'ruleConfigs/active';
  try {
    const snap = await getDoc(doc(db, 'ruleConfigs', 'active'));
    if (!snap.exists()) {
      return DEFAULT_RULE_CONFIG;
    }
    const d = snap.data();
    return {
      configId: 'active',
      criticalWeight: Number(d.criticalWeight ?? DEFAULT_RULE_CONFIG.criticalWeight),
      highWeight: Number(d.highWeight ?? DEFAULT_RULE_CONFIG.highWeight),
      maxRiskScore: Number(d.maxRiskScore ?? DEFAULT_RULE_CONFIG.maxRiskScore),
      rateDriftThresholdPct: Number(
        d.rateDriftThresholdPct ?? DEFAULT_RULE_CONFIG.rateDriftThresholdPct
      ),
      globalMinBufferOverrideMins: Number(
        d.globalMinBufferOverrideMins ?? DEFAULT_RULE_CONFIG.globalMinBufferOverrideMins
      ),
      defaultGateCurfewEat: String(
        d.defaultGateCurfewEat ?? DEFAULT_RULE_CONFIG.defaultGateCurfewEat
      ),
      enforceDepositLock: Boolean(
        d.enforceDepositLock ?? DEFAULT_RULE_CONFIG.enforceDepositLock
      ),
      enforceCurfewLock: Boolean(
        d.enforceCurfewLock ?? DEFAULT_RULE_CONFIG.enforceCurfewLock
      ),
      autoRollbackOnConflict: Boolean(
        d.autoRollbackOnConflict ?? DEFAULT_RULE_CONFIG.autoRollbackOnConflict
      ),
      updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : undefined,
      updatedAtIso: timestampToIso(d.updatedAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveRuleConfig(config: RuleConfig, actorUid: string): Promise<void> {
  const path = 'ruleConfigs/active';
  try {
    await setDoc(doc(db, 'ruleConfigs', 'active'), {
      configId: 'active',
      criticalWeight: Math.max(1, Math.min(100, Math.round(config.criticalWeight))),
      highWeight: Math.max(1, Math.min(100, Math.round(config.highWeight))),
      maxRiskScore: Math.max(10, Math.min(100, Math.round(config.maxRiskScore))),
      rateDriftThresholdPct: Math.max(0, Math.min(100, Number(config.rateDriftThresholdPct))),
      globalMinBufferOverrideMins: Math.max(
        0,
        Math.min(480, Math.round(config.globalMinBufferOverrideMins))
      ),
      defaultGateCurfewEat: (config.defaultGateCurfewEat || '18:00').trim().slice(0, 10),
      enforceDepositLock: Boolean(config.enforceDepositLock),
      enforceCurfewLock: Boolean(config.enforceCurfewLock),
      autoRollbackOnConflict: Boolean(config.autoRollbackOnConflict),
      updatedByUid: actorUid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

function sanitizeRunArrays(params: {
  legs: ItineraryLeg[];
  violations: ConstraintViolation[];
  proposals: ResolutionProposal[];
  stepLogs: AgentStepLog[];
}) {
  return {
    legs: stripUndefinedDeep(params.legs.slice(0, 20)),
    violations: stripUndefinedDeep(params.violations.slice(0, 50)),
    proposals: stripUndefinedDeep(params.proposals.slice(0, 50)),
    stepLogs: stripUndefinedDeep(params.stepLogs.slice(0, 50)),
  };
}

export async function persistVerificationRun(params: {
  runId: string;
  ownerId: string;
  ownerEmail: string;
  scenarioId: string;
  scenarioName: string;
  status: BookingStatus;
  riskScore: number;
  backendLatencyMs: number;
  legs: ItineraryLeg[];
  violations: ConstraintViolation[];
  proposals: ResolutionProposal[];
  stepLogs: AgentStepLog[];
  threadId?: string;
  orchestratorEngine?: string;
  graphPath?: string[];
  checkpointPaused?: boolean;
}): Promise<void> {
  const safeRunId = sanitizeId(params.runId);
  const path = `verificationRuns/${safeRunId}`;
  try {
    const clean = sanitizeRunArrays(params);
    const totalRateUsd = clean.legs.reduce((sum, l) => sum + (Number(l.totalRateUsd) || 0), 0);
    const exposedUsd = clean.legs
      .filter((l) => l.holdStatus === 'ROLLED_BACK')
      .reduce((sum, l) => sum + (Number(l.totalRateUsd) || 0), 0);

    const ref = doc(db, 'verificationRuns', safeRunId);
    const existingSnap = await getDoc(ref);

    const clampedRisk = Math.max(0, Math.min(100, Number(params.riskScore) || 0));
    const clampedLatency = Math.max(0, Math.min(120000, Number(params.backendLatencyMs) || 0));
    const lgMeta = {
      ...(typeof params.threadId === 'string' && params.threadId.trim()
        ? { threadId: params.threadId.trim().slice(0, 128) }
        : {}),
      ...(typeof params.orchestratorEngine === 'string' && params.orchestratorEngine.trim()
        ? { orchestratorEngine: params.orchestratorEngine.trim().slice(0, 64) }
        : {}),
      ...(Array.isArray(params.graphPath)
        ? { graphPath: params.graphPath.slice(0, 40).map((n) => String(n).slice(0, 64)) }
        : {}),
      ...(typeof params.checkpointPaused === 'boolean'
        ? { checkpointPaused: params.checkpointPaused }
        : {}),
    };

    if (!existingSnap.exists()) {
      await setDoc(ref, {
        runId: safeRunId,
        ownerId: params.ownerId,
        ownerEmail: (params.ownerEmail || `${params.ownerId}@user.local`).slice(0, 200),
        scenarioId: params.scenarioId.slice(0, 80),
        scenarioName: params.scenarioName.slice(0, 140),
        status: params.status,
        riskScore: clampedRisk,
        backendLatencyMs: clampedLatency,
        violationCount: clean.violations.length,
        proposalCount: clean.proposals.length,
        totalRateUsd,
        exposedUsd,
        legs: clean.legs,
        violations: clean.violations,
        proposals: clean.proposals,
        stepLogs: clean.stepLogs,
        ...lgMeta,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        status: params.status,
        riskScore: clampedRisk,
        backendLatencyMs: clampedLatency,
        violationCount: clean.violations.length,
        proposalCount: clean.proposals.length,
        totalRateUsd,
        exposedUsd,
        legs: clean.legs,
        violations: clean.violations,
        proposals: clean.proposals,
        stepLogs: clean.stepLogs,
        ...lgMeta,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function recordDecisionLogBatch(params: {
  runId: string;
  actorUid: string;
  actorEmail: string;
  scenarioId: string;
  scenarioName: string;
  decision: DecisionActionType;
  proposalId: string;
  operatorNote: string;
  previousStatus: BookingStatus;
  nextStatus: BookingStatus;
  riskScore: number;
  backendLatencyMs: number;
  legs: ItineraryLeg[];
  violations: ConstraintViolation[];
  proposals: ResolutionProposal[];
  stepLogs: AgentStepLog[];
  threadId?: string;
  orchestratorEngine?: string;
  graphPath?: string[];
  checkpointPaused?: boolean;
}): Promise<void> {
  const safeRunId = sanitizeId(params.runId);
  const safeLogId = sanitizeId(`LOG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
  const runRef = doc(db, 'verificationRuns', safeRunId);
  const logRef = doc(db, 'verificationRuns', safeRunId, 'decisionLogs', safeLogId);
  const path = `verificationRuns/${safeRunId}/decisionLogs/${safeLogId}`;

  try {
    const runSnap = await getDoc(runRef);
    const clean = sanitizeRunArrays(params);
    const totalRateUsd = clean.legs.reduce((sum, l) => sum + (Number(l.totalRateUsd) || 0), 0);
    const exposedUsd = clean.legs
      .filter((l) => l.holdStatus === 'ROLLED_BACK')
      .reduce((sum, l) => sum + (Number(l.totalRateUsd) || 0), 0);
    const clampedRisk = Math.max(0, Math.min(100, Number(params.riskScore) || 0));
    const clampedLatency = Math.max(0, Math.min(120000, Number(params.backendLatencyMs) || 0));
    const safeEmail = (params.actorEmail || `${params.actorUid}@user.local`).slice(0, 200);
    const lgMeta = {
      ...(typeof params.threadId === 'string' && params.threadId.trim()
        ? { threadId: params.threadId.trim().slice(0, 128) }
        : {}),
      ...(typeof params.orchestratorEngine === 'string' && params.orchestratorEngine.trim()
        ? { orchestratorEngine: params.orchestratorEngine.trim().slice(0, 64) }
        : {}),
      ...(Array.isArray(params.graphPath)
        ? { graphPath: params.graphPath.slice(0, 40).map((n) => String(n).slice(0, 64)) }
        : {}),
      ...(typeof params.checkpointPaused === 'boolean'
        ? { checkpointPaused: params.checkpointPaused }
        : {}),
    };

    const batch = writeBatch(db);
    if (!runSnap.exists()) {
      batch.set(runRef, {
        runId: safeRunId,
        ownerId: params.actorUid,
        ownerEmail: safeEmail,
        scenarioId: params.scenarioId.slice(0, 80),
        scenarioName: params.scenarioName.slice(0, 140),
        status: params.nextStatus,
        riskScore: clampedRisk,
        backendLatencyMs: clampedLatency,
        violationCount: clean.violations.length,
        proposalCount: clean.proposals.length,
        totalRateUsd,
        exposedUsd,
        legs: clean.legs,
        violations: clean.violations,
        proposals: clean.proposals,
        stepLogs: clean.stepLogs,
        ...lgMeta,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(runRef, {
        status: params.nextStatus,
        riskScore: clampedRisk,
        backendLatencyMs: clampedLatency,
        violationCount: clean.violations.length,
        proposalCount: clean.proposals.length,
        totalRateUsd,
        exposedUsd,
        legs: clean.legs,
        violations: clean.violations,
        proposals: clean.proposals,
        stepLogs: clean.stepLogs,
        ...lgMeta,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(logRef, {
      logId: safeLogId,
      runId: safeRunId,
      actorUid: params.actorUid,
      actorEmail: safeEmail,
      decision: params.decision,
      proposalId: params.proposalId.slice(0, 80),
      operatorNote: params.operatorNote.trim().slice(0, 400),
      previousStatus: params.previousStatus,
      nextStatus: params.nextStatus,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadVerificationRuns(
  uid: string,
  isAdmin: boolean
): Promise<PersistedVerificationRun[]> {
  const path = 'verificationRuns';
  try {
    const q = isAdmin
      ? query(collection(db, path), orderBy('updatedAt', 'desc'), limit(40))
      : query(collection(db, path), where('ownerId', '==', uid), limit(30));

    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        runId: String(data.runId),
        ownerId: String(data.ownerId),
        ownerEmail: String(data.ownerEmail),
        scenarioId: String(data.scenarioId),
        scenarioName: String(data.scenarioName),
        status: data.status as BookingStatus,
        riskScore: Number(data.riskScore ?? 0),
        backendLatencyMs: Number(data.backendLatencyMs ?? 0),
        violationCount: Number(data.violationCount ?? 0),
        proposalCount: Number(data.proposalCount ?? 0),
        totalRateUsd: Number(data.totalRateUsd ?? 0),
        exposedUsd: Number(data.exposedUsd ?? 0),
        legs: Array.isArray(data.legs) ? (data.legs as ItineraryLeg[]) : [],
        violations: Array.isArray(data.violations)
          ? (data.violations as ConstraintViolation[])
          : [],
        proposals: Array.isArray(data.proposals)
          ? (data.proposals as ResolutionProposal[])
          : [],
        stepLogs: Array.isArray(data.stepLogs) ? (data.stepLogs as AgentStepLog[]) : [],
        threadId: typeof data.threadId === 'string' ? data.threadId : undefined,
        orchestratorEngine:
          typeof data.orchestratorEngine === 'string' ? data.orchestratorEngine : undefined,
        graphPath: Array.isArray(data.graphPath) ? data.graphPath.map(String) : undefined,
        checkpointPaused:
          typeof data.checkpointPaused === 'boolean' ? data.checkpointPaused : undefined,
        createdAtIso: timestampToIso(data.createdAt),
        updatedAtIso: timestampToIso(data.updatedAt),
      };
    });

    return items.sort((a, b) => (b.updatedAtIso ?? '').localeCompare(a.updatedAtIso ?? ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadDecisionLogs(runId: string): Promise<DecisionLogEntry[]> {
  const safeRunId = sanitizeId(runId);
  const path = `verificationRuns/${safeRunId}/decisionLogs`;
  try {
    const q = query(
      collection(db, 'verificationRuns', safeRunId, 'decisionLogs'),
      orderBy('createdAt', 'desc'),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        logId: String(data.logId),
        runId: String(data.runId),
        actorUid: String(data.actorUid),
        actorEmail: String(data.actorEmail),
        decision: data.decision as DecisionActionType,
        proposalId: String(data.proposalId),
        operatorNote: String(data.operatorNote),
        previousStatus: String(data.previousStatus),
        nextStatus: String(data.nextStatus),
        createdAtIso: timestampToIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadAllUsers(): Promise<
  Array<UserProfile & { hasAdminGrant: boolean }>
> {
  try {
    const [usersSnap, adminsSnap] = await Promise.all([
      getDocs(collection(db, 'users')),
      getDocs(collection(db, 'admins')),
    ]);
    const adminSet = new Set(adminsSnap.docs.map((d) => d.id));
    return usersSnap.docs.map((d) => {
      const data = d.data();
      const email = String(data.email ?? '');
      const hasAdminGrant =
        adminSet.has(d.id) ||
        email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
      return {
        uid: String(data.uid ?? d.id),
        email,
        displayName: String(data.displayName ?? ''),
        role: hasAdminGrant ? 'ADMIN' : ((data.role as UserProfile['role']) ?? 'OPERATOR'),
        hasAdminGrant,
        createdAtIso: timestampToIso(data.createdAt),
        updatedAtIso: timestampToIso(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function grantAdminRole(
  targetUid: string,
  grantorUid: string,
  note = 'Promoted via Safari Desk Admin Governance Console'
): Promise<void> {
  const safeTarget = sanitizeId(targetUid);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'admins', safeTarget), {
      uid: safeTarget,
      grantedByUid: grantorUid,
      note: note.slice(0, 240),
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', safeTarget), {
      role: 'ADMIN',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `admins/${safeTarget}`);
  }
}

export async function revokeAdminRole(targetUid: string): Promise<void> {
  const safeTarget = sanitizeId(targetUid);
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'admins', safeTarget));
    batch.update(doc(db, 'users', safeTarget), {
      role: 'OPERATOR',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `admins/${safeTarget}`);
  }
}

function buildSupplierPayload(supplier: SupplierRecord, actorUid: string): {
  safeId: string;
  payload: Record<string, unknown>;
} {
  const safeId = sanitizeId(supplier.supplierId);
  const dbl = supplier.doubleBookedDates?.[0];
  const startIso = supplier.doubleBookedStartIso?.trim() || dbl?.startIso?.trim();
  const endIso = supplier.doubleBookedEndIso?.trim() || dbl?.endIso?.trim();
  const refStr = supplier.doubleBookedRef?.trim() || dbl?.conflictRef?.trim();

  const payload: Record<string, unknown> = {
    supplierId: safeId,
    name: supplier.name.trim().slice(0, 140),
    type: supplier.type,
    region: supplier.region.trim().slice(0, 80),
    location: supplier.location.trim().slice(0, 120),
    availableRooms: Math.max(0, Math.min(1000, Math.round(Number(supplier.availableRooms) || 0))),
    maxPaxPerRoom: Math.max(1, Math.min(100, Math.round(Number(supplier.maxPaxPerRoom) || 2))),
    rateUsd: Math.max(0, Math.min(1000000, Number(supplier.rateUsd) || 0)),
    requiredDepositPct: Math.max(0, Math.min(1, Number(supplier.requiredDepositPct) || 0)),
    notes: (supplier.notes || 'Managed supplier record.').trim().slice(0, 400),
    active: supplier.active !== false,
    updatedByUid: actorUid,
    updatedAt: serverTimestamp(),
  };

  if (supplier.gateCloseTimeEat?.trim()) {
    payload.gateCloseTimeEat = supplier.gateCloseTimeEat.trim().slice(0, 10);
  }
  if (supplier.cutoffWindowNote?.trim()) {
    payload.cutoffWindowNote = supplier.cutoffWindowNote.trim().slice(0, 300);
  }
  if (startIso && endIso && refStr) {
    payload.doubleBookedStartIso = startIso.slice(0, 40);
    payload.doubleBookedEndIso = endIso.slice(0, 40);
    payload.doubleBookedRef = refStr.slice(0, 40);
  }

  return { safeId, payload };
}

export async function bulkSaveSuppliers(
  suppliers: SupplierRecord[],
  actorUid: string
): Promise<number> {
  if (suppliers.length === 0) return 0;
  const path = 'suppliers';
  try {
    let savedCount = 0;
    for (let i = 0; i < suppliers.length; i += 400) {
      const chunk = suppliers.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const sup of chunk) {
        const { safeId, payload } = buildSupplierPayload(sup, actorUid);
        batch.set(doc(db, 'suppliers', safeId), payload);
        savedCount += 1;
      }
      await batch.commit();
    }
    return savedCount;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function createTripRequest(params: {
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
}): Promise<TripRequestRecord> {
  const requestId = sanitizeId(
    `REQ-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`
  );
  const path = `tripRequests/${requestId}`;
  try {
    const safeEmail = (params.ownerEmail || `${params.ownerId}@user.local`).slice(0, 200);
    const payload = {
      requestId,
      ownerId: params.ownerId,
      ownerEmail: safeEmail,
      clientName: params.clientName.trim().slice(0, 120),
      clientEmail: params.clientEmail.trim().slice(0, 200),
      clientPhone: params.clientPhone.trim().slice(0, 40),
      startDateIso: params.startDateIso.trim().slice(0, 40),
      nights: Math.max(1, Math.min(60, Math.round(params.nights || 1))),
      paxCount: Math.max(1, Math.min(100, Math.round(params.paxCount || 1))),
      roomsRequested: Math.max(1, Math.min(50, Math.round(params.roomsRequested || 1))),
      budgetUsd: Math.max(0, Math.min(5000000, Number(params.budgetUsd) || 0)),
      targetRegions: params.targetRegions.trim().slice(0, 200),
      specialNotes: params.specialNotes.trim().slice(0, 600),
      status: 'NEW' as TripRequestStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(doc(db, 'tripRequests', requestId), payload);
    const nowIso = new Date().toISOString();
    return {
      ...payload,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function loadTripRequests(
  uid: string,
  isAdmin: boolean
): Promise<TripRequestRecord[]> {
  const path = 'tripRequests';
  try {
    const q = isAdmin
      ? query(collection(db, path), orderBy('updatedAt', 'desc'), limit(40))
      : query(collection(db, path), where('ownerId', '==', uid), limit(30));

    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        requestId: String(data.requestId),
        ownerId: String(data.ownerId),
        ownerEmail: String(data.ownerEmail ?? ''),
        clientName: String(data.clientName ?? ''),
        clientEmail: String(data.clientEmail ?? ''),
        clientPhone: String(data.clientPhone ?? ''),
        startDateIso: String(data.startDateIso ?? ''),
        nights: Number(data.nights ?? 3),
        paxCount: Number(data.paxCount ?? 2),
        roomsRequested: Number(data.roomsRequested ?? 1),
        budgetUsd: Number(data.budgetUsd ?? 0),
        targetRegions: String(data.targetRegions ?? ''),
        specialNotes: String(data.specialNotes ?? ''),
        status: (data.status as TripRequestStatus) ?? 'NEW',
        convertedRunId:
          typeof data.convertedRunId === 'string' ? data.convertedRunId : undefined,
        createdAtIso: timestampToIso(data.createdAt),
        updatedAtIso: timestampToIso(data.updatedAt),
      };
    });

    return items.sort((a, b) => (b.updatedAtIso ?? '').localeCompare(a.updatedAtIso ?? ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function updateTripRequestStatus(
  requestId: string,
  status: TripRequestStatus,
  convertedRunId?: string
): Promise<void> {
  const safeId = sanitizeId(requestId);
  const path = `tripRequests/${safeId}`;
  try {
    const patch: Record<string, unknown> = {
      status,
      updatedAt: serverTimestamp(),
    };
    if (convertedRunId?.trim()) {
      patch.convertedRunId = convertedRunId.trim().slice(0, 64);
    }
    await updateDoc(doc(db, 'tripRequests', safeId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createShareableQuote(params: {
  runId: string;
  ownerId: string;
  clientLabel: string;
  title: string;
  status: BookingStatus;
  riskScore: number;
  legs: ItineraryLeg[];
  violationCount: number;
}): Promise<ShareableQuoteRecord> {
  const quoteId = sanitizeId(
    `QT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
  );
  const path = `quotes/${quoteId}`;
  try {
    const cleanLegs: QuoteLegSummary[] = params.legs.slice(0, 20).map((l) => ({
      id: l.id,
      day: l.day,
      type: l.type,
      title: l.title,
      location: l.location,
      startIso: l.startIso,
      endIso: l.endIso,
      paxCount: l.paxCount,
      roomsRequested: l.roomsRequested,
      totalRateUsd: Number(l.totalRateUsd) || 0,
      holdStatus: l.holdStatus,
    }));

    const totalRateUsd = cleanLegs.reduce((sum, l) => sum + l.totalRateUsd, 0);
    const depositPaidUsd = params.legs
      .slice(0, 20)
      .reduce((sum, l) => sum + (Number(l.depositPaidUsd) || 0), 0);
    const requiredDepositUsd = params.legs.slice(0, 20).reduce((sum, l) => {
      const rate = Number(l.totalRateUsd) || 0;
      const pct = Math.max(0, Math.min(1, Number(l.requiredDepositPct) || 0));
      return sum + Number((rate * pct).toFixed(2));
    }, 0);

    const payload = stripUndefinedDeep({
      quoteId,
      runId: sanitizeId(params.runId),
      ownerId: params.ownerId,
      clientLabel: params.clientLabel.trim().slice(0, 80) || 'Safari Guest Party',
      title: params.title.trim().slice(0, 140) || 'Curated Safari Itinerary',
      status: params.status,
      riskScore: Math.max(0, Math.min(100, Math.round(params.riskScore || 0))),
      totalRateUsd,
      depositPaidUsd,
      requiredDepositUsd,
      violationCount: Math.max(0, Math.min(100, Math.round(params.violationCount || 0))),
      legs: cleanLegs,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'quotes', quoteId), payload);
    const nowIso = new Date().toISOString();
    return {
      quoteId,
      runId: sanitizeId(params.runId),
      ownerId: params.ownerId,
      clientLabel: params.clientLabel.trim().slice(0, 80) || 'Safari Guest Party',
      title: params.title.trim().slice(0, 140) || 'Curated Safari Itinerary',
      status: params.status,
      riskScore: Math.max(0, Math.min(100, Math.round(params.riskScore || 0))),
      totalRateUsd,
      depositPaidUsd,
      requiredDepositUsd,
      violationCount: Math.max(0, Math.min(100, Math.round(params.violationCount || 0))),
      legs: cleanLegs,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function loadShareableQuote(quoteId: string): Promise<ShareableQuoteRecord | null> {
  const safeId = sanitizeId(quoteId);
  const path = `quotes/${safeId}`;
  try {
    const snap = await getDoc(doc(db, 'quotes', safeId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      quoteId: String(d.quoteId),
      runId: String(d.runId),
      ownerId: String(d.ownerId),
      clientLabel: String(d.clientLabel),
      title: String(d.title),
      status: d.status as BookingStatus,
      riskScore: Number(d.riskScore ?? 0),
      totalRateUsd: Number(d.totalRateUsd ?? 0),
      depositPaidUsd: Number(d.depositPaidUsd ?? 0),
      requiredDepositUsd: Number(d.requiredDepositUsd ?? 0),
      violationCount: Number(d.violationCount ?? 0),
      legs: Array.isArray(d.legs) ? (d.legs as QuoteLegSummary[]) : [],
      createdAtIso: timestampToIso(d.createdAt),
      updatedAtIso: timestampToIso(d.updatedAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function loadShareableQuotes(
  uid: string,
  isAdmin: boolean
): Promise<ShareableQuoteRecord[]> {
  const path = 'quotes';
  try {
    const q = isAdmin
      ? query(collection(db, path), orderBy('updatedAt', 'desc'), limit(40))
      : query(collection(db, path), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    const items = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        quoteId: String(d.quoteId),
        runId: String(d.runId),
        ownerId: String(d.ownerId),
        clientLabel: String(d.clientLabel),
        title: String(d.title),
        status: d.status as BookingStatus,
        riskScore: Number(d.riskScore ?? 0),
        totalRateUsd: Number(d.totalRateUsd ?? 0),
        depositPaidUsd: Number(d.depositPaidUsd ?? 0),
        requiredDepositUsd: Number(d.requiredDepositUsd ?? 0),
        violationCount: Number(d.violationCount ?? 0),
        legs: Array.isArray(d.legs) ? (d.legs as QuoteLegSummary[]) : [],
        createdAtIso: timestampToIso(d.createdAt),
        updatedAtIso: timestampToIso(d.updatedAt),
      };
    });
    return items.sort((a, b) => (b.updatedAtIso ?? '').localeCompare(a.updatedAtIso ?? ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}
