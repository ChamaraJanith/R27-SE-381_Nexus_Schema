# NEXUS Frontend (React 19 + TypeScript + Vite)

Web dashboard for the **NEXUS Agentic Bi-Directional SQL ↔ NoSQL Migrator**.

## Tech Stack

- **React 19 + TypeScript** (`strict` + `verbatimModuleSyntax`)
- **Vite + Tailwind CSS v4** (`@tailwindcss/vite`)
- **Zustand** (`src/store/useNexusStore.ts`) — zero-mock-data global state
- **Axios + WebSockets** (`src/services/nexusApi.ts`) — REST & live LangGraph telemetry
- **@xyflow/react + Dagre** (`src/components/ir_graph/IrGraphViewer.tsx`) — Canonical Unified IR Graph viewer

## Running Locally

Ensure the FastAPI backend is running on `http://localhost:8000` (see the root [README.md](../README.md)), then:

```powershell
npm install
npm run dev
```

Default environment configuration in `frontend/.env`:

```env
VITE_API_BASE_URL=http://localhost:8000/api/v1
VITE_WS_BASE_URL=ws://localhost:8000/ws
```

## Scripts

```powershell
npx tsc -b --noEmit   # TypeScript check
npm run lint          # ESLint check
npm run build         # TypeScript + Vite production build
```
