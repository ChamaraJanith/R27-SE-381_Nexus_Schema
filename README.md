# NEXUS — Agentic Bi-Directional SQL ↔ NoSQL Database Migrator

> **R27-SE-381 Research Project** — An Agentic AI Framework for Intelligent Bi-Directional SQL–NoSQL Database Conversion and Semantic Preservation.

NEXUS automates bidirectional schema and data migration across **3 SQL engines** (`PostgreSQL`, `MySQL`, `MS SQL Server`) and **4 NoSQL paradigms** (`MongoDB`, `Redis`, `Neo4j`, `Apache Cassandra`) using a four-component LangGraph architecture:

| Component | Module | Responsibility |
| :--- | :--- | :--- |
| **C1** | `backend/app/component1_ir` | Canonical Unified IR Graph extraction, implicit FK mining, mixed-type & PII tagging |
| **C3** | `backend/app/component3_nosql` | Forward (`SQL → NoSQL`) query-aware target schema synthesis |
| **C4** | `backend/app/component4_sql` | Reverse (`NoSQL → SQL`) QTRR 3NF relational schema reconstruction |
| **C2** | `backend/app/component2_c2` | Type consensus, NIST SP 800-38G FF1 masking, HITL quarantine, reflexion loop & semantic audit |

---

## Repository Structure

```text
R27-SE-381_Nexus_Schema/
├── backend/
│   ├── app/
│   │   ├── main.py                  # FastAPI REST & WebSocket server
│   │   ├── core/
│   │   │   ├── config.py            # Pydantic BaseSettings (.env loader)
│   │   │   ├── database.py          # SQLAlchemy ORM & nexus_metadata PostgreSQL engine
│   │   │   ├── llm_router.py        # Hybrid Ollama / Gemini / OpenAI structured LLM router
│   │   │   ├── orchestrator.py      # LangGraph StateGraph (C1 -> C3/C4 -> C2)
│   │   │   ├── schemas.py           # Pydantic v2 API & telemetry contracts
│   │   │   └── ws_manager.py        # Real-time WebSocket telemetry broadcaster
│   │   ├── component1_ir/
│   │   ├── component2_c2/
│   │   ├── component3_nosql/
│   │   └── component4_sql/
│   ├── .env.example                 # Safe environment template
│   └── requirements.txt
└── frontend/
    ├── src/                         # React 19 + TypeScript + Tailwind CSS v4 + Zustand + React Flow
    ├── .env                         # VITE_API_BASE_URL & VITE_WS_BASE_URL
    └── package.json
```

---

## Prerequisites

- **Node.js** (v20+ recommended) & **npm**
- **Python** (3.11+ recommended)
- **PostgreSQL (`nexus_metadata`)** reachable on the network (e.g., via **Tailscale VPN** to the shared Azure VM `100.89.18.35:5432`, or a local PostgreSQL instance)
- **LLM Control Plane (at least one):**
  - **Local / VM Ollama** (`qwen2.5-coder:7b`) for `LOCAL_OLLAMA` PDPA-safe mode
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

---

### 2. First-Time Backend Setup (Required Once Per Machine)

> **Note:** `backend/.venv/` and `backend/.env` are excluded from Git (`.gitignore`). A teammate cloning the repo for the first time **must** complete this step once before the UI **Start Backend** button can launch FastAPI.

Open a **PowerShell** terminal in the repository root:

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

Edit `backend/.env` with your real connection settings (URL-encode special characters in passwords, e.g. `!` as `%21`):

```env
APP_ENV=development
CORS_ORIGINS=http://localhost:5173
METADATA_DB_URL=postgresql+psycopg://<POSTGRES_USER>:<URL_ENCODED_PASSWORD>@100.89.18.35:5432/nexus_metadata

OLLAMA_BASE_URL=http://100.89.18.35:11434
OLLAMA_MODEL_NAME=qwen2.5-coder:7b

CLOUD_LLM_PROVIDER=gemini
GEMINI_API_KEY=
GEMINI_MODEL_NAME=gemini-2.5-flash
OPENAI_API_KEY=
OPENAI_MODEL_NAME=gpt-4o-mini

# Optional: enables the in-app "VM Engines (7)" Docker switchboard over Tailscale SSH
AZURE_VM_HOST=100.89.18.35
AZURE_VM_USER=azureuser
AZURE_VM_PASSWORD=<VM_PASSWORD>
```

Run the FastAPI server manually (or skip this step and launch it from the UI in step 3):

```powershell
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

- Health check: `http://localhost:8000/api/v1/health`
- Interactive API docs (Swagger): `http://localhost:8000/docs`

---

### 3. Start the React Frontend (1-Command UI Launch)

Open a PowerShell terminal in the repository root:

```powershell
cd frontend

# 1. Install Node dependencies
npm install

# 2. Verify frontend/.env points to your running backend
# VITE_API_BASE_URL=http://localhost:8000/api/v1
# VITE_WS_BASE_URL=ws://localhost:8000/ws

# 3. Start the Vite development server
npm run dev
```

Open `http://localhost:5173` in your browser:
1. If FastAPI is not running yet, click **Start Backend** in the top header (local Vite dev mode launches `uvicorn` from `backend/.venv` automatically without needing a second terminal).
2. Click **VM Engines (7)** in the top header to turn **ON** `PostgreSQL 16 (nexus_postgres)` and any of the 7 Docker DB engines directly from the UI.
3. Once `nexus_postgres` is running, the top header automatically updates to **FastAPI Online**.

### Daily Launch (After First-Time Setup)

Once `backend/.venv`, `backend/.env`, `frontend/node_modules`, and Tailscale are set up, you only need one command:

```powershell
cd frontend
npm run dev
```

Then use **Start Backend** and **VM Engines (7)** directly in the browser header.

### Common First-Time Troubleshooting

- **Clicking `Start Backend` shows `.venv is missing`**: Run `python -m venv .venv` and `pip install -r requirements.txt` inside `backend/`.
- **Backend crashes on startup**: Check `backend/.env` exists (copied from `backend/.env.example`) and special characters in `METADATA_DB_URL` passwords are URL-encoded (e.g., `!` -> `%21`).
- **`Azure VM unreachable` / `VM SSH unreachable`**: Ensure the Azure VM is started, Tailscale VPN is connected (`ping 100.89.18.35`), and `AZURE_VM_*` values are set in `backend/.env`.
- **`Metadata database (nexus_postgres) is currently stopped`**: Open **VM Engines (7)** in the top header and toggle **PostgreSQL 16** ON.

---

## Verification & Quality Checks

### Frontend (TypeScript, ESLint, Production Build)

```powershell
cd frontend
npx tsc -b --noEmit
npm run lint
npm run build
```

### Backend (Syntax & App Import Check)

```powershell
cd backend
.\.venv\Scripts\python.exe -m py_compile app\main.py app\core\config.py app\core\database.py app\core\infra_router.py app\core\schemas.py app\core\ws_manager.py app\core\orchestrator.py app\core\llm_router.py
.\.venv\Scripts\python.exe -c "from app.main import app; print(app.title)"
```
