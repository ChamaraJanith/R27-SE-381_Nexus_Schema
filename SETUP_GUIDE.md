# NEXUS Schema — New User Setup & Onboarding Guide

This guide is for **new developers and teammates** setting up **NEXUS Agentic Bi-Directional SQL ↔ NoSQL Migrator** on a fresh machine for the first time.

---

## 1. Required Apps & Accounts

Install and prepare these before running the project:

| Requirement | Why You Need It | Notes |
| --- | --- | --- |
| **Git** | Clone the repository and switch branches | [git-scm.com](https://git-scm.com/) |
| **Python 3.11+** | Runs the FastAPI + LangGraph backend | Must include `python -m venv` and `pip` |
| **Node.js 20+ & npm** | Runs the Vite + React 19 + TypeScript frontend | [nodejs.org](https://nodejs.org/) (LTS recommended) |
| **Tailscale VPN** | Connects your PC to the shared Azure VM (`100.89.18.35`) | Must be signed into the team's shared Tailscale network |
| **Modern Browser** | Access the NEXUS web dashboard (`http://localhost:5173`) | Chrome, Edge, or Firefox |
| **Azure Account (Team RBAC)** | Optional — only if you need to Start/Deallocate the Azure VM | Team owner must grant you **Virtual Machine Contributor** on the VM Resource Group |

> **Do you need Docker or Azure CLI (`az`) installed locally?**  
> **No.** All 7 database engines run inside Docker on the shared Azure VM, and the UI controls both the Azure VM (via Microsoft Device Code sign-in) and the Docker containers (via Tailscale SSH) directly through the backend.

---

## 2. Important: First-Time Backend Setup Is Required Once

> **Why doesn't the `Start Backend` button work immediately after cloning?**  
> `backend/.venv/`, `backend/.env`, `backend/.azure_token_cache.json`, and `frontend/node_modules/` are intentionally excluded from Git (`.gitignore`) so secrets and OS-specific binaries are never committed.
>
> **On your first time only**, you must run the backend and frontend installation commands once in your terminal. After that, you only need `npm run dev` and can start/stop the backend directly from the UI.

---

## 3. First-Time Setup (Step-by-Step)

### Step 1: Clone the Repository

```powershell
git clone <YOUR_REPOSITORY_URL>
cd R27-SE-381_Nexus_Schema
```

### Step 2: Connect Tailscale VPN

1. Open the **Tailscale** desktop app and sign in to your shared tailnet.
2. When the Azure VM is running, verify connectivity from PowerShell:
   ```powershell
   ping 100.89.18.35
   ```
   *(If the VM is currently deallocated, `ping` will time out until you start the VM in Step 5.)*

### Step 3: Backend One-Time Setup (`backend/`)

Open **PowerShell** in the project root:

```powershell
cd backend

# 1. Create a Python virtual environment
python -m venv .venv

# 2. Allow activating the venv in this PowerShell session (Windows)
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1

# 3. Install Python dependencies (FastAPI, Uvicorn, SQLAlchemy, LangGraph, Paramiko, etc.)
pip install -r requirements.txt

# 4. Create your local environment file from the template
Copy-Item .env.example .env
```

> **macOS / Linux users:** Replace step 2 with `source .venv/bin/activate` and `cp .env.example .env`.

Now open `backend/.env` and fill in your team's real configuration values (URL-encode special characters in `METADATA_DB_URL` passwords, e.g., `!` as `%21`):

```env
APP_ENV=development
CORS_ORIGINS=http://localhost:5173
METADATA_DB_URL=postgresql+psycopg://<POSTGRES_USER>:<URL_ENCODED_PASSWORD>@100.89.18.35:5432/nexus_metadata

OLLAMA_BASE_URL=http://100.89.18.35:11434
OLLAMA_MODEL_NAME=qwen2.5-coder:7b

CLOUD_LLM_PROVIDER=gemini
GEMINI_API_KEY=<OPTIONAL_GEMINI_KEY>
GEMINI_MODEL_NAME=gemini-2.5-flash
OPENAI_API_KEY=<OPTIONAL_OPENAI_KEY>
OPENAI_MODEL_NAME=gpt-4o-mini

# Required for "VM Engines (7)" Docker switchboard over Tailscale SSH
AZURE_VM_HOST=100.89.18.35
AZURE_VM_USER=<VM_SSH_USER>
AZURE_VM_PASSWORD=<VM_SSH_PASSWORD>

# Required for "Azure VM" Start / Deallocate / Daily Uptime panel
AZURE_SUBSCRIPTION_ID=<AZURE_SUBSCRIPTION_ID>
AZURE_RESOURCE_GROUP=<AZURE_RESOURCE_GROUP>
AZURE_VM_NAME=<AZURE_VM_NAME>
```

*(Optional quick check: run `uvicorn app.main:app --reload --host 0.0.0.0 --port 8000` once to confirm there are no import or `.env` errors, then press `Ctrl+C`.)*

### Step 4: Frontend One-Time Setup (`frontend/`)

Open PowerShell in the project root:

```powershell
cd frontend
npm install
```

Verify `frontend/.env` (or create it if needed) points to your local backend:

```env
VITE_API_BASE_URL=http://localhost:8000/api/v1
VITE_WS_BASE_URL=ws://localhost:8000/ws
```

### Step 5: Azure VM Access for Teammates (One-Time by Project Owner)

If a teammate needs to **Start**, **Deallocate**, or view **Daily Uptime** for the shared Azure VM:
1. The **Azure Subscription Owner** opens **Azure Portal** -> **Resource groups** -> `<AZURE_RESOURCE_GROUP>` -> **Access control (IAM)**.
2. Click **+ Add** -> **Add role assignment** -> select **Virtual Machine Contributor** -> assign it to each teammate's Microsoft account.
3. Each teammate can then sign in with their **own** Microsoft account inside the app — never share personal Microsoft passwords.

---

## 4. Daily Launch (After First-Time Setup)

Once Steps 1–5 are complete, you only need **one command** every day:

```powershell
cd frontend
npm run dev
```

Open **`http://localhost:5173`** in your browser and follow the **Startup Formula** bar below the header:

```text
1. Start Backend (ON)  +  2. Azure VM (ON)  +  3. PostgreSQL 16 (ON)  =  Application Ready
```

1. **Start Backend**: Click **Start Backend** in the top header. Vite dev mode launches `backend/.venv` Uvicorn automatically in the background (logs are written to `backend/uvicorn.dev.log`).
2. **Azure VM**: Click **Azure VM** in the top header:
   - First time only: click **Sign in to Azure**, copy the 8-character code, click **Open Microsoft Login**, and sign in with your authorized Microsoft account.
   - Click **Start VM** and wait ~20–30 seconds for Ubuntu + Tailscale on the VM to finish booting.
   - You can also inspect **Today's ON Time**, **Current Session**, and **Last 7 Days VM Runtime** here.
3. **PostgreSQL 16**: Click **VM Engines (7)** in the top header and toggle **PostgreSQL 16 (`nexus_postgres`)** **ON** (plus any other SQL/NoSQL engines you need for your migration, staying within the 8 GiB RAM guardrail).
4. Once all three steps are green, the header displays **FastAPI Online** and the formula shows **Application Ready**.

### Shutting Down Cleanly (Save Azure Credits)
1. Click **Azure VM** -> **Deallocate VM** when finished to stop Azure compute billing.
2. Click **Stop Backend** in the top header (or close your terminal).

---

## 5. Troubleshooting Common First-Time Errors

| Error in UI | Cause | Fix |
| --- | --- | --- |
| `Backend Python virtual environment (.venv) is missing` | `backend/.venv` has not been created yet | Run `python -m venv .venv` and `pip install -r requirements.txt` inside `backend/` |
| `Failed to fetch` inside **Azure VM** / **VM Engines (7)** | FastAPI (`localhost:8000`) is not running yet | Click **Start Backend** in the top header first |
| `Set AZURE_SUBSCRIPTION_ID and AZURE_RESOURCE_GROUP...` | Missing Azure IDs in `backend/.env` | Add `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP`, and `AZURE_VM_NAME` to `backend/.env`, then restart backend |
| `Azure VM (100.89.18.35) is unreachable` / `VM SSH unreachable: timed out` | Azure VM is deallocated, still booting (~30s), or Tailscale VPN is disconnected | Connect Tailscale VPN, start the VM via **Azure VM**, wait ~30s, and click **Refresh** |
| `Metadata database (nexus_postgres) is currently stopped` | `nexus_postgres` Docker container is exited on the VM | Open **VM Engines (7)** and toggle **PostgreSQL 16** **ON** |
