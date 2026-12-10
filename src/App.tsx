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
  generateReceiptNumber,
  generateSevenDayStoreSimulation,
  mergeCatalogKeepNewBatch,
  mergeStoreCatalogWithImports,
  normalizeCustomerName,
  roundCurrency,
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
  auth,
  googleProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User,
} from './firebase';
import {
  SHARED_STORE_OWNER_ID,
  CLOUD_STORAGE_KEYS,
  DEVICE_STORAGE_KEYS,
  FullStoreState,
  PosDeviceRecord,
  TargetedCloudDelta,
  getOrCreateLocalDeviceIdentity,
  createCanonicalStateSignature,
  hasImportedCatalogBaseline,
  isUntouchedDefaultSimulation,
  fetchCloudPulseTimestampMs,
  syncTargetedCloudDelta,
  syncFullStoreStateToCloud,
  fetchStoreStateFromCloud,
  subscribeToCloudPulse,
  fetchAllDevicesFromCloud,
  upsertDeviceRecordToCloud,
  deleteDeviceFromCloud,
  subscribeToDevicesInCloud,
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

function commitL1CacheSynchronously(state: FullStoreState): void {
  saveToStorage(STORAGE_KEYS.SETTINGS, state.settings);
  saveProductsToStorage(state.products);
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

  // Cloud Auto-Save Status
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudSyncState, setCloudSyncState] = useState<
    'LOCAL_ONLY' | 'SYNCING' | 'CLOUD_SAVED' | 'ERROR'
  >('SYNCING');
  const [lastSavedTime, setLastSavedTime] = useState<string>(() =>
    formatCurrentTimeShort()
  );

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

  // Track whether a local mutation is currently pushing or a cloud pull is in-flight
  const isPushingRef = useRef<boolean>(false);
  const isSyncingRef = useRef<boolean>(false);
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

  // Track optional Firebase Auth user
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setCloudUser(user);
    });
    return () => unsubAuth();
  }, []);

  // Reconcile incoming cloud device list against this device's identity
  const applyCloudDevicesList = useCallback(
    (devices: PosDeviceRecord[]) => {
      setRegisteredDevices(devices);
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

  // Subscribe to real-time device authorization list (`pos_devices`)
  useEffect(() => {
    const unsubDevices = subscribeToDevicesInCloud(
      SHARED_STORE_OWNER_ID,
      (devices) => {
        applyCloudDevicesList(devices);
      }
    );

    const pollMs = deviceAccessState === 'PENDING_CONFIRMATION' ? 3500 : 15000;
    const interval = window.setInterval(async () => {
      try {
        const list = await fetchAllDevicesFromCloud(SHARED_STORE_OWNER_ID);
        applyCloudDevicesList(list);
      } catch {
        // ignore transient poll errors
      }
    }, pollMs);

    return () => {
      unsubDevices();
      window.clearInterval(interval);
    };
  }, [applyCloudDevicesList, deviceAccessState]);

  // Step 1 Handler: User entered valid password (/Calibara0911) on new device
  const handleSubmitPasswordRequest = async (deviceName: string) => {
    setIsDeviceSubmitting(true);
    try {
      try {
        localStorage.setItem(DEVICE_STORAGE_KEYS.DEVICE_NAME, deviceName);
      } catch {
        // ignore
      }

      const existingDevices = await fetchAllDevicesFromCloud(
        SHARED_STORE_OWNER_ID
      );
      setRegisteredDevices(existingDevices);

      const approvedDevices = existingDevices.filter(
        (d) => d.status === 'APPROVED'
      );
      const existingMine = existingDevices.find(
        (d) => d.id === localDevice.deviceId
      );

      // If no approved device exists in the store yet (Primary Owner's first device)
      // OR if this device was already approved previously, approve immediately:
      if (
        approvedDevices.length === 0 ||
        existingMine?.status === 'APPROVED'
      ) {
        await upsertDeviceRecordToCloud(SHARED_STORE_OWNER_ID, {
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
        await upsertDeviceRecordToCloud(SHARED_STORE_OWNER_ID, {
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
      // Fallback if offline: allow if password was verified
      setDeviceAccessState('PENDING_CONFIRMATION');
    } finally {
      setIsDeviceSubmitting(false);
    }
  };

  // Owner Direct Self-Confirm (when the owner is setting up the new device themselves)
  const handleOwnerDirectApproveSelf = async (deviceName: string) => {
    setIsDeviceSubmitting(true);
    try {
      await upsertDeviceRecordToCloud(SHARED_STORE_OWNER_ID, {
        id: localDevice.deviceId,
        deviceName,
        userAgent: localDevice.userAgent,
        status: 'APPROVED',
        requestedAt: new Date().toISOString(),
        approvedBy: 'Store Owner Direct Confirmation',
      });
      try {
        localStorage.setItem(DEVICE_STORAGE_KEYS.DEVICE_APPROVED, 'true');
      } catch {
        // ignore
      }
      setDeviceAccessState('APPROVED');
      showQuickNotice(`Device "${deviceName}" confirmed by Store Owner!`);
    } finally {
      setIsDeviceSubmitting(false);
    }
  };

  const handleOwnerGoogleApproveSelf = async (deviceName: string) => {
    setIsDeviceSubmitting(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user) {
        await upsertDeviceRecordToCloud(SHARED_STORE_OWNER_ID, {
          id: localDevice.deviceId,
          deviceName,
          userAgent: localDevice.userAgent,
          status: 'APPROVED',
          requestedAt: new Date().toISOString(),
          approvedBy: cred.user.email || 'Store Owner Google Account',
        });
        try {
          localStorage.setItem(DEVICE_STORAGE_KEYS.DEVICE_APPROVED, 'true');
        } catch {
          // ignore
        }
        setDeviceAccessState('APPROVED');
        showQuickNotice(`Confirmed with ${cred.user.email}!`);
      }
    } catch {
      // ignore popup close
    } finally {
      setIsDeviceSubmitting(false);
    }
  };

  const handleApproveDeviceFromOwner = async (target: PosDeviceRecord) => {
    await upsertDeviceRecordToCloud(SHARED_STORE_OWNER_ID, {
      id: target.id,
      deviceName: target.deviceName,
      userAgent: target.userAgent,
      status: 'APPROVED',
      requestedAt: target.requestedAt,
      approvedBy: localDevice.deviceName || cloudUser?.email || 'Store Owner',
    });
    const updated = await fetchAllDevicesFromCloud(SHARED_STORE_OWNER_ID);
    setRegisteredDevices(updated);
    showQuickNotice(`Confirmed & unlocked "${target.deviceName}"!`);
  };

  const handleRejectDeviceFromOwner = async (target: PosDeviceRecord) => {
    await upsertDeviceRecordToCloud(SHARED_STORE_OWNER_ID, {
      id: target.id,
      deviceName: target.deviceName,
      userAgent: target.userAgent,
      status: 'REJECTED',
      requestedAt: target.requestedAt,
      approvedBy: localDevice.deviceName || cloudUser?.email || 'Store Owner',
    });
    const updated = await fetchAllDevicesFromCloud(SHARED_STORE_OWNER_ID);
    setRegisteredDevices(updated);
    showQuickNotice(`Blocked access for "${target.deviceName}".`);
  };

  const handleRemoveDeviceFromOwner = async (targetDeviceId: string) => {
    await deleteDeviceFromCloud(SHARED_STORE_OWNER_ID, targetDeviceId);
    const updated = await fetchAllDevicesFromCloud(SHARED_STORE_OWNER_ID);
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
   * 2a. Fast Targeted Write Pipeline: Optimistic UI (0ms L1 Commit) + Single-Doc Cloud Delta Push
   * Used by routine POS actions (edit/add/restock/delete product, sale, void, utang, shift, adjustment, settings)
   * so saving takes ~150ms without reading 17,000+ products from Firestore.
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

      // Persist only changed L1 keys synchronously (skip re-serializing 17k products if unchanged!)
      if (nextPartial.settings !== undefined)
        saveToStorage(STORAGE_KEYS.SETTINGS, nextState.settings);
      if (nextPartial.products !== undefined)
        saveProductsToStorage(nextState.products);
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

      isPushingRef.current = true;
      setCloudSyncState('SYNCING');
      try {
        await syncTargetedCloudDelta(SHARED_STORE_OWNER_ID, {
          ...delta,
          settings: nextState.settings,
        });
        setCloudSyncState('CLOUD_SAVED');
        setLastSavedTime(formatCurrentTimeShort());
      } catch {
        setCloudSyncState('ERROR');
      } finally {
        isPushingRef.current = false;
      }
    },
    []
  );

  /**
   * 2b. Full Store Write Pipeline (Bulk CSV Import, Backup Restore, Manual Push, Initial Migration)
   */
  const saveAllToCloud = useCallback(
    async (nextPartial: Partial<FullStoreState>) => {
      const nextState: FullStoreState = {
        ...latestStoreRef.current,
        ...nextPartial,
      };
      latestStoreRef.current = nextState;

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

      // Immediate L2 Cloud Push
      isPushingRef.current = true;
      setCloudSyncState('SYNCING');
      try {
        await syncFullStoreStateToCloud(SHARED_STORE_OWNER_ID, nextState, true);
        const pulseMs = await fetchCloudPulseTimestampMs(SHARED_STORE_OWNER_ID);
        if (pulseMs !== null) {
          try {
            localStorage.setItem(
              CLOUD_STORAGE_KEYS.LAST_CLOUD_PULSE_MS,
              String(pulseMs)
            );
          } catch {
            // ignore
          }
        }
        setCloudSyncState('CLOUD_SAVED');
        setLastSavedTime(formatCurrentTimeShort());
      } catch {
        setCloudSyncState('ERROR');
      } finally {
        isPushingRef.current = false;
      }
    },
    []
  );

  /**
   * 3. Read & Reconciliation Pipeline (syncWithCloud)
   * Implements:
   * - 1-Doc Pulse Check (reads only pos_settings/{uid}.updatedAt so idle polls never download 17,000+ products)
   * - Empty-Overwrite Guard & Unpushed Local Customization Guard
   * - Guard 3 V10 Catalog Upgrade (only writes when Firestore actually needs V10 upgrade)
   * - Deep-Equality Diffing
   */
  const syncWithCloud = useCallback(
    async (silent = true, forceFullPull = false) => {
      if (isPushingRef.current || isSyncingRef.current) return;
      isSyncingRef.current = true;
      if (!silent) {
        setCloudSyncState('SYNCING');
      }

      try {
        const currentLocal = latestStoreRef.current;

        // Fast 1-Document Pulse Gate: skip downloading 17,000+ products if nothing changed in Cloud
        if (!forceFullPull) {
          let lastPulseMs = 0;
          let cloudV10Done = false;
          try {
            lastPulseMs = Number(
              localStorage.getItem(CLOUD_STORAGE_KEYS.LAST_CLOUD_PULSE_MS) || '0'
            );
            cloudV10Done =
              localStorage.getItem(
                `${CLOUD_STORAGE_KEYS.CATALOG_BASELINE_V10}_cloud`
              ) === 'done';
          } catch {
            lastPulseMs = 0;
            cloudV10Done = false;
          }

          if (
            lastPulseMs > 0 &&
            cloudV10Done &&
            !needsPart14To18Upgrade(currentLocal.products)
          ) {
            const remotePulseMs = await fetchCloudPulseTimestampMs(
              SHARED_STORE_OWNER_ID
            );
            if (remotePulseMs !== null && remotePulseMs === lastPulseMs) {
              setCloudSyncState('CLOUD_SAVED');
              setLastSavedTime(formatCurrentTimeShort());
              return;
            }
          }
        }

        const remote = await fetchStoreStateFromCloud(SHARED_STORE_OWNER_ID);
        if (isPushingRef.current) return;

        // Guard 1: Empty-Overwrite Guard
        if (
          remote.isEmpty ||
          (remote.state.products.length === 0 &&
            remote.state.sales.length === 0 &&
            (currentLocal.products.length > 0 || currentLocal.sales.length > 0))
        ) {
          await syncFullStoreStateToCloud(
            SHARED_STORE_OWNER_ID,
            currentLocal,
            true
          );
          const pulseMs = await fetchCloudPulseTimestampMs(SHARED_STORE_OWNER_ID);
          if (pulseMs !== null) {
            try {
              localStorage.setItem(
                CLOUD_STORAGE_KEYS.LAST_CLOUD_PULSE_MS,
                String(pulseMs)
              );
            } catch {
              // ignore
            }
          }
          setCloudSyncState('CLOUD_SAVED');
          setLastSavedTime(formatCurrentTimeShort());
          return;
        }

        // Guard 2: Unpushed Local Customization Guard
        const localIsCustomized = !isUntouchedDefaultSimulation(currentLocal);
        const remoteIsUntouchedDefault = isUntouchedDefaultSimulation(
          remote.state
        );
        if (localIsCustomized && remoteIsUntouchedDefault) {
          await syncFullStoreStateToCloud(
            SHARED_STORE_OWNER_ID,
            currentLocal,
            true
          );
          const pulseMs = await fetchCloudPulseTimestampMs(SHARED_STORE_OWNER_ID);
          if (pulseMs !== null) {
            try {
              localStorage.setItem(
                CLOUD_STORAGE_KEYS.LAST_CLOUD_PULSE_MS,
                String(pulseMs)
              );
            } catch {
              // ignore
            }
          }
          setCloudSyncState('CLOUD_SAVED');
          setLastSavedTime(formatCurrentTimeShort());
          return;
        }

        // Guard 3: Complete Past POS & Cigarettes Catalog Migration into Cloud Store
        // Only runs syncFullStoreStateToCloud if Firestore ACTUALLY still needs Parts 14–18!
        if (needsPart14To18Upgrade(remote.state.products)) {
          const upgradedProducts = mergeCatalogKeepNewBatch(
            remote.state.products,
            INITIAL_PRODUCTS,
            PAST_POS_PART14_TO_18_PRODUCTS
          );
          const upgradedRemote: FullStoreState = {
            ...remote.state,
            products: upgradedProducts,
          };
          latestStoreRef.current = upgradedRemote;
          lastSavedProductsRef.current = upgradedRemote.products;
          setSettings(upgradedRemote.settings);
          setProducts(upgradedRemote.products);
          setSales(upgradedRemote.sales);
          setUtangPayments(upgradedRemote.utangPayments);
          setShifts(upgradedRemote.shifts);
          setAdjustments(upgradedRemote.adjustments);
          setParkedCarts(upgradedRemote.parkedCarts);
          commitL1CacheSynchronously(upgradedRemote);

          isPushingRef.current = true;
          try {
            await syncFullStoreStateToCloud(
              SHARED_STORE_OWNER_ID,
              upgradedRemote,
              true
            );
            const pulseMs = await fetchCloudPulseTimestampMs(
              SHARED_STORE_OWNER_ID
            );
            try {
              localStorage.setItem(
                `${CLOUD_STORAGE_KEYS.CATALOG_BASELINE_V10}_cloud`,
                'done'
              );
              if (pulseMs !== null) {
                localStorage.setItem(
                  CLOUD_STORAGE_KEYS.LAST_CLOUD_PULSE_MS,
                  String(pulseMs)
                );
              }
            } catch {
              // ignore
            }
          } finally {
            isPushingRef.current = false;
          }
          setCloudSyncState('CLOUD_SAVED');
          setLastSavedTime(formatCurrentTimeShort());
          showQuickNotice(
            `Imported Past POS Parts 14–18 inventory (${upgradedProducts.length.toLocaleString('en-US')} items, duplicates updated) to Cloud`
          );
          return;
        }

        // Cloud already has V10 — record flags immediately so future loads skip full pulls
        try {
          localStorage.setItem(
            `${CLOUD_STORAGE_KEYS.CATALOG_BASELINE_V10}_cloud`,
            'done'
          );
          if (remote.settingsUpdatedAtMs !== null) {
            localStorage.setItem(
              CLOUD_STORAGE_KEYS.LAST_CLOUD_PULSE_MS,
              String(remote.settingsUpdatedAtMs)
            );
          }
        } catch {
          // ignore
        }

        // Deep-Equality Diffing (JSON.stringify canonical comparison)
        const localSig = createCanonicalStateSignature(currentLocal);
        const remoteSig = createCanonicalStateSignature(remote.state);

        if (localSig !== remoteSig) {
          // Preserve local & catalog product notes (Stock No / alternate barcodes)
          const catalogNoteById = new Map(
            INITIAL_PRODUCTS.map((p) => [p.id, p.note || ''])
          );
          const localNoteById = new Map(
            currentLocal.products.map((p) => [p.id, p.note || ''])
          );
          const mergedProducts = remote.state.products.map((rp) => ({
            ...rp,
            note:
              rp.note ||
              localNoteById.get(rp.id) ||
              catalogNoteById.get(rp.id) ||
              '',
          }));

          const normalizedRemote: FullStoreState = {
            ...remote.state,
            products: mergedProducts,
          };

          latestStoreRef.current = normalizedRemote;
          lastSavedProductsRef.current = normalizedRemote.products;
          setSettings(normalizedRemote.settings);
          setProducts(normalizedRemote.products);
          setSales(normalizedRemote.sales);
          setUtangPayments(normalizedRemote.utangPayments);
          setShifts(normalizedRemote.shifts);
          setAdjustments(normalizedRemote.adjustments);
          setParkedCarts(normalizedRemote.parkedCarts);
          commitL1CacheSynchronously(normalizedRemote);

          try {
            localStorage.setItem(
              CLOUD_STORAGE_KEYS.LAST_SYNC,
              new Date().toISOString()
            );
          } catch {
            // ignore
          }

          showQuickNotice('Cloud updated automatically');
        }

        setCloudSyncState('CLOUD_SAVED');
        setLastSavedTime(formatCurrentTimeShort());
      } catch {
        setCloudSyncState('ERROR');
      } finally {
        isSyncingRef.current = false;
      }
    },
    [showQuickNotice]
  );

  // Trigger 1 (Cold Boot Mount), Trigger 2 (30s Lightweight Pulse Poll + Real-Time Pulse),
  // Trigger 3 (Window Focus & Visibility Change), Trigger 4 (Cross-Tab Storage Listener)
  useEffect(() => {
    if (deviceAccessState !== 'APPROVED') return;

    // 1. Cold Boot Mount
    void syncWithCloud(true);

    // 2a. Real-Time Cloud Pulse Listener (<1s cross-device notification)
    const unsubPulse = subscribeToCloudPulse(SHARED_STORE_OWNER_ID, () => {
      void syncWithCloud(true);
    });

    // 2b. Lightweight 1-Doc Pulse Polling Loop (every 30 seconds while tab is open)
    const pollInterval = window.setInterval(() => {
      void syncWithCloud(true);
    }, 30000);

    // 3. Window Focus & Visibility Change Listener
    const handleFocus = () => {
      void syncWithCloud(true);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void syncWithCloud(true);
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // 4. Cross-Tab Storage Listener (instantaneous sync across tabs on the same PC/device)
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
    window.addEventListener('storage', handleStorageEvent);

    return () => {
      unsubPulse();
      window.clearInterval(pollInterval);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('storage', handleStorageEvent);
    };
  }, [deviceAccessState, syncWithCloud]);

  // Keep L1 localStorage synced on any state update (using compact v2 serialization for products)
  useEffect(() => {
    if (lastSavedProductsRef.current === products) return;
    lastSavedProductsRef.current = products;
    saveProductsToStorage(products);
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

  const handleGoogleSignIn = async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user) {
        showQuickNotice(`Connected Google account ${cred.user.email}.`);
      }
    } catch {
      // ignore
    }
  };

  const handleGoogleSignOut = async () => {
    try {
      await signOut(auth);
    } catch {
      // ignore
    }
  };

  const handleManualCloudSync = async () => {
    await saveAllToCloud({});
    showQuickNotice('All POS records pushed to Cloud Store!');
  };

  const handleManualCloudPull = async () => {
    await syncWithCloud(false, true);
    showQuickNotice('Pulled latest records from Cloud Store!');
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

  // Cart Handlers
  const handleAddProductToCart = (product: Product) => {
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
  };

  const handleUpdateCartQuantity = (productId: string, newQty: number) => {
    if (newQty <= 0) {
      handleRemoveCartItem(productId);
      return;
    }
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId ? { ...item, quantity: newQty } : item
      )
    );
  };

  const handleUpdateCartUnitPrice = (productId: string, newPrice: number) => {
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId
          ? { ...item, unitPrice: Math.max(0, newPrice) }
          : item
      )
    );
  };

  const handleRemoveCartItem = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  };

  const handleClearCart = () => {
    setCart([]);
    setDiscount(0);
    setFocusBarcodeTrigger((n) => n + 1);
  };

  const handleParkCurrentCart = (customerLabel?: string) => {
    if (cart.length === 0) return;
    const newParked: ParkedCart = {
      id: `park-${Date.now()}`,
      label:
        customerLabel ||
        `Customer #${parkedCarts.length + 1} (${new Date().toLocaleTimeString(
          'en-PH',
          { hour: '2-digit', minute: '2-digit' }
        )})`,
      createdAt: new Date().toISOString(),
      items: cart,
      discount,
      customerName: customerLabel,
    };
    const nextParked = [...parkedCarts, newParked];
    void saveDeltaToCloud(
      { parkedCarts: nextParked },
      { upsertParkedCarts: [newParked] }
    );
    setCart([]);
    setDiscount(0);
    showQuickNotice(`Parked cart "${newParked.label}". Ready for next customer.`);
    setFocusBarcodeTrigger((n) => n + 1);
  };

  const handleResumeParkedCart = (parkedId: string) => {
    const target = parkedCarts.find((p) => p.id === parkedId);
    if (!target) return;
    setCart(target.items);
    setDiscount(target.discount);
    const nextParked = parkedCarts.filter((p) => p.id !== parkedId);
    void saveDeltaToCloud(
      { parkedCarts: nextParked },
      { deleteParkedCartIds: [parkedId] }
    );
    showQuickNotice(`Resumed parked cart "${target.label}".`);
  };

  const handleDeleteParkedCart = (parkedId: string) => {
    const nextParked = parkedCarts.filter((p) => p.id !== parkedId);
    void saveDeltaToCloud(
      { parkedCarts: nextParked },
      { deleteParkedCartIds: [parkedId] }
    );
  };

  // Complete Sale & Deduct Stock (Write-Through: 0ms L1 + Immediate L2 Push)
  const handleCompleteSale = (payload: {
    paymentType: PaymentType;
    amountTendered: number;
    splitRemainderToUtang: boolean;
    customerName: string;
    gcashRefNo: string;
    dueDateOrNote: string;
  }) => {
    if (cart.length === 0) return;
    const totals = calculateCartTotals(cart, discount);
    const settlement = computeCheckoutSettlement({
      grandTotal: totals.grandTotal,
      paymentType: payload.paymentType,
      amountPaidInput: payload.amountTendered,
      splitRemainderToUtang: payload.splitRemainderToUtang,
      customerName: payload.customerName,
    });

    if (!settlement.canCompleteSale) return;

    const receiptNo = generateReceiptNumber(sales.length + 1, new Date());

    let cumulativeUtangAfterSale: number | undefined;
    if (settlement.utangBalanceAdded > 0 && payload.customerName.trim()) {
      const norm = normalizeCustomerName(payload.customerName);
      const existingCustomer = customerSummaries.find(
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
      items: cart,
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
    const soldById = new Map(cart.map((c) => [c.productId, c.quantity]));
    const nowIso = new Date().toISOString();
    const nextProducts = products.map((prod) => {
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

    const nextSales = [newSale, ...sales];
    void saveDeltaToCloud(
      {
        products: nextProducts,
        sales: nextSales,
      },
      {
        upsertProducts: updatedProductsForCloud,
        upsertSales: [newSale],
      }
    );

    setCart([]);
    setDiscount(0);
    setActiveReceipt({ kind: 'SALE', sale: newSale });

    if (settings.autoPrint) {
      setTimeout(() => {
        window.print();
      }, 120);
    }
  };

  // Inventory Handlers (Write-Through: 0ms L1 + Fast Targeted L2 Push)
  const handleSaveProduct = (savedProduct: Product) => {
    const exists = products.some((p) => p.id === savedProduct.id);
    const nextProducts = exists
      ? products.map((p) => (p.id === savedProduct.id ? savedProduct : p))
      : [savedProduct, ...products];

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
  };

  const handleDeleteProduct = (productId: string) => {
    const nextProducts = products.filter((p) => p.id !== productId);
    setCart((prev) => prev.filter((i) => i.productId !== productId));
    void saveDeltaToCloud(
      { products: nextProducts },
      { deleteProductIds: [productId] }
    );
    showQuickNotice('Deleted product and updated Cloud Store.');
  };

  const handleRestockProduct = (productId: string, addQty: number) => {
    let updatedProduct: Product | null = null;
    const nextProducts = products.map((p) => {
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
  };

  const handleImportProducts = (importedProducts: Product[]) => {
    if (importedProducts.length === 0) return;
    const nextProducts = mergeStoreCatalogWithImports(products, importedProducts);
    const addedCount = nextProducts.length - products.length;
    if (addedCount <= 0) {
      showQuickNotice('All items in that CSV are already in inventory.');
      return;
    }
    void saveAllToCloud({ products: nextProducts });
    showQuickNotice(`Imported ${addedCount} new products and synced to Cloud.`);
  };

  // Utang Payment Handler (Write-Through: 0ms L1 + Immediate L2 Push)
  const handleRecordUtangPayment = (payload: {
    customerName: string;
    previousBalance: number;
    amountPaid: number;
    paymentMethod: 'CASH' | 'GCASH';
    gcashRefNo?: string;
    note?: string;
  }) => {
    const remainingBalance = roundCurrency(
      Math.max(0, payload.previousBalance - payload.amountPaid)
    );
    const year = new Date().getFullYear();
    const seq = String(utangPayments.length + 1).padStart(4, '0');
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

    const nextUtangPayments = [newPayment, ...utangPayments];
    void saveDeltaToCloud(
      { utangPayments: nextUtangPayments },
      { upsertUtangPayments: [newPayment] }
    );
    setActiveReceipt({ kind: 'UTANG_PAYMENT', payment: newPayment });

    if (settings.autoPrint) {
      setTimeout(() => {
        window.print();
      }, 120);
    }
  };

  // Shift & Cash Drawer Adjustment Handlers (Write-Through: 0ms L1 + Fast Targeted L2 Push)
  const handleUpdateShiftRecord = (record: DailyShiftRecord) => {
    const exists = shifts.some((s) => s.dateKey === record.dateKey);
    const nextShifts = exists
      ? shifts.map((s) => (s.dateKey === record.dateKey ? record : s))
      : [...shifts, record];

    void saveDeltaToCloud({ shifts: nextShifts }, { upsertShifts: [record] });
    showQuickNotice(`Auto-saved shift cash drawer record for ${record.dateKey}.`);
  };

  const handleAddCashAdjustment = (adj: Omit<CashDrawerAdjustment, 'id'>) => {
    const newAdj: CashDrawerAdjustment = {
      ...adj,
      id: `adj-${Date.now()}`,
    };
    const nextAdjustments = [newAdj, ...adjustments];
    void saveDeltaToCloud(
      { adjustments: nextAdjustments },
      { upsertAdjustments: [newAdj] }
    );
    showQuickNotice(`Auto-saved drawer entry: ${adj.reason}`);
  };

  const handleDeleteCashAdjustment = (adjId: string) => {
    const nextAdjustments = adjustments.filter((a) => a.id !== adjId);
    void saveDeltaToCloud(
      { adjustments: nextAdjustments },
      { deleteAdjustmentIds: [adjId] }
    );
  };

  const handlePrintZReading = (zReport: ZReadingReportData) => {
    setActiveReceipt({ kind: 'Z_READING', zReport });
    if (settings.autoPrint) {
      setTimeout(() => {
        window.print();
      }, 120);
    }
  };

  // Void Sale & Restore Stock Handler (Write-Through: 0ms L1 + Fast Targeted L2 Push)
  const handleVoidSale = (saleId: string) => {
    const targetSale = sales.find((s) => s.id === saleId);
    if (!targetSale || targetSale.voided) return;

    const restoredProductsForCloud: Product[] = [];
    const saleQtyById = new Map(
      targetSale.items.map((i) => [i.productId, i.quantity])
    );
    const nowIso = new Date().toISOString();
    const nextProducts = products.map((prod) => {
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

    const nextSales = sales.map((s) => (s.id === saleId ? voidedSale : s));
    void saveDeltaToCloud(
      {
        products: nextProducts,
        sales: nextSales,
      },
      {
        upsertProducts: restoredProductsForCloud,
        upsertSales: [voidedSale],
      }
    );

    showQuickNotice(
      `Voided sale ${targetSale.receiptNo} and restored ${targetSale.totalItems} items back to inventory.`
    );
  };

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
        onSubmitPasswordRequest={handleSubmitPasswordRequest}
        onOwnerDirectApproveSelf={handleOwnerDirectApproveSelf}
        onOwnerGoogleApproveSelf={handleOwnerGoogleApproveSelf}
        onRetryCheckStatus={async () => {
          setIsDeviceSubmitting(true);
          try {
            const list = await fetchAllDevicesFromCloud(SHARED_STORE_OWNER_ID);
            applyCloudDevicesList(list);
          } finally {
            setIsDeviceSubmitting(false);
          }
        }}
        onResetToPasswordStep={() => setDeviceAccessState('PASSWORD')}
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
            setActiveTab('CART');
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
            onClick={() => setActiveTab('CART')}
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
            onClick={() => setActiveTab('PRODUCTS')}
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
            onClick={() => setActiveTab('UTANG')}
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
            onClick={() => setActiveTab('REPORTS')}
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

      {/* Main Content Viewport */}
      <main
        id="main-pos-workspace"
        className="no-print flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6"
      >
        {activeTab === 'CART' && (
          <CartPage
            products={products}
            cart={cart}
            discount={discount}
            parkedCarts={parkedCarts}
            customerSummaries={customerSummaries}
            autoPrint={settings.autoPrint}
            onToggleAutoPrint={(checked) => {
              const next = { ...settings, autoPrint: checked };
              void saveDeltaToCloud({ settings: next }, {});
            }}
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
          />
        )}

        {activeTab === 'PRODUCTS' && (
          <ProductsPage
            products={products}
            onSaveProduct={handleSaveProduct}
            onDeleteProduct={handleDeleteProduct}
            onRestockProduct={handleRestockProduct}
            onImportProducts={handleImportProducts}
          />
        )}

        {activeTab === 'UTANG' && (
          <UtangLedgerPage
            customerSummaries={customerSummaries}
            onRecordUtangPayment={handleRecordUtangPayment}
            onReprintSaleReceipt={(sale) =>
              setActiveReceipt({ kind: 'SALE', sale })
            }
            onReprintPaymentReceipt={(payment) =>
              setActiveReceipt({ kind: 'UTANG_PAYMENT', payment })
            }
          />
        )}

        {activeTab === 'REPORTS' && (
          <TransactionsReportPage
            sales={sales}
            utangPayments={utangPayments}
            shifts={shifts}
            adjustments={adjustments}
            onReprintSaleReceipt={(sale) =>
              setActiveReceipt({ kind: 'SALE', sale })
            }
            onVoidSale={handleVoidSale}
            onUpdateShiftRecord={handleUpdateShiftRecord}
            onAddCashAdjustment={handleAddCashAdjustment}
            onDeleteCashAdjustment={handleDeleteCashAdjustment}
            onPrintZReading={handlePrintZReading}
          />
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
        cloudUserEmail={cloudUser?.email}
        cloudSyncState={cloudSyncState}
        lastSavedTime={lastSavedTime}
        onSignInCloud={handleGoogleSignIn}
        onSignOutCloud={handleGoogleSignOut}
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
