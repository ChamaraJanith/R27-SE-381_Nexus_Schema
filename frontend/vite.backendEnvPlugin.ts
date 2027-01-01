import crypto from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage } from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type { Plugin } from 'vite';

/** Local dev-only Vite plugin that runs backend/setup_venv.bat and reports backend/.venv sync status. */
export function backendEnvSetupPlugin(): Plugin {
  const execFileAsync = promisify(execFile);
  const backendDir = path.resolve(import.meta.dirname, '../backend');
  const envSetupLogPath = path.join(backendDir, 'venv_setup.log');
  const setupBatPath = path.join(backendDir, 'setup_venv.bat');
  const requirementsPath = path.join(backendDir, 'requirements.txt');
  const envFilePath = path.join(backendDir, '.env');
  const pyvenvCfgPath = path.join(backendDir, '.venv', 'pyvenv.cfg');
  const requirementsStampPath = path.join(backendDir, '.venv', '.requirements.sha256');
  const venvPython =
    process.platform === 'win32'
      ? path.join(backendDir, '.venv', 'Scripts', 'python.exe')
      : path.join(backendDir, '.venv', 'bin', 'python');

  let envTaskChild: ReturnType<typeof spawn> | undefined;
  let envTaskPid: number | undefined;
  let envTaskLogStream: fs.WriteStream | undefined;
  let envTaskCancelled = false;

  const envTaskState: {
    running: boolean;
    mode: 'sync' | 'rebuild' | null;
    lastExitCode: number | null;
    lastFinishedAt: string | null;
    lastError: string | null;
  } = {
    running: false,
    mode: null,
    lastExitCode: null,
    lastFinishedAt: null,
    lastError: null,
  };

  const isPortOpen = (port: number): Promise<boolean> =>
    new Promise((resolve) => {
      const socket = net.createConnection({ port, host: '127.0.0.1' });
      socket.setTimeout(500);
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('error', () => resolve(false));
      socket.once('timeout', () => {
        socket.destroy();
        resolve(false);
      });
    });

  const forwardOutput = (chunk: Buffer, target: NodeJS.WriteStream, stream?: fs.WriteStream) => {
    const text = chunk.toString('utf8');
    if (stream && !stream.destroyed) {
      stream.write(text);
    }
    const prefixed = text
      .split(/\r?\n/)
      .map((line, idx, arr) => {
        if (idx === arr.length - 1 && line === '') return '';
        return `[venv-setup] ${line}\n`;
      })
      .join('');
    if (prefixed) {
      target.write(prefixed);
    }
  };

  const readJsonBody = (req: IncomingMessage): Promise<Record<string, unknown>> =>
    new Promise((resolve) => {
      const chunks: Buffer[] = [];
      let total = 0;
      req.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total <= 16_384) {
          chunks.push(chunk);
        }
      });
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        if (!raw) {
          resolve({});
          return;
        }
        try {
          const parsed: unknown = JSON.parse(raw);
          resolve(typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {});
        } catch {
          resolve({});
        }
      });
      req.on('error', () => resolve({}));
    });

  const getVenvStatusSnapshot = async () => {
    const venvExists = fs.existsSync(venvPython);
    const envFileExists = fs.existsSync(envFilePath);
    const batScriptExists = fs.existsSync(setupBatPath);

    let requirementsHash: string | null = null;
    let requirementsCount = 0;
    if (fs.existsSync(requirementsPath)) {
      const rawBytes = fs.readFileSync(requirementsPath);
      requirementsHash = crypto.createHash('sha256').update(rawBytes).digest('hex');
      requirementsCount = rawBytes
        .toString('utf8')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith('#')).length;
    }

    let syncedHash: string | null = null;
    if (venvExists && fs.existsSync(requirementsStampPath)) {
      syncedHash = fs.readFileSync(requirementsStampPath, 'utf8').trim() || null;
    }

    let pythonVersion: string | null = null;
    if (fs.existsSync(pyvenvCfgPath)) {
      const cfg = fs.readFileSync(pyvenvCfgPath, 'utf8');
      const match = cfg.match(/^version\s*=\s*(.+)$/m);
      if (match?.[1]) {
        pythonVersion = match[1].trim();
      }
    }

    const fullLog = fs.existsSync(envSetupLogPath) ? fs.readFileSync(envSetupLogPath, 'utf8') : '';
    const logTail = fullLog.split(/\r?\n/).slice(-250).join('\n');
    const backendRunning = await isPortOpen(8000);

    return {
      ok: true,
      platform: process.platform,
      venvExists,
      envFileExists,
      batScriptExists,
      requirementsCount,
      requirementsHash,
      syncedHash,
      requirementsSynced: Boolean(venvExists && requirementsHash && syncedHash === requirementsHash),
      pythonVersion,
      backendRunning,
      taskRunning: envTaskState.running,
      lastMode: envTaskState.mode,
      lastExitCode: envTaskState.lastExitCode,
      lastFinishedAt: envTaskState.lastFinishedAt,
      lastError: envTaskState.lastError,
      logTail,
    };
  };

  const terminateEnvTask = async () => {
    const pid = envTaskPid;
    envTaskCancelled = true;
    envTaskPid = undefined;
    envTaskChild = undefined;
    if (envTaskLogStream && !envTaskLogStream.destroyed) {
      envTaskLogStream.write('\n[WARN] Setup task cancelled by user.\n');
      envTaskLogStream.end();
      envTaskLogStream = undefined;
    }
    if (!pid) return;
    if (process.platform === 'win32') {
      await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F']).catch(() => undefined);
    } else {
      try {
        process.kill(-pid, 'SIGTERM');
      } catch {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {
          // Ignore if already exited
        }
      }
    }
    envTaskState.running = false;
    envTaskState.lastExitCode = 1;
    envTaskState.lastError = 'Setup task was cancelled.';
    envTaskState.lastFinishedAt = new Date().toISOString();
  };

  return {
    name: 'nexus-dev-backend-env-setup',
    apply: 'serve',
    configureServer(server) {
      server.httpServer?.once('close', () => {
        if (envTaskPid) {
          void terminateEnvTask();
        }
      });

      server.middlewares.use('/__dev/venv-status', async (req, res) => {
        if (req.method !== 'GET') {
          res.statusCode = 405;
          res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        try {
          const snapshot = await getVenvStatusSnapshot();
          res.statusCode = 200;
          res.end(JSON.stringify(snapshot));
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, error: `Failed to inspect backend/.venv. | Error log: ${msg}` }));
        }
      });

      server.middlewares.use('/__dev/cancel-venv', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        await terminateEnvTask();
        res.statusCode = 200;
        res.end(JSON.stringify({ ok: true, status: 'cancelled' }));
      });

      server.middlewares.use('/__dev/sync-venv', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
          return;
        }
        res.setHeader('Content-Type', 'application/json');

        if (envTaskState.running) {
          res.statusCode = 409;
          res.end(
            JSON.stringify({
              ok: false,
              error: 'A backend virtual environment setup/sync task is already running.',
            })
          );
          return;
        }

        const body = await readJsonBody(req);
        const mode: 'sync' | 'rebuild' = body.mode === 'rebuild' ? 'rebuild' : 'sync';

        if (process.platform === 'win32' && !fs.existsSync(setupBatPath)) {
          res.statusCode = 500;
          res.end(
            JSON.stringify({
              ok: false,
              error: `backend/setup_venv.bat was not found at ${setupBatPath}.`,
            })
          );
          return;
        }

        if (await isPortOpen(8000)) {
          res.statusCode = 409;
          res.end(
            JSON.stringify({
              ok: false,
              error: 'Stop the running FastAPI server on port 8000 before updating backend/.venv.',
            })
          );
          return;
        }

        const logStream = fs.createWriteStream(envSetupLogPath, { flags: 'w' });
        envTaskLogStream = logStream;
        envTaskCancelled = false;
        envTaskState.running = true;
        envTaskState.mode = mode;
        envTaskState.lastExitCode = null;
        envTaskState.lastError = null;

        let child: ReturnType<typeof spawn>;
        if (process.platform === 'win32') {
          const batArgs = ['/d', '/c', setupBatPath, '--non-interactive'];
          if (mode === 'rebuild') {
            batArgs.push('--rebuild');
          }
          child = spawn('cmd.exe', batArgs, {
            cwd: backendDir,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
            env: {
              ...process.env,
              PYTHONUNBUFFERED: '1',
            },
          });
        } else {
          const unixScript = [
            'set -e',
            mode === 'rebuild' ? 'rm -rf .venv' : 'true',
            'if [ ! -x ".venv/bin/python" ]; then python3 -m venv .venv; fi',
            '. .venv/bin/activate',
            '.venv/bin/python -m pip install --upgrade pip --disable-pip-version-check || true',
            '.venv/bin/python -m pip install -r requirements.txt --disable-pip-version-check',
            `.venv/bin/python -c "import hashlib, pathlib; p = pathlib.Path('requirements.txt'); h = hashlib.sha256(p.read_bytes()).hexdigest(); pathlib.Path('.venv/.requirements.sha256').write_text(h, encoding='utf-8')"`,
            'if [ ! -f ".env" ] && [ -f ".env.example" ]; then cp .env.example .env; fi',
            'find app -type d -name __pycache__ -exec rm -rf {} + 2>/dev/null || true',
            '.venv/bin/python -m compileall -q app',
            '.venv/bin/python -c "from app.main import app; print(\'[OK] Verified FastAPI application:\', app.title)"',
          ].join(' && ');
          child = spawn('sh', ['-c', unixScript], {
            cwd: backendDir,
            detached: true,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: {
              ...process.env,
              PYTHONUNBUFFERED: '1',
            },
          });
        }

        envTaskChild = child;
        envTaskPid = child.pid;

        child.stdout?.on('data', (chunk: Buffer) => {
          forwardOutput(chunk, process.stdout, logStream);
        });
        child.stderr?.on('data', (chunk: Buffer) => {
          forwardOutput(chunk, process.stderr, logStream);
        });

        child.once('error', (err) => {
          if (envTaskChild === child) {
            envTaskChild = undefined;
            envTaskPid = undefined;
          }
          envTaskState.running = false;
          envTaskState.lastExitCode = 1;
          envTaskState.lastError = err.message;
          envTaskState.lastFinishedAt = new Date().toISOString();
          if (!logStream.destroyed) {
            logStream.write(`\n[ERROR] Failed to launch setup script: ${err.message}\n`);
            logStream.end();
          }
          if (envTaskLogStream === logStream) {
            envTaskLogStream = undefined;
          }
        });

        child.once('exit', (code) => {
          const exitCode = code ?? 1;
          if (envTaskChild === child) {
            envTaskChild = undefined;
            envTaskPid = undefined;
          }
          envTaskState.running = false;
          envTaskState.lastExitCode = exitCode;
          envTaskState.lastError = envTaskCancelled
            ? 'Setup task was cancelled.'
            : exitCode === 0
              ? null
              : `Setup script exited with code ${exitCode}. Review the console output below.`;
          envTaskState.lastFinishedAt = new Date().toISOString();
          if (!logStream.destroyed) {
            logStream.end();
          }
          if (envTaskLogStream === logStream) {
            envTaskLogStream = undefined;
          }
        });

        res.statusCode = 200;
        res.end(JSON.stringify({ ok: true, status: 'started', mode, pid: child.pid }));
      });
    },
  };
}
