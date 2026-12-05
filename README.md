# Safari Desk — Multi-Agent Itinerary & Booking Verifier

**Independent Production Case Study — Multi-Agent Booking & Constraint Verifier Blueprint**

Safari Desk is a boardroom-grade multi-agent itinerary verification and Human-in-the-Loop (HITL) governance workbench built with React, TypeScript, Tailwind CSS, Express/Node server proxies, Firebase Authentication + Cloud Firestore RBAC, server-side `@google/genai`, and an external Python FastAPI verifier.

> **Honest Framing**: This repository is an independent production case study and simulated operational blueprint. It does not claim past employment or client relationships with any real travel or enterprise operator.

---

## Strict External Backend Architecture (No Local Fallback)

Safari Desk operates in **strict external-backend mode**:
- All verification runs (`POST /api/verify` -> `${BACKEND_VERIFIER_URL}/verify`), rule-vs-model benchmarks (`POST /api/benchmark`), failure evaluations (`POST /api/evals` -> `${BACKEND_VERIFIER_URL}/evals`), health probes (`GET /api/backend-health`), and post-approval HITL re-verifications are proxied cleanly through `server.ts`.
- **No local mock fallback:** When `BACKEND_VERIFIER_URL` is unset, unreachable, or returns an HTTP/schema error, Safari Desk displays a clear `Awaiting External Backend` or `Backend Disconnected` banner and surfaces the exact HTTP status/timeout error rather than faking results.
- **Server-side Gemini integration:** `@google/genai` (`gemini-4-hydrogen`) runs strictly on the server using `GEMINI_API_KEY`:
  - **Structured Recovery Ranking (`model_assisted` verification mode & `POST /api/benchmark`):** Ranks recovery proposals via JSON schema output (`recommendedProposalId`, `rankedOptionIds`, `tradeoffRationale`, `confidenceScore`) while preserving deterministic FastAPI hard-constraint enforcement and reporting honest `modelRankingStatus` (`APPLIED`, `UNCONFIGURED_KEY`, `NO_PROPOSALS`, `MODEL_ERROR`, `NOT_REQUESTED`).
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
   - `GEMINI_API_KEY`: Server-side API key used by `@google/genai` for structured recovery ranking and optional executive briefing summary enrichment.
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

> **Important Upgrade Note:** If you previously deployed an earlier `main.py`, copy the updated `main.py` (including `SupplierAdapter`, `HOLD_LEDGER`, and `POST /adapter/{action}`) from **Render & Colab Setup & Verification → Step R1** into your Python repository and redeploy.

> **Separate Git Repository:** Keep this React + Express web app in its own repo (or hosted in AI Studio), and create a **separate Python-only GitHub repository** (e.g., `routeguard-ops-verifier`) containing `main.py`, `requirements.txt`, `render.yaml`, and the lean `Dockerfile`. *(If using a single monorepo, place them in `backend/` and set the host Root Directory to `backend`.)*

Use the in-app **Render & Colab Setup & Verification** page (`(X/5)`) to copy starter files (`main.py`, `requirements.txt`, `render.yaml`, `Dockerfile`) and verify every deployment step live:

1. **Step R1 — Create & Push the FastAPI Repository (`main.py`, `requirements.txt`, `render.yaml`, `Dockerfile`):**
   - **GitHub Browser (No CLI):** Open `github.com/new`, create `routeguard-ops-verifier`, and use **Add file → Create new file** to paste `main.py`, `requirements.txt`, `render.yaml`, and `Dockerfile` from Step R1 in the app.
   - **Local Terminal (Git CLI):**
     ```bash
     mkdir routeguard-ops-verifier && cd routeguard-ops-verifier
     # Save main.py, requirements.txt, render.yaml, and Dockerfile from Step R1 here
     git init -b main
     git add main.py requirements.txt render.yaml Dockerfile
     git commit -m "Add Safari Desk FastAPI verifier"
     git remote add origin https://github.com/<YOUR_USERNAME>/routeguard-ops-verifier.git
     git push -u origin main
     ```
2. **Step R2 — Deploy on Render Free Tier or Any Container Host (`Dockerfile`):**
   - **Render:** Create a Python 3 Web Service with build `pip install -r requirements.txt` and start `uvicorn main:app --host 0.0.0.0 --port $PORT`.
   - **Google Cloud Run / Fly.io / Railway:** Deploy the exact same container via the Step R1 `Dockerfile` (`gcloud run deploy safari-desk-verifier --source . --port 8080 --allow-unauthenticated`), with zero app code changes—just set `BACKEND_VERIFIER_URL`.
   Once **Live**, copy your `https://...` URL and click **"Test Live `/health` & Wake Up"** in the app.
3. **Step R3 — Wire `BACKEND_VERIFIER_URL` & Probe `/verify`:**
   In **AI Studio Settings → Secrets** (or `.env`), add `BACKEND_VERIFIER_URL` set to your deployed URL **without a trailing slash** (e.g. `https://routeguard-ops-verifier.onrender.com`), then click **"Run Live `/verify` Probe"**.

---

## Google Colab Evaluation & Rule-vs-Model Benchmark Workflow

- **In-App Rule vs. Model Benchmark:** Open **Agent Trace & Failure Evals → Rule vs. Model Benchmark** and click **Run Rule vs. Model Benchmark** (`POST /api/benchmark`) to compare `rule_only` vs. `model_assisted` runs side-by-side on latency, identical hard constraints, top cost delta, and Gemini structured rationale.
- **Step C1 (Colab Evaluation Script):** Open `colab.research.google.com` → **+ New notebook**, paste the Colab evaluation script from Step C1 (covers `COLAB-01` through `COLAB-04` plus `ruleVsModelComparison`), press **Shift + Enter**, and paste the printed JSON output back into **"Paste / Load Colab JSON Output & Verify"**.
- **Step C2 (Live `/evals` Endpoint):** Leave the target URL blank to probe your wired `POST /evals` endpoint, or start `uvicorn main:app --host 0.0.0.0 --port 8000` with `cloudflared tunnel --url http://localhost:8000` inside Colab and test the temporary `trycloudflare.com` URL via **"Test Live `/evals` Endpoint"**.


