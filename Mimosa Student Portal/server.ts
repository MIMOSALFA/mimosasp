import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseGoogleFormHtml } from './src/lib/googleFormParser.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_FETCH_HOSTS = new Set(['docs.google.com', 'forms.gle']);

function normalizeGoogleFormUrl(rawUrl: string): URL {
  let trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Please enter a Google Form URL.');
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format. Please paste a link like https://docs.google.com/forms/d/e/.../viewform or https://forms.gle/...');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS Google Form links are supported.');
  }
  parsed.protocol = 'https:';

  if (!ALLOWED_FETCH_HOSTS.has(parsed.hostname)) {
    throw new Error('Please provide a valid Google Forms link (docs.google.com/forms/... or forms.gle/...).');
  }

  if (parsed.hostname === 'docs.google.com') {
    if (!parsed.pathname.startsWith('/forms/')) {
      throw new Error('That Google Docs URL does not appear to be a Google Form (/forms/...).');
    }
    if (/\/edit\/?$/.test(parsed.pathname)) {
      parsed.pathname = parsed.pathname.replace(/\/edit\/?$/, '/viewform');
    } else if (/^\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?[^/]+\/?$/.test(parsed.pathname)) {
      parsed.pathname = `${parsed.pathname.replace(/\/$/, '')}/viewform`;
    }
  }

  return parsed;
}

function validateSubmitUrl(rawSubmitUrl: string): URL {
  const parsed = new URL(rawSubmitUrl);
  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'docs.google.com' ||
    !parsed.pathname.startsWith('/forms/') ||
    !parsed.pathname.endsWith('/formResponse')
  ) {
    throw new Error('Invalid Google Form submission endpoint.');
  }
  return parsed;
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  const dataDir = path.resolve(__dirname, '.data');
  const snapshotPath = path.join(dataDir, 'portal-snapshot.json');

  app.get('/api/portal-snapshot', (_req, res) => {
    try {
      if (!fs.existsSync(snapshotPath)) {
        res.json({ snapshot: null });
        return;
      }
      const raw = fs.readFileSync(snapshotPath, 'utf-8');
      res.json({ snapshot: JSON.parse(raw) });
    } catch {
      res.json({ snapshot: null });
    }
  });

  app.post('/api/portal-snapshot', (req, res) => {
    try {
      const { snapshot } = req.body ?? {};
      if (!snapshot || typeof snapshot !== 'object') {
        res.status(400).json({ error: 'Invalid portal snapshot payload.' });
        return;
      }
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(snapshotPath, JSON.stringify(snapshot, null, 2), 'utf-8');
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to save portal snapshot.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/parse-form', async (req, res) => {
    try {
      const { url, html } = req.body ?? {};

      if (typeof html === 'string' && html.trim().length > 0) {
        const parsed = parseGoogleFormHtml(html, typeof url === 'string' ? url : undefined);
        res.json({ form: parsed });
        return;
      }

      if (typeof url !== 'string' || !url.trim()) {
        res.status(400).json({ error: 'Please provide a Google Form URL or form HTML.' });
        return;
      }

      const targetUrl = normalizeGoogleFormUrl(url);
      const response = await fetch(targetUrl.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(15000),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      const finalUrl = response.url || targetUrl.toString();
      const finalHost = new URL(finalUrl).hostname;

      if (finalHost === 'accounts.google.com') {
        res.status(403).json({
          error:
            'This Google Form requires Google sign-in or is restricted to your organization. Open Google Forms → Settings → Responses and disable "Restrict to users in your organization" and "Limit to 1 response".',
        });
        return;
      }

      if (finalHost !== 'docs.google.com') {
        res.status(400).json({ error: `URL redirected to ${finalHost} instead of a public Google Form.` });
        return;
      }

      if (!response.ok) {
        if (response.status === 404) {
          res.status(404).json({ error: 'Google Form not found (404). Check that the link is complete and published.' });
          return;
        }
        res.status(response.status).json({
          error: `Google Forms returned status ${response.status}. Make sure the form is accepting responses and publicly viewable.`,
        });
        return;
      }

      const pageHtml = await response.text();
      const parsed = parseGoogleFormHtml(pageHtml, finalUrl);
      res.json({ form: parsed });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to parse Google Form.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/submit-form', async (req, res) => {
    try {
      const { submitUrl, entries, fbzx } = req.body ?? {};
      if (typeof submitUrl !== 'string' || !submitUrl) {
        res.status(400).json({ error: 'Missing Google Form submit URL.' });
        return;
      }

      const target = validateSubmitUrl(submitUrl);
      const params = new URLSearchParams();
      params.append('fvv', '1');
      if (typeof fbzx === 'string' && fbzx.trim()) {
        params.append('fbzx', fbzx.trim());
      }

      if (entries && typeof entries === 'object') {
        for (const [key, rawValue] of Object.entries(entries as Record<string, unknown>)) {
          if (rawValue === null || rawValue === undefined) continue;
          if (Array.isArray(rawValue)) {
            for (const item of rawValue) {
              if (typeof item === 'string' && item.length > 0) {
                params.append(key, item);
              }
            }
          } else if (typeof rawValue === 'string' && rawValue.length > 0) {
            params.append(key, rawValue);
          }
        }
      }

      const response = await fetch(target.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
        body: params.toString(),
      });

      if (response.ok || response.status === 200) {
        res.json({ ok: true });
        return;
      }

      res.status(response.status).json({
        error: `Google Forms returned status ${response.status}. Check required fields or whether the form requires Google sign-in.`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to submit response to Google Forms.';
      res.status(400).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Formshift server running on http://0.0.0.0:${PORT}`);
  });
}

createServer();
