import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** Local dev-only Vite middleware that lets the UI start FastAPI without extra terminal commands. */
function backendLauncherPlugin(): Plugin {
  const execFileAsync = promisify(execFile);
  const backendDir = path.resolve(import.meta.dirname, '../backend');
  const devLogPath = path.join(backendDir, 'uvicorn.dev.log');
  let spawnedPid: number | undefined;
  const venvPython =
    process.platform === 'win32'
      ? path.join(backendDir, '.venv', 'Scripts', 'python.exe')
      : path.join(backendDir, '.venv', 'bin', 'python');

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

        const logFd = fs.openSync(devLogPath, 'w');
        const child = spawn(
          venvPython,
          ['-m', 'uvicorn', 'app.main:app', '--reload', '--host', '0.0.0.0', '--port', '8000'],
          {
            cwd: backendDir,
            detached: true,
            stdio: ['ignore', logFd, logFd],
            windowsHide: true,
          }
        );
        fs.closeSync(logFd);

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
              const logTail = fs.existsSync(devLogPath)
                ? fs.readFileSync(devLogPath, 'utf8').trim()
                : '';
              resolve(logTail || `Process exited immediately with code ${code}`);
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

        child.unref();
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
          if (process.platform === 'win32') {
            if (spawnedPid) {
              await execFileAsync('taskkill', ['/PID', String(spawnedPid), '/T', '/F']).catch(() => undefined);
              spawnedPid = undefined;
            }
            // Also terminate any Uvicorn reloader/worker still listening on port 8000.
            if (await isPortOpen(8000)) {
              const { stdout } = await execFileAsync('netstat', ['-ano', '-p', 'TCP']).catch(() => ({ stdout: '' }));
              const pids = new Set<string>();
              for (const line of stdout.split(/\r?\n/)) {
                if (line.includes(':8000') && line.includes('LISTENING')) {
                  const parts = line.trim().split(/\s+/);
                  const pid = parts[parts.length - 1];
                  if (pid && /^\d+$/.test(pid) && pid !== '0') {
                    pids.add(pid);
                  }
                }
              }
              for (const pid of pids) {
                await execFileAsync('taskkill', ['/PID', pid, '/T', '/F']).catch(() => undefined);
              }
            }
          } else {
            if (spawnedPid) {
              try {
                process.kill(-spawnedPid, 'SIGTERM');
              } catch {
                try {
                  process.kill(spawnedPid, 'SIGTERM');
                } catch {
                  // Ignore if already exited
                }
              }
              spawnedPid = undefined;
            }
            if (await isPortOpen(8000)) {
              const { stdout } = await execFileAsync('lsof', ['-ti', 'tcp:8000']).catch(() => ({ stdout: '' }));
              for (const pid of stdout.split(/\s+/).filter((p) => /^\d+$/.test(p))) {
                await execFileAsync('kill', ['-TERM', pid]).catch(() => undefined);
              }
            }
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
  plugins: [react(), tailwindcss(), backendLauncherPlugin()],
});