import { spawn, spawnSync, type ChildProcess } from 'child_process';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createNodeFallbackApiRouter } from './server_engine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const PYTHON_PORT = Number(process.env.PYTHON_ENGINE_PORT || 8765);
const PYTHON_SCRIPT = path.resolve(__dirname, 'python_engine', 'server.py');

const ALLOWED_API_PREFIXES = new Set([
  'health',
  'state',
  'spin',
  'quick-spins',
  'analytics',
  'monte-carlo',
  'backtest',
  'experiments',
  'config',
  'sessions',
  'export',
]);

let pythonProc: ChildProcess | null = null;
let pythonAvailable = false;
let shuttingDown = false;
let pythonBinary: string | null = null;

function detectPython3Binary(): string | null {
  if (!fs.existsSync(PYTHON_SCRIPT)) return null;
  for (const bin of ['python3', 'python']) {
    try {
      const check = spawnSync(bin, ['--version'], {
        encoding: 'utf-8',
        shell: false,
        timeout: 2000,
      });
      const out = `${check.stdout || ''} ${check.stderr || ''}`;
      if (check.status === 0 && /Python 3\./i.test(out)) {
        return bin;
      }
    } catch {
      // Binary not available on this host
    }
  }
  return null;
}

function startPythonEngine(bin: string): void {
  if (shuttingDown) return;
  try {
    pythonProc = spawn(bin, [PYTHON_SCRIPT], {
      cwd: __dirname,
      env: {
        ...process.env,
        PYTHON_ENGINE_PORT: String(PYTHON_PORT),
        PYTHONUNBUFFERED: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
    });
  } catch (err) {
    console.warn('[server] Could not spawn Python engine; using native Node.js engine:', err);
    pythonProc = null;
    pythonAvailable = false;
    return;
  }

  pythonProc.on('error', (err) => {
    console.warn('[server] Python engine spawn error; falling back to Node.js engine:', err.message);
    pythonProc = null;
    pythonAvailable = false;
  });

  pythonProc.stdout?.on('data', (chunk: Buffer) => {
    process.stdout.write(chunk.toString());
  });
  pythonProc.stderr?.on('data', (chunk: Buffer) => {
    process.stderr.write(`[python_engine stderr] ${chunk.toString()}`);
  });
  pythonProc.on('exit', (code) => {
    pythonProc = null;
    if (!shuttingDown && pythonAvailable && pythonBinary) {
      console.error(`[server] Python engine exited with code ${code}, restarting in 1s...`);
      setTimeout(() => {
        if (pythonBinary) startPythonEngine(pythonBinary);
      }, 1000);
    }
  });
}

function waitForPythonReady(timeoutMs = 6000): Promise<boolean> {
  const start = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      if (!pythonProc) {
        resolve(false);
        return;
      }
      const req = http.get(`http://127.0.0.1:${PYTHON_PORT}/health`, (res) => {
        res.resume();
        if (res.statusCode === 200) {
          resolve(true);
        } else if (Date.now() - start > timeoutMs) {
          resolve(false);
        } else {
          setTimeout(check, 150);
        }
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          resolve(false);
        } else {
          setTimeout(check, 150);
        }
      });
    };
    check();
  });
}

function proxyToPython(req: Request, res: Response): void {
  const rawSubpath = req.originalUrl.replace(/^\/api\/?/, '');
  const firstSegment = rawSubpath.split(/[/?#]/)[0] || '';
  if (!ALLOWED_API_PREFIXES.has(firstSegment)) {
    res.status(404).json({ error: 'Ruta de API no permitida' });
    return;
  }

  const targetPath = '/' + rawSubpath;
  const headers: http.OutgoingHttpHeaders = {};
  if (req.headers['content-type']) {
    headers['content-type'] = req.headers['content-type'];
  }
  if (req.headers['content-length']) {
    headers['content-length'] = req.headers['content-length'];
  }

  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: PYTHON_PORT,
      path: targetPath,
      method: req.method,
      headers,
      timeout: 30000,
    },
    (proxyRes) => {
      res.status(proxyRes.statusCode || 502);
      const ct = proxyRes.headers['content-type'];
      const cd = proxyRes.headers['content-disposition'];
      if (ct) res.setHeader('Content-Type', ct);
      if (cd) res.setHeader('Content-Disposition', cd);
      proxyRes.pipe(res);
    },
  );

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.status(503).json({
        error: 'El motor de analítica Python no está disponible temporalmente.',
        detail: err.message,
      });
    }
  });

  proxyReq.on('timeout', () => {
    proxyReq.destroy();
    if (!res.headersSent) {
      res.status(504).json({ error: 'Tiempo de espera agotado en el motor Python.' });
    }
  });

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    req.pipe(proxyReq);
  } else {
    proxyReq.end();
  }
}

async function bootstrap() {
  pythonBinary = detectPython3Binary();
  if (pythonBinary) {
    startPythonEngine(pythonBinary);
    pythonAvailable = await waitForPythonReady(6000);
    if (!pythonAvailable && pythonProc) {
      pythonProc.kill('SIGTERM');
      pythonProc = null;
    }
  }

  const app = express();
  app.disable('x-powered-by');

  if (pythonAvailable) {
    console.log('[server] Using Python 3.11 analytics engine on 127.0.0.1:' + PYTHON_PORT);
    app.use('/api', proxyToPython);
  } else {
    console.log(
      '[server] Python 3 runtime not detected in container; using native Node.js analytics engine.',
    );
    app.use('/api', createNodeFallbackApiRouter());
  }

  const distDir = path.resolve(__dirname, 'dist');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.K_SERVICE) ||
    Boolean(process.env.CLOUD_RUN_JOB);

  if (!isProd || !fs.existsSync(path.join(distDir, 'index.html'))) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[server] Roulette Lab 3D listening on http://0.0.0.0:${PORT}`);
  });

  const cleanup = () => {
    shuttingDown = true;
    if (pythonProc) {
      pythonProc.kill('SIGTERM');
    }
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

bootstrap();
