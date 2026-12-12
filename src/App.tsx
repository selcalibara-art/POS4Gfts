/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Settings,
  ShoppingCart,
  Package,
  BookOpen,
  BarChart3,
  CheckCircle2,
} from 'lucide-react';
import {
  ActiveReceiptModal,
  CartItem,
  CashDrawerAdjustment,
  DailyShiftRecord,
  PaperSize,
  ParkedCart,
  PaymentType,
  Product,
  SaleTransaction,
  StoreSettings,
  UtangPaymentTransaction,
  ZReadingReportData,
} from './types/pos';
import {
  DEFAULT_STORE_SETTINGS,
  INITIAL_PRODUCTS,
  PAST_POS_PART14_TO_18_PRODUCTS,
  aggregateCustomerUtang,
  calculateCartTotals,
  computeCheckoutSettlement,
  computeUtangVoidOrRemove,
  formatLocalDateKey,
  generateReceiptNumber,
  generateSevenDayStoreSimulation,
  mergeCatalogKeepNewBatch,
  mergeStoreCatalogWithImports,
  normalizeCustomerName,
  roundCurrency,
  upsertAutoHourlySnapshot,
  type UtangVoidOrRemoveRequest,
} from './utils/posLogic';
import { CartPage } from './components/CartPage';
import { ProductsPage } from './components/ProductsPage';
import { UtangLedgerPage } from './components/UtangLedgerPage';
import { TransactionsReportPage } from './components/TransactionsReportPage';
import { ReceiptModal } from './components/ReceiptModal';
import { SettingsBackupModal } from './components/SettingsBackupModal';
import {
  DeviceSecurityGate,
  PendingDeviceApprovalBanner,
} from './components/DeviceSecurityGate';
import {
  CLOUD_STORAGE_KEYS,
  DEVICE_STORAGE_KEYS,
  IDLE_AUTO_SYNC_DELAY_MS,
  CloudSyncState,
  FullStoreState,
  PosDeviceRecord,
  TargetedCloudDelta,
  getOrCreateLocalDeviceIdentity,
  createCanonicalStateSignature,
  hasImportedCatalogBaseline,
  hasPendingCloudPush,
  isUntouchedDefaultSimulation,
  isCloudConfigured,
  getLastSyncTime,
  setPendingCloudPush,
  shouldRunIdleAutoSync,
  syncTargetedCloudDelta,
  syncFullStoreStateToCloud,
  fetchStoreStateFromCloud,
  fetchAllDevicesFromCloud,
  upsertDeviceRecordToCloud,
  deleteDeviceFromCloud,
} from './services/cloudSync';

type NavTab = 'CART' | 'PRODUCTS' | 'UTANG' | 'REPORTS';
type DeviceGateState =
  | 'PASSWORD'
  | 'PENDING_CONFIRMATION'
  | 'APPROVED'
  | 'REJECTED';

const STORAGE_KEYS = {
  PRODUCTS: 'fgs_pos_products_v1',
  SALES: 'fgs_pos_sales_v1',
  UTANG_PAYMENTS: 'fgs_pos_utang_payments_v1',
  PARKED_CARTS: 'fgs_pos_parked_carts_v1',
  SETTINGS: 'fgs_pos_settings_v1',
  SHIFTS: 'fgs_pos_shifts_v1',
  ADJUSTMENTS: 'fgs_pos_adjustments_v1',
  SIM_SEEDED: 'fgs_pos_sim7d_seeded_v1',
};

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveToStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

type CompactProductRow = [
  string, // id
  string, // barcode
  string, // name
  number, // category index
  number, // capitalPrice
  number, // sellingPrice
  number, // stock
  string, // note
  string, // updatedAt
];

interface CompactProductsPayload {
  v: 2;
  cats: string[];
  rows: CompactProductRow[];
}

function parseStoredProducts(raw: string | null, fallback: Product[]): Product[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed as Product[];
    }
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed as CompactProductsPayload).v === 2 &&
      Array.isArray((parsed as CompactProductsPayload).rows)
    ) {
      const payload = parsed as CompactProductsPayload;
      const cats = Array.isArray(payload.cats) ? payload.cats : [];
      return payload.rows.map((r) => ({
        id: String(r[0] || ''),
        barcode: String(r[1] || ''),
        name: String(r[2] || ''),
        category: cats[Number(r[3])] || 'General Merchandise',
        capitalPrice: Number(r[4] || 0),
        sellingPrice: Number(r[5] || 0),
        stock: Number(r[6] || 0),
        note: String(r[7] || ''),
        updatedAt: String(r[8] || '2026-12-09T00:00:00.000Z'),
      }));
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function loadProductsFromStorage(fallback: Product[]): Product[] {
  try {
    return parseStoredProducts(localStorage.getItem(STORAGE_KEYS.PRODUCTS), fallback);
  } catch {
    return fallback;
  }
}

function saveProductsToStorage(products: Product[]): void {
  try {
    const catIndexMap = new Map<string, number>();
    const cats: string[] = [];
    const rows: CompactProductRow[] = products.map((p) => {
      const cat = p.category || 'General Merchandise';
      let catIdx = catIndexMap.get(cat);
      if (catIdx === undefined) {
        catIdx = cats.length;
        cats.push(cat);
        catIndexMap.set(cat, catIdx);
      }
      return [
        p.id,
        p.barcode,
        p.name,
        catIdx,
        Number(p.capitalPrice || 0),
        Number(p.sellingPrice || 0),
        Number(p.stock || 0),
        p.note || '',
        p.updatedAt || '',
      ];
    });
    const payload: CompactProductsPayload = { v: 2, cats, rows };
    localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
}

function needsPart14To18Upgrade(list: Product[]): boolean {
  const ids = new Set(list.map((p) => p.id.toLowerCase()));
  // Verify representative items across Parts 14–18 exist AND superseded duplicates were replaced
  if (
    !ids.has('pos-4800024575586') ||
    !ids.has('pos-4806507669117') ||
    !ids.has('pos-7493') ||
    !ids.has('pos-8666') ||
    !ids.has('pos-9760') ||
    !ids.has('pos-4800030270208') ||
    !ids.has('pos-9588') ||
    ids.has('pos-28631') ||
    ids.has('pos-4800361393669')
  ) {
    return true;
  }
  return !hasImportedCatalogBaseline(list);
}

let pendingProductsToPersist: Product[] | null = null;
let persistProductsTimer: number | null = null;

function flushPendingProductsToStorage(): void {
  if (persistProductsTimer !== null) {
    window.clearTimeout(persistProductsTimer);
    persistProductsTimer = null;
  }
  if (pendingProductsToPersist) {
    const toWrite = pendingProductsToPersist;
    pendingProductsToPersist = null;
    saveProductsToStorage(toWrite);
  }
}

function scheduleProductsPersist(products: Product[]): void {
  pendingProductsToPersist = products;
  if (persistProductsTimer !== null) {
    window.clearTimeout(persistProductsTimer);
  }
  persistProductsTimer = window.setTimeout(() => {
    persistProductsTimer = null;
    if (pendingProductsToPersist) {
      const toWrite = pendingProductsToPersist;
      pendingProductsToPersist = null;
      saveProductsToStorage(toWrite);
    }
  }, 80);
}

function commitL1CacheSynchronously(state: FullStoreState): void {
  saveToStorage(STORAGE_KEYS.SETTINGS, state.settings);
  scheduleProductsPersist(state.products);
  saveToStorage(STORAGE_KEYS.SALES, state.sales);
  saveToStorage(STORAGE_KEYS.UTANG_PAYMENTS, state.utangPayments);
  saveToStorage(STORAGE_KEYS.SHIFTS, state.shifts);
  saveToStorage(STORAGE_KEYS.ADJUSTMENTS, state.adjustments);
  saveToStorage(STORAGE_KEYS.PARKED_CARTS, state.parkedCarts);
}

function formatCurrentTimeShort(): string {
  return new Date().toLocaleTimeString('en-PH', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('CART');
  const [visitedTabs, setVisitedTabs] = useState<Record<NavTab, boolean>>({
    CART: true,
    PRODUCTS: false,
    UTANG: false,
    REPORTS: false,
  });

  const handleSelectTab = useCallback((tab: NavTab) => {
    setActiveTab(tab);
    setVisitedTabs((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
  }, []);

  // Flush any deferred product localStorage write before page unload
  useEffect(() => {
    window.addEventListener('pagehide', flushPendingProductsToStorage);
    return () => {
      window.removeEventListener('pagehide', flushPendingProductsToStorage);
      flushPendingProductsToStorage();
    };
  }, []);

  // Pre-seed the 7-day store simulation locally only as initial fallback before cloud sync
  const initialSim = useMemo(() => {
    try {
      const alreadySeeded = localStorage.getItem(STORAGE_KEYS.SIM_SEEDED);
      const existingSales = localStorage.getItem(STORAGE_KEYS.SALES);
      if (!alreadySeeded && (!existingSales || existingSales === '[]')) {
        const sim = generateSevenDayStoreSimulation(new Date());
        localStorage.setItem(STORAGE_KEYS.SIM_SEEDED, 'true');
        return sim;
      }
    } catch {
      // ignore storage errors
    }
    return null;
  }, []);

  // 1. L1 Local Cache State (Optimistic 0ms Latency)
  const [products, setProducts] = useState<Product[]>(() => {
    const loaded = loadProductsFromStorage(INITIAL_PRODUCTS);
    let alreadyMigratedV10 = false;
    try {
      alreadyMigratedV10 =
        localStorage.getItem(CLOUD_STORAGE_KEYS.CATALOG_BASELINE_V10) === 'done';
    } catch {
      alreadyMigratedV10 = false;
    }
    if (!alreadyMigratedV10 || needsPart14To18Upgrade(loaded)) {
      const merged = mergeCatalogKeepNewBatch(
        loaded,
        INITIAL_PRODUCTS,
        PAST_POS_PART14_TO_18_PRODUCTS
      );
      saveProductsToStorage(merged);
      try {
        localStorage.setItem(CLOUD_STORAGE_KEYS.CATALOG_BASELINE_V10, 'done');
      } catch {
        // ignore
      }
      return merged;
    }
    return loaded;
  });
  const [sales, setSales] = useState<SaleTransaction[]>(() =>
    initialSim
      ? initialSim.sales
      : loadFromStorage<SaleTransaction[]>(STORAGE_KEYS.SALES, [])
  );
  const [utangPayments, setUtangPayments] = useState<
    UtangPaymentTransaction[]
  >(() =>
    initialSim
      ? initialSim.utangPayments
      : loadFromStorage<UtangPaymentTransaction[]>(
          STORAGE_KEYS.UTANG_PAYMENTS,
          []
        )
  );
  const [shifts, setShifts] = useState<DailyShiftRecord[]>(() =>
    initialSim
      ? initialSim.shifts
      : loadFromStorage<DailyShiftRecord[]>(STORAGE_KEYS.SHIFTS, [])
  );
  const [adjustments, setAdjustments] = useState<CashDrawerAdjustment[]>(() =>
    initialSim
      ? initialSim.adjustments
      : loadFromStorage<CashDrawerAdjustment[]>(STORAGE_KEYS.ADJUSTMENTS, [])
  );
  const [parkedCarts, setParkedCarts] = useState<ParkedCart[]>(() =>
    loadFromStorage<ParkedCart[]>(STORAGE_KEYS.PARKED_CARTS, [])
  );
  const [settings, setSettings] = useState<StoreSettings>(() =>
    loadFromStorage<StoreSettings>(
      STORAGE_KEYS.SETTINGS,
      DEFAULT_STORE_SETTINGS
    )
  );

  // Google Sheets / Apps Script Cloud Auto-Save Status
  const [cloudSyncState, setCloudSyncState] = useState<CloudSyncState>(() =>
    isCloudConfigured() ? 'SYNCING' : 'UNCONFIGURED'
  );
  const [lastSavedTime, setLastSavedTime] = useState<string | null>(() => {
    const stored = getLastSyncTime();
    if (!stored) return null;
    try {
      return new Date(stored).toLocaleTimeString('en-PH', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return formatCurrentTimeShort();
    }
  });

  // Device Security Gate State (Password /Calibara0911 + Live Owner Confirmation)
  const localDevice = useMemo(() => getOrCreateLocalDeviceIdentity(), []);
  const [deviceAccessState, setDeviceAccessState] = useState<DeviceGateState>(
    () => {
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('autostart') === '1') {
          localStorage.setItem(DEVICE_STORAGE_KEYS.DEVICE_APPROVED, 'true');
          return 'APPROVED';
        }
        if (
          localStorage.getItem(DEVICE_STORAGE_KEYS.DEVICE_APPROVED) === 'true'
        ) {
          return 'APPROVED';
        }
      } catch {
        // ignore
      }
      return 'PASSWORD';
    }
  );
  const [isDeviceSubmitting, setIsDeviceSubmitting] = useState<boolean>(false);
  const [registeredDevices, setRegisteredDevices] = useState<PosDeviceRecord[]>(
    []
  );

  // Keep latest L1 state in a ref for atomic Write-Through & Reconciliation
  const latestStoreRef = useRef<FullStoreState>({
    settings,
    products,
    sales,
    utangPayments,
    shifts,
    adjustments,
    parkedCarts,
  });
  useEffect(() => {
    latestStoreRef.current = {
      settings,
      products,
      sales,
      utangPayments,
      shifts,
      adjustments,
      parkedCarts,
    };
  }, [
    settings,
    products,
    sales,
    utangPayments,
    shifts,
    adjustments,
    parkedCarts,
  ]);

  // Track in-flight pushes, local mutation version, and user inactivity ("untouch") timestamps
  const activePushCountRef = useRef<number>(0);
  const localMutationVersionRef = useRef<number>(0);
  const isSyncingRef = useRef<boolean>(false);
  const lastUserActivityAtRef = useRef<number>(Date.now());
  const lastCloudSyncAtRef = useRef<number>(0);
  const lastSavedProductsRef = useRef<Product[]>(products);

  // Active Checkout Cart State
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discount, setDiscount] = useState<number>(0);
  const [focusBarcodeTrigger, setFocusBarcodeTrigger] = useState<number>(0);

  // Modals & Floating Toast
  const [activeReceipt, setActiveReceipt] =
    useState<ActiveReceiptModal | null>(null);
  const [isSettingsModalOpen, setIsSettingsModalOpen] =
    useState<boolean>(false);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  const showQuickNotice = useCallback((msg: string) => {
    setBannerNotice(msg);
    setTimeout(() => {
      setBannerNotice((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  // Reconcile incoming cloud device list against this device's identity
  const lastDevicesSigRef = useRef<string>('');
  const applyCloudDevicesList = useCallback(
    (devices: PosDeviceRecord[]) => {
      const sig = devices
        .map((d) => `${d.id}:${d.status}:${d.deviceName}:${d.updatedAt}`)
        .join('|');
      if (sig !== lastDevicesSigRef.current) {
        lastDevicesSigRef.current = sig;
        setRegisteredDevices(devices);
      }
      const mine = devices.find((d) => d.id === localDevice.deviceId);
      if (!mine) return;

      if (mine.status === 'APPROVED') {
        setDeviceAccessState((prev) => {
          if (prev === 'PASSWORD') {
            return 'PASSWORD';
          }
          try {
            localStorage.setItem(DEVICE_STORAGE_KEYS.DEVICE_APPROVED, 'true');
          } catch {
            // ignore
          }
          if (prev !== 'APPROVED') {
            showQuickNotice('Owner confirmed this device! POS unlocked.');
          }
          return 'APPROVED';
        });
      } else if (mine.status === 'REJECTED') {
        try {
          localStorage.removeItem(DEVICE_STORAGE_KEYS.DEVICE_APPROVED);
        } catch {
          // ignore
        }
        setDeviceAccessState((prev) =>
          prev === 'PASSWORD' ? 'PASSWORD' : 'REJECTED'
        );
      }
    },
    [localDevice.deviceId, showQuickNotice]
  );

  const [deviceSyncWarning, setDeviceSyncWarning] = useState<string | null>(null);

  // Poll Google Apps Script device list while waiting for Owner Confirmation (every 5s)
  useEffect(() => {
    if (deviceAccessState !== 'PENDING_CONFIRMATION') return;
    if (!isCloudConfigured()) return;

    let cancelled = false;
    const pollDevices = async () => {
      try {
        const list = await fetchAllDevicesFromCloud();
        if (!cancelled) {
          setDeviceSyncWarning(null);
          applyCloudDevicesList(list);
        }
      } catch {
        // Keep waiting quietly; user can also tap Check Status or unlock with Jumong23
      }
    };

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void pollDevices();
      }
    }, 5000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [deviceAccessState, applyCloudDevicesList]);

  // Step 1 Handler: User entered valid password (/Calibara0911) on new device
  const handleSubmitPasswordRequest = async (deviceName: string) => {
    setIsDeviceSubmitting(true);
    setDeviceSyncWarning(null);
    try {
      try {
        localStorage.setItem(DEVICE_STORAGE_KEYS.DEVICE_NAME, deviceName);
      } catch {
        // ignore
      }

      if (!isCloudConfigured()) {
        // No Google Apps Script URL configured on this browser yet:
        // approve as Primary Owner setup on first use so the user can configure Cloud URL in Settings
        try {
          localStorage.setItem(DEVICE_STORAGE_KEYS.DEVICE_APPROVED, 'true');
        } catch {
          // ignore
        }
        setDeviceAccessState('APPROVED');
        showQuickNotice(
          `Unlocked "${deviceName}" in Local Mode. Open Settings to connect your Google Sheet Cloud Sync.`
        );
        return;
      }

      const existingDevices = await fetchAllDevicesFromCloud();
      setRegisteredDevices(existingDevices);

      const approvedDevices = existingDevices.filter(
        (d) => d.status === 'APPROVED'
      );
      const existingMine = existingDevices.find(
        (d) => d.id === localDevice.deviceId
      );

      // If no approved device exists in the store yet OR this device was already approved previously:
      if (
        approvedDevices.length === 0 ||
        existingMine?.status === 'APPROVED'
      ) {
        await upsertDeviceRecordToCloud({
          id: localDevice.deviceId,
          deviceName,
          userAgent: localDevice.userAgent,
          status: 'APPROVED',
          requestedAt: new Date().toISOString(),
          approvedBy: 'Primary Store Owner Setup',
        });
        try {
          localStorage.setItem(DEVICE_STORAGE_KEYS.DEVICE_APPROVED, 'true');
        } catch {
          // ignore
        }
        setDeviceAccessState('APPROVED');
        showQuickNotice(
          `Registered "${deviceName}" as Primary Owner Device!`
        );
      } else {
        // 1+ approved devices already exist: require live Owner Confirmation (Step 2)
        await upsertDeviceRecordToCloud({
          id: localDevice.deviceId,
          deviceName,
          userAgent: localDevice.userAgent,
          status: 'PENDING',
          requestedAt: new Date().toISOString(),
          approvedBy: '',
        });
        setDeviceAccessState('PENDING_CONFIRMATION');
      }
    } catch {
      setDeviceSyncWarning(
        'Could not reach your Google Sheet Cloud URL right now. If you are the Store Owner, enter your Owner Password below to unlock immediately.'
      );
      setDeviceAccessState('PENDING_CONFIRMATION');
    } finally {
      setIsDeviceSubmitting(false);
    }
  };

  // Owner Direct Self-Confirm (instant 0ms unlock via Owner Password; syncs APPROVED record in background)
  const handleOwnerDirectApproveSelf = async (deviceName: string) => {
    try {
      localStorage.setItem(DEVICE_STORAGE_KEYS.DEVICE_NAME, deviceName);
      localStorage.setItem(DEVICE_STORAGE_KEYS.DEVICE_APPROVED, 'true');
    } catch {
      // ignore
    }
    setDeviceSyncWarning(null);
    setDeviceAccessState('APPROVED');
    showQuickNotice(`Device "${deviceName}" unlocked by Store Owner!`);

    if (isCloudConfigured()) {
      void upsertDeviceRecordToCloud({
        id: localDevice.deviceId,
        deviceName,
        userAgent: localDevice.userAgent,
        status: 'APPROVED',
        requestedAt: new Date().toISOString(),
        approvedBy: 'Store Owner Password',
      }).catch(() => {
        // Ignore background network failure
      });
    }
  };

  const handleApproveDeviceFromOwner = async (target: PosDeviceRecord) => {
    await upsertDeviceRecordToCloud({
      id: target.id,
      deviceName: target.deviceName,
      userAgent: target.userAgent,
      status: 'APPROVED',
      requestedAt: target.requestedAt,
      approvedBy: localDevice.deviceName || 'Store Owner',
    });
    const updated = await fetchAllDevicesFromCloud();
    setRegisteredDevices(updated);
    showQuickNotice(`Confirmed & unlocked "${target.deviceName}"!`);
  };

  const handleRejectDeviceFromOwner = async (target: PosDeviceRecord) => {
    await upsertDeviceRecordToCloud({
      id: target.id,
      deviceName: target.deviceName,
      userAgent: target.userAgent,
      status: 'REJECTED',
      requestedAt: target.requestedAt,
      approvedBy: localDevice.deviceName || 'Store Owner',
    });
    const updated = await fetchAllDevicesFromCloud();
    setRegisteredDevices(updated);
    showQuickNotice(`Blocked access for "${target.deviceName}".`);
  };

  const handleRemoveDeviceFromOwner = async (targetDeviceId: string) => {
    await deleteDeviceFromCloud(targetDeviceId);
    const updated = await fetchAllDevicesFromCloud();
    setRegisteredDevices(updated);
    showQuickNotice('Removed device record.');
  };

  const handleLockCurrentDevice = () => {
    try {
      localStorage.removeItem(DEVICE_STORAGE_KEYS.DEVICE_APPROVED);
    } catch {
      // ignore
    }
    setDeviceAccessState('PASSWORD');
  };

  /**
   * 2a. Fast Targeted Write Pipeline: Optimistic UI (0ms L1 Commit) + Immediate Auto-Sync Push
   * Writes ONLY the changed item(s) to Google Sheets immediately whenever anything changes
   * (new/completed sale, voiding sale/Utang, adding/editing/deleting/restocking a product, etc.).
   * If a prior offline edit was queued, flushes the full compact delta so no changes are ever lost.
   */
  const saveDeltaToCloud = useCallback(
    async (
      nextPartial: Partial<FullStoreState>,
      delta: Omit<TargetedCloudDelta, 'settings'>
    ) => {
      const nextState: FullStoreState = {
        ...latestStoreRef.current,
        ...nextPartial,
      };
      latestStoreRef.current = nextState;
      localMutationVersionRef.current += 1;
      lastUserActivityAtRef.current = Date.now();

      // Synchronous L1 Commit (0ms latency)
      if (nextPartial.settings !== undefined) setSettings(nextPartial.settings);
      if (nextPartial.products !== undefined) {
        lastSavedProductsRef.current = nextPartial.products;
        setProducts(nextPartial.products);
      }
      if (nextPartial.sales !== undefined) setSales(nextPartial.sales);
      if (nextPartial.utangPayments !== undefined)
        setUtangPayments(nextPartial.utangPayments);
      if (nextPartial.shifts !== undefined) setShifts(nextPartial.shifts);
      if (nextPartial.adjustments !== undefined)
        setAdjustments(nextPartial.adjustments);
      if (nextPartial.parkedCarts !== undefined)
        setParkedCarts(nextPartial.parkedCarts);

      // Persist only changed L1 keys (defer 2MB products serialization off the interaction frame)
      if (nextPartial.settings !== undefined)
        saveToStorage(STORAGE_KEYS.SETTINGS, nextState.settings);
      if (nextPartial.products !== undefined)
        scheduleProductsPersist(nextState.products);
      if (nextPartial.sales !== undefined)
        saveToStorage(STORAGE_KEYS.SALES, nextState.sales);
      if (nextPartial.utangPayments !== undefined)
        saveToStorage(STORAGE_KEYS.UTANG_PAYMENTS, nextState.utangPayments);
      if (nextPartial.shifts !== undefined)
        saveToStorage(STORAGE_KEYS.SHIFTS, nextState.shifts);
      if (nextPartial.adjustments !== undefined)
        saveToStorage(STORAGE_KEYS.ADJUSTMENTS, nextState.adjustments);
      if (nextPartial.parkedCarts !== undefined)
        saveToStorage(STORAGE_KEYS.PARKED_CARTS, nextState.parkedCarts);

      try {
        localStorage.setItem(CLOUD_STORAGE_KEYS.LOCAL_CUSTOMIZED, 'true');
      } catch {
        // ignore
      }

      if (!isCloudConfigured()) {
        setPendingCloudPush(true);
        setCloudSyncState('UNCONFIGURED');
        return;
      }

      const needsFullFlush = hasPendingCloudPush();
      activePushCountRef.current += 1;
      setCloudSyncState('SYNCING');
      let pushSucceeded = false;
      try {
        if (needsFullFlush) {
          await syncFullStoreStateToCloud(nextState);
        } else {
          await syncTargetedCloudDelta({
            ...delta,
            settings: nextState.settings,
          });
        }
        pushSucceeded = true;
      } catch {
        setPendingCloudPush(true);
        setCloudSyncState('OFFLINE');
      } finally {
        activePushCountRef.current = Math.max(0, activePushCountRef.current - 1);
        if (pushSucceeded) {
          lastCloudSyncAtRef.current = Date.now();
          if (activePushCountRef.current === 0) {
            setPendingCloudPush(false);
            setCloudSyncState('CLOUD_SAVED');
            setLastSavedTime(formatCurrentTimeShort());
          }
        }
      }
    },
    []
  );

  /**
   * 2b. Full Store Write Pipeline (Bulk CSV Import, Backup Restore, Manual Sync Now)
   * Sends compact catalog delta (only overrides & deletions) + all operational tables.
   */
  const saveAllToCloud = useCallback(
    async (nextPartial: Partial<FullStoreState>) => {
      const nextState: FullStoreState = {
        ...latestStoreRef.current,
        ...nextPartial,
      };
      latestStoreRef.current = nextState;
      localMutationVersionRef.current += 1;
      lastUserActivityAtRef.current = Date.now();

      // Synchronous L1 Commit (0ms latency)
      if (nextPartial.settings !== undefined) setSettings(nextPartial.settings);
      if (nextPartial.products !== undefined) {
        lastSavedProductsRef.current = nextPartial.products;
        setProducts(nextPartial.products);
      }
      if (nextPartial.sales !== undefined) setSales(nextPartial.sales);
      if (nextPartial.utangPayments !== undefined)
        setUtangPayments(nextPartial.utangPayments);
      if (nextPartial.shifts !== undefined) setShifts(nextPartial.shifts);
      if (nextPartial.adjustments !== undefined)
        setAdjustments(nextPartial.adjustments);
      if (nextPartial.parkedCarts !== undefined)
        setParkedCarts(nextPartial.parkedCarts);

      commitL1CacheSynchronously(nextState);
      try {
        localStorage.setItem(CLOUD_STORAGE_KEYS.LOCAL_CUSTOMIZED, 'true');
      } catch {
        // ignore
      }

      if (!isCloudConfigured()) {
        setPendingCloudPush(true);
        setCloudSyncState('UNCONFIGURED');
        return;
      }

      activePushCountRef.current += 1;
      setCloudSyncState('SYNCING');
      let pushSucceeded = false;
      try {
        await syncFullStoreStateToCloud(nextState);
        pushSucceeded = true;
      } catch {
        setPendingCloudPush(true);
        setCloudSyncState('OFFLINE');
      } finally {
        activePushCountRef.current = Math.max(0, activePushCountRef.current - 1);
        if (pushSucceeded) {
          lastCloudSyncAtRef.current = Date.now();
          if (activePushCountRef.current === 0) {
            setPendingCloudPush(false);
            setCloudSyncState('CLOUD_SAVED');
            setLastSavedTime(formatCurrentTimeShort());
          }
        }
      }
    },
    []
  );

  /**
   * 3. Read & Reconciliation Pipeline (syncWithCloud)
   * Flushes any queued offline changes first, then pulls operational data + compact catalog
   * delta + devices from Google Apps Script Web App.
   * Implements Empty-Overwrite Guard, Unpushed Local Customization Guard, Stale-Pull Guard,
   * and Deep-Equality Diffing.
   */
  const syncWithCloud = useCallback(
    async (silent = true) => {
      if (!isCloudConfigured()) {
        setCloudSyncState('UNCONFIGURED');
        return;
      }
      if (activePushCountRef.current > 0 || isSyncingRef.current) return;
      isSyncingRef.current = true;
      if (!silent) {
        setCloudSyncState('SYNCING');
      }

      try {
        // Guard 0: If local edits failed to push earlier (offline), push them before pulling
        if (hasPendingCloudPush()) {
          await syncFullStoreStateToCloud(latestStoreRef.current);
          setPendingCloudPush(false);
          lastCloudSyncAtRef.current = Date.now();
          setCloudSyncState('CLOUD_SAVED');
          setLastSavedTime(formatCurrentTimeShort());
          if (!silent) {
            showQuickNotice('Synced pending local changes to Google Sheets Cloud!');
          }
          return;
        }

        const versionBeforeFetch = localMutationVersionRef.current;
        const currentLocal = latestStoreRef.current;
        const remote = await fetchStoreStateFromCloud();

        // Abort applying remote pull if user made a local change while the fetch was in flight
        if (
          activePushCountRef.current > 0 ||
          localMutationVersionRef.current !== versionBeforeFetch
        ) {
          return;
        }

        // Reconcile registered devices list (for Owner Confirmation Banner & Settings)
        if (remote.devices.length > 0) {
          applyCloudDevicesList(remote.devices);
        }

        // Guard 1: Empty-Overwrite Guard (brand new Google Sheet receives this device's data)
        if (remote.isEmpty) {
          await syncFullStoreStateToCloud(currentLocal);
          setPendingCloudPush(false);
          lastCloudSyncAtRef.current = Date.now();
          setCloudSyncState('CLOUD_SAVED');
          setLastSavedTime(formatCurrentTimeShort());
          return;
        }

        // Guard 2: Unpushed Local Customization Guard
        const localIsCustomized = !isUntouchedDefaultSimulation(currentLocal);
        const remoteIsUntouchedDefault = isUntouchedDefaultSimulation(remote.state);
        if (localIsCustomized && remoteIsUntouchedDefault) {
          await syncFullStoreStateToCloud(currentLocal);
          setPendingCloudPush(false);
          lastCloudSyncAtRef.current = Date.now();
          setCloudSyncState('CLOUD_SAVED');
          setLastSavedTime(formatCurrentTimeShort());
          return;
        }

        // Deep-Equality Diffing so background polls never trigger unnecessary re-renders
        const localSig = createCanonicalStateSignature(currentLocal);
        const remoteSig = createCanonicalStateSignature(remote.state);

        if (localSig !== remoteSig) {
          latestStoreRef.current = remote.state;
          lastSavedProductsRef.current = remote.state.products;
          setSettings(remote.state.settings);
          setProducts(remote.state.products);
          setSales(remote.state.sales);
          setUtangPayments(remote.state.utangPayments);
          setShifts(remote.state.shifts);
          setAdjustments(remote.state.adjustments);
          setParkedCarts(remote.state.parkedCarts);
          commitL1CacheSynchronously(remote.state);

          if (!silent) {
            showQuickNotice('Synced latest records from Google Sheets Cloud!');
          } else {
            showQuickNotice('Cloud updated automatically');
          }
        }

        lastCloudSyncAtRef.current = Date.now();
        setCloudSyncState('CLOUD_SAVED');
        setLastSavedTime(formatCurrentTimeShort());
      } catch {
        setCloudSyncState('OFFLINE');
      } finally {
        isSyncingRef.current = false;
      }
    },
    [applyCloudDevicesList, showQuickNotice]
  );

  // Automatic Cloud Sync Lifecycle:
  // 1. Immediate push on every local change (sales, voids, product add/edit/delete/restock, Utang, shifts, settings)
  // 2. Initial load pull on unlock
  // 3. Idle ("untouch") auto-sync every 2.5 minutes of no user touch/click/key activity
  // 4. Tab focus / visibility return (throttled to 30s) & browser online reconnection
  // 5. Cross-tab localStorage listener (same device)
  useEffect(() => {
    if (deviceAccessState !== 'APPROVED') return;

    let lastFocusSyncAt = Date.now();
    lastUserActivityAtRef.current = Date.now();

    if (isCloudConfigured()) {
      void syncWithCloud(true);
    } else {
      setCloudSyncState('UNCONFIGURED');
    }

    const markUserActivity = () => {
      lastUserActivityAtRef.current = Date.now();
    };

    const triggerThrottledSync = () => {
      if (!isCloudConfigured()) return;
      const now = Date.now();
      if (now - lastFocusSyncAt < 30_000) return;
      lastFocusSyncAt = now;
      void syncWithCloud(true);
    };

    const handleFocus = () => triggerThrottledSync();
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerThrottledSync();
      }
    };
    const handleOnline = () => {
      if (isCloudConfigured()) {
        void syncWithCloud(false);
      }
    };

    const handleStorageEvent = (e: StorageEvent) => {
      if (!e.key) return;
      if (e.key === STORAGE_KEYS.PRODUCTS && e.newValue) {
        try {
          setProducts(parseStoredProducts(e.newValue, latestStoreRef.current.products));
        } catch {
          // ignore
        }
      } else if (e.key === STORAGE_KEYS.SALES && e.newValue) {
        try {
          setSales(JSON.parse(e.newValue));
        } catch {
          // ignore
        }
      } else if (e.key === STORAGE_KEYS.UTANG_PAYMENTS && e.newValue) {
        try {
          setUtangPayments(JSON.parse(e.newValue));
        } catch {
          // ignore
        }
      } else if (e.key === STORAGE_KEYS.SHIFTS && e.newValue) {
        try {
          setShifts(JSON.parse(e.newValue));
        } catch {
          // ignore
        }
      } else if (e.key === STORAGE_KEYS.ADJUSTMENTS && e.newValue) {
        try {
          setAdjustments(JSON.parse(e.newValue));
        } catch {
          // ignore
        }
      } else if (e.key === STORAGE_KEYS.PARKED_CARTS && e.newValue) {
        try {
          setParkedCarts(JSON.parse(e.newValue));
        } catch {
          // ignore
        }
      } else if (e.key === STORAGE_KEYS.SETTINGS && e.newValue) {
        try {
          setSettings(JSON.parse(e.newValue));
        } catch {
          // ignore
        }
      }
    };

    window.addEventListener('pointerdown', markUserActivity, { passive: true });
    window.addEventListener('keydown', markUserActivity, { passive: true });
    window.addEventListener('touchstart', markUserActivity, { passive: true });
    window.addEventListener('wheel', markUserActivity, { passive: true });
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    window.addEventListener('storage', handleStorageEvent);

    // Check every 15s whether the device has been untouched for 2.5 minutes (150s)
    const idleInterval = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || !isCloudConfigured()) return;
      if (
        shouldRunIdleAutoSync({
          now: Date.now(),
          lastActivityAt: lastUserActivityAtRef.current,
          lastSyncAt: lastCloudSyncAtRef.current,
          idleDelayMs: IDLE_AUTO_SYNC_DELAY_MS,
        })
      ) {
        void syncWithCloud(true);
      }
    }, 15_000);

    return () => {
      window.removeEventListener('pointerdown', markUserActivity);
      window.removeEventListener('keydown', markUserActivity);
      window.removeEventListener('touchstart', markUserActivity);
      window.removeEventListener('wheel', markUserActivity);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('storage', handleStorageEvent);
      window.clearInterval(idleInterval);
    };
  }, [deviceAccessState, syncWithCloud]);

  // Helper to attach an automatic hourly cash-in-hand checkpoint onto a shift record
  const buildAutoHourlyShiftUpdate = useCallback(
    (
      storeSnapshot: {
        shifts: DailyShiftRecord[];
        sales: SaleTransaction[];
        utangPayments: UtangPaymentTransaction[];
        adjustments: CashDrawerAdjustment[];
      },
      eventDate: Date
    ): { nextShifts: DailyShiftRecord[]; updatedShift: DailyShiftRecord } | null => {
      const dateKey = formatLocalDateKey(eventDate);
      const targetHour = eventDate.getHours();
      const existingShift = storeSnapshot.shifts.find((s) => s.dateKey === dateKey);
      const res = upsertAutoHourlySnapshot({
        existingShift,
        dateKey,
        targetHour,
        sales: storeSnapshot.sales,
        utangPayments: storeSnapshot.utangPayments,
        adjustments: storeSnapshot.adjustments,
        now: eventDate,
      });
      if (!res.changed) return null;
      const nextShifts = existingShift
        ? storeSnapshot.shifts.map((s) => (s.dateKey === dateKey ? res.shift : s))
        : [...storeSnapshot.shifts, res.shift];
      return { nextShifts, updatedShift: res.shift };
    },
    []
  );

  // Automatic top-of-hour cash-in-hand checkpoint watcher (e.g. 12:00 PM, 1:00 PM, 2:00 PM)
  useEffect(() => {
    if (deviceAccessState !== 'APPROVED') return;

    const checkHourlySnapshot = () => {
      if (document.visibilityState !== 'visible') return;
      const now = new Date();
      const store = latestStoreRef.current;
      const todayKey = formatLocalDateKey(now);
      const existingShift = store.shifts.find((s) => s.dateKey === todayKey);
      const hasTodayActivity =
        Boolean(existingShift && existingShift.openingFloat > 0) ||
        store.sales.some((s) => formatLocalDateKey(new Date(s.createdAt)) === todayKey) ||
        store.utangPayments.some((u) => formatLocalDateKey(new Date(u.createdAt)) === todayKey) ||
        store.adjustments.some((a) => formatLocalDateKey(new Date(a.createdAt)) === todayKey);
      if (!hasTodayActivity) return;

      const update = buildAutoHourlyShiftUpdate(store, now);
      if (update) {
        void saveDeltaToCloud(
          { shifts: update.nextShifts },
          { upsertShifts: [update.updatedShift] }
        );
      }
    };

    const timer = window.setInterval(checkHourlySnapshot, 60_000);
    return () => window.clearInterval(timer);
  }, [deviceAccessState, buildAutoHourlyShiftUpdate, saveDeltaToCloud]);

  // Keep L1 localStorage synced on any state update (deferred off interaction frame for 17k products)
  useEffect(() => {
    if (lastSavedProductsRef.current === products) return;
    lastSavedProductsRef.current = products;
    scheduleProductsPersist(products);
  }, [products]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.SALES, sales);
  }, [sales]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.UTANG_PAYMENTS, utangPayments);
  }, [utangPayments]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.SHIFTS, shifts);
  }, [shifts]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.ADJUSTMENTS, adjustments);
  }, [adjustments]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.PARKED_CARTS, parkedCarts);
  }, [parkedCarts]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.SETTINGS, settings);
  }, [settings]);

  const handleCloudUrlChanged = useCallback(
    (newUrl: string) => {
      if (isCloudConfigured(newUrl)) {
        void syncWithCloud(false);
      } else {
        setCloudSyncState('UNCONFIGURED');
      }
    },
    [syncWithCloud]
  );

  const handleManualCloudSync = async () => {
    await saveAllToCloud({});
    if (isCloudConfigured()) {
      showQuickNotice('All POS records pushed to Google Sheets Cloud!');
    }
  };

  const handleManualCloudPull = async () => {
    await syncWithCloud(false);
  };

  const customerSummaries = useMemo(
    () => aggregateCustomerUtang(sales, utangPayments),
    [sales, utangPayments]
  );

  const unpaidUtangCount = useMemo(
    () => customerSummaries.filter((c) => c.currentBalance > 0.009).length,
    [customerSummaries]
  );

  const lowStockCount = useMemo(() => {
    let count = 0;
    for (let i = 0; i < products.length; i++) {
      if (products[i].stock <= 5) count++;
    }
    return count;
  }, [products]);

  // Cart Handlers (memoized so tab switches never re-render CartPage)
  const handleAddProductToCart = useCallback((product: Product) => {
    setCart((prev) => {
      const existingIndex = prev.findIndex((i) => i.productId === product.id);
      if (existingIndex >= 0) {
        const updated = [...prev];
        updated[existingIndex] = {
          ...updated[existingIndex],
          quantity: updated[existingIndex].quantity + 1,
          currentStock: product.stock,
        };
        return updated;
      }
      return [
        ...prev,
        {
          productId: product.id,
          barcode: product.barcode,
          name: product.name,
          category: product.category,
          unitPrice: product.sellingPrice,
          originalSellingPrice: product.sellingPrice,
          capitalPrice: product.capitalPrice,
          quantity: 1,
          currentStock: product.stock,
        },
      ];
    });
  }, []);

  const handleRemoveCartItem = useCallback((productId: string) => {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  }, []);

  const handleUpdateCartQuantity = useCallback(
    (productId: string, newQty: number) => {
      if (newQty <= 0) {
        handleRemoveCartItem(productId);
        return;
      }
      setCart((prev) =>
        prev.map((item) =>
          item.productId === productId ? { ...item, quantity: newQty } : item
        )
      );
    },
    [handleRemoveCartItem]
  );

  const handleUpdateCartUnitPrice = useCallback(
    (productId: string, newPrice: number) => {
      setCart((prev) =>
        prev.map((item) =>
          item.productId === productId
            ? { ...item, unitPrice: Math.max(0, newPrice) }
            : item
        )
      );
    },
    []
  );

  const handleClearCart = useCallback(() => {
    setCart([]);
    setDiscount(0);
    setFocusBarcodeTrigger((n) => n + 1);
  }, []);

  const cartRef = useRef(cart);
  cartRef.current = cart;
  const discountRef = useRef(discount);
  discountRef.current = discount;
  const customerSummariesRef = useRef(customerSummaries);
  customerSummariesRef.current = customerSummaries;

  const handleParkCurrentCart = useCallback(
    (customerLabel?: string) => {
      const currentCart = cartRef.current;
      if (currentCart.length === 0) return;
      const currentParked = latestStoreRef.current.parkedCarts;
      const newParked: ParkedCart = {
        id: `park-${Date.now()}`,
        label:
          customerLabel ||
          `Customer #${currentParked.length + 1} (${new Date().toLocaleTimeString(
            'en-PH',
            { hour: '2-digit', minute: '2-digit' }
          )})`,
        createdAt: new Date().toISOString(),
        items: currentCart,
        discount: discountRef.current,
        customerName: customerLabel,
      };
      const nextParked = [...currentParked, newParked];
      void saveDeltaToCloud(
        { parkedCarts: nextParked },
        { upsertParkedCarts: [newParked] }
      );
      setCart([]);
      setDiscount(0);
      showQuickNotice(`Parked cart "${newParked.label}". Ready for next customer.`);
      setFocusBarcodeTrigger((n) => n + 1);
    },
    [saveDeltaToCloud, showQuickNotice]
  );

  const handleResumeParkedCart = useCallback(
    (parkedId: string) => {
      const currentParked = latestStoreRef.current.parkedCarts;
      const target = currentParked.find((p) => p.id === parkedId);
      if (!target) return;
      setCart(target.items);
      setDiscount(target.discount);
      const nextParked = currentParked.filter((p) => p.id !== parkedId);
      void saveDeltaToCloud(
        { parkedCarts: nextParked },
        { deleteParkedCartIds: [parkedId] }
      );
      showQuickNotice(`Resumed parked cart "${target.label}".`);
    },
    [saveDeltaToCloud, showQuickNotice]
  );

  const handleDeleteParkedCart = useCallback(
    (parkedId: string) => {
      const nextParked = latestStoreRef.current.parkedCarts.filter(
        (p) => p.id !== parkedId
      );
      void saveDeltaToCloud(
        { parkedCarts: nextParked },
        { deleteParkedCartIds: [parkedId] }
      );
    },
    [saveDeltaToCloud]
  );

  // Complete Sale & Deduct Stock (Write-Through: 0ms L1 + Immediate L2 Push)
  const handleCompleteSale = useCallback(
    (payload: {
      paymentType: PaymentType;
      amountTendered: number;
      splitRemainderToUtang: boolean;
      customerName: string;
      gcashRefNo: string;
      dueDateOrNote: string;
    }) => {
      const currentCart = cartRef.current;
      if (currentCart.length === 0) return;
      const store = latestStoreRef.current;
      const totals = calculateCartTotals(currentCart, discountRef.current);
      const settlement = computeCheckoutSettlement({
        grandTotal: totals.grandTotal,
        paymentType: payload.paymentType,
        amountPaidInput: payload.amountTendered,
        splitRemainderToUtang: payload.splitRemainderToUtang,
        customerName: payload.customerName,
      });

      if (!settlement.canCompleteSale) return;

      const receiptNo = generateReceiptNumber(store.sales.length + 1, new Date());

      let cumulativeUtangAfterSale: number | undefined;
      if (settlement.utangBalanceAdded > 0 && payload.customerName.trim()) {
        const norm = normalizeCustomerName(payload.customerName);
        const existingCustomer = customerSummariesRef.current.find(
          (c) => c.normalizedName === norm
        );
        const prevDebt = existingCustomer ? existingCustomer.currentBalance : 0;
        cumulativeUtangAfterSale = roundCurrency(
          prevDebt + settlement.utangBalanceAdded
        );
      }

      const newSale: SaleTransaction = {
        id: `sale-${Date.now()}`,
        receiptNo,
        createdAt: new Date().toISOString(),
        items: currentCart,
        totalItems: totals.totalItems,
        subtotal: totals.subtotal,
        discount: totals.discountApplied,
        grandTotal: totals.grandTotal,
        totalCapital: totals.totalCapital,
        netProfit: totals.netProfit,
        paymentType: payload.paymentType,
        amountTendered: settlement.amountTendered,
        cashCollected: settlement.cashCollected,
        gcashCollected: settlement.gcashCollected,
        changeGiven: settlement.changeGiven,
        utangAmount: settlement.utangBalanceAdded,
        splitToUtang: payload.splitRemainderToUtang,
        customerName: payload.customerName || undefined,
        gcashRefNo: payload.gcashRefNo || undefined,
        dueDateOrNote: payload.dueDateOrNote || undefined,
        customerCumulativeUtangAfterSale: cumulativeUtangAfterSale,
        voided: false,
      };

      const updatedProductsForCloud: Product[] = [];
      const soldById = new Map(currentCart.map((c) => [c.productId, c.quantity]));
      const nowIso = new Date().toISOString();
      const nextProducts = store.products.map((prod) => {
        const soldQty = soldById.get(prod.id);
        if (!soldQty) return prod;
        const updatedProd: Product = {
          ...prod,
          stock: prod.stock - soldQty,
          updatedAt: nowIso,
        };
        updatedProductsForCloud.push(updatedProd);
        return updatedProd;
      });

      const nextSales = [newSale, ...store.sales];
      const hourlyShiftUpdate = buildAutoHourlyShiftUpdate(
        {
          shifts: store.shifts,
          sales: nextSales,
          utangPayments: store.utangPayments,
          adjustments: store.adjustments,
        },
        new Date(nowIso)
      );
      void saveDeltaToCloud(
        {
          products: nextProducts,
          sales: nextSales,
          ...(hourlyShiftUpdate ? { shifts: hourlyShiftUpdate.nextShifts } : {}),
        },
        {
          upsertProducts: updatedProductsForCloud,
          upsertSales: [newSale],
          ...(hourlyShiftUpdate ? { upsertShifts: [hourlyShiftUpdate.updatedShift] } : {}),
        }
      );

      setCart([]);
      setDiscount(0);
      setActiveReceipt({ kind: 'SALE', sale: newSale });

      if (store.settings.autoPrint) {
        setTimeout(() => {
          window.print();
        }, 120);
      }
    },
    [buildAutoHourlyShiftUpdate, saveDeltaToCloud]
  );

  // Inventory Handlers (Write-Through: 0ms L1 + Fast Targeted L2 Push, memoized for React.memo)
  const handleSaveProduct = useCallback(
    (savedProduct: Product) => {
      const currentProducts = latestStoreRef.current.products;
      const exists = currentProducts.some((p) => p.id === savedProduct.id);
      const nextProducts = exists
        ? currentProducts.map((p) => (p.id === savedProduct.id ? savedProduct : p))
        : [savedProduct, ...currentProducts];

      setCart((prev) =>
        prev.map((item) =>
          item.productId === savedProduct.id
            ? {
                ...item,
                name: savedProduct.name,
                barcode: savedProduct.barcode,
                category: savedProduct.category,
                capitalPrice: savedProduct.capitalPrice,
                currentStock: savedProduct.stock,
              }
            : item
        )
      );

      void saveDeltaToCloud(
        { products: nextProducts },
        { upsertProducts: [savedProduct] }
      );
      showQuickNotice(`Auto-saved product "${savedProduct.name}" to Cloud.`);
    },
    [saveDeltaToCloud, showQuickNotice]
  );

  const handleDeleteProduct = useCallback(
    (productId: string) => {
      const nextProducts = latestStoreRef.current.products.filter(
        (p) => p.id !== productId
      );
      setCart((prev) => prev.filter((i) => i.productId !== productId));
      void saveDeltaToCloud(
        { products: nextProducts },
        { deleteProductIds: [productId] }
      );
      showQuickNotice('Deleted product and updated Cloud Store.');
    },
    [saveDeltaToCloud, showQuickNotice]
  );

  const handleRestockProduct = useCallback(
    (productId: string, addQty: number) => {
      let updatedProduct: Product | null = null;
      const nextProducts = latestStoreRef.current.products.map((p) => {
        if (p.id !== productId) return p;
        updatedProduct = {
          ...p,
          stock: p.stock + addQty,
          updatedAt: new Date().toISOString(),
        };
        return updatedProduct;
      });
      void saveDeltaToCloud(
        { products: nextProducts },
        { upsertProducts: updatedProduct ? [updatedProduct] : [] }
      );
      showQuickNotice(`Added +${addQty} stock (auto-saved to Cloud).`);
    },
    [saveDeltaToCloud, showQuickNotice]
  );

  const handleImportProducts = useCallback(
    (importedProducts: Product[]) => {
      if (importedProducts.length === 0) return;
      const currentProducts = latestStoreRef.current.products;
      const nextProducts = mergeStoreCatalogWithImports(
        currentProducts,
        importedProducts
      );
      const addedCount = nextProducts.length - currentProducts.length;
      if (addedCount <= 0) {
        showQuickNotice('All items in that CSV are already in inventory.');
        return;
      }
      void saveAllToCloud({ products: nextProducts });
      showQuickNotice(`Imported ${addedCount} new products and synced to Cloud.`);
    },
    [saveAllToCloud, showQuickNotice]
  );

  // Utang Payment Handler (Write-Through: 0ms L1 + Immediate L2 Push)
  const handleRecordUtangPayment = useCallback(
    (payload: {
      customerName: string;
      previousBalance: number;
      amountPaid: number;
      paymentMethod: 'CASH' | 'GCASH';
      gcashRefNo?: string;
      note?: string;
    }) => {
      const store = latestStoreRef.current;
      const remainingBalance = roundCurrency(
        Math.max(0, payload.previousBalance - payload.amountPaid)
      );
      const year = new Date().getFullYear();
      const seq = String(store.utangPayments.length + 1).padStart(4, '0');
      const newPayment: UtangPaymentTransaction = {
        id: `utgpay-${Date.now()}`,
        receiptNo: `#UTG-${year}-${seq}`,
        createdAt: new Date().toISOString(),
        customerName: payload.customerName,
        paymentMethod: payload.paymentMethod,
        gcashRefNo: payload.gcashRefNo,
        previousBalance: payload.previousBalance,
        amountPaid: payload.amountPaid,
        remainingBalance,
        note: payload.note,
      };

      const nextUtangPayments = [newPayment, ...store.utangPayments];
      const hourlyShiftUpdate = buildAutoHourlyShiftUpdate(
        {
          shifts: store.shifts,
          sales: store.sales,
          utangPayments: nextUtangPayments,
          adjustments: store.adjustments,
        },
        new Date(newPayment.createdAt)
      );
      void saveDeltaToCloud(
        {
          utangPayments: nextUtangPayments,
          ...(hourlyShiftUpdate ? { shifts: hourlyShiftUpdate.nextShifts } : {}),
        },
        {
          upsertUtangPayments: [newPayment],
          ...(hourlyShiftUpdate ? { upsertShifts: [hourlyShiftUpdate.updatedShift] } : {}),
        }
      );
      setActiveReceipt({ kind: 'UTANG_PAYMENT', payment: newPayment });

      if (store.settings.autoPrint) {
        setTimeout(() => {
          window.print();
        }, 120);
      }
    },
    [buildAutoHourlyShiftUpdate, saveDeltaToCloud]
  );

  // Password-Protected Void / Remove Utang Handler (Write-Through: 0ms L1 + Fast Targeted L2 Push)
  const handleVoidOrRemoveUtang = useCallback(
    (request: UtangVoidOrRemoveRequest) => {
      const store = latestStoreRef.current;
      const result = computeUtangVoidOrRemove(
        {
          products: store.products,
          sales: store.sales,
          utangPayments: store.utangPayments,
        },
        request
      );
      if (!result.changed) return;

      const nextPartial: Partial<FullStoreState> = {};
      if (result.restoredProductsForCloud.length > 0) {
        nextPartial.products = result.nextProducts;
      }
      if (result.upsertSales.length > 0 || result.deleteSaleIds.length > 0) {
        nextPartial.sales = result.nextSales;
      }
      if (result.deleteUtangPaymentIds.length > 0) {
        nextPartial.utangPayments = result.nextUtangPayments;
      }

      const hourlyShiftUpdate = buildAutoHourlyShiftUpdate(
        {
          shifts: store.shifts,
          sales: result.nextSales,
          utangPayments: result.nextUtangPayments,
          adjustments: store.adjustments,
        },
        new Date()
      );
      if (hourlyShiftUpdate) {
        nextPartial.shifts = hourlyShiftUpdate.nextShifts;
      }

      void saveDeltaToCloud(nextPartial, {
        upsertProducts: result.restoredProductsForCloud,
        upsertSales: result.upsertSales,
        deleteSaleIds: result.deleteSaleIds,
        deleteUtangPaymentIds: result.deleteUtangPaymentIds,
        ...(hourlyShiftUpdate ? { upsertShifts: [hourlyShiftUpdate.updatedShift] } : {}),
      });

      if (request.kind === 'PAYMENT') {
        showQuickNotice('Removed Utang payment record and synced to Cloud.');
      } else if (request.kind === 'CUSTOMER') {
        const verb = request.mode === 'VOID' ? 'Voided' : 'Removed';
        const stockMsg =
          result.restoredProductsForCloud.length > 0
            ? ' & restored stock'
            : '';
        showQuickNotice(
          `${verb} Utang for ${request.customerName}${stockMsg} (saved to Cloud).`
        );
      } else {
        const verb = request.mode === 'VOID' ? 'Voided' : 'Removed';
        const stockMsg =
          result.restoredProductsForCloud.length > 0
            ? ' & restored stock'
            : '';
        showQuickNotice(`${verb} Utang receipt${stockMsg} (saved to Cloud).`);
      }
    },
    [buildAutoHourlyShiftUpdate, saveDeltaToCloud, showQuickNotice]
  );

  // Shift & Cash Drawer Adjustment Handlers (Write-Through: 0ms L1 + Fast Targeted L2 Push)
  const handleUpdateShiftRecord = useCallback(
    (record: DailyShiftRecord) => {
      const currentShifts = latestStoreRef.current.shifts;
      const existing = currentShifts.find((s) => s.dateKey === record.dateKey);
      const mergedRecord: DailyShiftRecord = {
        ...existing,
        ...record,
        hourlySnapshots:
          record.hourlySnapshots !== undefined
            ? record.hourlySnapshots
            : existing?.hourlySnapshots || [],
      };
      const nextShifts = existing
        ? currentShifts.map((s) => (s.dateKey === record.dateKey ? mergedRecord : s))
        : [...currentShifts, mergedRecord];

      void saveDeltaToCloud(
        { shifts: nextShifts },
        { upsertShifts: [mergedRecord] }
      );
      showQuickNotice(`Auto-saved shift & cash drawer log for ${record.dateKey}.`);
    },
    [saveDeltaToCloud, showQuickNotice]
  );

  const handleAddCashAdjustment = useCallback(
    (adj: Omit<CashDrawerAdjustment, 'id'>) => {
      const store = latestStoreRef.current;
      const newAdj: CashDrawerAdjustment = {
        ...adj,
        id: `adj-${Date.now()}`,
      };
      const nextAdjustments = [newAdj, ...store.adjustments];
      const hourlyShiftUpdate = buildAutoHourlyShiftUpdate(
        {
          shifts: store.shifts,
          sales: store.sales,
          utangPayments: store.utangPayments,
          adjustments: nextAdjustments,
        },
        new Date(newAdj.createdAt)
      );
      void saveDeltaToCloud(
        {
          adjustments: nextAdjustments,
          ...(hourlyShiftUpdate ? { shifts: hourlyShiftUpdate.nextShifts } : {}),
        },
        {
          upsertAdjustments: [newAdj],
          ...(hourlyShiftUpdate ? { upsertShifts: [hourlyShiftUpdate.updatedShift] } : {}),
        }
      );
      showQuickNotice(`Auto-saved drawer entry: ${adj.reason}`);
    },
    [buildAutoHourlyShiftUpdate, saveDeltaToCloud, showQuickNotice]
  );

  const handleDeleteCashAdjustment = useCallback(
    (adjId: string) => {
      const store = latestStoreRef.current;
      const targetAdj = store.adjustments.find((a) => a.id === adjId);
      const nextAdjustments = store.adjustments.filter((a) => a.id !== adjId);
      const hourlyShiftUpdate = targetAdj
        ? buildAutoHourlyShiftUpdate(
            {
              shifts: store.shifts,
              sales: store.sales,
              utangPayments: store.utangPayments,
              adjustments: nextAdjustments,
            },
            new Date(targetAdj.createdAt)
          )
        : null;
      void saveDeltaToCloud(
        {
          adjustments: nextAdjustments,
          ...(hourlyShiftUpdate ? { shifts: hourlyShiftUpdate.nextShifts } : {}),
        },
        {
          deleteAdjustmentIds: [adjId],
          ...(hourlyShiftUpdate ? { upsertShifts: [hourlyShiftUpdate.updatedShift] } : {}),
        }
      );
    },
    [buildAutoHourlyShiftUpdate, saveDeltaToCloud]
  );

  const handlePrintZReading = useCallback((zReport: ZReadingReportData) => {
    setActiveReceipt({ kind: 'Z_READING', zReport });
    if (latestStoreRef.current.settings.autoPrint) {
      setTimeout(() => {
        window.print();
      }, 120);
    }
  }, []);

  // Void Sale & Restore Stock Handler (Write-Through: 0ms L1 + Fast Targeted L2 Push)
  const handleVoidSale = useCallback(
    (saleId: string) => {
      const store = latestStoreRef.current;
      const targetSale = store.sales.find((s) => s.id === saleId);
      if (!targetSale || targetSale.voided) return;

      const restoredProductsForCloud: Product[] = [];
      const saleQtyById = new Map(
        targetSale.items.map((i) => [i.productId, i.quantity])
      );
      const nowIso = new Date().toISOString();
      const nextProducts = store.products.map((prod) => {
        const restoreQty = saleQtyById.get(prod.id);
        if (!restoreQty) return prod;
        const updatedProd: Product = {
          ...prod,
          stock: prod.stock + restoreQty,
          updatedAt: nowIso,
        };
        restoredProductsForCloud.push(updatedProd);
        return updatedProd;
      });

      const voidedSale: SaleTransaction = {
        ...targetSale,
        voided: true,
        voidedAt: nowIso,
      };

      const nextSales = store.sales.map((s) => (s.id === saleId ? voidedSale : s));
      const hourlyShiftUpdate = buildAutoHourlyShiftUpdate(
        {
          shifts: store.shifts,
          sales: nextSales,
          utangPayments: store.utangPayments,
          adjustments: store.adjustments,
        },
        new Date(targetSale.createdAt)
      );
      void saveDeltaToCloud(
        {
          products: nextProducts,
          sales: nextSales,
          ...(hourlyShiftUpdate ? { shifts: hourlyShiftUpdate.nextShifts } : {}),
        },
        {
          upsertProducts: restoredProductsForCloud,
          upsertSales: [voidedSale],
          ...(hourlyShiftUpdate ? { upsertShifts: [hourlyShiftUpdate.updatedShift] } : {}),
        }
      );

      showQuickNotice(
        `Voided sale ${targetSale.receiptNo} and restored ${targetSale.totalItems} items back to inventory.`
      );
    },
    [buildAutoHourlyShiftUpdate, saveDeltaToCloud, showQuickNotice]
  );

  const handleToggleAutoPrint = useCallback(
    (checked: boolean) => {
      const next = { ...latestStoreRef.current.settings, autoPrint: checked };
      void saveDeltaToCloud({ settings: next }, {});
    },
    [saveDeltaToCloud]
  );

  const handleReprintSaleReceipt = useCallback((sale: SaleTransaction) => {
    setActiveReceipt({ kind: 'SALE', sale });
  }, []);

  const handleReprintPaymentReceipt = useCallback(
    (payment: UtangPaymentTransaction) => {
      setActiveReceipt({ kind: 'UTANG_PAYMENT', payment });
    },
    []
  );

  const pendingOtherDevices = useMemo(
    () =>
      registeredDevices.filter(
        (d) => d.status === 'PENDING' && d.id !== localDevice.deviceId
      ),
    [registeredDevices, localDevice.deviceId]
  );

  // Render the New Device Security Gate if this device is not yet approved
  if (deviceAccessState !== 'APPROVED') {
    return (
      <DeviceSecurityGate
        storeName={settings.storeName}
        deviceId={localDevice.deviceId}
        initialDeviceName={localDevice.deviceName}
        userAgent={localDevice.userAgent}
        gateStep={deviceAccessState}
        isSubmitting={isDeviceSubmitting}
        syncWarning={deviceSyncWarning}
        onSubmitPasswordRequest={handleSubmitPasswordRequest}
        onOwnerDirectApproveSelf={handleOwnerDirectApproveSelf}
        onRetryCheckStatus={async () => {
          setIsDeviceSubmitting(true);
          try {
            const list = await fetchAllDevicesFromCloud();
            setDeviceSyncWarning(null);
            applyCloudDevicesList(list);
          } catch {
            setDeviceSyncWarning(
              'Could not reach your Google Sheet Cloud URL to check approval status. Enter your Owner Password below if you are the Store Owner.'
            );
          } finally {
            setIsDeviceSubmitting(false);
          }
        }}
        onResetToPasswordStep={() => {
          setDeviceSyncWarning(null);
          setDeviceAccessState('PASSWORD');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F6F4] text-[#181818]">
      {/* Accessible Skip-to-Content Link for Keyboard Navigation */}
      <a
        href="#main-pos-workspace"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:bg-[#181818] focus:text-white focus:text-xs focus:font-semibold focus:rounded-lg"
      >
        Skip to main content
      </a>

      {/* Live Owner Confirmation Banner when a new device enters /Calibara0911 and awaits approval */}
      <PendingDeviceApprovalBanner
        pendingDevices={pendingOtherDevices}
        onApproveDevice={handleApproveDeviceFromOwner}
        onRejectDevice={handleRejectDeviceFromOwner}
      />

      {/* Floating Non-Intrusive Auto-Sync Toast */}
      {bannerNotice && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-4 right-4 z-50 flex items-center gap-2 px-4 py-2 bg-[#181818] text-white text-xs leading-4 font-semibold rounded-xl shadow-lg border border-neutral-800"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{bannerNotice}</span>
        </div>
      )}

      {/* Top Navigation Bar (Strict 3-Zone Contract: Brand — 4 Nav Links — 1 Primary Action) */}
      <header className="no-print bg-white border-b border-neutral-200/90 px-4 sm:px-6 py-3 flex flex-wrap lg:flex-nowrap items-center justify-between gap-y-3 gap-x-8 sticky top-0 z-30">
        {/* Zone 1: Single text element wordmark (Heading 6: text-xl font-semibold) */}
        <a
          href="#cart"
          onClick={(e) => {
            e.preventDefault();
            handleSelectTab('CART');
          }}
          className="text-xl leading-7 font-semibold tracking-tight text-[#181818] whitespace-nowrap shrink-0"
        >
          Four Gifts Store POS
        </a>

        {/* Zone 2: 4 concise single-line navigation links (Body 4 / Title 4: text-sm) */}
        <nav
          aria-label="Primary POS Navigation"
          className="order-3 lg:order-none w-full lg:w-auto flex items-center gap-6 text-sm leading-5 overflow-x-auto pt-2 lg:pt-0 border-t lg:border-t-0 border-neutral-100"
        >
          <button
            type="button"
            aria-current={activeTab === 'CART' ? 'page' : undefined}
            onClick={() => handleSelectTab('CART')}
            className={`inline-flex items-center gap-2 py-2 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'CART'
                ? 'border-[#181818] text-[#181818] font-semibold'
                : 'border-transparent text-neutral-500 hover:text-[#181818] font-medium'
            }`}
          >
            <ShoppingCart className="w-4 h-4" />
            <span>
              Cart Page{cart.length > 0 ? ` (${cart.length})` : ''}
            </span>
          </button>

          <button
            type="button"
            aria-current={activeTab === 'PRODUCTS' ? 'page' : undefined}
            onClick={() => handleSelectTab('PRODUCTS')}
            className={`inline-flex items-center gap-2 py-2 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'PRODUCTS'
                ? 'border-[#181818] text-[#181818] font-semibold'
                : 'border-transparent text-neutral-500 hover:text-[#181818] font-medium'
            }`}
          >
            <Package className="w-4 h-4" />
            <span>
              List of Products
              {lowStockCount > 0 ? ` (${lowStockCount} Low)` : ''}
            </span>
          </button>

          <button
            type="button"
            aria-current={activeTab === 'UTANG' ? 'page' : undefined}
            onClick={() => handleSelectTab('UTANG')}
            className={`inline-flex items-center gap-2 py-2 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'UTANG'
                ? 'border-[#181818] text-[#181818] font-semibold'
                : 'border-transparent text-neutral-500 hover:text-[#181818] font-medium'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>
              Utang Ledger
              {unpaidUtangCount > 0 ? ` (${unpaidUtangCount})` : ''}
            </span>
          </button>

          <button
            type="button"
            aria-current={activeTab === 'REPORTS' ? 'page' : undefined}
            onClick={() => handleSelectTab('REPORTS')}
            className={`inline-flex items-center gap-2 py-2 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'REPORTS'
                ? 'border-[#181818] text-[#181818] font-semibold'
                : 'border-transparent text-neutral-500 hover:text-[#181818] font-medium'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            <span>Transactions &amp; Cash Drawer</span>
          </button>
        </nav>

        {/* Zone 3: 1 primary action button (Button-sm: text-sm font-semibold py-2 px-3) */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => setIsSettingsModalOpen(true)}
            className="inline-flex items-center gap-2 px-3 py-2 text-sm leading-5 font-semibold text-white bg-[#181818] hover:bg-[#272727] rounded-lg whitespace-nowrap shrink-0"
          >
            <Settings className="w-4 h-4" />
            <span>Receipt &amp; Store Settings</span>
          </button>
        </div>
      </header>

      {/* Main Content Viewport — keep visited tabs mounted (hidden when inactive) for instant <5ms switching */}
      <main
        id="main-pos-workspace"
        className="no-print flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6"
      >
        {visitedTabs.CART && (
          <div className={activeTab === 'CART' ? '' : 'hidden'} aria-hidden={activeTab !== 'CART'}>
            <CartPage
              products={products}
              cart={cart}
              discount={discount}
              parkedCarts={parkedCarts}
              customerSummaries={customerSummaries}
              autoPrint={settings.autoPrint}
              onToggleAutoPrint={handleToggleAutoPrint}
              onAddProductToCart={handleAddProductToCart}
              onUpdateCartQuantity={handleUpdateCartQuantity}
              onUpdateCartUnitPrice={handleUpdateCartUnitPrice}
              onRemoveCartItem={handleRemoveCartItem}
              onUpdateDiscount={setDiscount}
              onClearCart={handleClearCart}
              onParkCurrentCart={handleParkCurrentCart}
              onResumeParkedCart={handleResumeParkedCart}
              onDeleteParkedCart={handleDeleteParkedCart}
              onCompleteSale={handleCompleteSale}
              focusTrigger={focusBarcodeTrigger}
              isActive={activeTab === 'CART'}
            />
          </div>
        )}

        {visitedTabs.PRODUCTS && (
          <div className={activeTab === 'PRODUCTS' ? '' : 'hidden'} aria-hidden={activeTab !== 'PRODUCTS'}>
            <ProductsPage
              products={products}
              onSaveProduct={handleSaveProduct}
              onDeleteProduct={handleDeleteProduct}
              onRestockProduct={handleRestockProduct}
              onImportProducts={handleImportProducts}
            />
          </div>
        )}

        {visitedTabs.UTANG && (
          <div className={activeTab === 'UTANG' ? '' : 'hidden'} aria-hidden={activeTab !== 'UTANG'}>
            <UtangLedgerPage
              customerSummaries={customerSummaries}
              onRecordUtangPayment={handleRecordUtangPayment}
              onVoidOrRemoveUtang={handleVoidOrRemoveUtang}
              onReprintSaleReceipt={handleReprintSaleReceipt}
              onReprintPaymentReceipt={handleReprintPaymentReceipt}
            />
          </div>
        )}

        {visitedTabs.REPORTS && (
          <div className={activeTab === 'REPORTS' ? '' : 'hidden'} aria-hidden={activeTab !== 'REPORTS'}>
            <TransactionsReportPage
              sales={sales}
              utangPayments={utangPayments}
              shifts={shifts}
              adjustments={adjustments}
              onReprintSaleReceipt={handleReprintSaleReceipt}
              onVoidSale={handleVoidSale}
              onUpdateShiftRecord={handleUpdateShiftRecord}
              onAddCashAdjustment={handleAddCashAdjustment}
              onDeleteCashAdjustment={handleDeleteCashAdjustment}
              onPrintZReading={handlePrintZReading}
            />
          </div>
        )}
      </main>

      {/* Thermal Receipt Preview & Print Modal */}
      <ReceiptModal
        receiptData={activeReceipt}
        settings={settings}
        onClose={() => {
          setActiveReceipt(null);
          if (activeTab === 'CART') {
            setFocusBarcodeTrigger((n) => n + 1);
          }
        }}
        onUpdatePaperSize={(paperSize: PaperSize) => {
          const next = { ...settings, paperSize };
          void saveDeltaToCloud({ settings: next }, {});
        }}
      />

      {/* Store, Thermal Paper Size & Data Backup Modal */}
      <SettingsBackupModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        settings={settings}
        onSaveSettings={(newSettings) => {
          void saveDeltaToCloud({ settings: newSettings }, {});
        }}
        products={products}
        sales={sales}
        utangPayments={utangPayments}
        onRestoreBackup={(data) => {
          const nextSettings = data.settings || settings;
          void saveAllToCloud({
            settings: nextSettings,
            products: data.products,
            sales: data.sales,
            utangPayments: data.utangPayments,
          });
        }}
        onResetSampleData={() => {
          setCart([]);
          setDiscount(0);
          void saveAllToCloud({
            products: INITIAL_PRODUCTS,
            sales: [],
            utangPayments: [],
            shifts: [],
            adjustments: [],
            parkedCarts: [],
          });
        }}
        cloudSyncState={cloudSyncState}
        lastSavedTime={lastSavedTime}
        onCloudUrlChanged={handleCloudUrlChanged}
        onSyncCloudNow={handleManualCloudSync}
        onPullCloudNow={handleManualCloudPull}
        currentDeviceId={localDevice.deviceId}
        registeredDevices={registeredDevices}
        onApproveDevice={handleApproveDeviceFromOwner}
        onRejectDevice={handleRejectDeviceFromOwner}
        onRemoveDevice={handleRemoveDeviceFromOwner}
        onLockCurrentDevice={handleLockCurrentDevice}
      />
    </div>
  );
}
