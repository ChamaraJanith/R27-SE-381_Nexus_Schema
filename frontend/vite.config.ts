import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** Local dev-only Vite middleware that lets the UI start FastAPI without extra terminal commands. */
function backendLauncherPlugin(): Plugin {
  const backendDir = path.resolve(import.meta.dirname, '../backend');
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

        const child = spawn(
          venvPython,
          ['-m', 'uvicorn', 'app.main:app', '--reload', '--host', '0.0.0.0', '--port', '8000'],
          {
            cwd: backendDir,
            detached: true,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
          }
        );

        let stderrBuf = '';
        child.stderr?.on('data', (chunk: Buffer) => {
          stderrBuf += chunk.toString();
        });

        // Wait briefly to catch immediate startup crashes (missing pip packages or invalid .env).
        const earlyFailure = await new Promise<string | null>((resolve) => {
          const timer = setTimeout(() => resolve(null), 1200);
          child.once('error', (err) => {
            clearTimeout(timer);
            resolve(err.message);
          });
          child.once('exit', (code) => {
            clearTimeout(timer);
            if (code !== 0) {
              resolve(stderrBuf.trim() || `Process exited immediately with code ${code}`);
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

        child.stdout?.destroy();
        child.stderr?.destroy();
        child.unref();

        res.statusCode = 200;
        res.end(JSON.stringify({ ok: true, status: 'started', pid: child.pid }));
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), backendLauncherPlugin()],
});