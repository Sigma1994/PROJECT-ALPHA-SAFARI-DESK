# Safari Desk — Multi-Agent Itinerary & Booking Verifier

**Independent Production Case Study — Multi-Agent Booking & Constraint Verifier Blueprint**

Safari Desk is a boardroom-grade multi-agent itinerary verification and Human-in-the-Loop (HITL) governance workbench built with React, TypeScript, Tailwind CSS, Express/Node server proxies, Firebase Authentication + Cloud Firestore RBAC, server-side `@google/genai`, and an external Python **LangGraph (`StateGraph`) + FastAPI** verifier.

> **Honest Framing**: This repository is an independent production case study and simulated operational blueprint. It does not claim past employment or client relationships with any real travel or enterprise operator.

---

## Strict External Backend & LangGraph Core (No Local Fallback)

Safari Desk operates in **strict external-backend mode** powered by a stateful **LangGraph `StateGraph`** orchestrator (`SqlitePersistentSaver` SQLite-backed checkpointing, conditional routing, cyclical re-verification loops, and native `interrupt()` / `Command(resume=...)` HITL gating):
- All verification runs (`POST /api/verify` -> `${BACKEND_VERIFIER_URL}/verify`), HITL checkpoint resumes (`POST /api/hitl-decision` -> `${BACKEND_VERIFIER_URL}/hitl/resume`), rule-vs-model benchmarks (`POST /api/benchmark`), failure evaluations (`POST /api/evals` -> `${BACKEND_VERIFIER_URL}/evals`), live roundtrip probes (`POST /api/setup/probe-langgraph-roundtrip`), and health/deploy-sync probes (`GET /api/backend-health`) are proxied cleanly through `server.ts`.
- **LangGraph Execution Graph (`main.py` v2.1.0):**
  - **Durable Checkpointing (`SqlitePersistentSaver`):** Persists LangGraph checkpoint `storage` and `writes` to `LANGGRAPH_CHECKPOINT_DB` (default `/tmp/safari_desk_checkpoints.db`) so interrupted threads survive process restarts, while Firestore (`verificationRuns/{runId}`) records `threadId`, `orchestratorEngine`, `graphPath`, and `checkpointPaused`.
  - **Conditional edges:** `route_entry` (`verify` vs. stateless cold-start resume), `route_after_adjudication` (`confirm_clean` → `END`, `conflict_exit` → `END`, or `propose_resolutions`), `route_ranking_mode` (`model_assisted` → `rank_with_gemini` vs. `rule_only` → `route_hitl`), and `route_after_hitl` (`REJECTED` → `rollback_holds` vs. `APPROVED`/`OVERRIDDEN` → `apply_proposal`).
  - **Native Python Gemini Node + Hallucination Guardrail:** `rank_with_gemini` executes structured JSON schema ranking natively inside Python (`GEMINI_API_KEY` / `GEMINI_MODEL`) and passes output through deterministic `guardrail_sanitize_model_ranking` to strip hallucinated or unverified proposal IDs.
  - **Native HITL pause & cyclical re-verification:** `hitl_gate` pauses execution via `langgraph.types.interrupt(...)` and returns `threadId`, `orchestratorEngine: "langgraph-stategraph"`, and `graphPath`. Calling `POST /hitl/resume` resumes the paused `thread_id` with `Command(resume=...)`, applies the operator decision in `apply_proposal`, and loops **cyclically** back to `verify_suppliers` (`recheck_after_hitl=True`) before terminal completion.
  - **9-Case Adversarial & Regression Eval Suite (`POST /evals`):** Covers 6 deterministic conflict/clean scenarios (`EVAL-01`..`EVAL-06`) plus `EVAL-07` (hallucinated proposal ID guardrail rejection), `EVAL-08` (adversarial prompt-injection curfew bypass resistance), and `EVAL-09` (multi-turn `interrupt()` → `Command(resume=...)` cyclical re-verify roundtrip).
- **Deploy Sync Detection:** `GET /api/backend-health` inspects `version`, `checkpointStore`, `geminiNodeReady`, and `evalCasesCount` on the connected backend and flags `deploySync.status = 'OUTDATED_BACKEND'` in the header & Setup page whenever the remote service needs Step R1 updates.
- **No local mock fallback:** When `BACKEND_VERIFIER_URL` is unset, unreachable, or returns an HTTP/schema error, Safari Desk displays a clear `Awaiting External Backend` or `Backend Disconnected` banner and surfaces the exact HTTP status/timeout error rather than faking results.
- **Server-side Gemini integration:** `@google/genai` (`gemini-4-hydrogen`) runs strictly on the server using `GEMINI_API_KEY`:
  - **Structured Recovery Ranking (`model_assisted` verification mode & `POST /api/benchmark`):** Ranks recovery proposals via JSON schema output (`recommendedProposalId`, `rankedOptionIds`, `tradeoffRationale`, `confidenceScore`) when not already ranked natively by the Python `rank_with_gemini` node, reporting honest `modelRankingStatus` (`APPLIED`, `UNCONFIGURED_KEY`, `NO_PROPOSALS`, `MODEL_ERROR`, `NOT_REQUESTED`).
  - **Executive Briefing Enrichment (`POST /api/executive-summary`):** Synthesizes optional boardroom narratives from verified backend output.

---

## Firebase Authentication, Cloud Firestore & RBAC Governance

- **Google Sign-In (`AuthContext`)**: Clean sign-in/account control in the top-right header lets operators sign in, archive verification runs, and write immutable HITL decision audit logs to Cloud Firestore.
- **Role-Based Access Control (RBAC)**:
  - Bootstrapped Admin (`davey.king254@gmail.com`) plus Firestore `/admins` role grants can manage roles, configure dynamic `RuleConfigModel` thresholds (deposit thresholds, transfer buffers, tariff drift limits, EAT park gate curfews), and maintain `SupplierOverrideModel` inventory overrides in **History & Admin**.
- **Security Rules Review**: Before production release, review `firestore.rules` and deploy updates with Firebase deployment tools (`npx eslint firestore.rules` validates rules cleanly).

---

## Environment Variables & Local Run

1. Verify `.gitignore` excludes `.env*` (preserving `!.env.example` so secrets are never committed to Git).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Configure server environment secrets (in **AI Studio Settings → Secrets** or a local `.env` file):
   - `BACKEND_VERIFIER_URL`: Base URL of your deployed FastAPI service (Render, Cloud Run, Fly.io, Railway, or HTTPS tunnel), **without** a trailing slash (for example, `https://routeguard-ops-verifier.onrender.com`).
   - `GEMINI_API_KEY`: Server-side API key used by `@google/genai` (and optionally set on Render for the Python `rank_with_gemini` node).
   - `SUPPLIER_WEBHOOK_SECRET` *(optional)*: Shared HMAC-SHA256 secret used by `POST /api/webhooks/supplier` (`X-RouteGuard-Signature` / `X-Webhook-Signature` header) to verify real-time supplier availability, rate, or cancellation pushes.
   - `RESEND_API_KEY` & `NOTIFICATION_FROM_EMAIL` *(optional)*: Server-side Resend credentials for real client/ops email dispatch via `POST /api/notifications/dispatch`.
   - `WHATSAPP_TOKEN` & `WHATSAPP_PHONE_NUMBER_ID` *(optional)*: Meta WhatsApp Cloud API credentials for real WhatsApp quote/conflict alerts.
4. Start the local Express + Vite server on port `3000`:
   ```bash
   npm run dev
   ```
5. Run automated tests and lint checks:
   ```bash
   npm test
   npm run lint
   ```

---

## End-to-End Operations & Production Workflow Capabilities

- **Client Intake Queue (`Intake & Quotes` → `/tripRequests`)**: Log incoming safari inquiries (client name/email/WhatsApp, pax, budget, travel window, preferences/notes) in Cloud Firestore, then convert any request directly into editable itinerary legs in the Boardroom view.
- **Zero-PII Shareable Client Quotes (`/quotes/{quoteId}` & `?quote=<quoteId>`)**: Publish verified/pending quote snapshots with confirmed leg timing, total cost, required deposit, and conflict status via shareable client-safe URLs containing zero client PII.
- **Bulk CSV / JSON Rate-Sheet Import (`History & Admin`)**: Upload or paste RFC-4180 CSV or JSON supplier sheets (with sample download and validation preview) to batch-update `SupplierOverrideModel` availability, tariffs, deposits, and EAT gate curfews in Firestore (`/suppliers`).
- **Pluggable `SupplierAdapter` & HMAC Webhooks**: FastAPI `main.py` exposes `RegistrySupplierAdapter` (`checkAvailability`, `placeHold`, `confirmHold`, `releaseHold` + `POST /adapter/{action}`), while Express `POST /api/webhooks/supplier` verifies `SUPPLIER_WEBHOOK_SECRET` HMAC-SHA256 signatures via `crypto.timingSafeEqual` and surfaces events for one-click Firestore sync.
- **Honest Notification Dispatch (`POST /api/notifications/dispatch`)**: Dispatches real alerts via Resend and WhatsApp Cloud API on `CONFLICT_DETECTED`, `QUOTE_ISSUED`, or `VERIFIED_SIGNOFF`, explicitly reporting `UNCONFIGURED_CHANNEL` when channel secrets are unset rather than faking delivery.
- **Automatic Cold-Start Wake & Bounded Retry**: Opening Safari Desk triggers an automatic `/api/backend-health` wake-up ping with retry, and `server.ts` retries transient 502/503/504/network cold-start errors against `${BACKEND_VERIFIER_URL}`.

---

## Deploying & Updating the External FastAPI Backend (Render / Cloud Run / Fly.io / Railway)

> **Important Upgrade Note (`v2.1.0`):** If you previously deployed an earlier `main.py` or saw `ModuleNotFoundError: No module named 'langgraph'`, copy the updated `main.py` (`SqlitePersistentSaver`, `rank_with_gemini` + `guardrail_sanitize_model_ranking`, 9-case `/evals`, `interrupt()/Command`), `requirements.txt` (`langgraph>=0.3.21`, `langchain-core>=0.3.40`), and `runtime.txt` (`python-3.12.8`) from **Render & Colab Setup & Verification → Step R1** into your Python repository (`routeguard-ops-verifier`) and redeploy.

> **Separate Git Repository:** Keep this React + Express web app in its own repo (or hosted in AI Studio), and create a **separate Python-only GitHub repository** (e.g., `routeguard-ops-verifier`) containing `main.py`, `requirements.txt`, `runtime.txt`, `render.yaml`, and the lean `Dockerfile`.

Use the in-app **Render & Colab Setup & Verification** page (`(X/5)`) to copy starter files and verify every deployment step live:

1. **Step R1 — Create & Push the FastAPI Repository (`main.py`, `requirements.txt`, `runtime.txt`, `render.yaml`, `Dockerfile`):**
   - **GitHub Browser (No CLI):** Open `github.com/new`, create `routeguard-ops-verifier`, and use **Add file → Create new file** to paste `main.py`, `requirements.txt`, `runtime.txt`, `render.yaml`, and `Dockerfile` from Step R1 in the app.
   - **Local Terminal (Git CLI):**
     ```bash
     mkdir routeguard-ops-verifier && cd routeguard-ops-verifier
     # Save main.py, requirements.txt, runtime.txt, render.yaml, and Dockerfile from Step R1 here
     git init -b main
     git add main.py requirements.txt runtime.txt render.yaml Dockerfile
     git commit -m "Add Safari Desk LangGraph v2.1.0 verifier"
     git remote add origin https://github.com/<YOUR_USERNAME>/routeguard-ops-verifier.git
     git push -u origin main
     ```
2. **Step R2 — Deploy on Render Free Tier or Any Container Host (`Dockerfile`):**
   - **Render:** Create a Python 3 Web Service with build `pip install -r requirements.txt` and start `uvicorn main:app --host 0.0.0.0 --port $PORT` (with `runtime.txt` pinning `python-3.12.8`).
   - **Google Cloud Run / Fly.io / Railway:** Deploy the exact same container via the Step R1 `Dockerfile` (`gcloud run deploy safari-desk-verifier --source . --port 8080 --allow-unauthenticated`), with zero app code changes—just set `BACKEND_VERIFIER_URL`.
   Once **Live**, copy your `https://...` URL and click **"Test Live `/health` & Wake Up"** in the app.
3. **Step R3 — Wire `BACKEND_VERIFIER_URL`, Probe `/verify`, & Run E2E Roundtrip:**
   In **AI Studio Settings → Secrets** (or `.env`), add `BACKEND_VERIFIER_URL` set to your deployed URL **without a trailing slash** (e.g. `https://routeguard-ops-verifier.onrender.com`), click **"Run Live `/verify` Probe"**, and optionally click **"Run Live E2E LangGraph Roundtrip"** (`POST /api/setup/probe-langgraph-roundtrip`).

---

## Google Colab Evaluation & Rule-vs-Model Benchmark Workflow

- **In-App Rule vs. Model Benchmark:** Open **Agent Trace & Failure Evals → Rule vs. Model Benchmark** and click **Run Rule vs. Model Benchmark** (`POST /api/benchmark`) to compare `rule_only` vs. `model_assisted` runs side-by-side on latency, identical hard constraints, top cost delta, and Gemini structured rationale.
- **Step C1 (Colab Evaluation Script):** Open `colab.research.google.com` → **+ New notebook**, paste the Colab evaluation script from Step C1 (covers `COLAB-01` through `COLAB-04` plus `ruleVsModelComparison`), press **Shift + Enter**, and paste the printed JSON output back into **"Paste / Load Colab JSON Output & Verify"**.
- **Step C2 (Live 9-Case `/evals` Endpoint):** Leave the target URL blank to probe your wired `POST /evals` endpoint (covering `EVAL-01`..`EVAL-09`), or start `uvicorn main:app --host 0.0.0.0 --port 8000` with `cloudflared tunnel --url http://localhost:8000` inside Colab and test the temporary `trycloudflare.com` URL via **"Test Live `/evals` Endpoint"**.



