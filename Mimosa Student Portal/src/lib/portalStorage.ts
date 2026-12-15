import {
  fetchStaticPortalLinkFile,
  loadPortalSnapshotFromDriveSheetPublic,
  resolveConfiguredPortalSheetId,
  savePortalDataToDriveSheet,
} from './drivePortalSync';
import type { PortalStateConfig, PublishedPortalSnapshot } from '../types/form';

const PORTAL_STORAGE_KEY = 'mimosa_student_portal_v1';
const PORTAL_SNAPSHOT_KEY = 'mimosa_student_portal_snapshot_v1';

export function getDefaultPortalConfig(): PortalStateConfig {
  return {
    driveConfigSheetId: undefined,
    updateInfoForms: [],
    activeUpdateFormId: undefined,
    timetableSheetId: undefined,
    survey: {
      timeLimitEnabled: false,
      opensAt: '',
      closesAt: '',
      closedMessage:
        'This timetable survey window has closed. Please contact Persatuan Pendidikan Mimosa for schedule assistance.',
    },
  };
}

export function loadPortalConfig(): PortalStateConfig {
  try {
    const raw = localStorage.getItem(PORTAL_STORAGE_KEY);
    if (!raw) return getDefaultPortalConfig();
    const parsed = JSON.parse(raw) as Partial<PortalStateConfig>;
    const defaults = getDefaultPortalConfig();
    return {
      driveConfigSheetId: parsed.driveConfigSheetId,
      updateInfoForms: Array.isArray(parsed.updateInfoForms) ? parsed.updateInfoForms : [],
      activeUpdateFormId: parsed.activeUpdateFormId,
      timetableSheetId: parsed.timetableSheetId,
      survey: {
        ...defaults.survey,
        ...(parsed.survey ?? {}),
      },
    };
  } catch {
    return getDefaultPortalConfig();
  }
}

export function savePortalConfig(config: PortalStateConfig): void {
  try {
    localStorage.setItem(PORTAL_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalPublishedSnapshot(): PublishedPortalSnapshot | null {
  try {
    const raw = localStorage.getItem(PORTAL_SNAPSHOT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PublishedPortalSnapshot;
  } catch {
    return null;
  }
}

export function saveLocalPublishedSnapshot(snapshot: PublishedPortalSnapshot): void {
  try {
    localStorage.setItem(PORTAL_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchServerPortalSnapshot(): Promise<PublishedPortalSnapshot | null> {
  // 1. Google Drive Config Sheet ID (from ?portal=..., VITE_PORTAL_SHEET_ID, localStorage, or public/portal-config.json)
  let sheetId = resolveConfiguredPortalSheetId();
  if (!sheetId) {
    sheetId = await fetchStaticPortalLinkFile();
  }

  if (sheetId) {
    const fromDrive = await loadPortalSnapshotFromDriveSheetPublic(sheetId);
    if (fromDrive) {
      saveLocalPublishedSnapshot(fromDrive);
      return fromDrive;
    }
  }

  // 2. AI Studio / Node server fallback (if running on a Node host)
  try {
    const res = await fetch('/api/portal-snapshot');
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) return null;
    const data = (await res.json()) as { snapshot?: PublishedPortalSnapshot | null };
    if (data.snapshot) {
      saveLocalPublishedSnapshot(data.snapshot);
      return data.snapshot;
    }
    return null;
  } catch {
    return null;
  }
}

export async function publishPortalSnapshotToServer(
  snapshot: PublishedPortalSnapshot,
  driveSync?: {
    token: string | null;
    driveConfigSheetId?: string;
    portalConfig: PortalStateConfig;
  }
): Promise<void> {
  saveLocalPublishedSnapshot(snapshot);

  // Sync directly to Google Drive Sheet when Admin is signed in & Drive Config Sheet is connected
  if (driveSync?.token && driveSync.driveConfigSheetId) {
    try {
      await savePortalDataToDriveSheet(
        driveSync.token,
        driveSync.driveConfigSheetId,
        snapshot,
        driveSync.portalConfig
      );
    } catch {
      // Non-fatal: handled via explicit Sync status when user triggers Sync
    }
  }

  // Also update Node server snapshot if running in AI Studio / local dev server
  try {
    await fetch('/api/portal-snapshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ snapshot }),
    });
  } catch {
    // Expected on static GitHub Pages
  }
}
