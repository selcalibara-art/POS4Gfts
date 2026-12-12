import {
  Product,
  SaleTransaction,
  UtangPaymentTransaction,
  DailyShiftRecord,
  CashDrawerAdjustment,
  ParkedCart,
  StoreSettings,
} from '../types/pos';
import {
  DEFAULT_STORE_SETTINGS,
  INITIAL_PRODUCTS,
  applyCatalogDelta,
  computeCatalogDelta,
  detectReadableDeviceName,
} from '../utils/posLogic';

export type CloudSyncState =
  | 'UNCONFIGURED'
  | 'SYNCING'
  | 'CLOUD_SAVED'
  | 'OFFLINE'
  | 'ERROR';

export const DEFAULT_CLOUD_API_URL =
  'https://script.google.com/macros/s/AKfycbyk91b0sGwZ9d1cs7Qx0S1ZPO_dQnJuaACAvTnr5fn_TBx0UZZj2qIMKi2-L8SBU5uX-g/exec';

export const IDLE_AUTO_SYNC_DELAY_MS = 150_000; // 2.5 minutes of inactivity (untouched)

export const CLOUD_STORAGE_KEYS = {
  CLOUD_API_URL: 'fgs_pos_cloud_api_url_v1',
  LEGACY_GAS_WEBHOOK_URL: 'fgs_pos_gas_webhook_url_v1',
  CLOUD_DISABLED: 'fgs_pos_cloud_disabled_v1',
  PENDING_PUSH: 'fgs_pos_pending_cloud_push_v1',
  LAST_SYNC: 'fgs_pos_last_sync_v1',
  LOCAL_CUSTOMIZED: 'fgs_pos_local_customized_v1',
  CATALOG_BASELINE_V10: 'fgs_pos_catalog_part14_18_17016_v10_done',
};

export const DEVICE_STORAGE_KEYS = {
  DEVICE_ID: 'fgs_pos_device_id_v1',
  DEVICE_NAME: 'fgs_pos_device_name_v1',
  DEVICE_APPROVED: 'fgs_pos_device_approved_v1',
};

export type DeviceAccessStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface PosDeviceRecord {
  id: string;
  deviceName: string;
  userAgent: string;
  status: DeviceAccessStatus;
  requestedAt: string;
  approvedBy: string;
  updatedAt: string;
}

export interface FullStoreState {
  settings: StoreSettings;
  products: Product[];
  sales: SaleTransaction[];
  utangPayments: UtangPaymentTransaction[];
  shifts: DailyShiftRecord[];
  adjustments: CashDrawerAdjustment[];
  parkedCarts: ParkedCart[];
}

export interface TargetedCloudDelta {
  settings: StoreSettings;
  upsertProducts?: Product[];
  deleteProductIds?: string[];
  upsertSales?: SaleTransaction[];
  deleteSaleIds?: string[];
  upsertUtangPayments?: UtangPaymentTransaction[];
  deleteUtangPaymentIds?: string[];
  upsertShifts?: DailyShiftRecord[];
  upsertAdjustments?: CashDrawerAdjustment[];
  deleteAdjustmentIds?: string[];
  upsertParkedCarts?: ParkedCart[];
  deleteParkedCartIds?: string[];
}

export function sanitizeSafeId(raw: string, maxLen = 100): string {
  const cleaned = String(raw || 'item')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : 'item';
}

function clampString(val: string | undefined | null, maxLen: number, fallback = ''): string {
  const str = String(val ?? fallback).trim();
  return str.slice(0, maxLen);
}

export function sanitizeLocaleDateString(raw: string | undefined | null, fallbackIso?: string): string {
  if (!raw) return fallbackIso || new Date().toISOString();
  const stripped = String(raw).replace(/\s*\([^)]*\)\s*$/, '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(stripped)) {
    return stripped;
  }
  const parsed = new Date(stripped);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString();
  }
  return stripped || fallbackIso || new Date().toISOString();
}

function toLocalDayKey(date: Date): string {
  const d = Number.isNaN(date.getTime()) ? new Date() : date;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function normalizeDayKeyString(raw: string | undefined | null): string {
  if (!raw) return toLocalDayKey(new Date());
  const stripped = String(raw).replace(/\s*\([^)]*\)\s*$/, '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(stripped)) {
    return stripped;
  }
  const parsed = new Date(stripped);
  return toLocalDayKey(parsed);
}

export function getOrCreateLocalDeviceIdentity(): {
  deviceId: string;
  deviceName: string;
  userAgent: string;
} {
  const ua = typeof navigator !== 'undefined' ? String(navigator.userAgent || '').slice(0, 220) : '';
  const defaultName = detectReadableDeviceName(ua);

  let deviceId = '';
  let deviceName = defaultName;
  try {
    deviceId = localStorage.getItem(DEVICE_STORAGE_KEYS.DEVICE_ID) || '';
    if (!deviceId) {
      deviceId = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(DEVICE_STORAGE_KEYS.DEVICE_ID, deviceId);
    }
    const savedName = localStorage.getItem(DEVICE_STORAGE_KEYS.DEVICE_NAME);
    if (savedName && savedName.trim()) {
      deviceName = savedName.trim();
    } else {
      localStorage.setItem(DEVICE_STORAGE_KEYS.DEVICE_NAME, defaultName);
    }
  } catch {
    deviceId = `dev_session_${Math.random().toString(36).slice(2, 8)}`;
  }

  return {
    deviceId: sanitizeSafeId(deviceId, 80),
    deviceName: clampString(deviceName, 120, defaultName) || defaultName,
    userAgent: clampString(ua, 240),
  };
}

/**
 * Pure URL resolver: automatically falls back to the built-in store Google Apps Script URL
 * on every new device unless the user explicitly enabled Local Mode (cloud disabled).
 */
export function resolveCloudApiUrl(
  storedPrimary: string | null | undefined,
  storedLegacy: string | null | undefined,
  isDisabled: boolean
): string {
  if (isDisabled) return '';
  const primary = String(storedPrimary || '').trim();
  if (primary) return primary;
  const legacy = String(storedLegacy || '').trim();
  if (legacy) return legacy;
  return DEFAULT_CLOUD_API_URL;
}

/**
 * Pure idle-sync decision rule: triggers auto-sync once the device has been untouched
 * for at least `idleDelayMs` (default 2.5 minutes) AND at least `idleDelayMs` have elapsed
 * since the previous sync, so active checkout/typing is never interrupted.
 */
export function shouldRunIdleAutoSync(params: {
  now: number;
  lastActivityAt: number;
  lastSyncAt: number;
  idleDelayMs?: number;
}): boolean {
  const delay = params.idleDelayMs ?? IDLE_AUTO_SYNC_DELAY_MS;
  const untouchedFor = params.now - params.lastActivityAt;
  const sinceLastSync = params.now - params.lastSyncAt;
  return untouchedFor >= delay && sinceLastSync >= delay;
}

export function getStoredApiUrl(): string {
  if (typeof window === 'undefined') return DEFAULT_CLOUD_API_URL;
  try {
    const isDisabled = localStorage.getItem(CLOUD_STORAGE_KEYS.CLOUD_DISABLED) === 'true';
    const primary = localStorage.getItem(CLOUD_STORAGE_KEYS.CLOUD_API_URL);
    const legacy = localStorage.getItem(CLOUD_STORAGE_KEYS.LEGACY_GAS_WEBHOOK_URL);
    const resolved = resolveCloudApiUrl(primary, legacy, isDisabled);
    if (!isDisabled && !primary && resolved) {
      localStorage.setItem(CLOUD_STORAGE_KEYS.CLOUD_API_URL, resolved);
    }
    return resolved;
  } catch {
    return DEFAULT_CLOUD_API_URL;
  }
}

export function setStoredApiUrl(url: string): void {
  if (typeof window === 'undefined') return;
  const cleaned = url.trim();
  try {
    if (cleaned) {
      localStorage.removeItem(CLOUD_STORAGE_KEYS.CLOUD_DISABLED);
      localStorage.setItem(CLOUD_STORAGE_KEYS.CLOUD_API_URL, cleaned);
      localStorage.setItem(CLOUD_STORAGE_KEYS.LEGACY_GAS_WEBHOOK_URL, cleaned);
    } else {
      localStorage.setItem(CLOUD_STORAGE_KEYS.CLOUD_DISABLED, 'true');
      localStorage.removeItem(CLOUD_STORAGE_KEYS.CLOUD_API_URL);
      localStorage.removeItem(CLOUD_STORAGE_KEYS.LEGACY_GAS_WEBHOOK_URL);
    }
  } catch {
    // ignore storage errors
  }
}

export function resetApiUrlToDefault(): string {
  setStoredApiUrl(DEFAULT_CLOUD_API_URL);
  return DEFAULT_CLOUD_API_URL;
}

export function hasPendingCloudPush(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(CLOUD_STORAGE_KEYS.PENDING_PUSH) === 'true';
  } catch {
    return false;
  }
}

export function setPendingCloudPush(pending: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (pending) {
      localStorage.setItem(CLOUD_STORAGE_KEYS.PENDING_PUSH, 'true');
    } else {
      localStorage.removeItem(CLOUD_STORAGE_KEYS.PENDING_PUSH);
    }
  } catch {
    // ignore
  }
}

export function isCloudConfigured(urlOverride?: string): boolean {
  const url = (urlOverride !== undefined ? urlOverride : getStoredApiUrl()).trim();
  return /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(url) || /^https?:\/\//i.test(url);
}

export function getLastSyncTime(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(CLOUD_STORAGE_KEYS.LAST_SYNC);
  } catch {
    return null;
  }
}

export function setLastSyncTime(timestamp: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CLOUD_STORAGE_KEYS.LAST_SYNC, timestamp);
  } catch {
    // ignore
  }
}

export function isUntouchedDefaultSimulation(state: FullStoreState): boolean {
  if (state.parkedCarts.length > 0) return false;
  const delta = computeCatalogDelta(state.products, INITIAL_PRODUCTS);
  if (delta.productOverrides.length > 0 || delta.deletedProductIds.length > 0) {
    return false;
  }

  if (state.sales.length !== 15) return false;
  if (state.sales.some((s) => !String(s.id).startsWith('sim-sale-'))) return false;
  const voidedIds = state.sales.filter((s) => s.voided).map((s) => s.id);
  if (voidedIds.length !== 1 || voidedIds[0] !== 'sim-sale-8') return false;

  if (state.utangPayments.length !== 3) return false;
  if (state.utangPayments.some((u) => !String(u.id).startsWith('sim-utgpay-'))) return false;

  if (state.adjustments.length !== 3) return false;
  if (state.adjustments.some((a) => !String(a.id).startsWith('sim-adj-'))) return false;

  return true;
}

export function hasImportedCatalogBaseline(products: Product[]): boolean {
  if (!products.some((p) => p.id.startsWith('cig-'))) {
    return false;
  }
  const existingIds = new Set(products.map((p) => p.id.toLowerCase()));
  const existingBarcodes = new Set(
    products
      .map((p) => (p.barcode || '').trim().toLowerCase())
      .filter(Boolean)
  );
  return INITIAL_PRODUCTS.every(
    (item) =>
      existingIds.has(item.id.toLowerCase()) ||
      (item.barcode && existingBarcodes.has(item.barcode.trim().toLowerCase()))
  );
}

export function createCanonicalStateSignature(state: FullStoreState): string {
  const delta = computeCatalogDelta(state.products, INITIAL_PRODUCTS);
  const canonical = {
    settings: {
      storeName: String(state.settings.storeName || '').trim(),
      subtitle: String(state.settings.subtitle || '').trim(),
      address: String(state.settings.address || '').trim(),
      contactNumber: String(state.settings.contactNumber || '').trim(),
      footerMessage: String(state.settings.footerMessage || '').trim(),
      paperSize: state.settings.paperSize === '80mm' ? '80mm' : '58mm',
      autoPrint: Boolean(state.settings.autoPrint),
    },
    productOverrides: [...delta.productOverrides]
      .map((p) => ({
        id: sanitizeSafeId(p.id, 100),
        barcode: String(p.barcode || '').trim(),
        name: String(p.name || '').trim(),
        category: String(p.category || '').trim(),
        capitalPrice: Number(p.capitalPrice || 0),
        sellingPrice: Number(p.sellingPrice || 0),
        stock: Number(p.stock || 0),
        note: String(p.note || '').trim(),
      }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    deletedProductIds: [...delta.deletedProductIds].sort(),
    sales: [...state.sales]
      .map((s) => ({
        id: sanitizeSafeId(s.id, 100),
        receiptNo: String(s.receiptNo || '').trim(),
        grandTotal: Number(s.grandTotal || 0),
        subtotal: Number(s.subtotal || 0),
        discount: Number(s.discount || 0),
        paymentType: s.paymentType,
        amountTendered: Number(s.amountTendered || 0),
        utangAmount: Number(s.utangAmount || 0),
        customerName: String(s.customerName || '').trim(),
        voided: Boolean(s.voided),
        totalItems: Number(s.totalItems || 0),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    utangPayments: [...state.utangPayments]
      .map((u) => ({
        id: sanitizeSafeId(u.id, 100),
        receiptNo: String(u.receiptNo || '').trim(),
        customerName: String(u.customerName || '').trim(),
        paymentMethod: u.paymentMethod,
        amountPaid: Number(u.amountPaid || 0),
        remainingBalance: Number(u.remainingBalance || 0),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    shifts: [...state.shifts]
      .map((sh) => ({
        dateKey: normalizeDayKeyString(sh.dateKey),
        openingFloat: Number(sh.openingFloat || 0),
        actualClosingCashCounted:
          sh.actualClosingCashCounted !== undefined
            ? Number(sh.actualClosingCashCounted)
            : null,
        closingNote: String(sh.closingNote || '').trim(),
        hourlySnapshots: [...(sh.hourlySnapshots || [])]
          .map((snap) => ({
            id: sanitizeSafeId(snap.id, 100),
            hour: Number(snap.hour),
            source: snap.source === 'MANUAL' ? 'MANUAL' : 'AUTO',
            expectedCashInHand: Number(snap.expectedCashInHand || 0),
            actualCashCounted:
              snap.actualCashCounted !== undefined
                ? Number(snap.actualCashCounted)
                : null,
            variance:
              snap.variance !== undefined ? Number(snap.variance) : null,
            cashierName: String(snap.cashierName || '').trim(),
            note: String(snap.note || '').trim(),
          }))
          .sort((a, b) => a.id.localeCompare(b.id)),
      }))
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
    adjustments: [...state.adjustments]
      .map((adj) => ({
        id: sanitizeSafeId(adj.id, 100),
        type: adj.type,
        amount: Number(adj.amount || 0),
        reason: String(adj.reason || '').trim(),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    parkedCarts: [...state.parkedCarts]
      .map((pk) => ({
        id: sanitizeSafeId(pk.id, 100),
        label: String(pk.label || '').trim(),
        discount: Number(pk.discount || 0),
        itemCount: (pk.items || []).reduce((acc, it) => acc + Number(it.quantity || 0), 0),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  };

  return JSON.stringify(canonical);
}

/**
 * CORS-safe POST helper for Google Apps Script Web App.
 * Uses text/plain;charset=utf-8 to avoid CORS preflight failures on script.google.com.
 */
async function postToAppsScript(
  payload: Record<string, unknown>,
  urlOverride?: string
): Promise<Record<string, unknown>> {
  const url = (urlOverride !== undefined ? urlOverride : getStoredApiUrl()).trim();
  if (!url) {
    throw new Error('No Google Apps Script Web App URL configured');
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(payload),
    redirect: 'follow',
  });

  if (!response.ok) {
    throw new Error(`Cloud server returned HTTP ${response.status}`);
  }

  try {
    const json = (await response.json()) as Record<string, unknown>;
    if (json && json.status === 'error') {
      throw new Error(String(json.message || 'Apps Script returned an error'));
    }
    return json;
  } catch (err) {
    if (err instanceof Error && err.message !== 'Unexpected end of JSON input') {
      throw err;
    }
    return { status: 'success' };
  }
}

/**
 * Tests connectivity to a Google Apps Script Web App URL.
 */
export async function testCloudConnection(
  url: string
): Promise<{ success: boolean; message: string }> {
  const cleaned = url.trim();
  if (!cleaned) {
    return {
      success: false,
      message: 'Please paste your Google Apps Script Web App URL ending in /exec first.',
    };
  }
  try {
    const sep = cleaned.includes('?') ? '&' : '?';
    const fetchUrl = `${cleaned}${sep}action=ping&_test=${Date.now()}`;
    const res = await fetch(fetchUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'follow',
    });
    if (!res.ok) {
      return {
        success: false,
        message: `Received HTTP ${res.status}. Make sure the Apps Script is deployed as Web App with "Who has access: Anyone".`,
      };
    }
    try {
      const data = (await res.json()) as Record<string, unknown>;
      if (data && data.status === 'error') {
        return {
          success: false,
          message: `Script error: ${String(data.message || 'Unknown error')}`,
        };
      }
    } catch {
      // Response was HTTP 200 even if non-JSON
    }
    return {
      success: true,
      message: 'Connection Successful! Google Apps Script Web App is live and ready to auto-sync.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network/CORS error';
    return {
      success: false,
      message: `Connection failed: ${msg}. Ensure the script is deployed as Web App with "Execute as: Me" and "Who has access: Anyone".`,
    };
  }
}

function normalizeRemoteSettings(raw: unknown): StoreSettings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    storeName: String(s.storeName || DEFAULT_STORE_SETTINGS.storeName),
    subtitle: String(s.subtitle ?? DEFAULT_STORE_SETTINGS.subtitle),
    address: String(s.address ?? DEFAULT_STORE_SETTINGS.address),
    contactNumber: String(s.contactNumber ?? s.contactPhone ?? DEFAULT_STORE_SETTINGS.contactNumber),
    footerMessage: String(s.footerMessage ?? DEFAULT_STORE_SETTINGS.footerMessage),
    paperSize: s.paperSize === '80mm' ? '80mm' : '58mm',
    autoPrint: s.autoPrint !== undefined ? Boolean(s.autoPrint) : DEFAULT_STORE_SETTINGS.autoPrint,
  };
}

function normalizeRemoteDevices(raw: unknown): PosDeviceRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
    .map((d) => ({
      id: sanitizeSafeId(String(d.id || ''), 100),
      deviceName: clampString(String(d.deviceName || 'Device'), 120, 'Device'),
      userAgent: clampString(String(d.userAgent || ''), 240),
      status:
        d.status === 'APPROVED' || d.status === 'REJECTED'
          ? d.status
          : ('PENDING' as DeviceAccessStatus),
      requestedAt: sanitizeLocaleDateString(String(d.requestedAt || '')),
      approvedBy: clampString(String(d.approvedBy || ''), 120),
      updatedAt: sanitizeLocaleDateString(String(d.updatedAt || '')),
    }));
}

/**
 * Pulls full POS operational state + catalog overrides + device approvals from Google Apps Script.
 */
export async function fetchStoreStateFromCloud(): Promise<{
  isEmpty: boolean;
  updatedAt: string | null;
  state: FullStoreState;
  devices: PosDeviceRecord[];
}> {
  const url = getStoredApiUrl();
  if (!url) {
    throw new Error('No Google Apps Script Web App URL configured');
  }

  const sep = url.includes('?') ? '&' : '?';
  const fetchUrl = `${url}${sep}action=load&_t=${Date.now()}`;
  const response = await fetch(fetchUrl, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    redirect: 'follow',
  });

  if (!response.ok) {
    throw new Error(`Cloud server returned HTTP ${response.status}`);
  }

  const result = (await response.json()) as Record<string, unknown>;
  if (result && result.status === 'error') {
    throw new Error(String(result.message || 'Apps Script load failed'));
  }

  const rawSettings = result.settings;
  const hasSettings = Boolean(
    rawSettings &&
      typeof rawSettings === 'object' &&
      Object.keys(rawSettings as Record<string, unknown>).length > 0
  );
  const productOverrides: Product[] = Array.isArray(result.productOverrides)
    ? (result.productOverrides as Product[])
    : [];
  const deletedProductIds: string[] = Array.isArray(result.deletedProductIds)
    ? (result.deletedProductIds as string[]).map((id) => String(id))
    : [];
  const sales: SaleTransaction[] = Array.isArray(result.sales)
    ? (result.sales as SaleTransaction[]).map((s) => ({
        ...s,
        createdAt: sanitizeLocaleDateString(s.createdAt),
        voidedAt: s.voidedAt ? sanitizeLocaleDateString(s.voidedAt) : undefined,
      }))
    : [];
  const utangPayments: UtangPaymentTransaction[] = Array.isArray(result.utangPayments)
    ? (result.utangPayments as UtangPaymentTransaction[]).map((u) => ({
        ...u,
        createdAt: sanitizeLocaleDateString(u.createdAt),
      }))
    : [];
  const shifts: DailyShiftRecord[] = Array.isArray(result.shifts)
    ? (result.shifts as DailyShiftRecord[]).map((sh) => ({
        ...sh,
        dateKey: normalizeDayKeyString(sh.dateKey),
        openedAt: sanitizeLocaleDateString(sh.openedAt),
        closedAt: sh.closedAt ? sanitizeLocaleDateString(sh.closedAt) : undefined,
        hourlySnapshots: Array.isArray(sh.hourlySnapshots)
          ? sh.hourlySnapshots.map((snap) => ({
              ...snap,
              recordedAt: sanitizeLocaleDateString(snap.recordedAt),
            }))
          : [],
      }))
    : [];
  const adjustments: CashDrawerAdjustment[] = Array.isArray(result.adjustments)
    ? (result.adjustments as CashDrawerAdjustment[]).map((adj) => ({
        ...adj,
        createdAt: sanitizeLocaleDateString(adj.createdAt),
      }))
    : [];
  const parkedCarts: ParkedCart[] = Array.isArray(result.parkedCarts)
    ? (result.parkedCarts as ParkedCart[]).map((pk) => ({
        ...pk,
        createdAt: sanitizeLocaleDateString(pk.createdAt),
      }))
    : [];
  const devices = normalizeRemoteDevices(result.devices);

  const isEmpty =
    result.isEmpty === true ||
    (!hasSettings &&
      productOverrides.length === 0 &&
      deletedProductIds.length === 0 &&
      sales.length === 0 &&
      utangPayments.length === 0 &&
      shifts.length === 0 &&
      adjustments.length === 0 &&
      parkedCarts.length === 0);

  const products = applyCatalogDelta(INITIAL_PRODUCTS, productOverrides, deletedProductIds);
  const settings = normalizeRemoteSettings(rawSettings);

  const nowIso = new Date().toISOString();
  setLastSyncTime(nowIso);

  return {
    isEmpty,
    updatedAt: typeof result.updatedAt === 'string' ? result.updatedAt : null,
    state: {
      settings,
      products,
      sales,
      utangPayments,
      shifts,
      adjustments,
      parkedCarts,
    },
    devices,
  };
}

let activeSaveChain: Promise<void> = Promise.resolve();

/**
 * Fast Targeted Write Pipeline: pushes only changed records to Google Apps Script Web App.
 */
export function syncTargetedCloudDelta(delta: TargetedCloudDelta): Promise<void> {
  if (!isCloudConfigured()) {
    return Promise.resolve();
  }

  const runDelta = async () => {
    await postToAppsScript({
      action: 'SYNC_DELTA',
      updatedAt: new Date().toISOString(),
      settings: delta.settings,
      upsertProducts: delta.upsertProducts || [],
      deleteProductIds: delta.deleteProductIds || [],
      upsertSales: delta.upsertSales || [],
      deleteSaleIds: delta.deleteSaleIds || [],
      upsertUtangPayments: delta.upsertUtangPayments || [],
      deleteUtangPaymentIds: delta.deleteUtangPaymentIds || [],
      upsertShifts: delta.upsertShifts || [],
      upsertAdjustments: delta.upsertAdjustments || [],
      deleteAdjustmentIds: delta.deleteAdjustmentIds || [],
      upsertParkedCarts: delta.upsertParkedCarts || [],
      deleteParkedCartIds: delta.deleteParkedCartIds || [],
    });
    setLastSyncTime(new Date().toISOString());
  };

  activeSaveChain = activeSaveChain.then(runDelta, runDelta);
  return activeSaveChain;
}

/**
 * Full Store Sync Pipeline: pushes settings, compact catalog delta (overrides + deletions),
 * sales, Utang payments, shifts, adjustments, and parked carts to Google Sheets via Apps Script.
 */
export function syncFullStoreStateToCloud(
  state: FullStoreState,
  devices?: PosDeviceRecord[]
): Promise<void> {
  if (!isCloudConfigured()) {
    return Promise.resolve();
  }

  const runSave = async () => {
    const catalogDelta = computeCatalogDelta(state.products, INITIAL_PRODUCTS);
    await postToAppsScript({
      action: 'SYNC_ALL',
      updatedAt: new Date().toISOString(),
      settings: state.settings,
      productOverrides: catalogDelta.productOverrides,
      deletedProductIds: catalogDelta.deletedProductIds,
      sales: state.sales,
      utangPayments: state.utangPayments,
      shifts: state.shifts,
      adjustments: state.adjustments,
      parkedCarts: state.parkedCarts,
      ...(devices ? { devices } : {}),
    });
    setLastSyncTime(new Date().toISOString());
  };

  activeSaveChain = activeSaveChain.then(runSave, runSave);
  return activeSaveChain;
}

/**
 * Fetches all registered POS devices from Google Apps Script (used for Owner Confirmation Gate).
 */
export async function fetchAllDevicesFromCloud(): Promise<PosDeviceRecord[]> {
  const url = getStoredApiUrl();
  if (!url) return [];

  const sep = url.includes('?') ? '&' : '?';
  const fetchUrl = `${url}${sep}action=devices&_t=${Date.now()}`;
  const response = await fetch(fetchUrl, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    redirect: 'follow',
  });

  if (!response.ok) {
    throw new Error(`Failed to load devices (HTTP ${response.status})`);
  }

  const result = (await response.json()) as Record<string, unknown>;
  return normalizeRemoteDevices(result.devices);
}

export async function upsertDeviceRecordToCloud(
  device: Omit<PosDeviceRecord, 'updatedAt'>
): Promise<void> {
  if (!isCloudConfigured()) return;
  const record: PosDeviceRecord = {
    id: sanitizeSafeId(device.id, 100),
    deviceName: clampString(device.deviceName, 120, 'POS Device'),
    userAgent: clampString(device.userAgent, 240),
    status: device.status,
    requestedAt: sanitizeLocaleDateString(device.requestedAt),
    approvedBy: clampString(device.approvedBy, 120),
    updatedAt: new Date().toISOString(),
  };
  await postToAppsScript({
    action: 'UPSERT_DEVICE',
    device: record,
  });
}

export async function deleteDeviceFromCloud(deviceId: string): Promise<void> {
  if (!isCloudConfigured()) return;
  await postToAppsScript({
    action: 'DELETE_DEVICE',
    deviceId: sanitizeSafeId(deviceId, 100),
  });
}

/**
 * Ready-to-copy Google Apps Script Backend for Four Gifts Store POS.
 * Stores every POS collection cleanly across tabs in your own Google Sheet
 * with zero Firestore quota limits and instant cross-device syncing.
 */
export const SAMPLE_GOOGLE_APPS_SCRIPT_CODE = `/**
 * Four Gifts Store POS — Google Sheets Cloud Backend (Google Apps Script)
 *
 * Setup:
 * 1. Create a new Google Sheet (e.g. "Four Gifts Store POS Cloud").
 * 2. Open Extensions -> Apps Script.
 * 3. Delete any default code and paste this entire script.
 * 4. Click Deploy -> New deployment -> Select type: Web app.
 * 5. Set "Execute as": Me, and "Who has access": Anyone.
 * 6. Click Deploy, authorize once, and copy the Web App URL ending in /exec.
 * 7. Paste that URL into Four Gifts Store POS -> Receipt & Store Settings -> Cloud Sync!
 */

var SHEET_NAMES = {
  META: 'Meta',
  SETTINGS: 'Settings',
  PRODUCT_OVERRIDES: 'ProductOverrides',
  DELETED_PRODUCTS: 'DeletedProducts',
  SALES: 'Sales',
  UTANG_PAYMENTS: 'UtangPayments',
  SHIFTS: 'Shifts',
  ADJUSTMENTS: 'Adjustments',
  PARKED_CARTS: 'ParkedCarts',
  DEVICES: 'Devices'
};

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateSheet(doc, name, headers) {
  var sheet = doc.getSheetByName(name);
  if (!sheet) {
    sheet = doc.insertSheet(name);
    if (headers && headers.length > 0) {
      sheet.appendRow(headers);
      sheet.setFrozenRows(1);
    }
  } else if (sheet.getLastRow() === 0 && headers && headers.length > 0) {
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readJsonRecords(doc, sheetName) {
  var sheet = doc.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  var values = sheet.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var raw = values[i][1];
    if (!raw) continue;
    try {
      out.push(JSON.parse(String(raw)));
    } catch (err) {
      // skip malformed row
    }
  }
  return out;
}

function readIdList(doc, sheetName) {
  var sheet = doc.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  var values = sheet.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var id = String(values[i][0] || '').trim();
    if (id) out.push(id);
  }
  return out;
}

function replaceJsonSheet(doc, sheetName, records, idField) {
  var sheet = getOrCreateSheet(doc, sheetName, ['ID', 'DataJSON', 'UpdatedAt']);
  sheet.clearContents();
  var now = new Date().toISOString();
  var rows = [['ID', 'DataJSON', 'UpdatedAt']];
  for (var i = 0; i < records.length; i++) {
    var rec = records[i];
    if (!rec) continue;
    var key = String(rec[idField] || ('row_' + i));
    rows.push([key, JSON.stringify(rec), now]);
  }
  sheet.getRange(1, 1, rows.length, 3).setValues(rows);
  sheet.setFrozenRows(1);
}

function replaceIdSheet(doc, sheetName, ids) {
  var sheet = getOrCreateSheet(doc, sheetName, ['ID', 'UpdatedAt']);
  sheet.clearContents();
  var now = new Date().toISOString();
  var rows = [['ID', 'UpdatedAt']];
  for (var i = 0; i < ids.length; i++) {
    var id = String(ids[i] || '').trim();
    if (id) rows.push([id, now]);
  }
  sheet.getRange(1, 1, rows.length, 2).setValues(rows);
  sheet.setFrozenRows(1);
}

function upsertJsonRecords(doc, sheetName, records, idField) {
  if (!records || records.length === 0) return;
  var sheet = getOrCreateSheet(doc, sheetName, ['ID', 'DataJSON', 'UpdatedAt']);
  var values = sheet.getDataRange().getValues();
  var rowById = {};
  for (var i = 1; i < values.length; i++) {
    var existingId = String(values[i][0] || '');
    if (existingId) rowById[existingId] = i + 1;
  }
  var now = new Date().toISOString();
  var toAppend = [];
  for (var j = 0; j < records.length; j++) {
    var rec = records[j];
    if (!rec) continue;
    var key = String(rec[idField] || '');
    if (!key) continue;
    var rowData = [key, JSON.stringify(rec), now];
    if (rowById[key]) {
      sheet.getRange(rowById[key], 1, 1, 3).setValues([rowData]);
    } else {
      toAppend.push(rowData);
    }
  }
  if (toAppend.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, toAppend.length, 3).setValues(toAppend);
  }
}

function deleteRowsByIds(doc, sheetName, ids) {
  if (!ids || ids.length === 0) return;
  var sheet = doc.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() <= 1) return;
  var idSet = {};
  for (var k = 0; k < ids.length; k++) idSet[String(ids[k])] = true;
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    var existingId = String(values[i][0] || '');
    if (idSet[existingId]) {
      sheet.deleteRow(i + 1);
    }
  }
}

function addDeletedProductIds(doc, ids) {
  if (!ids || ids.length === 0) return;
  var existing = readIdList(doc, SHEET_NAMES.DELETED_PRODUCTS);
  var set = {};
  for (var i = 0; i < existing.length; i++) set[existing[i]] = true;
  for (var j = 0; j < ids.length; j++) {
    var id = String(ids[j] || '').trim();
    if (id) set[id] = true;
  }
  replaceIdSheet(doc, SHEET_NAMES.DELETED_PRODUCTS, Object.keys(set));
}

function removeDeletedProductIds(doc, ids) {
  if (!ids || ids.length === 0) return;
  deleteRowsByIds(doc, SHEET_NAMES.DELETED_PRODUCTS, ids);
}

function saveSettings(doc, settings) {
  if (!settings) return;
  replaceJsonSheet(doc, SHEET_NAMES.SETTINGS, [Object.assign({ id: 'store_settings' }, settings)], 'id');
}

function readSettings(doc) {
  var rows = readJsonRecords(doc, SHEET_NAMES.SETTINGS);
  if (rows.length === 0) return null;
  var copy = Object.assign({}, rows[0]);
  delete copy.id;
  return copy;
}

function setUpdatedAt(doc, iso) {
  var sheet = getOrCreateSheet(doc, SHEET_NAMES.META, ['Key', 'Value']);
  sheet.clearContents();
  sheet.getRange(1, 1, 2, 2).setValues([
    ['Key', 'Value'],
    ['updatedAt', iso || new Date().toISOString()]
  ]);
}

function getUpdatedAt(doc) {
  var sheet = doc.getSheetByName(SHEET_NAMES.META);
  if (!sheet || sheet.getLastRow() <= 1) return null;
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === 'updatedAt') return String(values[i][1] || '');
  }
  return null;
}

function doGet(e) {
  var lock = LockService.getScriptLock();
  lock.tryLock(15000);
  try {
    var action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : 'load';
    var doc = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'ping') {
      return jsonResponse({
        status: 'success',
        app: 'Four Gifts Store POS',
        updatedAt: getUpdatedAt(doc),
        timestamp: new Date().toISOString()
      });
    }

    if (action === 'devices') {
      return jsonResponse({
        status: 'success',
        devices: readJsonRecords(doc, SHEET_NAMES.DEVICES)
      });
    }

    var settings = readSettings(doc);
    var productOverrides = readJsonRecords(doc, SHEET_NAMES.PRODUCT_OVERRIDES);
    var deletedProductIds = readIdList(doc, SHEET_NAMES.DELETED_PRODUCTS);
    var sales = readJsonRecords(doc, SHEET_NAMES.SALES);
    var utangPayments = readJsonRecords(doc, SHEET_NAMES.UTANG_PAYMENTS);
    var shifts = readJsonRecords(doc, SHEET_NAMES.SHIFTS);
    var adjustments = readJsonRecords(doc, SHEET_NAMES.ADJUSTMENTS);
    var parkedCarts = readJsonRecords(doc, SHEET_NAMES.PARKED_CARTS);
    var devices = readJsonRecords(doc, SHEET_NAMES.DEVICES);

    var isEmpty = !settings &&
      productOverrides.length === 0 &&
      deletedProductIds.length === 0 &&
      sales.length === 0 &&
      utangPayments.length === 0 &&
      shifts.length === 0 &&
      adjustments.length === 0 &&
      parkedCarts.length === 0;

    return jsonResponse({
      status: 'success',
      isEmpty: isEmpty,
      updatedAt: getUpdatedAt(doc),
      settings: settings,
      productOverrides: productOverrides,
      deletedProductIds: deletedProductIds,
      sales: sales,
      utangPayments: utangPayments,
      shifts: shifts,
      adjustments: adjustments,
      parkedCarts: parkedCarts,
      devices: devices
    });
  } catch (error) {
    return jsonResponse({ status: 'error', message: error.toString() });
  } finally {
    lock.releaseLock();
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.tryLock(20000);
  try {
    var body = JSON.parse(e.postData.contents || '{}');
    var doc = SpreadsheetApp.getActiveSpreadsheet();
    var action = String(body.action || '');
    var nowIso = body.updatedAt || new Date().toISOString();

    if (action === 'SYNC_DELTA') {
      if (body.settings) saveSettings(doc, body.settings);
      if (body.upsertProducts && body.upsertProducts.length) {
        upsertJsonRecords(doc, SHEET_NAMES.PRODUCT_OVERRIDES, body.upsertProducts, 'id');
        removeDeletedProductIds(doc, body.upsertProducts.map(function (p) { return p.id; }));
      }
      if (body.deleteProductIds && body.deleteProductIds.length) {
        deleteRowsByIds(doc, SHEET_NAMES.PRODUCT_OVERRIDES, body.deleteProductIds);
        addDeletedProductIds(doc, body.deleteProductIds);
      }
      if (body.upsertSales && body.upsertSales.length) {
        upsertJsonRecords(doc, SHEET_NAMES.SALES, body.upsertSales, 'id');
      }
      if (body.deleteSaleIds && body.deleteSaleIds.length) {
        deleteRowsByIds(doc, SHEET_NAMES.SALES, body.deleteSaleIds);
      }
      if (body.upsertUtangPayments && body.upsertUtangPayments.length) {
        upsertJsonRecords(doc, SHEET_NAMES.UTANG_PAYMENTS, body.upsertUtangPayments, 'id');
      }
      if (body.deleteUtangPaymentIds && body.deleteUtangPaymentIds.length) {
        deleteRowsByIds(doc, SHEET_NAMES.UTANG_PAYMENTS, body.deleteUtangPaymentIds);
      }
      if (body.upsertShifts && body.upsertShifts.length) {
        upsertJsonRecords(doc, SHEET_NAMES.SHIFTS, body.upsertShifts, 'dateKey');
      }
      if (body.upsertAdjustments && body.upsertAdjustments.length) {
        upsertJsonRecords(doc, SHEET_NAMES.ADJUSTMENTS, body.upsertAdjustments, 'id');
      }
      if (body.deleteAdjustmentIds && body.deleteAdjustmentIds.length) {
        deleteRowsByIds(doc, SHEET_NAMES.ADJUSTMENTS, body.deleteAdjustmentIds);
      }
      if (body.upsertParkedCarts && body.upsertParkedCarts.length) {
        upsertJsonRecords(doc, SHEET_NAMES.PARKED_CARTS, body.upsertParkedCarts, 'id');
      }
      if (body.deleteParkedCartIds && body.deleteParkedCartIds.length) {
        deleteRowsByIds(doc, SHEET_NAMES.PARKED_CARTS, body.deleteParkedCartIds);
      }
      setUpdatedAt(doc, nowIso);
      return jsonResponse({ status: 'success', updatedAt: nowIso });
    }

    if (action === 'SYNC_ALL') {
      if (body.settings) saveSettings(doc, body.settings);
      replaceJsonSheet(doc, SHEET_NAMES.PRODUCT_OVERRIDES, body.productOverrides || [], 'id');
      replaceIdSheet(doc, SHEET_NAMES.DELETED_PRODUCTS, body.deletedProductIds || []);
      replaceJsonSheet(doc, SHEET_NAMES.SALES, body.sales || [], 'id');
      replaceJsonSheet(doc, SHEET_NAMES.UTANG_PAYMENTS, body.utangPayments || [], 'id');
      replaceJsonSheet(doc, SHEET_NAMES.SHIFTS, body.shifts || [], 'dateKey');
      replaceJsonSheet(doc, SHEET_NAMES.ADJUSTMENTS, body.adjustments || [], 'id');
      replaceJsonSheet(doc, SHEET_NAMES.PARKED_CARTS, body.parkedCarts || [], 'id');
      if (body.devices) {
        replaceJsonSheet(doc, SHEET_NAMES.DEVICES, body.devices, 'id');
      }
      setUpdatedAt(doc, nowIso);
      return jsonResponse({ status: 'success', updatedAt: nowIso });
    }

    if (action === 'UPSERT_DEVICE' && body.device) {
      upsertJsonRecords(doc, SHEET_NAMES.DEVICES, [body.device], 'id');
      return jsonResponse({ status: 'success', message: 'Device saved' });
    }

    if (action === 'DELETE_DEVICE' && body.deviceId) {
      deleteRowsByIds(doc, SHEET_NAMES.DEVICES, [body.deviceId]);
      return jsonResponse({ status: 'success', message: 'Device removed' });
    }

    return jsonResponse({ status: 'error', message: 'Unknown action: ' + action });
  } catch (error) {
    return jsonResponse({ status: 'error', message: error.toString() });
  } finally {
    lock.releaseLock();
  }
}`;
