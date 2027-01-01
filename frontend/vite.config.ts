import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { backendEnvSetupPlugin } from './vite.backendEnvPlugin.ts';

/** Local dev-only Vite middleware that lets the UI start FastAPI without extra terminal commands. */
function backendLauncherPlugin(): Plugin {
  const execFileAsync = promisify(execFile);
  const backendDir = path.resolve(import.meta.dirname, '../backend');
  const devLogPath = path.join(backendDir, 'uvicorn.dev.log');
  let spawnedChild: ReturnType<typeof spawn> | undefined;
  let spawnedPid: number | undefined;
  let activeLogStream: fs.WriteStream | undefined;
  const venvPython =
    process.platform === 'win32'
      ? path.join(backendDir, '.venv', 'Scripts', 'python.exe')
      : path.join(backendDir, '.venv', 'bin', 'python');

  /** Write a chunk to `uvicorn.dev.log` and mirror each line live into the Vite dev terminal. */
  const forwardOutput = (chunk: Buffer, target: NodeJS.WriteStream, stream?: fs.WriteStream) => {
    const text = chunk.toString('utf8');
    if (stream && !stream.destroyed) {
      stream.write(text);
    }
    const prefixed = text
      .split(/\r?\n/)
      .map((line, idx, arr) => {
        if (idx === arr.length - 1 && line === '') return '';
        return `[backend] ${line}\n`;
      })
      .join('');
    if (prefixed) {
      target.write(prefixed);
    }
  };

  /** Terminate the spawned Uvicorn process tree (and anything still listening on port 8000). */
  const terminateBackend = async (killPortOwner = true) => {
    const pidToKill = spawnedPid;
    spawnedPid = undefined;
    spawnedChild = undefined;
    if (activeLogStream && !activeLogStream.destroyed) {
      activeLogStream.end();
      activeLogStream = undefined;
    }

    if (process.platform === 'win32') {
      const targetPids = new Set<string>();
      if (pidToKill) {
        targetPids.add(String(pidToKill));
      }
      if (killPortOwner && (await isPortOpen(8000))) {
        const { stdout } = await execFileAsync('netstat', ['-ano', '-p', 'TCP']).catch(() => ({
          stdout: '',
        }));
        for (const line of stdout.split(/\r?\n/)) {
          if (line.includes(':8000') && line.includes('LISTENING')) {
            const parts = line.trim().split(/\s+/);
            const pid = parts[parts.length - 1];
            if (pid && /^\d+$/.test(pid) && pid !== '0') {
              targetPids.add(pid);
            }
          }
        }
      }

      // First kill each known PID tree.
      for (const pid of targetPids) {
        await execFileAsync('taskkill', ['/PID', pid, '/T', '/F']).catch(() => undefined);
      }

      // On Windows, `uvicorn --reload` spawns a `multiprocessing.spawn` worker that inherits
      // the port 8000 socket. If its parent exited first, `taskkill /PID <parent> /T` misses it,
      // so explicitly terminate any child python process referencing those parent PIDs or uvicorn.
      if (killPortOwner && (await isPortOpen(8000))) {
        const parentFilter = Array.from(targetPids)
          .map((p) => `$_.ParentProcessId -eq ${p}`)
          .join(' -or ');
        const psScript =
          `$procs = Get-CimInstance Win32_Process -Filter "Name='python.exe'"; ` +
          `foreach ($p in $procs) { ` +
          `  if (($p.CommandLine -match 'multiprocessing\\.spawn' -and (${parentFilter || '$true'})) ` +
          `      -or ($p.CommandLine -match 'uvicorn.*app\\.main:app')) { ` +
          `    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue ` +
          `  } ` +
          `}`;
        await execFileAsync('powershell', ['-NoProfile', '-Command', psScript]).catch(
          () => undefined
        );
      }
    } else {
      if (pidToKill) {
        try {
          process.kill(-pidToKill, 'SIGTERM');
        } catch {
          try {
            process.kill(pidToKill, 'SIGTERM');
          } catch {
            // Ignore if already exited
          }
        }
      }
      if (killPortOwner && (await isPortOpen(8000))) {
        const { stdout } = await execFileAsync('lsof', ['-ti', 'tcp:8000']).catch(() => ({
          stdout: '',
        }));
        for (const pid of stdout.split(/\s+/).filter((p) => /^\d+$/.test(p))) {
          await execFileAsync('kill', ['-TERM', pid]).catch(() => undefined);
        }
      }
    }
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

  return {
    name: 'nexus-dev-backend-launcher',
    apply: 'serve',
    configureServer(server) {
      // Shut down the child backend cleanly when the Vite dev server exits.
      server.httpServer?.once('close', () => {
        if (spawnedPid) {
          void terminateBackend(false);
        }
      });

      server.middlewares.use('/__dev/backend-logs', (req, res) => {
        if (req.method !== 'GET') {
          res.statusCode = 405;
          res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        const fullLog = fs.existsSync(devLogPath)
          ? fs.readFileSync(devLogPath, 'utf8')
          : '';
        const lines = fullLog.split(/\r?\n/);
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            ok: true,
            running: Boolean(spawnedChild && !spawnedChild.killed),
            tail: lines.slice(-200).join('\n'),
          })
        );
      });

      server.middlewares.use('/__dev/start-backend', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
          return;
        }

        res.setHeader('Content-Type', 'application/json');

        if (await isPortOpen(8000)) {
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, status: 'already_running' }));
          return;
        }

        if (!fs.existsSync(venvPython)) {
          res.statusCode = 500;
          res.end(
            JSON.stringify({
              ok: false,
              error:
                'Backend Python virtual environment (.venv) is missing. Run "cd backend && python -m venv .venv && pip install -r requirements.txt" first. ' +
                `| Error log: Not found at ${venvPython}`,
            })
          );
          return;
        }

        // Spawn without `detached: true` on Windows so no blank console window pops up.
        // Pipe stdout/stderr to BOTH `uvicorn.dev.log` and the existing `npm run dev` terminal.
        const logStream = fs.createWriteStream(devLogPath, { flags: 'w' });
        activeLogStream = logStream;
        const child = spawn(
          venvPython,
          ['-m', 'uvicorn', 'app.main:app', '--reload', '--host', '0.0.0.0', '--port', '8000'],
          {
            cwd: backendDir,
            detached: process.platform !== 'win32',
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
            env: {
              ...process.env,
              PYTHONUNBUFFERED: '1',
            },
          }
        );

        let startupBuffer = '';
        child.stdout?.on('data', (chunk: Buffer) => {
          startupBuffer = (startupBuffer + chunk.toString('utf8')).slice(-2000);
          forwardOutput(chunk, process.stdout, logStream);
        });
        child.stderr?.on('data', (chunk: Buffer) => {
          startupBuffer = (startupBuffer + chunk.toString('utf8')).slice(-2000);
          forwardOutput(chunk, process.stderr, logStream);
        });

        child.once('exit', () => {
          if (spawnedChild === child) {
            spawnedChild = undefined;
            spawnedPid = undefined;
          }
          if (!logStream.destroyed) {
            logStream.end();
          }
          if (activeLogStream === logStream) {
            activeLogStream = undefined;
          }
        });

        // Wait briefly to catch immediate startup crashes (missing pip packages or invalid .env).
        const earlyFailure = await new Promise<string | null>((resolve) => {
          const timer = setTimeout(() => resolve(null), 1500);
          child.once('error', (err) => {
            clearTimeout(timer);
            resolve(err.message);
          });
          child.once('exit', (code) => {
            clearTimeout(timer);
            if (code !== 0) {
              resolve(startupBuffer.trim() || `Process exited immediately with code ${code}`);
            } else {
              resolve(null);
            }
          });
        });

        if (earlyFailure) {
          res.statusCode = 500;
          res.end(
            JSON.stringify({
              ok: false,
              error:
                'Backend crashed on startup (check backend/.venv dependencies and backend/.env). ' +
                `| Error log: ${earlyFailure.slice(-600)}`,
            })
          );
          return;
        }

        spawnedChild = child;
        spawnedPid = child.pid;

        res.statusCode = 200;
        res.end(JSON.stringify({ ok: true, status: 'started', pid: child.pid }));
      });

      server.middlewares.use('/__dev/stop-backend', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
          return;
        }

        res.setHeader('Content-Type', 'application/json');

        try {
          await terminateBackend(true);
          // Wait briefly and verify port 8000 actually closed before reporting success.
          let stillOpen = false;
          for (let i = 0; i < 6; i += 1) {
            stillOpen = await isPortOpen(8000);
            if (!stillOpen) break;
            await new Promise((r) => setTimeout(r, 250));
          }
          if (stillOpen) {
            res.statusCode = 500;
            res.end(
              JSON.stringify({
                ok: false,
                error:
                  'Port 8000 is still listening after stop attempt. Close the terminal running uvicorn manually.',
              })
            );
            return;
          }
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, status: 'stopped' }));
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          res.statusCode = 500;
          res.end(
            JSON.stringify({
              ok: false,
              error: `Failed to stop local FastAPI backend. | Error log: ${msg}`,
            })
          );
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), backendLauncherPlugin(), backendEnvSetupPlugin()],
});