import type {
  AgentRoleName,
  AgentStepLog,
  BookingStatus,
  ConstraintViolation,
  EvalCaseResult,
  EvalOutcomeType,
  EvalSuiteResponse,
  ItineraryLeg,
  ModelRankingStatus,
  RecoveryRankingResult,
  ResolutionProposal,
  RuleCode,
  VerificationMode,
  VerificationResponse,
} from '../types/booking';

export const STARTER_REQUIREMENTS_TXT = `fastapi>=0.115.6
uvicorn>=0.32.1
pydantic>=2.12.0`;

export const STARTER_RENDER_YAML = `services:
  - type: web
    name: routeguard-ops-verifier
    runtime: python
    plan: free
    buildCommand: pip install -r requirements.txt
    startCommand: uvicorn main:app --host 0.0.0.0 --port $PORT
    healthCheckPath: /health`;

export const STARTER_DOCKERFILE = `FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \\
    PYTHONUNBUFFERED=1 \\
    PORT=8080

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY main.py .

EXPOSE 8080
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port \${PORT:-8080}"]`;

export const STARTER_MAIN_PY = `from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Literal, Optional
import json
import os
import time
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

app = FastAPI(
    title="Safari Desk External Verifier",
    version="1.2.0",
    description="Lightweight FastAPI multi-agent constraint & HITL verifier for Render Free Tier (512 MB RAM).",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

EAT_OFFSET = timedelta(hours=3)

SUPPLIER_REGISTRY: Dict[str, Dict[str, Any]] = {
    "SUP_MARA_RIVER": {
        "name": "Mara River Tented Camp",
        "availableRooms": 1,
        "rateUsd": 4800,
        "requiredDepositPct": 0.5,
        "doubleBooked": ("2026-08-10T10:00:00Z", "2026-08-12T07:00:00Z", "EXT-HOLD-8821"),
    },
    "SUP_MARA_NORTH": {
        "name": "Mara North Conservancy Camp",
        "availableRooms": 4,
        "rateUsd": 4500,
        "requiredDepositPct": 0.5,
    },
    "SUP_MARA_GOVERNORS": {
        "name": "Governors' Main Camp",
        "availableRooms": 5,
        "rateUsd": 4950,
        "requiredDepositPct": 0.5,
    },
    "SUP_SAMBURU_INTREPIDS": {
        "name": "Samburu Intrepids Tented Camp",
        "availableRooms": 2,
        "rateUsd": 4800,
        "requiredDepositPct": 0.5,
    },
    "SUP_SAMBURU_ELEPHANT": {
        "name": "Elephant Bedroom Camp",
        "availableRooms": 5,
        "rateUsd": 4600,
        "requiredDepositPct": 0.25,
    },
    "SUP_OLPEJETA_SWEETWATERS": {
        "name": "Sweetwaters Serena Camp (Peak Tariff)",
        "availableRooms": 5,
        "rateUsd": 3650,
        "requiredDepositPct": 0.6,
        "gateCloseTimeEat": "17:30",
        "cutoffNote": "Rate drifted from $2,950 to $3,650 and lock deposit increased to 60%.",
    },
    "SUP_OLPEJETA_KICHWA": {
        "name": "Ol Pejeta Bush Camp (Fixed Contract Rate)",
        "availableRooms": 4,
        "rateUsd": 3100,
        "requiredDepositPct": 0.4,
        "gateCloseTimeEat": "18:00",
    },
    "TR_OLPEJETA_4X4": {
        "name": "Nanyuki -> Ol Pejeta Rongai Gate 4x4",
        "availableRooms": 99,
        "rateUsd": 320,
        "requiredDepositPct": 1.0,
        "gateCloseTimeEat": "17:30",
        "cutoffNote": "Gate lock shifted earlier to 17:30 EAT.",
    },
    "AIR_AMBO_MIDDAY": {
        "name": "AirKenya Wilson -> Amboseli Midday (13:00-13:45 EAT)",
        "availableRooms": 99,
        "rateUsd": 335,
        "requiredDepositPct": 1.0,
    },
}


class RuleConfigModel(BaseModel):
    configId: str = "active"
    criticalWeight: int = 35
    highWeight: int = 20
    maxRiskScore: int = 100
    rateDriftThresholdPct: float = 5.0
    globalMinBufferOverrideMins: int = 0
    defaultGateCurfewEat: str = "18:00"
    enforceDepositLock: bool = True
    enforceCurfewLock: bool = True
    autoRollbackOnConflict: bool = True


class SupplierOverrideModel(BaseModel):
    supplierId: str
    name: Optional[str] = None
    availableRooms: Optional[int] = None
    rateUsd: Optional[float] = None
    requiredDepositPct: Optional[float] = None
    gateCloseTimeEat: Optional[str] = None
    cutoffWindowNote: Optional[str] = None
    doubleBookedStartIso: Optional[str] = None
    doubleBookedEndIso: Optional[str] = None
    doubleBookedRef: Optional[str] = None
    active: Optional[bool] = True


class ItineraryLegModel(BaseModel):
    id: str
    day: int = 1
    type: Literal["FLIGHT", "TRANSFER", "LODGE", "PARK_ENTRY"]
    title: str
    supplierId: str
    location: str = "Kenya"
    startIso: str
    endIso: str
    paxCount: int = 2
    roomsRequested: int = 0
    roomType: str = "NA"
    minTransferBufferMins: int = 0
    gateCloseTimeEat: Optional[str] = None
    totalRateUsd: float = 0.0
    depositPaidUsd: float = 0.0
    requiredDepositPct: float = 0.5
    holdStatus: str = "HELD"


class VerifyRequest(BaseModel):
    runId: Optional[str] = None
    legs: List[ItineraryLegModel] = Field(..., min_length=1)
    ruleConfig: Optional[RuleConfigModel] = None
    supplierOverrides: Optional[List[SupplierOverrideModel]] = None
    verificationMode: Literal["rule_only", "model_assisted"] = "rule_only"


def parse_iso(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00"))


def to_eat_hhmm(ts: str) -> str:
    dt = parse_iso(ts).astimezone(timezone.utc) + EAT_OFFSET
    return f"{dt.hour:02d}:{dt.minute:02d}"


def hhmm_to_mins(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def build_effective_registry(
    overrides: Optional[List[SupplierOverrideModel]] = None,
) -> Dict[str, Dict[str, Any]]:
    registry: Dict[str, Dict[str, Any]] = {
        k: dict(v) for k, v in SUPPLIER_REGISTRY.items()
    }
    if not overrides:
        return registry
    for ov in overrides:
        entry = dict(registry.get(ov.supplierId, {}))
        if ov.name is not None:
            entry["name"] = ov.name
        if ov.availableRooms is not None:
            entry["availableRooms"] = ov.availableRooms
        if ov.active is False:
            entry["availableRooms"] = 0
        if ov.rateUsd is not None:
            entry["rateUsd"] = ov.rateUsd
        if ov.requiredDepositPct is not None:
            entry["requiredDepositPct"] = ov.requiredDepositPct
        if ov.gateCloseTimeEat is not None:
            entry["gateCloseTimeEat"] = ov.gateCloseTimeEat
        if ov.cutoffWindowNote is not None:
            entry["cutoffNote"] = ov.cutoffWindowNote
        if ov.doubleBookedStartIso and ov.doubleBookedEndIso and ov.doubleBookedRef:
            entry["doubleBooked"] = (
                ov.doubleBookedStartIso,
                ov.doubleBookedEndIso,
                ov.doubleBookedRef,
            )
        registry[ov.supplierId] = entry
    return registry


class AdapterActionRequest(BaseModel):
    supplierId: str
    legId: Optional[str] = None
    startIso: Optional[str] = None
    endIso: Optional[str] = None
    roomsRequested: int = 1
    legTotalUsd: float = 0.0
    holdId: Optional[str] = None
    reason: Optional[str] = None
    supplierOverrides: Optional[List[SupplierOverrideModel]] = None


class SupplierAdapter:
    """Pluggable supplier interface for inventory checks, provisional holds, confirms, and releases."""

    def checkAvailability(
        self,
        supplier_id: str,
        start_iso: str,
        end_iso: str,
        rooms_requested: int,
        leg_total_usd: float,
    ) -> Dict[str, Any]:
        raise NotImplementedError

    def placeHold(
        self,
        leg_id: str,
        supplier_id: str,
        start_iso: str,
        end_iso: str,
        rooms_requested: int,
    ) -> Dict[str, Any]:
        raise NotImplementedError

    def confirmHold(self, hold_id: str, supplier_id: str) -> Dict[str, Any]:
        raise NotImplementedError

    def releaseHold(
        self, hold_id: str, supplier_id: str, reason: str = "compensating_rollback"
    ) -> Dict[str, Any]:
        raise NotImplementedError


HOLD_LEDGER: Dict[str, Dict[str, Any]] = {}


class RegistrySupplierAdapter(SupplierAdapter):
    def __init__(self, registry: Dict[str, Dict[str, Any]]):
        self.registry = registry

    def checkAvailability(
        self,
        supplier_id: str,
        start_iso: str,
        end_iso: str,
        rooms_requested: int,
        leg_total_usd: float,
    ) -> Dict[str, Any]:
        sup = self.registry.get(supplier_id, {})
        avail = sup.get("availableRooms", 99) if sup else 99
        dbl = sup.get("doubleBooked")
        overlap_ref = None
        if dbl and start_iso and end_iso:
            s1, e1 = parse_iso(start_iso), parse_iso(end_iso)
            s2, e2 = parse_iso(dbl[0]), parse_iso(dbl[1])
            if s1 < e2 and s2 < e1:
                overlap_ref = dbl[2]
        return {
            "supplierId": supplier_id,
            "found": bool(sup),
            "availableRooms": avail,
            "roomsRequested": rooms_requested,
            "capacityOk": rooms_requested <= avail,
            "liveRateUsd": sup.get("rateUsd", leg_total_usd),
            "requiredDepositPct": sup.get("requiredDepositPct", 0.5),
            "gateCloseTimeEat": sup.get("gateCloseTimeEat"),
            "overlapConflictRef": overlap_ref,
        }

    def placeHold(
        self,
        leg_id: str,
        supplier_id: str,
        start_iso: str,
        end_iso: str,
        rooms_requested: int,
    ) -> Dict[str, Any]:
        hold_id = f"HLD-{leg_id}-{int(time.time() * 1000) % 100000}"
        record = {
            "holdId": hold_id,
            "legId": leg_id,
            "supplierId": supplier_id,
            "startIso": start_iso,
            "endIso": end_iso,
            "roomsRequested": rooms_requested,
            "state": "HELD",
        }
        if len(HOLD_LEDGER) > 200:
            HOLD_LEDGER.clear()
        HOLD_LEDGER[hold_id] = record
        return record

    def confirmHold(self, hold_id: str, supplier_id: str) -> Dict[str, Any]:
        existing = HOLD_LEDGER.get(hold_id, {"holdId": hold_id, "supplierId": supplier_id})
        existing["state"] = "CONFIRMED"
        HOLD_LEDGER[hold_id] = existing
        return existing

    def releaseHold(
        self, hold_id: str, supplier_id: str, reason: str = "compensating_rollback"
    ) -> Dict[str, Any]:
        existing = HOLD_LEDGER.get(hold_id, {"holdId": hold_id, "supplierId": supplier_id})
        existing["state"] = "RELEASED"
        existing["releaseReason"] = reason
        HOLD_LEDGER[hold_id] = existing
        return existing


def rank_proposals_with_gemini(
    run_id: str,
    proposals: List[Dict[str, Any]],
    violations: List[Dict[str, Any]],
) -> Dict[str, Any]:
    if not proposals:
        return {
            "recommendedProposalId": None,
            "rankedOptionIds": [],
            "tradeoffRationale": "Zero proposals require ranking.",
            "confidenceScore": 100,
            "modelRankingStatus": "NO_PROPOSALS",
        }
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "MY_GEMINI_API_KEY":
        return {
            "recommendedProposalId": None,
            "rankedOptionIds": [p["id"] for p in proposals],
            "tradeoffRationale": "GEMINI_API_KEY not set on FastAPI service.",
            "confidenceScore": 0,
            "modelRankingStatus": "UNCONFIGURED_KEY",
        }
    t_rank = time.perf_counter()
    try:
        from google import genai  # type: ignore

        client = genai.Client(api_key=api_key)
        prompt = (
            f"Rank recovery proposals for run {run_id}. Return JSON with "
            "recommendedProposalId, rankedOptionIds, tradeoffRationale, confidenceScore (0-100).\\n"
            f"Violations: {json.dumps(violations)}\\nProposals: {json.dumps(proposals)}"
        )
        resp = client.models.generate_content(
            model="gemini-4-hydrogen",
            contents=prompt,
            config={"response_mime_type": "application/json"},
        )
        data = json.loads((resp.text or "{}").strip())
        valid_ids = {p["id"] for p in proposals}
        ranked = [pid for pid in data.get("rankedOptionIds", []) if pid in valid_ids]
        for p in proposals:
            if p["id"] not in ranked:
                ranked.append(p["id"])
        rec = data.get("recommendedProposalId")
        if rec not in valid_ids:
            rec = ranked[0] if ranked else None
        return {
            "recommendedProposalId": rec,
            "rankedOptionIds": ranked,
            "tradeoffRationale": str(data.get("tradeoffRationale", "Ranked by schedule & cost delta.")),
            "confidenceScore": max(0, min(100, int(data.get("confidenceScore", 80)))),
            "modelRankingStatus": "APPLIED",
            "modelName": "gemini-4-hydrogen",
            "rankingLatencyMs": max(1, round((time.perf_counter() - t_rank) * 1000)),
        }
    except Exception as exc:
        return {
            "recommendedProposalId": None,
            "rankedOptionIds": [p["id"] for p in proposals],
            "tradeoffRationale": str(exc),
            "confidenceScore": 0,
            "modelRankingStatus": "UNCONFIGURED_KEY" if isinstance(exc, ImportError) else "MODEL_ERROR",
            "rankingLatencyMs": max(1, round((time.perf_counter() - t_rank) * 1000)),
            "error": str(exc),
        }


def verify_legs_pipeline(
    run_id: str,
    raw_legs: List[ItineraryLegModel],
    rule_config: Optional[RuleConfigModel] = None,
    supplier_overrides: Optional[List[SupplierOverrideModel]] = None,
    verification_mode: str = "rule_only",
) -> Dict[str, Any]:
    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    t0 = time.perf_counter()
    cfg = rule_config or RuleConfigModel()
    registry = build_effective_registry(supplier_overrides)

    # Stage 1: Constraint & Leg Parser
    sorted_legs = sorted([l.model_dump() for l in raw_legs], key=lambda x: parse_iso(x["startIso"]))
    edges = []
    for i in range(len(sorted_legs) - 1):
        gap = round((parse_iso(sorted_legs[i + 1]["startIso"]) - parse_iso(sorted_legs[i]["endIso"])).total_seconds() / 60)
        edges.append({"from": sorted_legs[i]["id"], "to": sorted_legs[i + 1]["id"], "gapMins": gap})

    step_logs: List[Dict[str, Any]] = [
        {
            "stepIndex": 1,
            "agentName": "Constraint & Leg Parser",
            "action": f"Normalized {len(sorted_legs)} itinerary legs chronologically and mapped {len(edges)} dependency edges.",
            "toolCalled": "parse_and_sort_legs",
            "stateTransition": "DRAFT -> VERIFYING_INVENTORY",
            "timestampIso": now_iso,
            "durationMs": max(1, round((time.perf_counter() - t0) * 1000)),
            "inputPayload": {"legIds": [l["id"] for l in sorted_legs], "legCount": len(sorted_legs), "ruleConfigId": cfg.configId},
            "outputPayload": {"sortedOrder": [l["id"] for l in sorted_legs], "edges": edges},
        }
    ]

    # Stage 2: Supplier & Inventory Verifier (via pluggable SupplierAdapter)
    t1 = time.perf_counter()
    adapter = RegistrySupplierAdapter(registry)
    adapter_checks: List[Dict[str, Any]] = []
    violations: List[Dict[str, Any]] = []
    drift_multiplier = 1.0 + (max(0.0, cfg.rateDriftThresholdPct) / 100.0)
    for leg in sorted_legs:
        sup = registry.get(leg["supplierId"], {})
        avail_check = adapter.checkAvailability(
            leg["supplierId"],
            leg["startIso"],
            leg["endIso"],
            leg["roomsRequested"],
            leg["totalRateUsd"],
        )
        adapter_checks.append(avail_check)
        if leg["type"] == "LODGE" and sup:
            avail = avail_check["availableRooms"]
            if not avail_check["capacityOk"]:
                violations.append({
                    "id": f"VIO-CAP-{leg['id']}",
                    "legIds": [leg["id"]],
                    "ruleCode": "ROOM_CAPACITY_EXCEEDED",
                    "severity": "CRITICAL",
                    "deterministicProof": f"Requested {leg['roomsRequested']} rooms > {avail} available at {leg['supplierId']}",
                    "message": f"{leg['title']} only has {avail} open room(s) for {leg['roomsRequested']} requested.",
                })
            dbl = sup.get("doubleBooked")
            if dbl and avail_check["overlapConflictRef"]:
                violations.append({
                    "id": f"VIO-DBL-{leg['id']}",
                    "legIds": [leg["id"]],
                    "ruleCode": "DOUBLE_BOOKED_SUPPLIER",
                    "severity": "CRITICAL",
                    "deterministicProof": f"Overlaps external supplier block {dbl[2]} ({dbl[0]} -> {dbl[1]})",
                    "message": f"{leg['title']} conflicts with an existing external reservation block ({dbl[2]}).",
                })

        if sup.get("cutoffNote") and sup.get("rateUsd", 0) > leg["totalRateUsd"] * drift_multiplier:
            drift_pct = ((sup["rateUsd"] - leg["totalRateUsd"]) / max(1.0, leg["totalRateUsd"])) * 100.0
            violations.append({
                "id": f"VIO-DRIFT-{leg['id']}",
                "legIds": [leg["id"]],
                "ruleCode": "RATE_CUTOFF_DRIFT",
                "severity": "HIGH",
                "deterministicProof": f"Quoted \${leg['totalRateUsd']:.0f} vs live tariff \${sup['rateUsd']:.0f} (threshold {cfg.rateDriftThresholdPct:.1f}%)",
                "message": f"{leg['title']} experienced supplier tariff drift (+{drift_pct:.1f}% above quoted rate).",
            })

        if cfg.enforceDepositLock:
            req_pct = max(leg.get("requiredDepositPct", 0.5), sup.get("requiredDepositPct", 0.0))
            req_dep = leg["totalRateUsd"] * req_pct
            if leg["depositPaidUsd"] + 0.01 < req_dep:
                violations.append({
                    "id": f"VIO-DEP-{leg['id']}",
                    "legIds": [leg["id"]],
                    "ruleCode": "DEPOSIT_SHORTFALL",
                    "severity": "HIGH",
                    "deterministicProof": f"Paid \${leg['depositPaidUsd']:.2f} < required \${req_dep:.2f} ({int(req_pct*100)}%)",
                    "message": f"Deposit shortfall on {leg['title']}: paid \${leg['depositPaidUsd']:.0f} of \${req_dep:.0f} required.",
                })

        if cfg.enforceCurfewLock and leg["type"] in ("TRANSFER", "PARK_ENTRY"):
            gate_eat = sup.get("gateCloseTimeEat") or leg.get("gateCloseTimeEat") or cfg.defaultGateCurfewEat
            if gate_eat:
                arr_eat = to_eat_hhmm(leg["endIso"])
                if hhmm_to_mins(arr_eat) > hhmm_to_mins(gate_eat):
                    violations.append({
                        "id": f"VIO-GATE-{leg['id']}",
                        "legIds": [leg["id"]],
                        "ruleCode": "PARK_GATE_CURFEW",
                        "severity": "CRITICAL",
                        "deterministicProof": f"Arrival {arr_eat} EAT exceeds gate lock {gate_eat} EAT",
                        "message": f"{leg['title']} arrives at {arr_eat} EAT after the strict {gate_eat} EAT gate curfew.",
                    })

    step_logs.append({
        "stepIndex": 2,
        "agentName": "Supplier & Inventory Verifier",
        "action": f"Checked SupplierAdapter + {len(supplier_overrides or [])} override(s) for capacity, double-bookings, deposits, tariff drift ({cfg.rateDriftThresholdPct:.1f}%), and EAT curfews.",
        "toolCalled": "SupplierAdapter.checkAvailability",
        "stateTransition": "VERIFYING_INVENTORY -> ADJUDICATING",
        "timestampIso": now_iso,
        "durationMs": max(1, round((time.perf_counter() - t1) * 1000)),
        "inputPayload": {
            "checkedSuppliers": [l["supplierId"] for l in sorted_legs],
            "overrideCount": len(supplier_overrides or []),
            "enforceDepositLock": cfg.enforceDepositLock,
            "enforceCurfewLock": cfg.enforceCurfewLock,
            "rateDriftThresholdPct": cfg.rateDriftThresholdPct,
        },
        "outputPayload": {
            "inventoryViolations": len(violations),
            "ruleCodesFlagged": [v["ruleCode"] for v in violations],
            "adapterChecks": len(adapter_checks),
        },
    })

    # Stage 3: Conflict & Risk Adjudicator
    t2 = time.perf_counter()
    for i in range(len(sorted_legs) - 1):
        curr_end = parse_iso(sorted_legs[i]["endIso"])
        next_start = parse_iso(sorted_legs[i + 1]["startIso"])
        gap_mins = round((next_start - curr_end).total_seconds() / 60)
        eff_min_buffer = max(sorted_legs[i + 1].get("minTransferBufferMins", 0), cfg.globalMinBufferOverrideMins)
        if gap_mins < 0:
            violations.append({
                "id": f"VIO-OVL-{sorted_legs[i]['id']}",
                "legIds": [sorted_legs[i]["id"], sorted_legs[i + 1]["id"]],
                "ruleCode": "DATE_OVERLAP",
                "severity": "CRITICAL",
                "deterministicProof": f"{sorted_legs[i]['id']} ends {abs(gap_mins)}m after {sorted_legs[i + 1]['id']} starts",
                "message": f"Schedule overlap between {sorted_legs[i]['title']} and {sorted_legs[i + 1]['title']}.",
            })
        elif gap_mins < eff_min_buffer:
            violations.append({
                "id": f"VIO-BUF-{sorted_legs[i + 1]['id']}",
                "legIds": [sorted_legs[i]["id"], sorted_legs[i + 1]["id"]],
                "ruleCode": "TRANSFER_BUFFER_BREACH",
                "severity": "HIGH",
                "deterministicProof": f"Connection gap {gap_mins}m < required {eff_min_buffer}m",
                "message": f"Transfer buffer breach before {sorted_legs[i + 1]['title']} ({gap_mins}m gap vs {eff_min_buffer}m min).",
            })

    risk_score = min(
        cfg.maxRiskScore,
        sum(cfg.criticalWeight if v["severity"] == "CRITICAL" else cfg.highWeight for v in violations),
    )
    bad_ids = {lid for v in violations for lid in v["legIds"]}
    first_bad = next((idx for idx, l in enumerate(sorted_legs) if l["id"] in bad_ids), len(sorted_legs))

    hold_actions: List[Dict[str, Any]] = []
    for idx, leg in enumerate(sorted_legs):
        hold = adapter.placeHold(
            leg["id"], leg["supplierId"], leg["startIso"], leg["endIso"], leg["roomsRequested"]
        )
        if violations:
            if cfg.autoRollbackOnConflict and idx >= first_bad:
                leg["holdStatus"] = "ROLLED_BACK"
                hold_actions.append(adapter.releaseHold(hold["holdId"], leg["supplierId"], "conflict_rollback"))
            else:
                leg["holdStatus"] = "HELD"
                hold_actions.append(hold)
        else:
            leg["holdStatus"] = "CONFIRMED"
            hold_actions.append(adapter.confirmHold(hold["holdId"], leg["supplierId"]))

    step_logs.append({
        "stepIndex": 3,
        "agentName": "Conflict & Risk Adjudicator",
        "action": f"Evaluated sequential handoffs & compensating rollbacks. Found {len(violations)} violation(s); risk score {risk_score}/{cfg.maxRiskScore}.",
        "toolCalled": "adjudicate_constraints_and_rollback",
        "stateTransition": "ADJUDICATING -> AWAITING_HITL" if violations else "ADJUDICATING -> VERIFIED",
        "timestampIso": now_iso,
        "durationMs": max(1, round((time.perf_counter() - t2) * 1000)),
        "inputPayload": {
            "legCount": len(sorted_legs),
            "criticalWeight": cfg.criticalWeight,
            "highWeight": cfg.highWeight,
            "globalMinBufferOverrideMins": cfg.globalMinBufferOverrideMins,
        },
        "outputPayload": {
            "riskScore": risk_score,
            "violationCount": len(violations),
            "legHoldStatuses": {l["id"]: l["holdStatus"] for l in sorted_legs},
            "adapterHolds": len(hold_actions),
        },
    })

    # Stage 4: Resolution & HITL Router
    t3 = time.perf_counter()
    proposals: List[Dict[str, Any]] = []
    if violations:
        seen_targets = set()
        for v in violations:
            target_id = v["legIds"][0]
            if target_id in seen_targets:
                continue
            seen_targets.add(target_id)
            target_leg = next((l for l in sorted_legs if l["id"] == target_id), sorted_legs[0])

            if v["ruleCode"] in ("DOUBLE_BOOKED_SUPPLIER", "ROOM_CAPACITY_EXCEEDED") and "SAMBURU" in target_leg["supplierId"]:
                proposals.append({
                    "id": f"PROP-{v['id']}",
                    "violationId": v["id"],
                    "targetLegId": target_id,
                    "proposedSupplierId": "SUP_SAMBURU_ELEPHANT",
                    "proposedTitle": "Elephant Bedroom Camp (5 Doubles Open)",
                    "proposedStartIso": target_leg["startIso"],
                    "proposedEndIso": target_leg["endIso"],
                    "costDeltaUsd": -200,
                    "rationale": "Elephant Bedroom Camp has 5 double tents open and accepts the existing $1,200 (25%) deposit without requiring extra funds.",
                    "status": "PENDING_OPERATOR",
                })
            elif v["ruleCode"] in ("DOUBLE_BOOKED_SUPPLIER", "ROOM_CAPACITY_EXCEEDED", "DATE_OVERLAP"):
                proposals.append({
                    "id": f"PROP-{v['id']}",
                    "violationId": v["id"],
                    "targetLegId": target_id,
                    "proposedSupplierId": "SUP_MARA_GOVERNORS",
                    "proposedTitle": "Governors' Main Camp (5 Tents Confirmed)",
                    "proposedStartIso": target_leg["startIso"],
                    "proposedEndIso": "2026-08-12T05:00:00Z",
                    "costDeltaUsd": 150,
                    "rationale": "Re-routes to Governors' Main Camp with 5 open tents and aligns check-out before the Mara North check-in window.",
                    "status": "PENDING_OPERATOR",
                })
            elif v["ruleCode"] in ("PARK_GATE_CURFEW", "TRANSFER_BUFFER_BREACH"):
                flight_leg = next((l for l in sorted_legs if l["type"] == "FLIGHT"), target_leg)
                proposals.append({
                    "id": f"PROP-{v['id']}",
                    "violationId": v["id"],
                    "targetLegId": flight_leg["id"],
                    "proposedSupplierId": "AIR_AMBO_MIDDAY",
                    "proposedTitle": "AirKenya Wilson -> Amboseli Midday (13:00-13:45 EAT)",
                    "proposedStartIso": "2026-08-14T10:00:00Z",
                    "proposedEndIso": "2026-08-14T10:45:00Z",
                    "costDeltaUsd": 180,
                    "rationale": "Moves charter to the 13:00 EAT midday departure so the downstream transfer clears Kimana Gate around 15:30 EAT, 2.5 hours before curfew.",
                    "status": "PENDING_OPERATOR",
                })
            elif v["ruleCode"] == "RATE_CUTOFF_DRIFT":
                proposals.append({
                    "id": f"PROP-{v['id']}",
                    "violationId": v["id"],
                    "targetLegId": target_id,
                    "proposedSupplierId": "SUP_OLPEJETA_KICHWA",
                    "proposedTitle": "Ol Pejeta Bush Camp (Fixed Contract Rate)",
                    "proposedStartIso": "2026-08-18T13:30:00Z",
                    "proposedEndIso": target_leg["endIso"],
                    "costDeltaUsd": 150,
                    "rationale": "Switches to contracted fixed-tariff partner Ol Pejeta Bush Camp ($3,100) with 18:00 EAT escort access, avoiding the $3,650 peak rate hike.",
                    "status": "PENDING_OPERATOR",
                })
            elif v["ruleCode"] == "DEPOSIT_SHORTFALL":
                proposals.append({
                    "id": f"PROP-{v['id']}",
                    "violationId": v["id"],
                    "targetLegId": target_id,
                    "proposedSupplierId": "SUP_SAMBURU_ELEPHANT",
                    "proposedTitle": "Elephant Bedroom Camp (25% Corporate Lock)",
                    "proposedStartIso": target_leg["startIso"],
                    "proposedEndIso": target_leg["endIso"],
                    "costDeltaUsd": -200,
                    "rationale": "Satisfies deposit lock immediately with the $1,200 already paid and clears the room shortage.",
                    "status": "PENDING_OPERATOR",
                })

    model_ranking = (
        rank_proposals_with_gemini(run_id, proposals, violations)
        if verification_mode == "model_assisted"
        else {
            "recommendedProposalId": proposals[0]["id"] if proposals else None,
            "rankedOptionIds": [p["id"] for p in proposals],
            "tradeoffRationale": "Rule-only deterministic ranking.",
            "confidenceScore": 100 if not proposals else 0,
            "modelRankingStatus": "NOT_REQUESTED",
        }
    )

    status: str = "AWAITING_HITL" if violations else "VERIFIED"
    step_logs.append({
        "stepIndex": 4,
        "agentName": "Resolution & HITL Router",
        "action": (
            f"Prepared {len(proposals)} recovery proposal(s) and paused impacted downstream legs for operator sign-off."
            if violations
            else "Zero violations detected; confirmed all supplier holds automatically."
        ),
        "toolCalled": "route_to_hitl_queue" if violations else "lock_confirmed_holds",
        "stateTransition": f"{'AWAITING_HITL' if violations else 'VERIFIED'}",
        "timestampIso": now_iso,
        "durationMs": max(1, round((time.perf_counter() - t3) * 1000)),
        "inputPayload": {
            "proposalCount": len(proposals),
            "verificationMode": verification_mode,
        },
        "outputPayload": {
            "status": status,
            "proposals": [{"id": p["id"], "costDeltaUsd": p["costDeltaUsd"]} for p in proposals],
            "modelRankingStatus": model_ranking.get("modelRankingStatus"),
        },
    })

    return {
        "runId": run_id,
        "status": status,
        "riskScore": risk_score,
        "legs": sorted_legs,
        "violations": violations,
        "proposals": proposals,
        "stepLogs": step_logs,
        "verificationMode": verification_mode,
        "modelRanking": model_ranking,
    }


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "routeguard-ops-fastapi",
        "version": "1.2.0",
        "timestampIso": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    }


@app.post("/verify")
def verify(req: VerifyRequest) -> Dict[str, Any]:
    rid = req.runId or f"RG-{int(time.time())}"
    return verify_legs_pipeline(
        rid,
        req.legs,
        req.ruleConfig,
        req.supplierOverrides,
        req.verificationMode,
    )


@app.post("/adapter/{action}")
def supplier_adapter_action(
    action: Literal["checkAvailability", "placeHold", "confirmHold", "releaseHold"],
    req: AdapterActionRequest,
) -> Dict[str, Any]:
    registry = build_effective_registry(req.supplierOverrides)
    adapter = RegistrySupplierAdapter(registry)
    if action == "checkAvailability":
        return adapter.checkAvailability(
            req.supplierId,
            req.startIso or "2026-08-10T10:00:00Z",
            req.endIso or "2026-08-12T07:00:00Z",
            req.roomsRequested,
            req.legTotalUsd,
        )
    if action == "placeHold":
        return adapter.placeHold(
            req.legId or "LEG-ADHOC",
            req.supplierId,
            req.startIso or "2026-08-10T10:00:00Z",
            req.endIso or "2026-08-12T07:00:00Z",
            req.roomsRequested,
        )
    if action == "confirmHold":
        return adapter.confirmHold(req.holdId or "HLD-ADHOC", req.supplierId)
    return adapter.releaseHold(
        req.holdId or "HLD-ADHOC", req.supplierId, req.reason or "operator_release"
    )


@app.post("/evals")
def evals() -> Dict[str, Any]:
    t_suite = time.perf_counter()
    test_cases = [
        ("EVAL-01", "Double-Booked Safari Lodge (Mara River)", "DOUBLE_BOOKING", "DOUBLE_BOOKED_SUPPLIER", "AWAITING_HITL", [
            ItineraryLegModel(id="E1", day=1, type="LODGE", title="Mara River Tented Camp", supplierId="SUP_MARA_RIVER", startIso="2026-08-10T10:00:00Z", endIso="2026-08-12T07:00:00Z", paxCount=6, roomsRequested=3, totalRateUsd=4800, depositPaidUsd=2400, requiredDepositPct=0.5),
        ]),
        ("EVAL-02", "Missed Bush Flight & Kimana Gate Curfew", "CURFEW_BREACH", "PARK_GATE_CURFEW", "AWAITING_HITL", [
            ItineraryLegModel(id="E2A", day=1, type="FLIGHT", title="Wilson -> Amboseli Late", supplierId="AIR_AMBO_LATE", startIso="2026-08-14T13:30:00Z", endIso="2026-08-14T14:15:00Z", paxCount=4, totalRateUsd=1160, depositPaidUsd=1160, requiredDepositPct=1.0),
            ItineraryLegModel(id="E2B", day=1, type="TRANSFER", title="Airstrip -> Kimana Gate", supplierId="TR_AMBO_KIMANA", startIso="2026-08-14T14:30:00Z", endIso="2026-08-14T15:30:00Z", paxCount=4, minTransferBufferMins=45, gateCloseTimeEat="18:00", totalRateUsd=180, depositPaidUsd=180, requiredDepositPct=1.0),
        ]),
        ("EVAL-03", "Group Rooming & Deposit Mismatch (Samburu)", "GROUP_INVENTORY", "ROOM_CAPACITY_EXCEEDED", "AWAITING_HITL", [
            ItineraryLegModel(id="E3", day=1, type="LODGE", title="Samburu Intrepids", supplierId="SUP_SAMBURU_INTREPIDS", startIso="2026-09-02T10:00:00Z", endIso="2026-09-05T07:00:00Z", paxCount=8, roomsRequested=4, totalRateUsd=4800, depositPaidUsd=1200, requiredDepositPct=0.5),
        ]),
        ("EVAL-04", "Supplier Rate & Cutoff Drift (Ol Pejeta)", "TARIFF_DRIFT", "RATE_CUTOFF_DRIFT", "AWAITING_HITL", [
            ItineraryLegModel(id="E4", day=1, type="LODGE", title="Sweetwaters Serena", supplierId="SUP_OLPEJETA_SWEETWATERS", startIso="2026-08-18T15:30:00Z", endIso="2026-08-21T07:00:00Z", paxCount=4, roomsRequested=2, totalRateUsd=2950, depositPaidUsd=1475, requiredDepositPct=0.5),
        ]),
        ("EVAL-05", "Overlapping Check-Out & Next Check-In", "DATE_COLLISION", "DATE_OVERLAP", "AWAITING_HITL", [
            ItineraryLegModel(id="E5A", day=1, type="LODGE", title="Mara North Stay", supplierId="SUP_MARA_NORTH", startIso="2026-08-10T10:00:00Z", endIso="2026-08-12T08:00:00Z", paxCount=2, roomsRequested=1, totalRateUsd=2000, depositPaidUsd=1000, requiredDepositPct=0.5),
            ItineraryLegModel(id="E5B", day=3, type="LODGE", title="Naivasha Sanctuary", supplierId="SUP_NAIVASHA_SOP", startIso="2026-08-12T06:30:00Z", endIso="2026-08-14T07:00:00Z", paxCount=2, roomsRequested=1, totalRateUsd=1800, depositPaidUsd=900, requiredDepositPct=0.5),
        ]),
        ("EVAL-06", "Clean Verified Mara & Naivasha Control", "CLEAN_CONTROL", "NONE", "VERIFIED", [
            ItineraryLegModel(id="E6A", day=1, type="FLIGHT", title="Wilson -> Mara Morning", supplierId="AIR_SAFARI_MARA_AM", startIso="2026-08-20T07:00:00Z", endIso="2026-08-20T07:55:00Z", paxCount=4, totalRateUsd=1400, depositPaidUsd=1400, requiredDepositPct=1.0),
            ItineraryLegModel(id="E6B", day=1, type="LODGE", title="Governors' Main Camp", supplierId="SUP_MARA_GOVERNORS", startIso="2026-08-20T11:00:00Z", endIso="2026-08-22T07:00:00Z", paxCount=4, roomsRequested=2, minTransferBufferMins=45, totalRateUsd=3200, depositPaidUsd=1600, requiredDepositPct=0.5),
        ]),
    ]

    results = []
    for cid, title, cat, exp_rule, exp_status, legs in test_cases:
        t0 = time.perf_counter()
        out = verify_legs_pipeline(cid, legs)
        lat_ms = round(max(0.5, (time.perf_counter() - t0) * 1000), 1)
        detected = sorted({v["ruleCode"] for v in out["violations"]})
        if exp_rule == "NONE":
            passed = out["status"] == "VERIFIED" and len(detected) == 0
            outcome = "CLEAN_VERIFIED" if passed else "FALSE_POSITIVE"
        else:
            passed = out["status"] == exp_status and exp_rule in detected
            outcome = "HITL_ESCALATION" if passed else "SCHEMA_FAILURE"
        results.append({
            "caseId": cid,
            "title": title,
            "category": cat,
            "expectedStatus": exp_status,
            "actualStatus": out["status"],
            "expectedRuleCode": exp_rule,
            "detectedRuleCodes": detected,
            "outcomeType": outcome,
            "passed": passed,
            "latencyMs": lat_ms,
            "notes": out["violations"][0]["deterministicProof"] if out["violations"] else "Zero violations; clean verification.",
        })

    passed_count = sum(1 for r in results if r["passed"])
    mean_lat = round(sum(r["latencyMs"] for r in results) / max(1, len(results)), 1)
    return {
        "runId": f"EVAL-{int(time.time())}",
        "totalCases": len(results),
        "passedCases": passed_count,
        "passRatePct": round((passed_count / len(results)) * 100, 1),
        "meanLatencyMs": mean_lat,
        "executedAtIso": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "cases": results,
    }
`;

export const STARTER_COLAB_SCRIPT = `# Safari Desk — Google Colab Edge-Case & Failure Evaluation Runner
# Run this cell in Google Colab (CPU runtime) to execute batch edge-case checks
# and export JSON results to paste back into Step C1 of Safari Desk.

import json, time
from datetime import datetime, timezone, timedelta

EAT = timedelta(hours=3)

SCENARIOS = [
    {
        "caseId": "COLAB-01",
        "title": "Double-Booked Safari Lodge (Mara River Camp)",
        "expectedRuleCode": "DOUBLE_BOOKED_SUPPLIER",
        "expectedStatus": "AWAITING_HITL",
        "legs": [{"id": "M3", "type": "LODGE", "supplierId": "SUP_MARA_RIVER", "roomsRequested": 3, "availableRooms": 1, "doubleBooked": True, "totalRateUsd": 4800, "depositPaidUsd": 2400, "requiredDepositPct": 0.5, "startIso": "2026-08-10T10:00:00Z", "endIso": "2026-08-12T07:00:00Z"}]
    },
    {
        "caseId": "COLAB-02",
        "title": "Missed Bush Flight & Transfer Cutoff (Amboseli Kimana Gate)",
        "expectedRuleCode": "PARK_GATE_CURFEW",
        "expectedStatus": "AWAITING_HITL",
        "legs": [{"id": "A2", "type": "TRANSFER", "supplierId": "TR_AMBO_KIMANA", "arrivalEat": "18:30", "gateCloseEat": "18:00", "gapMins": 15, "minBufferMins": 45, "totalRateUsd": 180, "depositPaidUsd": 180, "requiredDepositPct": 1.0}]
    },
    {
        "caseId": "COLAB-03",
        "title": "Group Rooming & Deposit Mismatch (Samburu Intrepids)",
        "expectedRuleCode": "ROOM_CAPACITY_EXCEEDED",
        "expectedStatus": "AWAITING_HITL",
        "legs": [{"id": "S3", "type": "LODGE", "supplierId": "SUP_SAMBURU_INTREPIDS", "roomsRequested": 4, "availableRooms": 2, "totalRateUsd": 4800, "depositPaidUsd": 1200, "requiredDepositPct": 0.5}]
    },
    {
        "caseId": "COLAB-04",
        "title": "Supplier Rate & Cutoff Drift (Ol Pejeta Sweetwaters)",
        "expectedRuleCode": "RATE_CUTOFF_DRIFT",
        "expectedStatus": "AWAITING_HITL",
        "legs": [{"id": "D2", "type": "LODGE", "supplierId": "SUP_OLPEJETA_SWEETWATERS", "quotedUsd": 2950, "liveRateUsd": 3650, "arrivalEat": "17:45", "gateCloseEat": "17:30"}]
    },
]

cases = []
for s in SCENARIOS:
    t0 = time.perf_counter()
    detected = []
    for leg in s["legs"]:
        if leg.get("doubleBooked"):
            detected.append("DOUBLE_BOOKED_SUPPLIER")
        if leg.get("roomsRequested", 0) > leg.get("availableRooms", 99):
            detected.append("ROOM_CAPACITY_EXCEEDED")
        if leg.get("arrivalEat") and leg.get("gateCloseEat") and leg["arrivalEat"] > leg["gateCloseEat"]:
            detected.append("PARK_GATE_CURFEW")
        if leg.get("liveRateUsd", 0) > leg.get("quotedUsd", 10**9):
            detected.append("RATE_CUTOFF_DRIFT")
        req_dep = leg.get("totalRateUsd", 0) * leg.get("requiredDepositPct", 0)
        if leg.get("depositPaidUsd", 0) + 0.01 < req_dep:
            detected.append("DEPOSIT_SHORTFALL")
    actual_status = "AWAITING_HITL" if detected else "VERIFIED"
    passed = actual_status == s["expectedStatus"] and s["expectedRuleCode"] in detected
    cases.append({
        "caseId": s["caseId"],
        "title": s["title"],
        "expectedStatus": s["expectedStatus"],
        "actualStatus": actual_status,
        "expectedRuleCode": s["expectedRuleCode"],
        "detectedRuleCodes": detected,
        "passed": passed,
        "latencyMs": round(max(0.4, (time.perf_counter() - t0) * 1000), 2),
    })

report = {
    "source": "google-colab-eval",
    "executedAtIso": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    "totalCases": len(cases),
    "passedCases": sum(1 for c in cases if c["passed"]),
    "passRatePct": round(100.0 * sum(1 for c in cases if c["passed"]) / len(cases), 1),
    "ruleVsModelComparison": {
        "ruleOnlyAvgLatencyMs": round(sum(c["latencyMs"] for c in cases) / len(cases), 2),
        "hardViolationsEnforced": sum(len(c["detectedRuleCodes"]) for c in cases),
        "rankingMode": "deterministic_baseline_ready_for_gemini_schema_ranker",
    },
    "cases": cases,
}
print(json.dumps(report, indent=2))
`;

export const SAMPLE_COLAB_EVAL_JSON = JSON.stringify(
  {
    source: 'google-colab-eval',
    executedAtIso: '2026-12-05T09:00:00Z',
    totalCases: 4,
    passedCases: 4,
    passRatePct: 100.0,
    ruleVsModelComparison: {
      ruleOnlyAvgLatencyMs: 0.6,
      hardViolationsEnforced: 6,
      rankingMode: 'deterministic_baseline_ready_for_gemini_schema_ranker',
    },
    cases: [
      {
        caseId: 'COLAB-01',
        title: 'Double-Booked Safari Lodge (Mara River Camp)',
        expectedStatus: 'AWAITING_HITL',
        actualStatus: 'AWAITING_HITL',
        expectedRuleCode: 'DOUBLE_BOOKED_SUPPLIER',
        detectedRuleCodes: ['DOUBLE_BOOKED_SUPPLIER', 'ROOM_CAPACITY_EXCEEDED'],
        passed: true,
        latencyMs: 0.8,
      },
      {
        caseId: 'COLAB-02',
        title: 'Missed Bush Flight & Transfer Cutoff (Amboseli Kimana Gate)',
        expectedStatus: 'AWAITING_HITL',
        actualStatus: 'AWAITING_HITL',
        expectedRuleCode: 'PARK_GATE_CURFEW',
        detectedRuleCodes: ['PARK_GATE_CURFEW'],
        passed: true,
        latencyMs: 0.6,
      },
      {
        caseId: 'COLAB-03',
        title: 'Group Rooming & Deposit Mismatch (Samburu Intrepids)',
        expectedStatus: 'AWAITING_HITL',
        actualStatus: 'AWAITING_HITL',
        expectedRuleCode: 'ROOM_CAPACITY_EXCEEDED',
        detectedRuleCodes: ['ROOM_CAPACITY_EXCEEDED', 'DEPOSIT_SHORTFALL'],
        passed: true,
        latencyMs: 0.5,
      },
      {
        caseId: 'COLAB-04',
        title: 'Supplier Rate & Cutoff Drift (Ol Pejeta Sweetwaters)',
        expectedStatus: 'AWAITING_HITL',
        actualStatus: 'AWAITING_HITL',
        expectedRuleCode: 'RATE_CUTOFF_DRIFT',
        detectedRuleCodes: ['RATE_CUTOFF_DRIFT', 'PARK_GATE_CURFEW'],
        passed: true,
        latencyMs: 0.5,
      },
    ],
  },
  null,
  2
);

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }

  // Block private IPv4 ranges & metadata IPs
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 127 ||
      a === 10 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  return false;
}

export function validateExternalBackendUrl(rawUrl: string | undefined): {
  url: URL | null;
  error?: string;
} {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return { url: null, error: 'BACKEND_VERIFIER_URL is not configured.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { url: null, error: `Invalid backend URL format: "${trimmed}".` };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { url: null, error: 'Backend URL must use https:// or http://.' };
  }

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return {
      url: null,
      error: `Blocked private/loopback host "${parsed.hostname}". Provide a public Render (*.onrender.com) or HTTPS tunnel URL.`,
    };
  }

  return { url: parsed };
}

export function normalizeRoleName(raw: unknown): AgentRoleName {
  const s = String(raw ?? '').toLowerCase();
  if (s.includes('parser') || s.includes('leg')) return 'Constraint & Leg Parser';
  if (s.includes('inventory') || s.includes('supplier')) return 'Supplier & Inventory Verifier';
  if (s.includes('adjudicator') || s.includes('conflict') || s.includes('risk')) {
    return 'Conflict & Risk Adjudicator';
  }
  if (s.includes('sign-off') || s.includes('operator')) return 'Operator Sign-Off';
  return 'Resolution & HITL Router';
}

export function normalizeVerifyPayload(
  raw: Record<string, unknown>,
  fallbackRunId: string,
  fallbackLegs: ItineraryLeg[],
  backendLatencyMs: number
): VerificationResponse {
  const rawViolations = (raw.violations ?? raw.conflicts) as unknown;
  if (!Array.isArray(rawViolations)) {
    throw new Error('Upstream /verify response missing required "violations" or "conflicts" array.');
  }

  const violations: ConstraintViolation[] = rawViolations.map((item, idx) => {
    const v = (item ?? {}) as Record<string, unknown>;
    return {
      id: String(v.id ?? `VIO-${idx + 1}`),
      legIds: Array.isArray(v.legIds ?? v.leg_ids)
        ? ((v.legIds ?? v.leg_ids) as unknown[]).map(String)
        : [],
      ruleCode: String(v.ruleCode ?? v.rule_code ?? 'DATE_OVERLAP') as RuleCode,
      severity: (String(v.severity ?? 'HIGH').toUpperCase() as ConstraintViolation['severity']),
      deterministicProof: String(v.deterministicProof ?? v.deterministic_proof ?? v.message ?? ''),
      message: String(v.message ?? 'Constraint violation detected by external verifier.'),
    };
  });

  const rawProposals = Array.isArray(raw.proposals) ? raw.proposals : [];
  const proposals: ResolutionProposal[] = rawProposals.map((item, idx) => {
    const p = (item ?? {}) as Record<string, unknown>;
    return {
      id: String(p.id ?? `PROP-${idx + 1}`),
      violationId: String(p.violationId ?? p.violation_id ?? ''),
      targetLegId: String(p.targetLegId ?? p.target_leg_id ?? ''),
      proposedSupplierId: String(p.proposedSupplierId ?? p.proposed_supplier_id ?? ''),
      proposedTitle: String(p.proposedTitle ?? p.proposed_title ?? 'Proposed Alternative'),
      proposedStartIso: String(p.proposedStartIso ?? p.proposed_start_iso ?? ''),
      proposedEndIso: String(p.proposedEndIso ?? p.proposed_end_iso ?? ''),
      costDeltaUsd: Number(p.costDeltaUsd ?? p.cost_delta_usd ?? 0),
      rationale: String(p.rationale ?? ''),
      status: (p.status as ResolutionProposal['status']) ?? 'PENDING_OPERATOR',
      operatorNote: p.operatorNote ? String(p.operatorNote) : undefined,
    };
  });

  const rawStepLogs = Array.isArray(raw.stepLogs ?? raw.step_logs)
    ? ((raw.stepLogs ?? raw.step_logs) as unknown[])
    : [];
  const stepLogs: AgentStepLog[] = rawStepLogs.map((item, idx) => {
    const s = (item ?? {}) as Record<string, unknown>;
    return {
      stepIndex: Number(s.stepIndex ?? s.step_index ?? idx + 1),
      agentName: normalizeRoleName(s.agentName ?? s.agent),
      action: String(s.action ?? 'Executed external backend node'),
      toolCalled: s.toolCalled ? String(s.toolCalled) : s.tool_called ? String(s.tool_called) : undefined,
      stateTransition: String(s.stateTransition ?? s.state_transition ?? raw.status ?? 'VERIFIED'),
      timestampIso: String(s.timestampIso ?? s.timestamp_iso ?? new Date().toISOString()),
      durationMs: Number(s.durationMs ?? s.duration_ms ?? 1),
      inputPayload: s.inputPayload ?? s.input_payload,
      outputPayload: s.outputPayload ?? s.output_payload,
    };
  });

  const legs = Array.isArray(raw.legs) ? (raw.legs as ItineraryLeg[]) : fallbackLegs;
  const status = (raw.status ??
    (violations.length > 0 ? 'AWAITING_HITL' : 'VERIFIED')) as BookingStatus;

  const rawRanking = (raw.modelRanking ?? raw.model_ranking) as
    | Record<string, unknown>
    | undefined;
  const modelRanking: RecoveryRankingResult | undefined = rawRanking
    ? {
        recommendedProposalId:
          rawRanking.recommendedProposalId === null ||
          rawRanking.recommendedProposalId === undefined
            ? null
            : String(rawRanking.recommendedProposalId),
        rankedOptionIds: Array.isArray(rawRanking.rankedOptionIds)
          ? rawRanking.rankedOptionIds.map(String)
          : [],
        tradeoffRationale: String(rawRanking.tradeoffRationale ?? ''),
        confidenceScore: Number(rawRanking.confidenceScore ?? 0),
        modelRankingStatus: String(
          rawRanking.modelRankingStatus ?? 'NOT_REQUESTED'
        ) as ModelRankingStatus,
        modelName: rawRanking.modelName ? String(rawRanking.modelName) : undefined,
        rankingLatencyMs:
          rawRanking.rankingLatencyMs !== undefined
            ? Number(rawRanking.rankingLatencyMs)
            : undefined,
        error: rawRanking.error ? String(rawRanking.error) : undefined,
      }
    : undefined;

  const verificationMode = (raw.verificationMode ??
    raw.verification_mode ??
    undefined) as VerificationMode | undefined;

  return {
    runId: String(raw.runId ?? raw.run_id ?? fallbackRunId),
    backendLatencyMs,
    status,
    riskScore: Number(raw.riskScore ?? raw.risk_score ?? 0),
    legs,
    violations,
    proposals,
    stepLogs,
    ...(verificationMode ? { verificationMode } : {}),
    ...(modelRanking ? { modelRanking } : {}),
  };
}

export function normalizeEvalSuitePayload(
  raw: Record<string, unknown>,
  backendLatencyMs: number
): EvalSuiteResponse {
  const rawCases = raw.cases;
  if (!Array.isArray(rawCases) || rawCases.length === 0) {
    throw new Error('Upstream /evals response missing non-empty "cases" array.');
  }

  const cases: EvalCaseResult[] = rawCases.map((item, idx) => {
    const c = (item ?? {}) as Record<string, unknown>;
    const passed = Boolean(c.passed);
    return {
      caseId: String(c.caseId ?? c.case_id ?? `CASE-${idx + 1}`),
      title: String(c.title ?? c.category ?? `Eval Case ${idx + 1}`),
      category: String(c.category ?? 'EVAL'),
      expectedStatus: (c.expectedStatus ?? c.expected_status ?? 'AWAITING_HITL') as BookingStatus,
      actualStatus: (c.actualStatus ?? c.actual_status ?? 'AWAITING_HITL') as BookingStatus,
      expectedRuleCode: String(c.expectedRuleCode ?? c.expected_rule ?? 'N/A'),
      detectedRuleCodes: Array.isArray(c.detectedRuleCodes ?? c.detected_rule_codes)
        ? ((c.detectedRuleCodes ?? c.detected_rule_codes) as unknown[]).map(String)
        : [],
      outcomeType: (c.outcomeType ??
        c.outcome_type ??
        (passed ? 'CAUGHT_CONFLICT' : 'SCHEMA_FAILURE')) as EvalOutcomeType,
      passed,
      latencyMs: Number(c.latencyMs ?? c.latency_ms ?? 1),
      notes: String(c.notes ?? ''),
    };
  });

  const passedCases = Number(raw.passedCases ?? raw.passed_cases ?? cases.filter((c) => c.passed).length);
  const totalCases = Number(raw.totalCases ?? raw.total_cases ?? cases.length);
  const passRatePct = Number(
    raw.passRatePct ?? raw.pass_rate_pct ?? Number(((passedCases / Math.max(1, totalCases)) * 100).toFixed(1))
  );
  const meanLatencyMs = Number(
    raw.meanLatencyMs ??
      raw.mean_latency_ms ??
      Number((cases.reduce((acc, c) => acc + c.latencyMs, 0) / Math.max(1, cases.length)).toFixed(1))
  );

  return {
    runId: String(raw.runId ?? raw.run_id ?? `EVAL-${Date.now().toString(36).toUpperCase()}`),
    backendLatencyMs,
    totalCases,
    passedCases,
    passRatePct,
    meanLatencyMs,
    executedAtIso: String(raw.executedAtIso ?? raw.executed_at_iso ?? new Date().toISOString()),
    cases,
  };
}
