# NEXUS — Agentic Bi-Directional SQL ↔ NoSQL Database Migrator

> **R27-SE-381 Research Project** — An Agentic AI Framework for Intelligent Bi-Directional SQL–NoSQL Database Conversion and Semantic Preservation.

NEXUS automates bidirectional schema and data migration across **3 SQL engines** (`PostgreSQL`, `MySQL`, `MS SQL Server`) and **4 NoSQL paradigms** (`MongoDB`, `Redis`, `Neo4j`, `Apache Cassandra`) using a four-component LangGraph architecture:

| Component | Module | Responsibility |
| :--- | :--- | :--- |
| **C1** | `backend/app/component1_ir` | Canonical Unified IR Graph extraction, implicit FK mining, mixed-type & PII tagging *(swappable via `C1_MODE=agent_bootstrap \| real`)* |
| **C3** | `backend/app/component3_nosql` | Forward (`SQL → NoSQL`) query-aware target schema synthesis |
| **C4** | `backend/app/component4_sql` | Reverse (`NoSQL → SQL`) QTRR 3NF relational schema reconstruction |
| **C2** | `backend/app/component2_c2` | Universal dump loader, privacy-safe statistical profiler, AI guardrail & Reflexion agents, Decimal/temporal/FK execution engine, HITL quarantine & semantic audit |

---

## Repository Structure

```text
R27-SE-381_Nexus_Schema/
├── backend/
│   ├── app/
│   │   ├── main.py                       # FastAPI REST & WebSocket server
│   │   ├── core/
│   │   │   ├── azure_vm_service.py       # Azure ARM power control (Device Code) & Activity Log uptime
│   │   │   ├── config.py                 # Pydantic BaseSettings (.env loader)
│   │   │   ├── database.py               # SQLAlchemy ORM (migration_jobs, quarantine_records, uploaded_datasets, vm_active_sessions)
│   │   │   ├── infra_router.py           # /api/v1/infra VM power, uptime, Docker switchboard & team presence/deallocate guard API
│   │   │   ├── llm_router.py             # Hybrid Ollama / Gemini / OpenAI structured LLM router (env-driven OLLAMA_NUM_CTX)
│   │   │   ├── orchestrator.py           # LangGraph StateGraph (C1 -> C3/C4 -> C2) w/ C1_MODE bridge & live WS telemetry
│   │   │   ├── schemas.py                # Pydantic v2 API & telemetry contracts
│   │   │   ├── upload_router.py          # /api/v1/uploads chunked streaming + SHA-256 dataset API
│   │   │   └── ws_manager.py             # Real-time WebSocket telemetry broadcaster
│   │   ├── component1_ir/                # Component 1 placeholder (swap in with C1_MODE=real)
│   │   ├── component2_c2/
│   │   │   ├── dump_loader.py            # Universal .sql (CREATE/ALTER/INSERT/COPY), .csv, .json, .jsonl loader
│   │   │   ├── universal_profiler.py     # Privacy-safe format shapes, stats, hash detection, FK overlaps & SAFE_SENTINEL_TOKENS
│   │   │   ├── c2_agents.py              # Universal C2 Profiler & Reflexion agents + neuro-symbolic safety checks + C2_STRICT_LLM
│   │   │   └── c2_executor.py            # Decimal128/ISODate/FK validator, masking, Reflexion loop, quarantine writes & audit metrics
│   │   ├── component3_nosql/
│   │   └── component4_sql/
│   ├── data/
│   │   ├── dumps/
│   │   │   ├── nexus_banking_5000_offline_dirty.sql
│   │   │   └── nexus_banking_5000_offline_dirty_manifest.json
│   │   ├── output/                       # Generated <job_id>_migrated.json artifacts
│   │   └── uploads/                      # Streamed offline uploads
│   ├── scripts/
│   │   └── generate_dataset.py           # Synthetic banking benchmark dataset generator
│   ├── training/
│   │   ├── generate_c2_dataset.py        # Multi-domain synthetic fine-tuning dataset generator (8 train / 2 held-out domains)
│   │   ├── data/
│   │   │   ├── c2_train.jsonl            # 1,250 training examples
│   │   │   └── c2_val.jsonl              # 200 validation examples
│   │   └── models/
│   │       ├── Modelfile                 # Ollama model definition (temperature=0, num_ctx=4096)
│   │       ├── Qwen2.5-Coder-3B-Instruct.Q4_K_M.gguf
│   │       └── nexus_c2_lora_adapter.zip
│   ├── .env.example                      # Safe environment template
│   └── requirements.txt
├── frontend/
│   ├── public/logos/                     # Light, dark, and transparent NEXUS Schema brand logos
│   ├── src/
│   │   ├── components/
│   │   │   ├── AzureVmDrawer.tsx         # Azure VM Start/Deallocate, 7-day uptime, Active Team Members & Force Deallocate confirmation
│   │   │   ├── DatasetUploader.tsx       # Drag-and-drop streaming uploader w/ progress & SHA-256
│   │   │   ├── VmEngineDrawer.tsx        # 7-engine Docker switchboard w/ 8 GiB RAM guardrail
│   │   │   ├── c2_guardrails/
│   │   │   │   └── C2GuardrailsPanel.tsx # Engine-aware Tab 4 rules & HITL quarantine review panel
│   │   │   └── verification/
│   │   │       └── SemanticAuditPanel.tsx # Engine-aware Tab 5 semantic verification KPI dashboard
│   │   ├── lib/
│   │   │   ├── uploadsApi.ts             # Multipart XHR upload, list & delete client helpers
│   │   │   └── vmPresence.ts             # Shared localStorage session ID & display name helpers
│   │   └── App.tsx                       # App shell + 30s background VM presence heartbeat
│   ├── .env                              # VITE_API_BASE_URL & VITE_WS_BASE_URL
│   ├── vite.config.ts                    # Dev-only backend launcher (Start/Stop + live log piping)
│   └── package.json
└── SETUP_GUIDE.md                        # New team member onboarding & troubleshooting guide
```

---

## Implemented Modules & Key Capabilities

### 1. Universal Component 2 Pipeline (Domain-Agnostic, Privacy-Safe)

Designed to work on **any domain** (banking, healthcare, e-commerce, HR, logistics, etc.) without hardcoding table or column names:

- **Universal Dump Loader (`backend/app/component2_c2/dump_loader.py`)**
  - Parses `.sql` dumps (`CREATE TABLE`, `ALTER TABLE`, `INSERT INTO`, PostgreSQL `COPY ... FROM stdin`), `.csv`, `.json`, and `.jsonl` / `.ndjson`.
  - Preserves empty string (`""`) vs SQL `NULL` (`None`) and keeps numeric literals as exact strings until Decimal validation.
  - Resolves absolute paths, relative paths, `file://` URIs, and uploaded filenames across `backend/data/uploads` and `backend/data/dumps`.
- **Privacy-Safe Statistical Profiler (`backend/app/component2_c2/universal_profiler.py`)**
  - Never sends unique raw PII values to the LLM; exposes masked structural format shapes (`'9'` = digit, `'A'`/`'a'` = letter, `'HASH_DIGEST'` for bcrypt/Argon2/SHA-256/PBKDF2), type counts, empty-string vs `NULL` counts, `max_decimal_scale`, mixed-type flags, and empirical cross-table FK overlap candidates.
  - Defines the shared `SAFE_SENTINEL_TOKENS` allowlist (`N/A`, `NA`, `NULL`, `NONE`, `TBD`, `UNKNOWN`, `MISSING`, `-`, `--` — intentionally excluding `""` and corrupt strings like `CORRUPT_BAL`, `ERR_AMT`, `NOT_A_DATE`, `1995-13-45`) and `is_safe_sentinel()`.
- **Universal C2 Agents & Neuro-Symbolic Guardrails (`backend/app/component2_c2/c2_agents.py`)**
  - Uses `invoke_structured_agent()` for per-entity profiling (`EntityAgentProfile`) and Reflexion recovery (`ReflexionFixProposal`).
  - Supports `C2_STRICT_LLM` (default `"true"`): surfaces LLM/validation errors directly instead of silently switching to statistical fallback during testing.
  - Deterministic post-LLM safety checks:
    - Never re-masks already-hashed digests (`SKIP_ALREADY_HASHED`).
    - Upgrades PK/FK columns from `PARTIAL_MASK` to join-safe `HMAC_TOKENIZATION`.
    - Enforces `PRECISION_SCALE` (`Decimal128`) on unmasked `NUMERIC`/`DECIMAL`/`MONEY` or `max_decimal_scale >= 2` columns, and `TEMPORAL_PRESERVATION` (`ISODate`) on unmasked `DATE`/`TIME` or date-dominant columns.
    - Filters `detected_tombstones` strictly through `is_safe_sentinel()`.
    - Recovers strong implicit FK edges (`same_column_name=True`, `value_overlap_ratio >= 0.70`, no self-loops) even when small 3B local models emit empty `inferred_fks`.
- **Guardrailed Execution Engine & Bounded Reflexion (`backend/app/component2_c2/c2_executor.py`)**
  - Deterministic masking strategies: `NIST_FF1` (format-preserving HMAC-SHA256 shim — swap in a certified FF1 library for regulated production), `HMAC_TOKENIZATION`, and `PARTIAL_MASK`.
  - Exact `Decimal128` (`{"$numberDecimal": "..."}`) serialization and strict ISO-8601 date validation.
  - Referential integrity validation across explicit DDL FKs (`ForeignKeyRef.target_table`) and agent-inferred FKs (`InferredFkDecision.target_entity`).
  - Bounded 1-pass Reflexion loop on aggregated failure shapes (`STRIP_CURRENCY_AND_COMMAS`, `PARSE_DMY_DATE`, `TOMBSTONE_TO_NULL`, `KEEP_QUARANTINED`) with:
    - Real calendar validation via `datetime.date(year, month, day)` in `_parse_dmy_date()` (rejects impossible dates such as `31/02/1990` and `29/02/2023`; accepts leap-day `29/02/2024`).
    - Defense-in-depth `is_safe_sentinel()` check on both initial pass and Reflexion `TOMBSTONE_TO_NULL` branch (case-insensitive).
  - Persists quarantined rows (up to 500 per job) into PostgreSQL `quarantine_records` with UUID primary keys, writes migrated JSON to `backend/data/output/<job_id>_migrated.json`, and calculates post-quarantine metrics with `tombstones_omitted` counted strictly from final migrated documents (`0` gap vs output JSON).
- **Swappable LangGraph Orchestrator (`backend/app/core/orchestrator.py`)**
  - Coordinates `C1 -> C3 -> C2` (`SQL_TO_NOSQL`) and `C1 -> C4 -> C2` (`NOSQL_TO_SQL`) with live WebSocket telemetry.
  - `C1_MODE=agent_bootstrap` (default) lets C2 bootstrap the IR Graph from offline dumps until `app.component1_ir` is merged; switch to `C1_MODE=real` once C1 is ready.
- **VRAM-Friendly Local LLM Router (`backend/app/core/llm_router.py`)**
  - Reads `OLLAMA_NUM_CTX` from the environment (default `4096`) to fit 4 GiB GPUs (e.g., RTX 3050); override to `8192` in `backend/.env` on larger GPUs.

### 2. Fine-Tuned Local Control-Plane Model (`nexus-c2-3b`)

- Reproducible multi-domain dataset generator in `backend/training/generate_c2_dataset.py`:
  - **8 seen training domains** (`banking`, `healthcare`, `ecommerce`, `hr`, `logistics`, `education`, `telecom`, `insurance`) + **2 held-out validation domains**.
  - Generated splits: `c2_train.jsonl` (**1,250 rows**), `c2_val.jsonl` (**200 rows**).
- Packaged in `backend/training/models/` (`Qwen2.5-Coder-3B-Instruct.Q4_K_M.gguf`, `nexus_c2_lora_adapter.zip`, `Modelfile` with `temperature 0`, `num_ctx 4096`).

To register the fine-tuned model in local Ollama (from `backend/training/models/`):

```powershell
ollama create nexus-c2-3b -f Modelfile
```

Then set `OLLAMA_BASE_URL=http://localhost:11434` and `OLLAMA_MODEL_NAME=nexus-c2-3b` in `backend/.env`.

### 3. Shared Azure VM Team Presence & Accidental Deallocate Guard

Prevents one team member from shutting down the shared Azure VM (`nexus-db-server`) while another teammate is actively using the NEXUS app:

- **Database model (`backend/app/core/database.py`)**: `vm_active_sessions` table (`session_id`, `member_name`, `hostname`, `last_seen`).
- **Presence & Guard API (`backend/app/core/infra_router.py`)**:
  - `POST /api/v1/infra/vm/heartbeat` — upserts caller presence (auto-prunes stale rows older than 1 hour; defaults name to OS username / hostname if no custom display name is saved).
  - `DELETE /api/v1/infra/vm/heartbeat/{session_id}` — removes caller presence on tab close (`pagehide`).
  - `GET /api/v1/infra/vm/sessions` — lists members active within the last 120 seconds (`ACTIVE_SESSION_TTL_SECONDS`).
  - `POST /api/v1/infra/vm/power` — blocks `deallocate` with **HTTP `409 Conflict`** if another team member is active, unless `force: true` is explicitly sent.
- **Automatic Frontend Heartbeat (`frontend/src/App.tsx`, `frontend/src/lib/vmPresence.ts`)**:
  - Generates a persistent `session_id` in `localStorage` and sends a heartbeat automatically every 30 seconds while the app is open (with `pagehide` cleanup).
- **Azure VM Drawer UI (`frontend/src/components/AzureVmDrawer.tsx`)**:
  - Displays the **Active Team Members** card with optional custom display name, live `You` badge, relative `last_seen` timestamps, amber `Deallocate (N active)` button state, and a **Force Deallocate Anyway** confirmation panel when HTTP `409` is returned.

### 4. Engine-Aware UI Labels (`Tab 4` & `Tab 5`)

Avoids misleading Cassandra terminology when migrating to MongoDB or PostgreSQL:

- **`SemanticAuditPanel.tsx` (Tab 5)**: Shows **`Cassandra Cell Tombstones`** / `UNSET Column Omission Active` only when `direction === 'SQL_TO_NOSQL'` and the target engine is Cassandra; otherwise shows **`Null / Sentinel Cells Normalized`** / `Standardized as Explicit Null`.
- **`C2GuardrailsPanel.tsx` (Tab 4)**: Header subtitle switches dynamically between `Cassandra UNSET omission` and `explicit NULL & sentinel preservation`.
- Internal API/DB schema field `cassandra_tombstones` is retained for backwards compatibility.

### 5. Core Platform Features

- **Streaming Offline Dataset Uploader (`Tab 1 → Offline Dump Path`)**: Drag-and-drop or browse `.sql`, `.json`, `.jsonl`, or `.csv` dumps up to 200 MiB via `/api/v1/uploads` (1 MiB chunked streaming, SHA-256 checksum verification, progress bar, cancel/abort, `uploaded_datasets` metadata persistence, recent uploads list, delete, and manual path fallback).
- **`nexus_metadata` PostgreSQL ORM Sync**: Uses `UUID(as_uuid=False)` for `migration_jobs.job_id`, `quarantine_records.job_id`, and `quarantine_records.quarantine_id`, `JSON`/`JSONB` payload columns (`ir_graph_json`, `c2_rules_json`, `audit_report_json`), auto-creation via `init_metadata_db()`, and `pool_pre_ping=True, pool_recycle=300`.
- **Resilient Startup & Diagnostics**: Startup DB failures log a warning without crashing FastAPI; `/api/v1/health` distinguishes **`API Up · DB Offline`** (HTTP 503) from **`Backend Offline`**; UI error banners show a plain-English reason above the technical `Error log`.

---

## Benchmark Results (`nexus_banking_5000_offline_dirty.sql`, 5,000 Rows)

Initial comparison between base `qwen2.5-coder:3b` and fine-tuned `nexus-c2-3b` (both `LOCAL_OLLAMA`, `LLM fallbacks=0`, `C2_STRICT_LLM=true`):

| Metric / Field | Baseline `qwen2.5-coder:3b` (`4cc53896`) | Fine-Tuned `nexus-c2-3b` (`f481c213`) |
| :--- | :--- | :--- |
| `home_address` PII | Leaked (`"18196 Anthony Forge..."`) | Masked (`"18**************************************63"`) |
| Other PII & bcrypt hash | Masked / preserved | `full_name`, `email`, `nic_number`, `phone`, `password_hash` masked / preserved |
| IR Graph FK Edges | `0` edges | `4` edges (`accounts.customer_id`, `beneficiaries.customer_id`, `transactions.account_id`, `audit_logs.customer_id`) |
| Migrated / Quarantined | `4,997` / `3` | `4,977` / `23` (`99.54%` IPR) |
| Orphan FK Quarantine | `0` (missed due to `0` edges) | `23` (`accounts`: `4`, `transactions`: `19`) |
| `Decimal128` Precision | Verified (`$numberDecimal`) | Verified (`accounts.balance`, `transactions.amount`) |
| Reflexion Retries | `1` (`fallback=False`, recovered `1`) | `1` |

### Key Bugs Identified & Fixed From Audit

1. **`ForeignKeyRef.target_entity` AttributeError**: Replaced 4 occurrences of `target_entity` on `ForeignKeyRef` in `c2_executor.py` with `target_table` (keeping `InferredFkDecision.target_entity` intact).
2. **Corrupt values silently turned into `None` (`43` cells in `f481c213`)**: Fixed via the shared `SAFE_SENTINEL_TOKENS` allowlist enforced across `universal_profiler.py`, `c2_agents.py`, and both initial + Reflexion `TOMBSTONE_TO_NULL` paths in `c2_executor.py`.
3. **Invalid leap/calendar date (`customer_id=561`: `'31/02/1990'` → `'1990-02-31'`)**: Fixed `_parse_dmy_date()` in `c2_executor.py` to validate via `datetime.date(year, month, day)`.
4. **Null/tombstone metric gap (`3,719` UI vs `3,701` JSON explicit nulls)**: Removed mid-loop increments so `tombstones_omitted` is counted strictly from final `migrated_docs` after Reflexion and quarantine filtering (`0` gap).

> **Note:** Re-run `nexus_banking_5000_offline_dirty.sql` after restarting the backend (with clean `__pycache__`) to capture updated quarantine counts (expect `customers` rows `64`, `305`, `423`, `561` plus corrupt `balance`, `amount`, and `txn_timestamp` rows routed to HITL quarantine).

---

## Prerequisites

- **Node.js** (v20+ recommended) & **npm**
- **Python** (3.11+ recommended)
- **PostgreSQL (`nexus_metadata`)** reachable on the network (e.g., via **Tailscale VPN** to the shared Azure VM `100.89.18.35:5432`, or a local PostgreSQL instance)
- **LLM Control Plane (at least one):**
  - **Local Ollama** (`nexus-c2-3b` or `qwen2.5-coder:3b`) for `LOCAL_OLLAMA` PDPA-safe mode
  - **Google Gemini API Key** or **OpenAI API Key** for `CLOUD_SYNTHETIC` mode

---

## How to Run the Application

> **New team member?** See the full step-by-step onboarding checklist in [SETUP_GUIDE.md](./SETUP_GUIDE.md) for required apps, first-time `.venv`/`.env` setup, Azure VM RBAC access, and troubleshooting.

### 1. Connect to the Shared Database Cluster (If Using Azure VM + Tailscale)

1. Start **Tailscale** on your machine and confirm you are connected to the shared network.
2. Ensure the Azure VM (`nexus-db-server`) is running, then verify reachability:
   ```powershell
   ping 100.89.18.35
   ```

### 2. First-Time Backend Setup (Required Once Per Machine)

> **Note:** `backend/.venv/` and `backend/.env` are excluded from Git (`.gitignore`). Complete this step once before using the UI **Start Backend** button.

```powershell
cd backend

# 1. Create and activate a Python virtual environment
python -m venv .venv
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1

# 2. Install Python dependencies
pip install -r requirements.txt

# 3. Create your local .env from the template (never commit .env to Git)
Copy-Item .env.example .env
```

Key environment variables for `backend/.env`:

```env
APP_ENV=development
CORS_ORIGINS=http://localhost:5173
METADATA_DB_URL=postgresql+psycopg://<POSTGRES_USER>:<URL_ENCODED_PASSWORD>@100.89.18.35:5432/nexus_metadata

# Local / VM Ollama (PDPA-safe mode)
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL_NAME=nexus-c2-3b
OLLAMA_NUM_CTX=4096

# Pipeline mode flags (optional; defaults shown)
C1_MODE=agent_bootstrap
C2_STRICT_LLM=true
NEXUS_MASKING_SECRET=<CHANGE_ME_FOR_SHARED_TOKENIZATION>

# Cloud LLM fallback (CLOUD_SYNTHETIC mode)
CLOUD_LLM_PROVIDER=gemini
GEMINI_API_KEY=
GEMINI_MODEL_NAME=gemini-2.5-flash
OPENAI_API_KEY=
OPENAI_MODEL_NAME=gpt-4o-mini

# Optional: enables "VM Engines (7)" Docker switchboard over Tailscale SSH
AZURE_VM_HOST=100.89.18.35
AZURE_VM_USER=azureuser
AZURE_VM_PASSWORD=<VM_PASSWORD>

# Optional: enables "Azure VM" Start/Deallocate & daily uptime panel
AZURE_SUBSCRIPTION_ID=<AZURE_SUBSCRIPTION_ID>
AZURE_RESOURCE_GROUP=<AZURE_RESOURCE_GROUP>
AZURE_VM_NAME=nexus-db-server
```

Run FastAPI manually (or skip and launch from the UI header in step 3):

```powershell
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

- Health check: `http://localhost:8000/api/v1/health`
- Interactive API docs (Swagger): `http://localhost:8000/docs`

### 3. Start the React Frontend (1-Command UI Launch)

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` and follow the **Startup Formula** bar:

```text
1. Start Backend (ON)  +  2. Azure VM (ON)  +  3. PostgreSQL 16 (ON)  =  Application Ready
```

1. **Start Backend** — Launches `uvicorn` from `backend/.venv` with live `[backend]` log piping into the `npm run dev` terminal and `backend/uvicorn.dev.log`.
2. **Azure VM** — Sign in via Microsoft Device Code, **Start / Deallocate** the VM (protected by **Active Team Members** heartbeat guard), and inspect **Today's ON Time** and **Last 7 Days VM Runtime**.
3. **PostgreSQL 16** — Open **VM Engines (7)** to toggle `PostgreSQL 16 (nexus_postgres)` and any of the 7 Docker DB engines.

### Daily Launch (After First-Time Setup)

```powershell
cd frontend
npm run dev
```

### Common First-Time Troubleshooting

- **`Start Backend` shows `.venv is missing`**: Run `python -m venv .venv` and `pip install -r requirements.txt` inside `backend/`.
- **Backend crashes on startup**: Verify `backend/.env` exists and URL-encode special characters in `METADATA_DB_URL` passwords (e.g., `!` → `%21`).
- **`Azure VM unreachable` / `VM SSH unreachable`**: Ensure the Azure VM is running, Tailscale VPN is connected (`ping 100.89.18.35`), and `AZURE_VM_*` values are configured.
- **`Metadata database (nexus_postgres) is currently stopped`**: Open **VM Engines (7)** and toggle **PostgreSQL 16** ON.
- **Stale Python bytecode after code edits**: Remove `backend/app/component2_c2/__pycache__` and restart `uvicorn`.

---

## Verification & Quality Checks

### Frontend (TypeScript, ESLint, Production Build)

```powershell
cd frontend
npx tsc -b --noEmit
npm run lint
npm run build
```

### Backend (Syntax, App Import & Guard Unit Checks)

```powershell
cd backend
.\.venv\Scripts\python.exe -m py_compile app\main.py app\core\azure_vm_service.py app\core\config.py app\core\database.py app\core\infra_router.py app\core\upload_router.py app\core\schemas.py app\core\ws_manager.py app\core\orchestrator.py app\core\llm_router.py app\component2_c2\dump_loader.py app\component2_c2\universal_profiler.py app\component2_c2\c2_agents.py app\component2_c2\c2_executor.py
.\.venv\Scripts\python.exe -c "from app.main import app; print(app.title)"
.\.venv\Scripts\python.exe -c "from app.component2_c2.universal_profiler import is_safe_sentinel, parse_date_strict; from app.component2_c2.c2_executor import _parse_dmy_date; assert is_safe_sentinel('n/a') and not is_safe_sentinel('') and not is_safe_sentinel('CORRUPT_BAL'); assert parse_date_strict('31/02/1990') == (False, None); assert _parse_dmy_date('31/02/1990') == (False, None) and _parse_dmy_date('29/02/2024') == (True, '2024-02-29'); print('C2_GUARDS_OK')"
```
