import { parseGoogleFormHtml } from './googleFormParser';
import type { ParsedForm, PortalStateConfig, PublishedPortalSnapshot } from '../types/form';

export const PORTAL_CONFIG_SPREADSHEET_NAME = 'Mimosa Student Portal — Config (Do Not Delete)';
const PORTAL_CONFIG_TAB = 'PortalConfig';
const CHUNK_SIZE = 40000;

export class StaticHostParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StaticHostParseError';
  }
}

export function resolveConfiguredPortalSheetId(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('portal')?.trim();
    if (fromUrl) {
      localStorage.setItem('mimosa_public_portal_sheet_id', fromUrl);
      return fromUrl;
    }
  } catch {
    // Ignore URL errors
  }

  const fromEnv = (import.meta.env.VITE_PORTAL_SHEET_ID as string | undefined)?.trim();
  if (fromEnv) return fromEnv;

  try {
    const remembered = localStorage.getItem('mimosa_public_portal_sheet_id')?.trim();
    if (remembered) return remembered;
  } catch {
    // Ignore
  }

  return null;
}

export async function fetchStaticPortalLinkFile(): Promise<string | null> {
  try {
    const res = await fetch('./portal-config.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { portalSheetId?: string };
    return data.portalSheetId?.trim() || null;
  } catch {
    return null;
  }
}

export async function createPortalConfigSpreadsheet(token: string): Promise<string> {
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: {
        title: PORTAL_CONFIG_SPREADSHEET_NAME,
      },
      sheets: [
        {
          properties: {
            title: PORTAL_CONFIG_TAB,
          },
        },
      ],
    }),
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Unable to create Google Drive config sheet (${createRes.status}): ${errText}`);
  }

  const created = (await createRes.json()) as { spreadsheetId: string };
  const safeId = encodeURIComponent(created.spreadsheetId);
  const headerRange = encodeURIComponent(`'${PORTAL_CONFIG_TAB}'!A1:C1`);
  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values/${headerRange}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        values: [['Key', 'Value', 'UpdatedAt']],
      }),
    }
  );

  return created.spreadsheetId;
}

export async function savePortalDataToDriveSheet(
  token: string,
  spreadsheetId: string,
  snapshot: PublishedPortalSnapshot,
  portalConfig: PortalStateConfig
): Promise<void> {
  const safeId = encodeURIComponent(spreadsheetId.trim());
  const now = new Date().toISOString();
  const snapshotJson = JSON.stringify(snapshot);
  const portalConfigJson = JSON.stringify(portalConfig);

  const rows: string[][] = [['Key', 'Value', 'UpdatedAt']];
  for (let i = 0; i < snapshotJson.length; i += CHUNK_SIZE) {
    const chunkIdx = Math.floor(i / CHUNK_SIZE);
    rows.push([`snapshot_${chunkIdx}`, snapshotJson.slice(i, i + CHUNK_SIZE), now]);
  }
  rows.push(['portal_config', portalConfigJson, now]);

  // Pad trailing empty rows up to 25 so older longer snapshots never leave leftover chunks
  while (rows.length < 25) {
    rows.push(['', '', '']);
  }

  const range = encodeURIComponent(`'${PORTAL_CONFIG_TAB}'!A1:C${rows.length}`);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values/${range}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: rows }),
    }
  );

  if (!res.ok) {
    const errJson = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(
      errJson?.error?.message || `Failed to save portal data to Google Drive (${res.status}).`
    );
  }
}

export async function loadPortalDataFromDriveSheetAuth(
  token: string,
  spreadsheetId: string
): Promise<{ snapshot: PublishedPortalSnapshot | null; portalConfig: PortalStateConfig | null }> {
  const safeId = encodeURIComponent(spreadsheetId.trim());
  const range = encodeURIComponent(`'${PORTAL_CONFIG_TAB}'!A1:B50`);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values/${range}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  );
  if (!res.ok) return { snapshot: null, portalConfig: null };
  const data = (await res.json()) as { values?: string[][] };
  const rows = data.values ?? [];
  return decodePortalConfigRows(rows.map((r) => [r[0] ?? '', r[1] ?? '']));
}

function decodePortalConfigRows(
  pairs: Array<[string, string]>
): { snapshot: PublishedPortalSnapshot | null; portalConfig: PortalStateConfig | null } {
  const chunks: Array<{ idx: number; val: string }> = [];
  let portalConfigRaw = '';

  for (const [rawKey, rawVal] of pairs) {
    const key = String(rawKey ?? '').trim();
    const val = String(rawVal ?? '');
    if (key.startsWith('snapshot_')) {
      const idx = Number(key.slice('snapshot_'.length));
      if (!Number.isNaN(idx)) {
        chunks.push({ idx, val });
      }
    } else if (key === 'portal_config' && val) {
      portalConfigRaw = val;
    }
  }

  let snapshot: PublishedPortalSnapshot | null = null;
  if (chunks.length > 0) {
    chunks.sort((a, b) => a.idx - b.idx);
    const joined = chunks.map((c) => c.val).join('');
    try {
      snapshot = JSON.parse(joined) as PublishedPortalSnapshot;
    } catch {
      snapshot = null;
    }
  }

  let portalConfig: PortalStateConfig | null = null;
  if (portalConfigRaw) {
    try {
      portalConfig = JSON.parse(portalConfigRaw) as PortalStateConfig;
    } catch {
      portalConfig = null;
    }
  }

  return { snapshot, portalConfig };
}

interface GvizTableResponse {
  status?: string;
  table?: {
    rows?: Array<{
      c?: Array<{ v?: unknown } | null>;
    }>;
  };
}

export function loadPortalSnapshotFromDriveSheetPublic(
  spreadsheetId: string
): Promise<PublishedPortalSnapshot | null> {
  return new Promise((resolve) => {
    const trimmedId = spreadsheetId.trim();
    if (!trimmedId || typeof document === 'undefined') {
      resolve(null);
      return;
    }

    const cbName = `__mimosaGviz_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const script = document.createElement('script');
    let settled = false;

    const cleanup = () => {
      try {
        delete (window as unknown as Record<string, unknown>)[cbName];
      } catch {
        (window as unknown as Record<string, unknown>)[cbName] = undefined;
      }
      script.remove();
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(null);
    }, 6500);

    (window as unknown as Record<string, unknown>)[cbName] = (payload: GvizTableResponse) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();

      if (payload?.status !== 'ok' || !payload.table?.rows) {
        resolve(null);
        return;
      }

      const pairs: Array<[string, string]> = payload.table.rows.map((row) => [
        String(row.c?.[0]?.v ?? ''),
        String(row.c?.[1]?.v ?? ''),
      ]);
      const decoded = decodePortalConfigRows(pairs);
      resolve(decoded.snapshot);
    };

    script.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      resolve(null);
    };

    const safeId = encodeURIComponent(trimmedId);
    const tqx = encodeURIComponent(`out:json;responseHandler:${cbName}`);
    const sheet = encodeURIComponent(PORTAL_CONFIG_TAB);
    const tq = encodeURIComponent('select A, B');
    script.src = `https://docs.google.com/spreadsheets/d/${safeId}/gviz/tq?sheet=${sheet}&tq=${tq}&tqx=${tqx}`;
    document.head.appendChild(script);
  });
}

export async function parsePublicFormOrHtmlSmart(input: string, urlHint?: string): Promise<ParsedForm> {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Please provide a Google Form URL or pasted Form HTML.');
  }

  // Pure client-side HTML parsing works 100% statically on GitHub Pages!
  if (trimmed.includes('FB_PUBLIC_LOAD_DATA_') || trimmed.toLowerCase().includes('<html')) {
    return parseGoogleFormHtml(trimmed, urlHint);
  }

  try {
    const res = await fetch('/api/parse-form', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: trimmed }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
      throw new StaticHostParseError(
        'Public form URL scraping requires a server proxy. On GitHub Pages, choose your form from the Google Drive dropdown (or paste the form\'s View Page Source HTML).'
      );
    }

    const data = (await res.json()) as { form?: ParsedForm; error?: string };
    if (!res.ok || !data.form) {
      throw new Error(data.error || 'Could not load that Google Form.');
    }
    return data.form;
  } catch (err) {
    if (err instanceof StaticHostParseError) throw err;
    if (err instanceof TypeError) {
      throw new StaticHostParseError(
        'Could not reach a form parser backend. On static GitHub Pages, select the form directly from your Google Drive list or paste the form\'s page HTML.'
      );
    }
    throw err;
  }
}

export async function submitGoogleFormSmart(
  submitUrl: string,
  entries: Record<string, string | string[]>,
  fbzx?: string
): Promise<void> {
  try {
    const res = await fetch('/api/submit-form', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ submitUrl, entries, fbzx }),
    });

    const contentType = res.headers.get('content-type') || '';
    // On static hosting (GitHub Pages), /api/submit-form returns 404/405 HTML -> fall back to browser direct submit
    if (res.status !== 404 && res.status !== 405 && contentType.includes('application/json')) {
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit response to Google Forms.');
      }
      return;
    }
  } catch (err) {
    // Only rethrow explicit Google Forms HTTP errors returned by our JSON API
    if (err instanceof Error && !/Unexpected|JSON|Failed to fetch|NetworkError/i.test(err.message)) {
      throw err;
    }
  }

  // Static GitHub Pages browser-direct formResponse POST (100% free, zero backend)
  const params = new URLSearchParams();
  params.append('fvv', '1');
  if (fbzx?.trim()) {
    params.append('fbzx', fbzx.trim());
  }
  for (const [key, rawValue] of Object.entries(entries)) {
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

  await fetch(submitUrl, {
    method: 'POST',
    mode: 'no-cors',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });
}

export function attachSubmitMappingFromSource(
  baseForm: ParsedForm,
  rawHtmlOrPrefillUrl: string
): ParsedForm {
  const trimmed = rawHtmlOrPrefillUrl.trim();
  if (!trimmed) {
    throw new Error('Paste the Google Form View Source HTML or a Get Pre-filled Link.');
  }

  // 1. Pasted HTML
  if (trimmed.includes('FB_PUBLIC_LOAD_DATA_')) {
    const parsed = parseGoogleFormHtml(trimmed, baseForm.responderUri || baseForm.sourceUrl);
    const updatedFields = baseForm.fields.map((f) => {
      const matched = parsed.fields.find(
        (pf) => pf.title.trim().toLowerCase() === f.title.trim().toLowerCase() && pf.entryId
      );
      if (!matched) return f;
      return {
        ...f,
        entryId: matched.entryId,
        gridRows:
          f.gridRows && matched.gridRows
            ? f.gridRows.map((gr, idx) => ({
                ...gr,
                entryId: matched.gridRows?.[idx]?.entryId || gr.entryId,
              }))
            : f.gridRows,
      };
    });
    return {
      ...baseForm,
      submitUrl: parsed.submitUrl || baseForm.submitUrl,
      fbzx: parsed.fbzx || baseForm.fbzx,
      fields: updatedFields,
    };
  }

  // 2. Pasted pre-filled link (contains entry.12345=... in order of questions)
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    throw new Error('Could not recognize that as Google Form HTML or a Google Form pre-fill URL.');
  }

  if (parsedUrl.hostname !== 'docs.google.com' || !parsedUrl.pathname.includes('/forms/')) {
    throw new Error('Please paste a valid Google Forms URL or View Source HTML.');
  }

  const submitUrl = `${parsedUrl.origin}${parsedUrl.pathname.replace(/\/(viewform|edit|prefill).*$/, '/formResponse')}`;
  const entryIdsInOrder: string[] = [];
  for (const [k] of parsedUrl.searchParams.entries()) {
    if (k.startsWith('entry.') && !entryIdsInOrder.includes(k)) {
      entryIdsInOrder.push(k);
    }
  }

  if (entryIdsInOrder.length === 0) {
    return {
      ...baseForm,
      submitUrl,
    };
  }

  let cursor = 0;
  const updatedFields = baseForm.fields.map((f) => {
    if (f.id === 'emailAddress' || f.type === 'section_text' || f.type === 'page_break' || f.type === 'unsupported') {
      return f;
    }
    const rawKey = entryIdsInOrder[cursor];
    cursor += 1;
    if (!rawKey) return f;
    const numericId = rawKey.replace(/^entry\./, '');
    return {
      ...f,
      entryId: numericId,
    };
  });

  return {
    ...baseForm,
    submitUrl,
    fields: updatedFields,
  };
}
