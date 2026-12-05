import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  FileCheck2,
  History,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_RULE_CONFIG, SUPPLIER_CATALOG } from '../data/scenarios';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  bulkSaveSuppliers,
  deleteSupplier,
  grantAdminRole,
  loadAllUsers,
  loadDecisionLogs,
  loadVerificationRuns,
  revokeAdminRole,
  saveRuleConfig,
  saveSupplier,
  seedDefaultSuppliers,
} from '../lib/firestoreStore';
import type {
  DecisionLogEntry,
  LegType,
  NotificationChannelStatus,
  NotificationDispatchResult,
  PersistedVerificationRun,
  RuleConfig,
  SupplierRecord,
  SupplierWebhookEvent,
  UserProfile,
} from '../types/booking';

type AdminTab = 'runs' | 'suppliers' | 'rules' | 'users' | 'channels';

const SAMPLE_RATE_SHEET_CSV = [
  'supplierId,name,type,region,location,availableRooms,maxPaxPerRoom,rateUsd,requiredDepositPct,gateCloseTimeEat,notes',
  'SUP_MARA_GOVERNORS,Governors\' Main Camp,LODGE,Masai Mara,Masai Mara National Reserve,6,2,4950,0.5,,Bulk seasonal allocation update',
  'SUP_OLPEJETA_KICHWA,Ol Pejeta Bush Camp,LODGE,Laikipia,Ol Pejeta Conservancy,5,2,3100,0.4,18:00,Fixed contract tariff Q3-Q4',
  'TR_AMBO_KIMANA,Amboseli Kimana Gate 4x4,TRANSFER,Amboseli,Amboseli Kimana Gate,99,6,180,1.0,18:00,KWS strict 18:00 EAT gate curfew',
].join('\n');

function splitCsvLine(line: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

function parseBulkSupplierText(raw: string): {
  valid: SupplierRecord[];
  errors: string[];
} {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: [], errors: [] };

  const rawRows: Array<Record<string, unknown>> = [];
  const errors: string[] = [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of list) {
        if (item && typeof item === 'object') rawRows.push(item as Record<string, unknown>);
      }
    } catch (err) {
      return {
        valid: [],
        errors: [`Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse failure'}`],
      };
    }
  } else {
    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length < 2) {
      return {
        valid: [],
        errors: ['CSV must include a header row plus at least one supplier row.'],
      };
    }
    const headers = splitCsvLine(lines[0]).map((h) => h.trim());
    for (let i = 1; i < lines.length; i += 1) {
      const vals = splitCsvLine(lines[i]);
      const row: Record<string, unknown> = {};
      headers.forEach((h, idx) => {
        row[h] = vals[idx] ?? '';
      });
      rawRows.push(row);
    }
  }

  const valid: SupplierRecord[] = [];
  rawRows.forEach((row, idx) => {
    const rowLabel = `Row ${idx + 1}`;
    const supplierId = String(row.supplierId ?? '').trim();
    const name = String(row.name ?? '').trim();
    const type = String(row.type ?? 'LODGE').trim().toUpperCase() as LegType;
    const region = String(row.region ?? 'Kenya').trim();
    const location = String(row.location ?? region).trim();
    const availableRooms = Number(row.availableRooms ?? 0);
    const maxPaxPerRoom = Number(row.maxPaxPerRoom ?? 2);
    const rateUsd = Number(row.rateUsd ?? 0);
    const requiredDepositPct = Number(row.requiredDepositPct ?? 0.5);
    const gateCloseTimeEat = String(row.gateCloseTimeEat ?? '').trim();
    const notes = String(row.notes ?? 'Imported via Bulk Rate-Sheet Upload').trim();

    if (!/^[a-zA-Z0-9_-]{2,64}$/.test(supplierId)) {
      errors.push(`${rowLabel}: invalid supplierId "${supplierId}".`);
      return;
    }
    if (name.length < 2) {
      errors.push(`${rowLabel} (${supplierId}): name must be >= 2 characters.`);
      return;
    }
    if (!['FLIGHT', 'TRANSFER', 'LODGE', 'PARK_ENTRY'].includes(type)) {
      errors.push(`${rowLabel} (${supplierId}): unsupported type "${type}".`);
      return;
    }
    if (!Number.isFinite(availableRooms) || availableRooms < 0 || !Number.isFinite(rateUsd) || rateUsd < 0) {
      errors.push(`${rowLabel} (${supplierId}): invalid room count or tariff.`);
      return;
    }
    if (!Number.isFinite(requiredDepositPct) || requiredDepositPct < 0 || requiredDepositPct > 1) {
      errors.push(`${rowLabel} (${supplierId}): requiredDepositPct must be between 0 and 1.`);
      return;
    }
    if (gateCloseTimeEat && !/^\d{2}:\d{2}$/.test(gateCloseTimeEat)) {
      errors.push(`${rowLabel} (${supplierId}): gateCloseTimeEat must be HH:MM (e.g. 18:00).`);
      return;
    }

    valid.push({
      supplierId,
      name,
      type,
      region,
      location,
      availableRooms: Math.round(availableRooms),
      maxPaxPerRoom: Math.max(1, Math.round(maxPaxPerRoom) || 2),
      supportedRoomTypes: type === 'LODGE' ? ['TENT', 'DOUBLE'] : ['NA'],
      rateUsd,
      requiredDepositPct,
      ...(gateCloseTimeEat ? { gateCloseTimeEat } : {}),
      active: row.active !== false && String(row.active ?? 'true').toLowerCase() !== 'false',
      notes,
    });
  });

  return { valid, errors };
}

interface AdminGovernancePageProps {
  suppliers: SupplierRecord[];
  firestoreOverrideIds: Set<string>;
  ruleConfig: RuleConfig;
  onRefreshGovernanceData: () => Promise<void>;
  onRuleConfigSaved: (next: RuleConfig) => void;
  onLoadRunIntoBoardroom: (run: PersistedVerificationRun) => void;
}

const EMPTY_SUPPLIER: SupplierRecord = {
  supplierId: 'SUP_CUSTOM_CAMP',
  name: 'Custom Safari Lodge',
  type: 'LODGE',
  region: 'Masai Mara',
  location: 'Masai Mara National Reserve',
  availableRooms: 4,
  maxPaxPerRoom: 2,
  supportedRoomTypes: ['TENT', 'DOUBLE'],
  rateUsd: 3400,
  requiredDepositPct: 0.5,
  gateCloseTimeEat: '',
  cutoffWindowNote: '',
  doubleBookedStartIso: '',
  doubleBookedEndIso: '',
  doubleBookedRef: '',
  active: true,
  notes: 'Managed via Safari Desk Admin Governance Console.',
};

export function AdminGovernancePage({
  suppliers,
  firestoreOverrideIds,
  ruleConfig,
  onRefreshGovernanceData,
  onRuleConfigSaved,
  onLoadRunIntoBoardroom,
}: AdminGovernancePageProps) {
  const { user, profile, isAdmin, authBusy, authError, signInWithGoogle } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('runs');

  // Persisted Runs & Audit Logs
  const [runs, setRuns] = useState<PersistedVerificationRun[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(false);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [decisionLogs, setDecisionLogs] = useState<DecisionLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Rule Config Draft
  const [draftRules, setDraftRules] = useState<RuleConfig>(ruleConfig);
  const [savingRules, setSavingRules] = useState(false);

  // Supplier Editor
  const [editingSupplier, setEditingSupplier] = useState<SupplierRecord | null>(null);
  const [isCreatingSupplier, setIsCreatingSupplier] = useState(false);
  const [savingSupplier, setSavingSupplier] = useState(false);
  const [seedingSuppliers, setSeedingSuppliers] = useState(false);

  // Bulk Rate-Sheet Import & Live Supplier Webhooks
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkInputText, setBulkInputText] = useState('');
  const [importingBulk, setImportingBulk] = useState(false);
  const [webhookEvents, setWebhookEvents] = useState<SupplierWebhookEvent[]>([]);
  const [webhookSecretConfigured, setWebhookSecretConfigured] = useState(false);
  const [applyingWebhookId, setApplyingWebhookId] = useState<string | null>(null);

  // Users & Admins
  const [usersList, setUsersList] = useState<Array<UserProfile & { hasAdminGrant: boolean }>>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [roleBusyUid, setRoleBusyUid] = useState<string | null>(null);

  // Client Channels & Server Secrets Onboarding
  const [channelStatus, setChannelStatus] = useState<NotificationChannelStatus | null>(null);
  const [loadingChannelStatus, setLoadingChannelStatus] = useState(false);
  const [generatedWebhookSecret, setGeneratedWebhookSecret] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [testRecipientEmail, setTestRecipientEmail] = useState('');
  const [testRecipientPhone, setTestRecipientPhone] = useState('');
  const [testingDispatch, setTestingDispatch] = useState(false);
  const [lastDispatchResult, setLastDispatchResult] = useState<NotificationDispatchResult | null>(null);

  const [statusMessage, setStatusMessage] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);

  const fetchWebhookEvents = useCallback(async () => {
    try {
      const res = await fetch('/api/webhooks/supplier/events');
      if (res.ok) {
        const data = (await res.json()) as {
          webhookSecretConfigured: boolean;
          events: SupplierWebhookEvent[];
        };
        setWebhookSecretConfigured(Boolean(data.webhookSecretConfigured));
        setWebhookEvents(Array.isArray(data.events) ? data.events : []);
      }
    } catch {
      // Non-blocking
    }
  }, []);

  const fetchChannelStatus = useCallback(async () => {
    setLoadingChannelStatus(true);
    try {
      const res = await fetch('/api/notifications/status');
      if (res.ok) {
        const data = (await res.json()) as NotificationChannelStatus;
        setChannelStatus(data);
        setWebhookSecretConfigured(Boolean(data.webhookSecretConfigured));
      }
    } catch {
      // Non-blocking
    } finally {
      setLoadingChannelStatus(false);
    }
  }, []);

  useEffect(() => {
    setDraftRules(ruleConfig);
  }, [ruleConfig]);

  const fetchRuns = useCallback(async () => {
    if (!user) return;
    setLoadingRuns(true);
    try {
      const items = await loadVerificationRuns(user.uid, isAdmin);
      setRuns(items);
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to load persisted verification runs.',
      });
    } finally {
      setLoadingRuns(false);
    }
  }, [user, isAdmin]);

  const fetchUsers = useCallback(async () => {
    if (!user || !isAdmin) return;
    setLoadingUsers(true);
    try {
      const list = await loadAllUsers();
      setUsersList(list);
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to load user directory.',
      });
    } finally {
      setLoadingUsers(false);
    }
  }, [user, isAdmin]);

  useEffect(() => {
    if (user) {
      void fetchRuns();
      void fetchWebhookEvents();
      void fetchChannelStatus();
      if (!testRecipientEmail && user.email) {
        setTestRecipientEmail(user.email);
      }
      if (isAdmin) {
        void fetchUsers();
      }
    } else {
      setRuns([]);
      setUsersList([]);
      setDecisionLogs([]);
      setSelectedRunId(null);
    }
  }, [user, isAdmin, fetchRuns, fetchUsers, fetchWebhookEvents, fetchChannelStatus, testRecipientEmail]);

  const handleInspectLogs = async (runId: string) => {
    setSelectedRunId(runId);
    setLoadingLogs(true);
    try {
      const logs = await loadDecisionLogs(runId);
      setDecisionLogs(logs);
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to load HITL audit logs.',
      });
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleSaveRules = async () => {
    if (!user || !isAdmin) return;
    setSavingRules(true);
    setStatusMessage(null);
    try {
      await saveRuleConfig(draftRules, user.uid);
      onRuleConfigSaved(draftRules);
      await onRefreshGovernanceData();
      setStatusMessage({
        kind: 'ok',
        text: 'Active verification rules saved to Firestore. The next Run Verification call will enforce these thresholds on the FastAPI backend.',
      });
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to save rule configuration.',
      });
    } finally {
      setSavingRules(false);
    }
  };

  const handleResetRules = async () => {
    if (!user || !isAdmin) return;
    setSavingRules(true);
    setStatusMessage(null);
    try {
      await saveRuleConfig(DEFAULT_RULE_CONFIG, user.uid);
      setDraftRules(DEFAULT_RULE_CONFIG);
      onRuleConfigSaved(DEFAULT_RULE_CONFIG);
      await onRefreshGovernanceData();
      setStatusMessage({
        kind: 'ok',
        text: 'Restored default Safari Desk verification thresholds.',
      });
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to reset rules.',
      });
    } finally {
      setSavingRules(false);
    }
  };

  const handleSaveSupplier = async () => {
    if (!user || !isAdmin || !editingSupplier) return;
    setSavingSupplier(true);
    setStatusMessage(null);
    try {
      await saveSupplier(editingSupplier, user.uid);
      setEditingSupplier(null);
      setIsCreatingSupplier(false);
      await onRefreshGovernanceData();
      setStatusMessage({
        kind: 'ok',
        text: `Supplier "${editingSupplier.supplierId}" persisted to Firestore and wired into live verification overrides.`,
      });
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to save supplier.',
      });
    } finally {
      setSavingSupplier(false);
    }
  };

  const handleDeleteSupplier = async (supplierId: string) => {
    if (!user || !isAdmin) return;
    setStatusMessage(null);
    try {
      await deleteSupplier(supplierId);
      await onRefreshGovernanceData();
      setStatusMessage({
        kind: 'ok',
        text: `Removed Firestore override for ${supplierId}.`,
      });
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete supplier override.',
      });
    }
  };

  const handleSeedCatalog = async () => {
    if (!user || !isAdmin) return;
    setSeedingSuppliers(true);
    setStatusMessage(null);
    try {
      await seedDefaultSuppliers(SUPPLIER_CATALOG, user.uid);
      await onRefreshGovernanceData();
      setStatusMessage({
        kind: 'ok',
        text: `Seeded ${SUPPLIER_CATALOG.length} blueprint suppliers into Firestore.`,
      });
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to seed default catalog.',
      });
    } finally {
      setSeedingSuppliers(false);
    }
  };

  const parsedBulkPreview = parseBulkSupplierText(bulkInputText);

  const handleBulkFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setBulkInputText(text);
    setShowBulkImport(true);
  };

  const handleDownloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_RATE_SHEET_CSV], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'safari-desk-rate-sheet-sample.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCommitBulkImport = async () => {
    if (!user || !isAdmin || parsedBulkPreview.valid.length === 0) return;
    setImportingBulk(true);
    setStatusMessage(null);
    try {
      const count = await bulkSaveSuppliers(parsedBulkPreview.valid, user.uid);
      await onRefreshGovernanceData();
      setBulkInputText('');
      setShowBulkImport(false);
      setStatusMessage({
        kind: 'ok',
        text: `Imported ${count} supplier rate/inventory record(s) into Cloud Firestore. Subsequent verifications will use these values immediately.`,
      });
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Bulk import failed.',
      });
    } finally {
      setImportingBulk(false);
    }
  };

  const handleApplyWebhookEvent = async (ev: SupplierWebhookEvent) => {
    if (!user || !isAdmin) return;
    setApplyingWebhookId(ev.eventId);
    setStatusMessage(null);
    try {
      const existing =
        suppliers.find((s) => s.supplierId === ev.supplierId) ?? {
          ...EMPTY_SUPPLIER,
          supplierId: ev.supplierId,
          name: ev.supplierId,
        };
      const merged: SupplierRecord = {
        ...existing,
        ...(ev.availableRooms !== undefined ? { availableRooms: ev.availableRooms } : {}),
        ...(ev.rateUsd !== undefined ? { rateUsd: ev.rateUsd } : {}),
        ...(ev.requiredDepositPct !== undefined
          ? { requiredDepositPct: ev.requiredDepositPct }
          : {}),
        ...(ev.gateCloseTimeEat ? { gateCloseTimeEat: ev.gateCloseTimeEat } : {}),
        ...(ev.doubleBookedStartIso && ev.doubleBookedEndIso && ev.doubleBookedRef
          ? {
              doubleBookedStartIso: ev.doubleBookedStartIso,
              doubleBookedEndIso: ev.doubleBookedEndIso,
              doubleBookedRef: ev.doubleBookedRef,
            }
          : {}),
        notes: `${ev.note} (Webhook ${ev.eventId})`.slice(0, 400),
      };
      await saveSupplier(merged, user.uid);
      await onRefreshGovernanceData();
      setStatusMessage({
        kind: 'ok',
        text: `Applied webhook ${ev.eventId} (${ev.eventType}) to Firestore supplier ${ev.supplierId}.`,
      });
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to apply webhook event.',
      });
    } finally {
      setApplyingWebhookId(null);
    }
  };

  const handleToggleAdmin = async (target: UserProfile & { hasAdminGrant: boolean }) => {
    if (!user || !isAdmin) return;
    if (target.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
      setStatusMessage({
        kind: 'error',
        text: 'Primary bootstrapped admin cannot be revoked from the UI.',
      });
      return;
    }
    setRoleBusyUid(target.uid);
    setStatusMessage(null);
    try {
      if (target.hasAdminGrant) {
        await revokeAdminRole(target.uid);
        setStatusMessage({ kind: 'ok', text: `Revoked Admin role for ${target.email}.` });
      } else {
        await grantAdminRole(target.uid, user.uid);
        setStatusMessage({ kind: 'ok', text: `Granted Admin role to ${target.email}.` });
      }
      await fetchUsers();
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to update user role.',
      });
    } finally {
      setRoleBusyUid(null);
    }
  };

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleGenerateDemoWebhookSecret = () => {
    const bytes = new Uint8Array(24);
    window.crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    setGeneratedWebhookSecret(hex);
  };

  const handleTestNotificationChannels = async () => {
    setTestingDispatch(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/notifications/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventType: 'QUOTE_ISSUED',
          channel: 'all',
          recipientEmail: testRecipientEmail.trim() || undefined,
          recipientPhone: testRecipientPhone.trim() || undefined,
          scenarioName: 'Safari Desk Channel Readiness Check',
          status: 'VERIFIED',
          runId: 'CHANNEL-PROBE',
          summaryText:
            'Verification probe from Safari Desk History & Admin Client Channels setup.',
        }),
      });
      const json = (await res.json()) as NotificationDispatchResult & { error?: string };
      if (!res.ok) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      setLastDispatchResult(json);
      await fetchChannelStatus();
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to test notification channels.',
      });
    } finally {
      setTestingDispatch(false);
    }
  };

  const activeChannelsCount = [
    channelStatus?.webhookSecretConfigured,
    channelStatus?.emailConfigured,
    channelStatus?.whatsappConfigured,
  ].filter(Boolean).length;

  if (!user) {
    return (
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 lg:px-8 py-10">
        <div className="exec-card rounded-lg p-8 max-w-xl mx-auto text-center space-y-5">
          <div className="w-12 h-12 rounded-lg bg-[#161B26] border border-[#F59E0B]/30 text-[#FBBF24] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-[#F8FAFC]">
              Sign In for Persisted Runs, Audit Trail &amp; Admin Rule Governance
            </h2>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              Sign in with Google to save itinerary verification runs and immutable HITL audit
              logs to Cloud Firestore. Administrators can also edit live supplier inventory,
              tariffs, gate curfews, and verification risk weights.
            </p>
          </div>
          {authError && (
            <div className="p-3 rounded-md bg-[#F43F5E]/10 border border-[#F43F5E]/30 text-xs text-[#F43F5E] text-left">
              {authError}
            </div>
          )}
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={authBusy}
            className="h-9 px-5 rounded-md bg-[#F59E0B] hover:bg-[#FBBF24] text-[#090B10] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <LogIn className="w-4 h-4" />
            {authBusy ? 'Signing In...' : 'Sign In with Google'}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 lg:px-8 py-6 space-y-5">
      {/* Header Strip */}
      <section className="exec-card rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-bold text-[#F8FAFC]">
              History, Audit Logs &amp; Admin Governance
            </h2>
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${
                isAdmin
                  ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30'
                  : 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/30'
              }`}
            >
              {isAdmin ? 'ADMIN ACCESS' : 'OPERATOR ACCESS'}
            </span>
          </div>
          <p className="text-xs text-[#94A3B8]">
            Signed in as <span className="text-[#F8FAFC] font-medium">{profile?.email ?? user.email}</span>.{' '}
            {isAdmin
              ? 'Full Admin privileges active: edit suppliers, adjust FastAPI verification rules, inspect all team runs, and manage roles.'
              : 'Operator privileges active: inspect your persisted runs & immutable HITL logs, and view active Admin-governed rules.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void fetchRuns();
              void onRefreshGovernanceData();
              if (isAdmin) void fetchUsers();
            }}
            className="h-8 px-3 rounded-md bg-[#161B26] hover:bg-white/10 border border-white/10 text-xs font-medium text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sync Firestore
          </button>
        </div>
      </section>

      {statusMessage && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs flex items-center justify-between gap-3 ${
            statusMessage.kind === 'ok'
              ? 'bg-[#10B981]/10 border-[#10B981]/35 text-[#10B981]'
              : 'bg-[#F43F5E]/10 border-[#F43F5E]/35 text-[#F43F5E]'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusMessage.kind === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <ShieldAlert className="w-4 h-4 shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('runs')}
          className={`h-8 px-3.5 rounded-md text-xs font-medium inline-flex items-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'runs'
              ? 'bg-[#161B26] text-[#F8FAFC] border border-[#F59E0B]/40'
              : 'text-[#94A3B8] hover:text-[#F8FAFC]'
          }`}
        >
          <History className="w-3.5 h-3.5 text-[#FBBF24]" />
          Persisted Runs &amp; Audit Logs ({runs.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('suppliers')}
          className={`h-8 px-3.5 rounded-md text-xs font-medium inline-flex items-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'suppliers'
              ? 'bg-[#161B26] text-[#F8FAFC] border border-[#10B981]/40'
              : 'text-[#94A3B8] hover:text-[#F8FAFC]'
          }`}
        >
          <Database className="w-3.5 h-3.5 text-[#10B981]" />
          Supplier Inventory &amp; Tariffs ({suppliers.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('rules')}
          className={`h-8 px-3.5 rounded-md text-xs font-medium inline-flex items-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'rules'
              ? 'bg-[#161B26] text-[#F8FAFC] border border-[#38BDF8]/40'
              : 'text-[#94A3B8] hover:text-[#F8FAFC]'
          }`}
        >
          <Sliders className="w-3.5 h-3.5 text-[#38BDF8]" />
          Verification Rules &amp; Thresholds
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('users')}
          className={`h-8 px-3.5 rounded-md text-xs font-medium inline-flex items-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'users'
              ? 'bg-[#161B26] text-[#F8FAFC] border border-[#F59E0B]/40'
              : 'text-[#94A3B8] hover:text-[#F8FAFC]'
          }`}
        >
          <Users className="w-3.5 h-3.5 text-[#FBBF24]" />
          User Access &amp; Roles
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('channels')}
          className={`h-8 px-3.5 rounded-md text-xs font-medium inline-flex items-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'channels'
              ? 'bg-[#161B26] text-[#F8FAFC] border border-[#10B981]/40'
              : 'text-[#94A3B8] hover:text-[#F8FAFC]'
          }`}
        >
          <Webhook className="w-3.5 h-3.5 text-[#10B981]" />
          Client Channels &amp; Onboarding ({activeChannelsCount}/3)
        </button>
      </div>

      {/* TAB 1: Persisted Runs & Immutable Audit Logs */}
      {activeTab === 'runs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-7 exec-card rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#F8FAFC]">
                  Cloud Firestore Verification Runs
                </h3>
                <p className="text-[11px] text-[#94A3B8]">
                  Every run executed while signed in is automatically archived with leg snapshots and risk scores.
                </p>
              </div>
              {loadingRuns && <span className="text-xs text-[#38BDF8]">Loading...</span>}
            </div>

            <div className="divide-y divide-white/[0.06]">
              {runs.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#94A3B8]">
                  No persisted verification runs yet. Run a verification from the Boardroom Briefing view while signed in to archive it here.
                </div>
              ) : (
                runs.map((run) => {
                  const selected = selectedRunId === run.runId;
                  return (
                    <div
                      key={run.runId}
                      className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        selected ? 'bg-[#161B26]' : 'hover:bg-[#11151E]'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-[#FBBF24]">{run.runId}</span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                              run.status === 'VERIFIED'
                                ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30'
                                : run.status === 'ROLLED_BACK'
                                  ? 'bg-[#F43F5E]/15 text-[#F43F5E] border-[#F43F5E]/30'
                                  : 'bg-[#F59E0B]/15 text-[#FBBF24] border-[#F59E0B]/30'
                            }`}
                          >
                            {run.status}
                          </span>
                          <span className="text-[11px] font-mono text-[#94A3B8] tabular-nums">
                            Risk {run.riskScore}/100 · {run.violationCount} violation(s)
                          </span>
                        </div>
                        <div className="text-sm font-semibold text-[#F8FAFC] truncate">
                          {run.scenarioName}
                        </div>
                        <div className="text-[11px] text-[#64748B]">
                          Owner: {run.ownerEmail} · Total ${run.totalRateUsd.toLocaleString()} ·{' '}
                          {run.updatedAtIso ? new Date(run.updatedAtIso).toLocaleString() : 'Just now'}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleInspectLogs(run.runId)}
                          className="h-7 px-2.5 rounded bg-[#161B26] hover:bg-white/10 border border-white/10 text-[11px] font-medium text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FileCheck2 className="w-3 h-3 text-[#38BDF8]" />
                          Audit Logs
                        </button>
                        <button
                          type="button"
                          onClick={() => onLoadRunIntoBoardroom(run)}
                          className="h-7 px-2.5 rounded bg-[#F59E0B] hover:bg-[#FBBF24] text-[11px] font-semibold text-[#090B10] cursor-pointer"
                        >
                          Load into Boardroom
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          <aside className="lg:col-span-5 exec-card rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#F8FAFC]">
                  Immutable HITL Decision Audit Trail
                </h3>
                <p className="text-[11px] text-[#94A3B8]">
                  {selectedRunId
                    ? `Append-only decisionLogs subcollection for ${selectedRunId}`
                    : 'Select "Audit Logs" on any run to inspect operator sign-offs'}
                </p>
              </div>
              {loadingLogs && <span className="text-xs text-[#38BDF8]">Loading...</span>}
            </div>
            <div className="p-4 space-y-3">
              {!selectedRunId ? (
                <div className="p-6 text-center text-xs text-[#94A3B8] border border-dashed border-white/10 rounded-md">
                  Select any verification run on the left to inspect its immutable operator sign-off records.
                </div>
              ) : decisionLogs.length === 0 && !loadingLogs ? (
                <div className="p-6 text-center text-xs text-[#94A3B8] border border-dashed border-white/10 rounded-md">
                  No HITL approval/rejection entries recorded yet for {selectedRunId}.
                </div>
              ) : (
                decisionLogs.map((log) => (
                  <div
                    key={log.logId}
                    className="p-3.5 bg-[#161B26] border border-white/[0.08] rounded-md space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#FBBF24]">{log.decision}</span>
                      <span className="font-mono text-[10px] text-[#64748B]">
                        {log.previousStatus} -&gt; {log.nextStatus}
                      </span>
                    </div>
                    <div className="text-[#F8FAFC]">{log.operatorNote}</div>
                    <div className="text-[11px] text-[#64748B] flex flex-wrap justify-between gap-2">
                      <span>Actor: {log.actorEmail}</span>
                      <span>
                        {log.createdAtIso ? new Date(log.createdAtIso).toLocaleString() : 'Recorded'}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      )}

      {/* TAB 2: Supplier Inventory & Tariffs */}
      {activeTab === 'suppliers' && (
        <section className="exec-card rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#F8FAFC]">
                Live Supplier Inventory, Tariffs &amp; Gate Cutoffs
              </h3>
              <p className="text-xs text-[#94A3B8]">
                Firestore-persisted suppliers override the FastAPI registry dynamically on every verification request.
              </p>
            </div>
            {isAdmin && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowBulkImport((v) => !v)}
                  className="h-8 px-3 rounded-md bg-[#161B26] hover:bg-white/10 border border-[#38BDF8]/30 text-xs font-medium text-[#38BDF8] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {showBulkImport ? 'Close Bulk Import' : 'Bulk CSV / JSON Import'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSeedCatalog()}
                  disabled={seedingSuppliers}
                  className="h-8 px-3 rounded-md bg-[#161B26] hover:bg-white/10 border border-white/10 text-xs font-medium text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Database className="w-3.5 h-3.5 text-[#38BDF8]" />
                  {seedingSuppliers ? 'Seeding...' : 'Seed Default Catalog'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsCreatingSupplier(true);
                    setEditingSupplier({
                      ...EMPTY_SUPPLIER,
                      supplierId: `SUP_CUSTOM_${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
                    });
                  }}
                  className="h-8 px-3 rounded-md bg-[#10B981] hover:bg-[#34D399] text-[#090B10] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Supplier
                </button>
              </div>
            )}
          </div>

          {isAdmin && showBulkImport && (
            <div className="p-5 bg-[#161B26] border-b border-white/10 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-[#F8FAFC]">
                    Bulk Supplier Rate-Sheet &amp; Inventory Import (CSV or JSON)
                  </div>
                  <p className="text-[11px] text-[#94A3B8]">
                    Upload a CSV/JSON rate sheet or paste rows below to batch-update Firestore overrides cleanly.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadSampleCsv}
                    className="h-7 px-2.5 rounded bg-[#11151E] border border-white/10 text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> Sample CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkInputText(SAMPLE_RATE_SHEET_CSV)}
                    className="h-7 px-2.5 rounded bg-[#11151E] border border-white/10 text-[#38BDF8] cursor-pointer"
                  >
                    Load Sample Rows
                  </button>
                  <label className="h-7 px-2.5 rounded bg-[#11151E] border border-white/10 text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer">
                    <Upload className="w-3 h-3" /> Choose CSV/JSON File
                    <input
                      type="file"
                      accept=".csv,.json,text/csv,application/json"
                      onChange={(e) => void handleBulkFileUpload(e)}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <textarea
                rows={5}
                value={bulkInputText}
                onChange={(e) => setBulkInputText(e.target.value)}
                placeholder="Paste CSV (with header row: supplierId,name,type,region,location,availableRooms,maxPaxPerRoom,rateUsd,requiredDepositPct,gateCloseTimeEat,notes) or a JSON array..."
                className="w-full p-3 bg-[#090B10] border border-white/10 rounded font-mono text-[11px] text-[#F8FAFC]"
              />

              {(parsedBulkPreview.valid.length > 0 || parsedBulkPreview.errors.length > 0) && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-[#94A3B8]">
                      Preview: <strong className="text-[#10B981]">{parsedBulkPreview.valid.length} valid</strong> ·{' '}
                      <strong className="text-[#F43F5E]">{parsedBulkPreview.errors.length} error(s)</strong>
                    </span>
                    <button
                      type="button"
                      disabled={importingBulk || parsedBulkPreview.valid.length === 0}
                      onClick={() => void handleCommitBulkImport()}
                      className="h-7 px-3 rounded bg-[#10B981] text-[#090B10] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-3 h-3" />
                      {importingBulk
                        ? 'Importing...'
                        : `Import ${parsedBulkPreview.valid.length} Supplier(s) to Firestore`}
                    </button>
                  </div>
                  {parsedBulkPreview.errors.length > 0 && (
                    <div className="p-2.5 bg-[#F43F5E]/10 border border-[#F43F5E]/30 rounded text-[11px] text-[#F43F5E] space-y-0.5">
                      {parsedBulkPreview.errors.map((err) => (
                        <div key={err}>{err}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {isAdmin && editingSupplier && (
            <div className="p-5 bg-[#161B26] border-b border-white/10 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#F8FAFC]">
                  {isCreatingSupplier
                    ? 'Create New Firestore Supplier Record'
                    : `Edit Supplier (${editingSupplier.supplierId})`}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveSupplier()}
                    disabled={savingSupplier}
                    className="h-7 px-3 rounded bg-[#10B981] text-[#090B10] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingSupplier ? 'Saving...' : 'Save to Firestore'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSupplier(null);
                      setIsCreatingSupplier(false);
                    }}
                    className="h-7 px-3 rounded bg-[#11151E] border border-white/10 text-[#94A3B8] hover:text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" /> Cancel
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Supplier ID</span>
                  <input
                    type="text"
                    disabled={!isCreatingSupplier}
                    value={editingSupplier.supplierId}
                    onChange={(e) =>
                      setEditingSupplier({ ...editingSupplier, supplierId: e.target.value })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded font-mono text-xs disabled:opacity-60"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-[11px] text-[#94A3B8]">Name</span>
                  <input
                    type="text"
                    value={editingSupplier.name}
                    onChange={(e) =>
                      setEditingSupplier({ ...editingSupplier, name: e.target.value })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded text-xs"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Type</span>
                  <select
                    value={editingSupplier.type}
                    onChange={(e) =>
                      setEditingSupplier({
                        ...editingSupplier,
                        type: e.target.value as LegType,
                      })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded text-xs"
                  >
                    <option value="LODGE">LODGE</option>
                    <option value="FLIGHT">FLIGHT</option>
                    <option value="TRANSFER">TRANSFER</option>
                    <option value="PARK_ENTRY">PARK_ENTRY</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Available Rooms</span>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    value={editingSupplier.availableRooms}
                    onChange={(e) =>
                      setEditingSupplier({
                        ...editingSupplier,
                        availableRooms: Number(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded font-mono text-xs"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Rate (USD)</span>
                  <input
                    type="number"
                    min={0}
                    value={editingSupplier.rateUsd}
                    onChange={(e) =>
                      setEditingSupplier({
                        ...editingSupplier,
                        rateUsd: Number(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded font-mono text-xs"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Deposit Pct (0–1)</span>
                  <input
                    type="number"
                    step="0.05"
                    min={0}
                    max={1}
                    value={editingSupplier.requiredDepositPct}
                    onChange={(e) =>
                      setEditingSupplier({
                        ...editingSupplier,
                        requiredDepositPct: Number(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded font-mono text-xs"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Gate Close (EAT)</span>
                  <input
                    type="text"
                    placeholder="18:00"
                    value={editingSupplier.gateCloseTimeEat ?? ''}
                    onChange={(e) =>
                      setEditingSupplier({
                        ...editingSupplier,
                        gateCloseTimeEat: e.target.value,
                      })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded font-mono text-xs"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Region</span>
                  <input
                    type="text"
                    value={editingSupplier.region}
                    onChange={(e) =>
                      setEditingSupplier({ ...editingSupplier, region: e.target.value })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded text-xs"
                  />
                </label>
                <label className="flex items-center gap-2 pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingSupplier.active !== false}
                    onChange={(e) =>
                      setEditingSupplier({ ...editingSupplier, active: e.target.checked })
                    }
                    className="rounded border-white/20"
                  />
                  <span className="text-xs text-[#F8FAFC]">Active Inventory</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">
                    Tariff Cutoff / Drift Note (triggers RATE_CUTOFF_DRIFT if live rate &gt; quoted + threshold)
                  </span>
                  <input
                    type="text"
                    value={editingSupplier.cutoffWindowNote ?? ''}
                    onChange={(e) =>
                      setEditingSupplier({
                        ...editingSupplier,
                        cutoffWindowNote: e.target.value,
                      })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded text-xs"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#94A3B8]">Operational Notes</span>
                  <input
                    type="text"
                    value={editingSupplier.notes}
                    onChange={(e) =>
                      setEditingSupplier({ ...editingSupplier, notes: e.target.value })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 text-[#F8FAFC] rounded text-xs"
                  />
                </label>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#11151E] text-[#94A3B8] border-b border-white/[0.08]">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Supplier</th>
                  <th className="py-2.5 px-3 font-semibold">Source</th>
                  <th className="py-2.5 px-3 font-semibold">Rooms</th>
                  <th className="py-2.5 px-3 font-semibold">Tariff</th>
                  <th className="py-2.5 px-3 font-semibold">Deposit Lock</th>
                  <th className="py-2.5 px-3 font-semibold">Gate Curfew</th>
                  {isAdmin && <th className="py-2.5 px-4 text-right font-semibold">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {suppliers.map((s) => {
                  const isPersisted = firestoreOverrideIds.has(s.supplierId);
                  return (
                    <tr key={s.supplierId} className="hover:bg-[#11151E]">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#F8FAFC]">{s.name}</div>
                        <div className="font-mono text-[11px] text-[#64748B]">
                          {s.supplierId} · {s.type} · {s.region}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                            isPersisted
                              ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30'
                              : 'bg-white/[0.04] text-[#94A3B8] border-white/10'
                          }`}
                        >
                          {isPersisted ? 'FIRESTORE' : 'BLUEPRINT'}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-[#F8FAFC]">
                        {s.active === false ? '0 (Disabled)' : s.availableRooms}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-[#F8FAFC]">
                        ${s.rateUsd.toLocaleString()}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-[#FBBF24]">
                        {Math.round(s.requiredDepositPct * 100)}%
                      </td>
                      <td className="py-3 px-3 font-mono text-[#94A3B8]">
                        {s.gateCloseTimeEat ?? '—'}
                      </td>
                      {isAdmin && (
                        <td className="py-3 px-4 text-right space-x-1 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setIsCreatingSupplier(false);
                              setEditingSupplier({ ...s });
                            }}
                            className="p-1.5 rounded bg-[#161B26] border border-white/10 text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                            title={`Edit ${s.supplierId}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {isPersisted && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteSupplier(s.supplierId)}
                              className="p-1.5 rounded bg-[#161B26] border border-white/10 text-[#94A3B8] hover:text-[#F43F5E] cursor-pointer"
                              title={`Remove Firestore override for ${s.supplierId}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Real-Time HMAC Supplier Webhook Feed */}
          <div className="p-5 border-t border-white/[0.08] bg-[#0D1017] space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5">
                  <Webhook className="w-3.5 h-3.5 text-[#38BDF8]" />
                  Live Supplier Webhook Events (<code className="font-mono">POST /api/webhooks/supplier</code>)
                </div>
                <p className="text-[11px] text-[#94A3B8]">
                  HMAC-SHA256 Secret:{' '}
                  <span className={webhookSecretConfigured ? 'text-[#10B981] font-mono' : 'text-[#FBBF24] font-mono'}>
                    {webhookSecretConfigured ? 'CONFIGURED' : 'UNSET (set SUPPLIER_WEBHOOK_SECRET in Secrets)'}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => void fetchWebhookEvents()}
                className="h-7 px-2.5 rounded bg-[#161B26] border border-white/10 text-[11px] text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> Poll Events
              </button>
            </div>

            {webhookEvents.length === 0 ? (
              <div className="p-4 border border-dashed border-white/10 rounded text-[11px] text-[#64748B]">
                No signed supplier webhook events received on this server instance yet. External PMS/GDS systems sign JSON payloads with HMAC-SHA256 header <code className="font-mono text-[#94A3B8]">x-routeguard-signature</code>.
              </div>
            ) : (
              <div className="space-y-2">
                {webhookEvents.map((ev) => (
                  <div
                    key={ev.eventId}
                    className="p-3 bg-[#161B26] border border-white/[0.08] rounded flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="text-[#10B981] font-semibold">{ev.eventType}</span>
                        <span className="text-[#F8FAFC]">{ev.supplierId}</span>
                        <span className="text-[#64748B]">{ev.receivedAtIso.slice(11, 19)} UTC</span>
                      </div>
                      <div className="text-[#94A3B8]">{ev.note}</div>
                    </div>
                    {isAdmin && (
                      <button
                        type="button"
                        disabled={applyingWebhookId === ev.eventId}
                        onClick={() => void handleApplyWebhookEvent(ev)}
                        className="h-7 px-3 rounded bg-[#F59E0B] hover:bg-[#FBBF24] text-[#090B10] font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {applyingWebhookId === ev.eventId ? 'Applying...' : 'Apply to Firestore'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 3: Verification Rules & Thresholds */}
      {activeTab === 'rules' && (
        <section className="exec-card rounded-lg p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
            <div>
              <h3 className="text-sm font-bold text-[#F8FAFC]">
                FastAPI Multi-Agent Rule Engine Configuration
              </h3>
              <p className="text-xs text-[#94A3B8]">
                These parameters are stored in <code className="font-mono">ruleConfigs/active</code> and forwarded to the external FastAPI <code className="font-mono">/verify</code> pipeline on every run.
              </p>
            </div>
            {isAdmin ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleResetRules()}
                  disabled={savingRules}
                  className="h-8 px-3 rounded-md bg-[#161B26] border border-white/10 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset Defaults
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveRules()}
                  disabled={savingRules}
                  className="h-8 px-4 rounded-md bg-[#F59E0B] hover:bg-[#FBBF24] text-[#090B10] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingRules ? 'Saving...' : 'Save Active Rules'}
                </button>
              </div>
            ) : (
              <span className="text-xs text-[#FBBF24] inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" /> Read-only (Admin role required to edit)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-xs">
            <label className="p-4 bg-[#161B26] border border-white/[0.08] rounded-lg space-y-2 block">
              <span className="font-semibold text-[#F8FAFC]">Critical Violation Weight</span>
              <p className="text-[11px] text-[#94A3B8]">Risk points added per CRITICAL violation (e.g., double booking, gate curfew).</p>
              <input
                type="number"
                disabled={!isAdmin}
                min={1}
                max={100}
                value={draftRules.criticalWeight}
                onChange={(e) =>
                  setDraftRules({ ...draftRules, criticalWeight: Number(e.target.value) || 35 })
                }
                className="w-full px-3 py-2 bg-[#090B10] border border-white/10 rounded font-mono text-[#F8FAFC] disabled:opacity-60"
              />
            </label>

            <label className="p-4 bg-[#161B26] border border-white/[0.08] rounded-lg space-y-2 block">
              <span className="font-semibold text-[#F8FAFC]">High Violation Weight</span>
              <p className="text-[11px] text-[#94A3B8]">Risk points added per HIGH violation (e.g., deposit shortfall, buffer breach).</p>
              <input
                type="number"
                disabled={!isAdmin}
                min={1}
                max={100}
                value={draftRules.highWeight}
                onChange={(e) =>
                  setDraftRules({ ...draftRules, highWeight: Number(e.target.value) || 20 })
                }
                className="w-full px-3 py-2 bg-[#090B10] border border-white/10 rounded font-mono text-[#F8FAFC] disabled:opacity-60"
              />
            </label>

            <label className="p-4 bg-[#161B26] border border-white/[0.08] rounded-lg space-y-2 block">
              <span className="font-semibold text-[#F8FAFC]">Rate Drift Tolerance (%)</span>
              <p className="text-[11px] text-[#94A3B8]">Max live supplier tariff surge allowed before flagging RATE_CUTOFF_DRIFT.</p>
              <input
                type="number"
                disabled={!isAdmin}
                min={0}
                max={100}
                step="0.5"
                value={draftRules.rateDriftThresholdPct}
                onChange={(e) =>
                  setDraftRules({
                    ...draftRules,
                    rateDriftThresholdPct: Number(e.target.value) || 0,
                  })
                }
                className="w-full px-3 py-2 bg-[#090B10] border border-white/10 rounded font-mono text-[#F8FAFC] disabled:opacity-60"
              />
            </label>

            <label className="p-4 bg-[#161B26] border border-white/[0.08] rounded-lg space-y-2 block">
              <span className="font-semibold text-[#F8FAFC]">Global Min Transfer Buffer (mins)</span>
              <p className="text-[11px] text-[#94A3B8]">Floor applied across all sequential leg transitions (0 = use leg-level minimum).</p>
              <input
                type="number"
                disabled={!isAdmin}
                min={0}
                max={480}
                value={draftRules.globalMinBufferOverrideMins}
                onChange={(e) =>
                  setDraftRules({
                    ...draftRules,
                    globalMinBufferOverrideMins: Number(e.target.value) || 0,
                  })
                }
                className="w-full px-3 py-2 bg-[#090B10] border border-white/10 rounded font-mono text-[#F8FAFC] disabled:opacity-60"
              />
            </label>

            <label className="p-4 bg-[#161B26] border border-white/[0.08] rounded-lg space-y-2 block">
              <span className="font-semibold text-[#F8FAFC]">Default Park Gate Curfew (EAT)</span>
              <p className="text-[11px] text-[#94A3B8]">Fallback East Africa Time curfew (HH:MM) for park &amp; transfer legs.</p>
              <input
                type="text"
                disabled={!isAdmin}
                value={draftRules.defaultGateCurfewEat}
                onChange={(e) =>
                  setDraftRules({ ...draftRules, defaultGateCurfewEat: e.target.value })
                }
                className="w-full px-3 py-2 bg-[#090B10] border border-white/10 rounded font-mono text-[#F8FAFC] disabled:opacity-60"
              />
            </label>

            <label className="p-4 bg-[#161B26] border border-white/[0.08] rounded-lg space-y-2 block">
              <span className="font-semibold text-[#F8FAFC]">Max Risk Score Cap</span>
              <p className="text-[11px] text-[#94A3B8]">Ceiling applied to aggregated verification risk scores (10–100).</p>
              <input
                type="number"
                disabled={!isAdmin}
                min={10}
                max={100}
                value={draftRules.maxRiskScore}
                onChange={(e) =>
                  setDraftRules({ ...draftRules, maxRiskScore: Number(e.target.value) || 100 })
                }
                className="w-full px-3 py-2 bg-[#090B10] border border-white/10 rounded font-mono text-[#F8FAFC] disabled:opacity-60"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <label className="p-4 bg-[#161B26] border border-white/[0.08] rounded-lg flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={draftRules.enforceDepositLock}
                onChange={(e) =>
                  setDraftRules({ ...draftRules, enforceDepositLock: e.target.checked })
                }
                className="mt-0.5"
              />
              <div>
                <div className="font-semibold text-[#F8FAFC]">Enforce Deposit Lock</div>
                <div className="text-[11px] text-[#94A3B8]">Flag DEPOSIT_SHORTFALL when paid amount falls under supplier % lock.</div>
              </div>
            </label>

            <label className="p-4 bg-[#161B26] border border-white/[0.08] rounded-lg flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={draftRules.enforceCurfewLock}
                onChange={(e) =>
                  setDraftRules({ ...draftRules, enforceCurfewLock: e.target.checked })
                }
                className="mt-0.5"
              />
              <div>
                <div className="font-semibold text-[#F8FAFC]">Enforce EAT Gate Curfews</div>
                <div className="text-[11px] text-[#94A3B8]">Block transfers arriving past Kenya Wildlife Service gate curfews.</div>
              </div>
            </label>

            <label className="p-4 bg-[#161B26] border border-white/[0.08] rounded-lg flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={draftRules.autoRollbackOnConflict}
                onChange={(e) =>
                  setDraftRules({ ...draftRules, autoRollbackOnConflict: e.target.checked })
                }
                className="mt-0.5"
              />
              <div>
                <div className="font-semibold text-[#F8FAFC]">Compensating Downstream Rollback</div>
                <div className="text-[11px] text-[#94A3B8]">Automatically mark impacted downstream legs ROLLED_BACK on conflict.</div>
              </div>
            </label>
          </div>
        </section>
      )}

      {/* TAB 4: User Access & Roles */}
      {activeTab === 'users' && (
        <section className="exec-card rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#F8FAFC]">
                Role-Based Access Control (Firestore <code className="font-mono">/admins</code> + <code className="font-mono">/users</code>)
              </h3>
              <p className="text-xs text-[#94A3B8]">
                Security rules enforce email verification and DB-backed Admin grants for supplier &amp; rule writes.
              </p>
            </div>
            {loadingUsers && <span className="text-xs text-[#38BDF8]">Loading...</span>}
          </div>

          {!isAdmin ? (
            <div className="p-8 text-center text-xs text-[#94A3B8] space-y-2">
              <KeyRound className="w-6 h-6 text-[#FBBF24] mx-auto" />
              <div className="font-semibold text-[#F8FAFC]">Operator Role Active</div>
              <p>
                Directory listing and Admin role grants are restricted by Firestore Security Rules to verified Administrators.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {usersList.map((u) => {
                const isBootstrap =
                  u.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
                return (
                  <div
                    key={u.uid}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#F8FAFC]">
                          {u.displayName || u.email}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                            u.hasAdminGrant
                              ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30'
                              : 'bg-white/[0.04] text-[#94A3B8] border-white/10'
                          }`}
                        >
                          {u.hasAdminGrant ? 'ADMIN' : 'OPERATOR'}
                        </span>
                        {isBootstrap && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#F59E0B]/15 text-[#FBBF24] border border-[#F59E0B]/30">
                            BOOTSTRAPPED
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#94A3B8] font-mono">
                        {u.email} · uid:{u.uid}
                      </div>
                    </div>

                    {!isBootstrap && (
                      <button
                        type="button"
                        disabled={roleBusyUid === u.uid}
                        onClick={() => void handleToggleAdmin(u)}
                        className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 border ${
                          u.hasAdminGrant
                            ? 'bg-[#F43F5E]/10 border-[#F43F5E]/35 text-[#F43F5E] hover:bg-[#F43F5E]/20'
                            : 'bg-[#10B981]/15 border-[#10B981]/35 text-[#10B981] hover:bg-[#10B981]/25'
                        }`}
                      >
                        {u.hasAdminGrant ? (
                          <>
                            <Shield className="w-3.5 h-3.5" /> Revoke Admin
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="w-3.5 h-3.5" /> Promote to Admin
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 5: Client Channels, Optional Secrets & Onboarding Guide */}
      {activeTab === 'channels' && (
        <div className="space-y-5">
          {/* How Safari Desk Works Without These 5 Values Yet */}
          <section className="exec-card rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[#F8FAFC]">
                  How Safari Desk Operates Right Now (All 5 Secrets Unset / Optional)
                </h3>
                <p className="text-xs text-[#94A3B8]">
                  These five variables are only needed when connecting live supplier webhooks and automated client Email/WhatsApp delivery. Everything else runs end-to-end immediately with zero keys set.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void fetchChannelStatus();
                  void fetchWebhookEvents();
                }}
                disabled={loadingChannelStatus}
                className="h-8 px-3 rounded-md bg-[#161B26] hover:bg-white/10 border border-white/10 text-xs font-medium text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingChannelStatus ? 'animate-spin' : ''}`} />
                Refresh Secret Status
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-lg bg-[#161B26] border border-[#10B981]/25 space-y-1.5">
                <div className="font-semibold text-[#10B981]">1. Client Intake Works Live</div>
                <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                  Capture inquiries in <span className="text-[#F8FAFC]">Intake &amp; Quotes</span>, persist them to Cloud Firestore, and convert any request into editable itinerary legs.
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-[#161B26] border border-[#10B981]/25 space-y-1.5">
                <div className="font-semibold text-[#10B981]">2. FastAPI &amp; Gemini Run Live</div>
                <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                  Strict verification against <code className="font-mono text-[#F8FAFC]">BACKEND_VERIFIER_URL</code>, HITL sign-offs, and Gemini proposal ranking work without client channel keys.
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-[#161B26] border border-[#10B981]/25 space-y-1.5">
                <div className="font-semibold text-[#10B981]">3. Manual Shareable Quotes</div>
                <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                  Publish zero-PII quote links (<code className="font-mono text-[#F8FAFC]">?quote=...</code>) to share manually with clients while automated Email/WhatsApp reports{' '}
                  <code className="font-mono text-[#FBBF24]">UNCONFIGURED_CHANNEL</code>.
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-[#161B26] border border-[#10B981]/25 space-y-1.5">
                <div className="font-semibold text-[#10B981]">4. CSV/JSON Rate Sheets</div>
                <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                  Upload or edit supplier availability, tariffs, and curfews directly in <span className="text-[#F8FAFC]">Suppliers &amp; Tariffs</span> while external webhooks stay disabled (<code className="font-mono text-[#FBBF24]">503</code>).
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-[#090B10] border border-[#38BDF8]/30 text-[11px] text-[#CBD5E1] flex flex-wrap items-start gap-2.5">
              <Lock className="w-4 h-4 text-[#38BDF8] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-[#F8FAFC]">
                  Where to Enter Private Keys &amp; Tokens: AI Studio Settings → Secrets (Server-Only)
                </div>
                <p className="text-[#94A3B8] leading-relaxed">
                  To protect client credentials, API keys and shared signing secrets are never stored in browser forms or Firestore documents. Open{' '}
                  <span className="text-[#F8FAFC] font-medium">Settings → Secrets</span> in AI Studio (or your deployment environment variables), paste the exact variable name and value below, and restart the server—status badges update automatically.
                </p>
              </div>
            </div>
          </section>

          {/* Step-by-Step Onboarding Cards for Each of the 5 Variables */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            {/* 1. SUPPLIER_WEBHOOK_SECRET */}
            <div className="exec-card rounded-lg p-5 space-y-3 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Webhook className="w-4 h-4 text-[#38BDF8]" />
                  <code className="font-mono text-sm font-bold text-[#F8FAFC]">
                    SUPPLIER_WEBHOOK_SECRET
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyText('NAME_WEBHOOK', 'SUPPLIER_WEBHOOK_SECRET')}
                    className="h-6 px-2 rounded bg-[#161B26] border border-white/10 text-[10px] text-[#94A3B8] hover:text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey === 'NAME_WEBHOOK' ? (
                      <Check className="w-3 h-3 text-[#10B981]" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    Copy Name
                  </button>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded text-[11px] font-mono border ${
                    channelStatus?.webhookSecretConfigured
                      ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/35'
                      : 'bg-[#F59E0B]/15 text-[#FBBF24] border-[#F59E0B]/35'
                  }`}
                >
                  {channelStatus?.webhookSecretConfigured
                    ? 'CONFIGURED ON SERVER'
                    : 'UNSET (Works Without It)'}
                </span>
              </div>

              <p className="text-[#94A3B8]">
                Verifies HMAC-SHA256 signatures on real-time lodge/airline cancellation or rate pushes sent to{' '}
                <code className="font-mono text-[#F8FAFC]">POST /api/webhooks/supplier</code>. No third-party account is needed—you create this secret yourself.
              </p>

              <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-[#CBD5E1]">
                <li>
                  Click <span className="text-[#F8FAFC] font-medium">Generate Random Secret</span> below (or create any 32+ character secret string).
                </li>
                <li>
                  Paste it into <span className="text-[#F8FAFC] font-medium">AI Studio Settings → Secrets</span> under Name{' '}
                  <code className="font-mono text-[#38BDF8]">SUPPLIER_WEBHOOK_SECRET</code>.
                </li>
                <li>
                  Give that same string to the supplier PMS or demo webhook script to sign payloads in the{' '}
                  <code className="font-mono text-[#F8FAFC]">X-RouteGuard-Signature</code> header.
                </li>
              </ol>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleGenerateDemoWebhookSecret}
                  className="h-8 px-3 rounded bg-[#161B26] hover:bg-white/10 border border-[#38BDF8]/35 text-[#38BDF8] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Generate 32-Byte Secret for Settings → Secrets
                </button>
                {generatedWebhookSecret && (
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-[#090B10] border border-white/10 font-mono text-[11px] text-[#10B981]">
                    <span className="select-all">{generatedWebhookSecret}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyText('GEN_SECRET', generatedWebhookSecret)}
                      className="text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                      title="Copy generated secret"
                    >
                      {copiedKey === 'GEN_SECRET' ? (
                        <Check className="w-3.5 h-3.5 text-[#10B981]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* 2. RESEND_API_KEY & 3. NOTIFICATION_FROM_EMAIL */}
            <div className="exec-card rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#10B981]" />
                  <span className="font-bold text-sm text-[#F8FAFC]">Email Channel (Resend)</span>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded text-[11px] font-mono border ${
                    channelStatus?.emailConfigured
                      ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/35'
                      : 'bg-[#F59E0B]/15 text-[#FBBF24] border-[#F59E0B]/35'
                  }`}
                >
                  {channelStatus?.emailConfigured ? 'CONFIGURED' : 'UNSET (Reports UNCONFIGURED_CHANNEL)'}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {['RESEND_API_KEY', 'NOTIFICATION_FROM_EMAIL'].map((varName) => (
                  <button
                    key={varName}
                    type="button"
                    onClick={() => void handleCopyText(varName, varName)}
                    className="h-6 px-2 rounded bg-[#090B10] border border-white/10 font-mono text-[11px] text-[#38BDF8] hover:border-[#38BDF8]/40 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {varName}
                    {copiedKey === varName ? (
                      <Check className="w-3 h-3 text-[#10B981]" />
                    ) : (
                      <Copy className="w-3 h-3 text-[#94A3B8]" />
                    )}
                  </button>
                ))}
              </div>

              <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-[#CBD5E1]">
                <li>
                  <span className="font-semibold text-[#F8FAFC]">Demo / Sandbox:</span> Sign up free at{' '}
                  <code className="font-mono text-[#F8FAFC]">resend.com</code> → <span className="text-[#F8FAFC]">API Keys → Create API Key</span> (<code className="font-mono">re_...</code>) → save as{' '}
                  <code className="font-mono text-[#38BDF8]">RESEND_API_KEY</code> in Settings → Secrets.
                </li>
                <li>
                  For <code className="font-mono text-[#38BDF8]">NOTIFICATION_FROM_EMAIL</code>, use Resend&apos;s built-in sandbox sender{' '}
                  <button
                    type="button"
                    onClick={() => void handleCopyText('SANDBOX_FROM', 'onboarding@resend.dev')}
                    className="px-1.5 py-0.5 rounded bg-[#161B26] border border-white/10 font-mono text-[#10B981] inline-flex items-center gap-1 cursor-pointer"
                  >
                    onboarding@resend.dev
                    {copiedKey === 'SANDBOX_FROM' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  </button>{' '}
                  for instant demo emails (delivers to your own Resend email without domain DNS setup).
                </li>
                <li>
                  <span className="font-semibold text-[#F8FAFC]">Client Onboarding:</span> Verify the client&apos;s domain in Resend → <span className="text-[#F8FAFC]">Domains</span> and update{' '}
                  <code className="font-mono">NOTIFICATION_FROM_EMAIL</code> to e.g.{' '}
                  <code className="font-mono text-[#94A3B8]">Safari Desk &lt;ops@clientdomain.com&gt;</code>.
                </li>
              </ol>
            </div>

            {/* 4. WHATSAPP_TOKEN & 5. WHATSAPP_PHONE_NUMBER_ID */}
            <div className="exec-card rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-[#10B981]" />
                  <span className="font-bold text-sm text-[#F8FAFC]">WhatsApp Cloud API</span>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded text-[11px] font-mono border ${
                    channelStatus?.whatsappConfigured
                      ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/35'
                      : 'bg-[#F59E0B]/15 text-[#FBBF24] border-[#F59E0B]/35'
                  }`}
                >
                  {channelStatus?.whatsappConfigured ? 'CONFIGURED' : 'UNSET (Reports UNCONFIGURED_CHANNEL)'}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'].map((varName) => (
                  <button
                    key={varName}
                    type="button"
                    onClick={() => void handleCopyText(varName, varName)}
                    className="h-6 px-2 rounded bg-[#090B10] border border-white/10 font-mono text-[11px] text-[#38BDF8] hover:border-[#38BDF8]/40 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {varName}
                    {copiedKey === varName ? (
                      <Check className="w-3 h-3 text-[#10B981]" />
                    ) : (
                      <Copy className="w-3 h-3 text-[#94A3B8]" />
                    )}
                  </button>
                ))}
              </div>

              <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-[#CBD5E1]">
                <li>
                  <span className="font-semibold text-[#F8FAFC]">Demo / Sandbox:</span> Open{' '}
                  <code className="font-mono text-[#F8FAFC]">developers.facebook.com</code> → Create Business App → add <span className="text-[#F8FAFC]">WhatsApp → API Setup</span>.
                </li>
                <li>
                  Copy the free 24-hour <span className="text-[#F8FAFC]">Temporary access token</span> into Settings → Secrets as{' '}
                  <code className="font-mono text-[#38BDF8]">WHATSAPP_TOKEN</code>, and copy the numeric{' '}
                  <span className="text-[#F8FAFC]">Phone number ID</span> (not the <code className="font-mono">+...</code> number) as{' '}
                  <code className="font-mono text-[#38BDF8]">WHATSAPP_PHONE_NUMBER_ID</code>.
                </li>
                <li>
                  <span className="font-semibold text-[#F8FAFC]">Client Onboarding:</span> Whitelist recipient phone numbers in sandbox or generate a permanent System User token in the client&apos;s Meta Business Manager with{' '}
                  <code className="font-mono text-[#94A3B8]">whatsapp_business_messaging</code>.
                </li>
              </ol>
            </div>
          </section>

          {/* Live Channel Test Harness */}
          <section className="exec-card rounded-lg p-5 space-y-4 text-xs">
            <div>
              <h3 className="text-sm font-bold text-[#F8FAFC]">
                Verify Channel Delivery (Non-Secret Test Probe)
              </h3>
              <p className="text-[11px] text-[#94A3B8]">
                After saving Secrets and restarting the server, send a live test dispatch to confirm Email and WhatsApp credentials are active.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <label className="block space-y-1">
                <span className="text-[11px] text-[#94A3B8]">Test Recipient Email</span>
                <input
                  type="email"
                  value={testRecipientEmail}
                  onChange={(e) => setTestRecipientEmail(e.target.value)}
                  placeholder="ops@example.com"
                  className="w-full px-3 py-2 rounded bg-[#090B10] border border-white/10 text-[#F8FAFC] text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[#94A3B8]">Test WhatsApp Number (E.164)</span>
                <input
                  type="text"
                  value={testRecipientPhone}
                  onChange={(e) => setTestRecipientPhone(e.target.value)}
                  placeholder="+254700000000"
                  className="w-full px-3 py-2 rounded bg-[#090B10] border border-white/10 text-[#F8FAFC] font-mono text-xs"
                />
              </label>
              <button
                type="button"
                disabled={testingDispatch}
                onClick={() => void handleTestNotificationChannels()}
                className="h-9 px-4 rounded-md bg-[#F59E0B] hover:bg-[#FBBF24] text-[#090B10] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5" />
                {testingDispatch ? 'Probing Channels...' : 'Test Email & WhatsApp Dispatch'}
              </button>
            </div>

            {lastDispatchResult && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <div className="p-3 rounded bg-[#161B26] border border-white/10 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#F8FAFC]">Email Outcome</span>
                    <span className="font-mono text-[10px] text-[#FBBF24]">
                      {lastDispatchResult.channels.email.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#94A3B8]">
                    {lastDispatchResult.channels.email.detail}
                  </p>
                </div>
                <div className="p-3 rounded bg-[#161B26] border border-white/10 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#F8FAFC]">WhatsApp Outcome</span>
                    <span className="font-mono text-[10px] text-[#FBBF24]">
                      {lastDispatchResult.channels.whatsapp.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#94A3B8]">
                    {lastDispatchResult.channels.whatsapp.detail}
                  </p>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
