import {
  CartItem,
  CashDrawerAdjustment,
  CustomerUtangSummary,
  DailyShiftRecord,
  PaymentType,
  Product,
  SaleTransaction,
  StoreSettings,
  UtangPaymentTransaction,
} from '../types/pos';

import {
  CIGARETTE_CATALOG_PRODUCTS,
  PAST_POS_INVENTORY_PRODUCTS,
} from '../data/pastPosInventory';
import { PAST_POS_PART1_PRODUCTS } from '../data/pastPosInventoryPart1';
import { PAST_POS_PART2_PRODUCTS } from '../data/pastPosInventoryPart2';
import { PAST_POS_PART3_PRODUCTS } from '../data/pastPosInventoryPart3';
import { PAST_POS_PART4_PRODUCTS } from '../data/pastPosInventoryPart4';
import { PAST_POS_PART5_PRODUCTS } from '../data/pastPosInventoryPart5';
import { PAST_POS_PART6_PRODUCTS } from '../data/pastPosInventoryPart6';
import { PAST_POS_PART7_PRODUCTS } from '../data/pastPosInventoryPart7';
import { PAST_POS_PART8_PRODUCTS } from '../data/pastPosInventoryPart8';
import { PAST_POS_PART9_PRODUCTS } from '../data/pastPosInventoryPart9';
import { PAST_POS_PART10_PRODUCTS } from '../data/pastPosInventoryPart10';
import { PAST_POS_PART11_PRODUCTS } from '../data/pastPosInventoryPart11';
import { PAST_POS_PART12_PRODUCTS } from '../data/pastPosInventoryPart12';
import { PAST_POS_PART13_PRODUCTS } from '../data/pastPosInventoryPart13';
import { PAST_POS_PART14_PRODUCTS } from '../data/pastPosInventoryPart14';
import { PAST_POS_PART15_PRODUCTS } from '../data/pastPosInventoryPart15';
import { PAST_POS_PART16_PRODUCTS } from '../data/pastPosInventoryPart16';
import { PAST_POS_PART17_PRODUCTS } from '../data/pastPosInventoryPart17';
import { PAST_POS_PART18_PRODUCTS } from '../data/pastPosInventoryPart18';

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'FOUR GIFTS STORE',
  subtitle: 'J&S Calibara · Groceries, Cigarettes & Everyday Essentials',
  address: 'Poblacion Market Road, Brgy. San Jose',
  contactNumber: '0917-555-0444',
  footerMessage: 'Thank you for shopping at Four Gifts Store!',
  paperSize: '58mm',
  autoPrint: true,
};

/**
 * Deduplicates a list of products in order, keeping the NEWEST (later) entry
 * whenever a duplicate product ID or primary barcode appears.
 */
export function deduplicateCatalogKeepLatest(products: Product[]): Product[] {
  const slots: Array<Product | null> = [];
  const idToIndex = new Map<string, number>();
  const barcodeToIndex = new Map<string, number>();

  for (const prod of products) {
    const idKey = (prod.id || '').trim().toLowerCase();
    const barcodeKey = (prod.barcode || '').trim().toLowerCase();

    if (idKey) {
      const prevIdx = idToIndex.get(idKey);
      if (prevIdx !== undefined && slots[prevIdx]) {
        const prev = slots[prevIdx]!;
        idToIndex.delete(prev.id.trim().toLowerCase());
        const prevBc = (prev.barcode || '').trim().toLowerCase();
        if (prevBc) barcodeToIndex.delete(prevBc);
        slots[prevIdx] = null;
      }
    }

    if (barcodeKey) {
      const prevIdx = barcodeToIndex.get(barcodeKey);
      if (prevIdx !== undefined && slots[prevIdx]) {
        const prev = slots[prevIdx]!;
        idToIndex.delete(prev.id.trim().toLowerCase());
        const prevBc = (prev.barcode || '').trim().toLowerCase();
        if (prevBc) barcodeToIndex.delete(prevBc);
        slots[prevIdx] = null;
      }
    }

    const nextIdx = slots.length;
    slots.push(prod);
    if (idKey) idToIndex.set(idKey, nextIdx);
    if (barcodeKey) barcodeToIndex.set(barcodeKey, nextIdx);
  }

  return slots.filter((item): item is Product => item !== null);
}

export const PAST_POS_PART14_TO_18_PRODUCTS: Product[] = deduplicateCatalogKeepLatest([
  ...PAST_POS_PART14_PRODUCTS,
  ...PAST_POS_PART15_PRODUCTS,
  ...PAST_POS_PART16_PRODUCTS,
  ...PAST_POS_PART17_PRODUCTS,
  ...PAST_POS_PART18_PRODUCTS,
]);

export const INITIAL_PRODUCTS: Product[] = deduplicateCatalogKeepLatest([
  ...CIGARETTE_CATALOG_PRODUCTS,
  ...PAST_POS_INVENTORY_PRODUCTS,
  ...PAST_POS_PART1_PRODUCTS,
  ...PAST_POS_PART2_PRODUCTS,
  ...PAST_POS_PART3_PRODUCTS,
  ...PAST_POS_PART4_PRODUCTS,
  ...PAST_POS_PART5_PRODUCTS,
  ...PAST_POS_PART6_PRODUCTS,
  ...PAST_POS_PART7_PRODUCTS,
  ...PAST_POS_PART8_PRODUCTS,
  ...PAST_POS_PART9_PRODUCTS,
  ...PAST_POS_PART10_PRODUCTS,
  ...PAST_POS_PART11_PRODUCTS,
  ...PAST_POS_PART12_PRODUCTS,
  ...PAST_POS_PART13_PRODUCTS,
  ...PAST_POS_PART14_TO_18_PRODUCTS,
]);

const LEGACY_PLACEHOLDER_IDS = new Set([
  'prod-1001',
  'prod-1002',
  'prod-1003',
  'prod-1004',
  'prod-1005',
  'prod-1006',
]);

export function isCigaretteProduct(
  product: Pick<Product, 'category' | 'name' | 'barcode'>
): boolean {
  const cat = (product.category || '').trim().toLowerCase();
  if (cat === 'cigarettes' || cat === 'cigarette') return true;
  if ((product.barcode || '').toUpperCase().startsWith('CIG-')) return true;
  return /\b(camel|marlboro|winston|mighty|fortune|philip morris|hope|chesterfield|jackpot|marvels|more red|more menthol|lucky strike|cigartte|cigarette)\b/i.test(
    product.name || ''
  );
}

/**
 * Merges existing store products (preserving store-edited prices/stocks like Camel Yellow, Wilkins, Sumo)
 * with imported Past POS Inventory + Cigarette Catalog while dropping untouched legacy dummy placeholders.
 * Pass `{ replaceDuplicatesWithNew: true }` to keep newer imported items whenever a duplicate ID or barcode exists.
 */
export function mergeStoreCatalogWithImports(
  existingProducts: Product[],
  importedCatalog: Product[] = INITIAL_PRODUCTS,
  options?: { replaceDuplicatesWithNew?: boolean }
): Product[] {
  const cleanedExisting = existingProducts.filter((p) => {
    const isUntouchedLegacyDummy =
      LEGACY_PLACEHOLDER_IDS.has(p.id) &&
      Number(p.capitalPrice) === 10 &&
      Number(p.sellingPrice) === 15;
    return !isUntouchedLegacyDummy;
  });

  const normalizedExisting: Product[] = cleanedExisting.map((p) => ({
    ...p,
    category: isCigaretteProduct(p) ? 'Cigarettes' : p.category,
  }));

  if (options?.replaceDuplicatesWithNew) {
    const normalizedImports: Product[] = importedCatalog.map((item) => ({
      ...item,
      category: isCigaretteProduct(item) ? 'Cigarettes' : item.category,
      capitalPrice: 0,
    }));
    return deduplicateCatalogKeepLatest([
      ...normalizedExisting,
      ...normalizedImports,
    ]);
  }

  const merged: Product[] = [...normalizedExisting];
  const seenIds = new Set(merged.map((p) => p.id.toLowerCase()));
  const seenBarcodes = new Set(
    merged
      .map((p) => (p.barcode || '').trim().toLowerCase())
      .filter(Boolean)
  );

  for (const item of importedCatalog) {
    const idKey = item.id.toLowerCase();
    const barcodeKey = (item.barcode || '').trim().toLowerCase();
    if (seenIds.has(idKey) || (barcodeKey && seenBarcodes.has(barcodeKey))) {
      continue;
    }
    seenIds.add(idKey);
    if (barcodeKey) seenBarcodes.add(barcodeKey);
    merged.push({ ...item, capitalPrice: 0 });
  }

  return merged;
}

/**
 * Upgrades an existing live store catalog with the full baseline catalog (preserving unrelated custom items)
 * AND applies a newer import batch where any duplicate ID or barcode keeps the new item.
 */
export function mergeCatalogKeepNewBatch(
  existingProducts: Product[],
  baselineCatalog: Product[] = INITIAL_PRODUCTS,
  newOverrideBatch: Product[] = PAST_POS_PART14_TO_18_PRODUCTS
): Product[] {
  const withBaseline = mergeStoreCatalogWithImports(
    existingProducts,
    baselineCatalog,
    { replaceDuplicatesWithNew: false }
  );
  return mergeStoreCatalogWithImports(withBaseline, newOverrideBatch, {
    replaceDuplicatesWithNew: true,
  });
}

const PHP_NUMBER_FORMAT = new Intl.NumberFormat('en-PH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatPHP(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const isNegative = safe < -0.0001;
  const abs = Math.abs(safe);
  const formatted = PHP_NUMBER_FORMAT.format(abs);
  return isNegative ? `-₱${formatted}` : `₱${formatted}`;
}

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface CartTotals {
  totalItems: number;
  subtotal: number;
  discountApplied: number;
  grandTotal: number;
  totalCapital: number;
  netProfit: number;
}

export function calculateCartTotals(items: CartItem[], rawDiscount: number): CartTotals {
  let totalItems = 0;
  let subtotal = 0;
  let totalCapital = 0;

  for (const item of items) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const price = Math.max(0, Number(item.unitPrice) || 0);
    const cap = Math.max(0, Number(item.capitalPrice) || 0);
    totalItems += qty;
    subtotal += qty * price;
    totalCapital += qty * cap;
  }

  subtotal = roundCurrency(subtotal);
  totalCapital = roundCurrency(totalCapital);
  const cleanDiscount = Math.max(0, Number(rawDiscount) || 0);
  const discountApplied = roundCurrency(Math.min(subtotal, cleanDiscount));
  const grandTotal = roundCurrency(Math.max(0, subtotal - discountApplied));
  const netProfit = roundCurrency(grandTotal - totalCapital);

  return {
    totalItems,
    subtotal,
    discountApplied,
    grandTotal,
    totalCapital,
    netProfit,
  };
}

export interface CheckoutSettlementInput {
  grandTotal: number;
  paymentType: PaymentType;
  amountPaidInput: number;
  splitRemainderToUtang: boolean;
  customerName: string;
}

export interface CheckoutSettlementResult {
  amountTendered: number;
  cashCollected: number;
  gcashCollected: number;
  changeGiven: number;
  utangBalanceAdded: number;
  isShortPayment: boolean;
  requiresCustomerName: boolean;
  canCompleteSale: boolean;
  validationMessage?: string;
}

export function computeCheckoutSettlement(
  input: CheckoutSettlementInput
): CheckoutSettlementResult {
  const grandTotal = roundCurrency(Math.max(0, input.grandTotal));
  const paid = roundCurrency(Math.max(0, Number(input.amountPaidInput) || 0));
  const trimmedCustomer = (input.customerName || '').trim();

  if (grandTotal <= 0) {
    return {
      amountTendered: 0,
      cashCollected: 0,
      gcashCollected: 0,
      changeGiven: 0,
      utangBalanceAdded: 0,
      isShortPayment: false,
      requiresCustomerName: false,
      canCompleteSale: false,
      validationMessage: 'Add at least one item to the cart.',
    };
  }

  if (input.paymentType === 'UTANG') {
    const downpayment = Math.min(grandTotal, paid);
    const utangBalanceAdded = roundCurrency(Math.max(0, grandTotal - downpayment));
    const changeGiven = roundCurrency(Math.max(0, paid - grandTotal));
    const canComplete = trimmedCustomer.length > 0;
    return {
      amountTendered: paid,
      cashCollected: downpayment,
      gcashCollected: 0,
      changeGiven,
      utangBalanceAdded,
      isShortPayment: utangBalanceAdded > 0,
      requiresCustomerName: true,
      canCompleteSale: canComplete,
      validationMessage: canComplete
        ? undefined
        : 'Customer Name is required for Utang transactions.',
    };
  }

  if (input.paymentType === 'CASH') {
    const isShortPayment = paid < grandTotal - 0.001;
    if (!isShortPayment) {
      const changeGiven = roundCurrency(Math.max(0, paid - grandTotal));
      return {
        amountTendered: paid,
        cashCollected: grandTotal,
        gcashCollected: 0,
        changeGiven,
        utangBalanceAdded: 0,
        isShortPayment: false,
        requiresCustomerName: false,
        canCompleteSale: true,
      };
    }

    // Short payment in CASH
    const remainder = roundCurrency(grandTotal - paid);
    if (input.splitRemainderToUtang) {
      const canComplete = trimmedCustomer.length > 0;
      return {
        amountTendered: paid,
        cashCollected: paid,
        gcashCollected: 0,
        changeGiven: 0,
        utangBalanceAdded: remainder,
        isShortPayment: true,
        requiresCustomerName: true,
        canCompleteSale: canComplete,
        validationMessage: canComplete
          ? undefined
          : 'Enter Customer Name to charge the remaining balance to Utang.',
      };
    }

    return {
      amountTendered: paid,
      cashCollected: paid,
      gcashCollected: 0,
      changeGiven: 0,
      utangBalanceAdded: 0,
      isShortPayment: true,
      requiresCustomerName: false,
      canCompleteSale: false,
      validationMessage: `Amount tendered is short by ${formatPHP(remainder)}. Enter full cash or toggle "Put remaining balance on Utang".`,
    };
  }

  // GCASH
  const isShortPayment = paid < grandTotal - 0.001;
  if (!isShortPayment) {
    const changeGiven = roundCurrency(Math.max(0, paid - grandTotal));
    return {
      amountTendered: paid,
      cashCollected: 0,
      gcashCollected: grandTotal,
      changeGiven,
      utangBalanceAdded: 0,
      isShortPayment: false,
      requiresCustomerName: false,
      canCompleteSale: true,
    };
  }

  const remainder = roundCurrency(grandTotal - paid);
  if (input.splitRemainderToUtang) {
    const canComplete = trimmedCustomer.length > 0;
    return {
      amountTendered: paid,
      cashCollected: 0,
      gcashCollected: paid,
      changeGiven: 0,
      utangBalanceAdded: remainder,
      isShortPayment: true,
      requiresCustomerName: true,
      canCompleteSale: canComplete,
      validationMessage: canComplete
        ? undefined
        : 'Enter Customer Name to put the remaining balance on Utang.',
    };
  }

  return {
    amountTendered: paid,
    cashCollected: 0,
    gcashCollected: paid,
    changeGiven: 0,
    utangBalanceAdded: 0,
    isShortPayment: true,
    requiresCustomerName: false,
    canCompleteSale: false,
    validationMessage: `GCash amount is short by ${formatPHP(remainder)}. Toggle "Put remaining balance on Utang" or enter full amount.`,
  };
}

export interface ProfitInfo {
  unitProfit: number;
  marginPercent: number;
  isBelowCapital: boolean;
}

export function calculateProductProfit(
  sellingPrice: number,
  capitalPrice: number
): ProfitInfo {
  const sell = Number(sellingPrice) || 0;
  const cap = Number(capitalPrice) || 0;
  const unitProfit = roundCurrency(sell - cap);
  const marginPercent = sell > 0 ? roundCurrency((unitProfit / sell) * 100) : 0;
  return {
    unitProfit,
    marginPercent,
    isBelowCapital: sell < cap - 0.001,
  };
}

export function findDuplicateBarcode(
  products: Product[],
  barcode: string,
  excludeProductId?: string
): Product | undefined {
  const clean = barcode.trim().toLowerCase();
  if (!clean) return undefined;
  return products.find(
    (p) => p.id !== excludeProductId && p.barcode.trim().toLowerCase() === clean
  );
}

export function generateNextSku(products: Product[]): string {
  let maxNum = 1000;
  for (const p of products) {
    const match = p.barcode.match(/^\d+$/);
    if (match) {
      const n = parseInt(p.barcode, 10);
      if (n > maxNum && n < 999999) {
        maxNum = n;
      }
    }
  }
  return String(maxNum + 1);
}

export function generateReceiptNumber(sequenceNumber: number, date = new Date()): string {
  const year = date.getFullYear();
  const padded = String(Math.max(1, sequenceNumber)).padStart(4, '0');
  return `#FGS-${year}-${padded}`;
}

export function normalizeCustomerName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function aggregateCustomerUtang(
  sales: SaleTransaction[],
  payments: UtangPaymentTransaction[]
): CustomerUtangSummary[] {
  const map = new Map<string, CustomerUtangSummary>();

  for (const sale of sales) {
    if (sale.voided) continue;
    if (sale.utangAmount <= 0 && sale.paymentType !== 'UTANG') continue;
    const rawName = (sale.customerName || 'Walk-in Customer').trim();
    const norm = normalizeCustomerName(rawName);
    if (!norm) continue;

    let entry = map.get(norm);
    if (!entry) {
      entry = {
        customerName: rawName,
        normalizedName: norm,
        totalUtangIssued: 0,
        totalUtangPaid: 0,
        currentBalance: 0,
        lastActivityAt: sale.createdAt,
        dueDateOrNotes: [],
        sales: [],
        payments: [],
      };
      map.set(norm, entry);
    }

    entry.totalUtangIssued = roundCurrency(entry.totalUtangIssued + sale.utangAmount);
    entry.sales.push(sale);
    if (sale.dueDateOrNote && !entry.dueDateOrNotes.includes(sale.dueDateOrNote)) {
      entry.dueDateOrNotes.push(sale.dueDateOrNote);
    }
    if (sale.createdAt > entry.lastActivityAt) {
      entry.lastActivityAt = sale.createdAt;
    }
  }

  for (const pay of payments) {
    const rawName = (pay.customerName || '').trim();
    const norm = normalizeCustomerName(rawName);
    if (!norm) continue;

    let entry = map.get(norm);
    if (!entry) {
      entry = {
        customerName: rawName,
        normalizedName: norm,
        totalUtangIssued: 0,
        totalUtangPaid: 0,
        currentBalance: 0,
        lastActivityAt: pay.createdAt,
        dueDateOrNotes: [],
        sales: [],
        payments: [],
      };
      map.set(norm, entry);
    }

    entry.totalUtangPaid = roundCurrency(entry.totalUtangPaid + pay.amountPaid);
    entry.payments.push(pay);
    if (pay.createdAt > entry.lastActivityAt) {
      entry.lastActivityAt = pay.createdAt;
    }
  }

  const summaries: CustomerUtangSummary[] = [];
  for (const entry of map.values()) {
    entry.currentBalance = roundCurrency(
      Math.max(0, entry.totalUtangIssued - entry.totalUtangPaid)
    );
    entry.sales.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    entry.payments.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    summaries.push(entry);
  }

  summaries.sort((a, b) => {
    if (Math.abs(b.currentBalance - a.currentBalance) > 0.009) {
      return b.currentBalance - a.currentBalance;
    }
    return b.lastActivityAt.localeCompare(a.lastActivityAt);
  });

  return summaries;
}

export interface DailyDrawerMetrics {
  openingFloat: number;
  cashInAdjustments: number;
  expenseOutAdjustments: number;
  netCashFromSalesAndUtang: number;
  expectedCashInDrawer: number;
  actualClosingCashCounted?: number;
  cashVariance?: number;
  cashSalesToday: number;
  cashUtangCollectedToday: number;
  gcashCollectedToday: number;
  gcashSalesToday: number;
  gcashUtangCollectedToday: number;
  newUtangIssuedToday: number;
  realizedNetProfit: number;
  netProfitAfterExpenses: number;
  grossSalesToday: number;
  activeTransactionsCount: number;
  voidedTransactionsCount: number;
}

export function isSameLocalDay(isoDateString: string, targetDateString?: string): boolean {
  if (!targetDateString) return true; // All-time mode if no target date provided
  const d = new Date(isoDateString);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}` === targetDateString;
}

export function getTodayLocalDateString(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function computeDailyDrawerMetrics(
  sales: SaleTransaction[],
  utangPayments: UtangPaymentTransaction[],
  targetDateStr?: string,
  shifts: DailyShiftRecord[] = [],
  adjustments: CashDrawerAdjustment[] = []
): DailyDrawerMetrics {
  let cashSalesToday = 0;
  let gcashSalesToday = 0;
  let newUtangIssuedToday = 0;
  let realizedNetProfit = 0;
  let grossSalesToday = 0;
  let activeTransactionsCount = 0;
  let voidedTransactionsCount = 0;

  for (const sale of sales) {
    if (!isSameLocalDay(sale.createdAt, targetDateStr)) continue;
    if (sale.voided) {
      voidedTransactionsCount += 1;
      continue;
    }
    activeTransactionsCount += 1;
    cashSalesToday += sale.cashCollected;
    gcashSalesToday += sale.gcashCollected;
    newUtangIssuedToday += sale.utangAmount;
    realizedNetProfit += sale.netProfit;
    grossSalesToday += sale.grandTotal;
  }

  let cashUtangCollectedToday = 0;
  let gcashUtangCollectedToday = 0;

  for (const pay of utangPayments) {
    if (!isSameLocalDay(pay.createdAt, targetDateStr)) continue;
    if (pay.paymentMethod === 'CASH') {
      cashUtangCollectedToday += pay.amountPaid;
    } else {
      gcashUtangCollectedToday += pay.amountPaid;
    }
  }

  let cashInAdjustments = 0;
  let expenseOutAdjustments = 0;
  for (const adj of adjustments) {
    if (!isSameLocalDay(adj.createdAt, targetDateStr)) continue;
    if (adj.type === 'CASH_IN') {
      cashInAdjustments += adj.amount;
    } else {
      expenseOutAdjustments += adj.amount;
    }
  }

  let openingFloat = 0;
  let actualClosingCashCounted: number | undefined;
  if (targetDateStr) {
    const shift = shifts.find((s) => s.dateKey === targetDateStr);
    if (shift) {
      openingFloat = roundCurrency(shift.openingFloat);
      if (typeof shift.actualClosingCashCounted === 'number') {
        actualClosingCashCounted = roundCurrency(shift.actualClosingCashCounted);
      }
    }
  }

  cashSalesToday = roundCurrency(cashSalesToday);
  cashUtangCollectedToday = roundCurrency(cashUtangCollectedToday);
  gcashSalesToday = roundCurrency(gcashSalesToday);
  gcashUtangCollectedToday = roundCurrency(gcashUtangCollectedToday);
  cashInAdjustments = roundCurrency(cashInAdjustments);
  expenseOutAdjustments = roundCurrency(expenseOutAdjustments);
  realizedNetProfit = roundCurrency(realizedNetProfit);

  const netCashFromSalesAndUtang = roundCurrency(
    cashSalesToday + cashUtangCollectedToday
  );
  const expectedCashInDrawer = roundCurrency(
    openingFloat +
      netCashFromSalesAndUtang +
      cashInAdjustments -
      expenseOutAdjustments
  );
  const cashVariance =
    typeof actualClosingCashCounted === 'number'
      ? roundCurrency(actualClosingCashCounted - expectedCashInDrawer)
      : undefined;

  return {
    openingFloat,
    cashInAdjustments,
    expenseOutAdjustments,
    netCashFromSalesAndUtang,
    expectedCashInDrawer,
    actualClosingCashCounted,
    cashVariance,
    cashSalesToday,
    cashUtangCollectedToday,
    gcashCollectedToday: roundCurrency(gcashSalesToday + gcashUtangCollectedToday),
    gcashSalesToday,
    gcashUtangCollectedToday,
    newUtangIssuedToday: roundCurrency(newUtangIssuedToday),
    realizedNetProfit,
    netProfitAfterExpenses: roundCurrency(
      realizedNetProfit - expenseOutAdjustments
    ),
    grossSalesToday: roundCurrency(grossSalesToday),
    activeTransactionsCount,
    voidedTransactionsCount,
  };
}

export interface SalesChartBucket {
  key: string;
  label: string;
  shortLabel: string;
  grossSales: number;
  netProfit: number;
  cashCollected: number;
  gcashCollected: number;
  utangIssued: number;
  expensesOut: number;
  transactionsCount: number;
}

export function formatLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function computeDailySalesSeries(
  sales: SaleTransaction[],
  utangPayments: UtangPaymentTransaction[],
  daysCount = 7,
  referenceDate = new Date(),
  adjustments: CashDrawerAdjustment[] = []
): SalesChartBucket[] {
  const count = Math.max(1, daysCount);
  const buckets: SalesChartBucket[] = [];
  const bucketMap = new Map<string, SalesChartBucket>();

  const baseDate = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );

  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(baseDate);
    d.setDate(baseDate.getDate() - i);
    const key = formatLocalDateKey(d);
    const label = d.toLocaleDateString('en-PH', {
      weekday: 'short',
      month: 'short',
      day: '2-digit',
    });
    const shortLabel = d.toLocaleDateString('en-PH', {
      weekday: 'short',
      day: '2-digit',
    });
    const bucket: SalesChartBucket = {
      key,
      label,
      shortLabel: i === 0 ? `Today (${shortLabel})` : shortLabel,
      grossSales: 0,
      netProfit: 0,
      cashCollected: 0,
      gcashCollected: 0,
      utangIssued: 0,
      expensesOut: 0,
      transactionsCount: 0,
    };
    buckets.push(bucket);
    bucketMap.set(key, bucket);
  }

  for (const sale of sales) {
    if (sale.voided) continue;
    const key = formatLocalDateKey(new Date(sale.createdAt));
    const b = bucketMap.get(key);
    if (!b) continue;
    b.grossSales = roundCurrency(b.grossSales + sale.grandTotal);
    b.netProfit = roundCurrency(b.netProfit + sale.netProfit);
    b.cashCollected = roundCurrency(b.cashCollected + sale.cashCollected);
    b.gcashCollected = roundCurrency(b.gcashCollected + sale.gcashCollected);
    b.utangIssued = roundCurrency(b.utangIssued + sale.utangAmount);
    b.transactionsCount += 1;
  }

  for (const pay of utangPayments) {
    const key = formatLocalDateKey(new Date(pay.createdAt));
    const b = bucketMap.get(key);
    if (!b) continue;
    if (pay.paymentMethod === 'CASH') {
      b.cashCollected = roundCurrency(b.cashCollected + pay.amountPaid);
    } else {
      b.gcashCollected = roundCurrency(b.gcashCollected + pay.amountPaid);
    }
  }

  for (const adj of adjustments) {
    if (adj.type !== 'EXPENSE_OUT') continue;
    const key = formatLocalDateKey(new Date(adj.createdAt));
    const b = bucketMap.get(key);
    if (!b) continue;
    b.expensesOut = roundCurrency(b.expensesOut + adj.amount);
  }

  return buckets;
}

export function getStartOfWeekMonday(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0 is Sun, 1 is Mon
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

export function computeWeeklySalesSeries(
  sales: SaleTransaction[],
  utangPayments: UtangPaymentTransaction[],
  weeksCount = 6,
  referenceDate = new Date(),
  adjustments: CashDrawerAdjustment[] = []
): SalesChartBucket[] {
  const count = Math.max(1, weeksCount);
  const currentWeekMonday = getStartOfWeekMonday(referenceDate);
  const buckets: SalesChartBucket[] = [];
  const bucketMap = new Map<string, SalesChartBucket>();

  for (let i = count - 1; i >= 0; i--) {
    const weekStart = new Date(currentWeekMonday);
    weekStart.setDate(currentWeekMonday.getDate() - i * 7);
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 6);

    const key = formatLocalDateKey(weekStart);
    const startFmt = weekStart.toLocaleDateString('en-PH', {
      month: 'short',
      day: '2-digit',
    });
    const endFmt = weekEnd.toLocaleDateString('en-PH', {
      month: 'short',
      day: '2-digit',
    });

    const bucket: SalesChartBucket = {
      key,
      label: `${startFmt} – ${endFmt}`,
      shortLabel: i === 0 ? `This Wk (${startFmt})` : `${startFmt}`,
      grossSales: 0,
      netProfit: 0,
      cashCollected: 0,
      gcashCollected: 0,
      utangIssued: 0,
      expensesOut: 0,
      transactionsCount: 0,
    };
    buckets.push(bucket);
    bucketMap.set(key, bucket);
  }

  for (const sale of sales) {
    if (sale.voided) continue;
    const monday = getStartOfWeekMonday(new Date(sale.createdAt));
    const key = formatLocalDateKey(monday);
    const b = bucketMap.get(key);
    if (!b) continue;
    b.grossSales = roundCurrency(b.grossSales + sale.grandTotal);
    b.netProfit = roundCurrency(b.netProfit + sale.netProfit);
    b.cashCollected = roundCurrency(b.cashCollected + sale.cashCollected);
    b.gcashCollected = roundCurrency(b.gcashCollected + sale.gcashCollected);
    b.utangIssued = roundCurrency(b.utangIssued + sale.utangAmount);
    b.transactionsCount += 1;
  }

  for (const pay of utangPayments) {
    const monday = getStartOfWeekMonday(new Date(pay.createdAt));
    const key = formatLocalDateKey(monday);
    const b = bucketMap.get(key);
    if (!b) continue;
    if (pay.paymentMethod === 'CASH') {
      b.cashCollected = roundCurrency(b.cashCollected + pay.amountPaid);
    } else {
      b.gcashCollected = roundCurrency(b.gcashCollected + pay.amountPaid);
    }
  }

  for (const adj of adjustments) {
    if (adj.type !== 'EXPENSE_OUT') continue;
    const monday = getStartOfWeekMonday(new Date(adj.createdAt));
    const key = formatLocalDateKey(monday);
    const b = bucketMap.get(key);
    if (!b) continue;
    b.expensesOut = roundCurrency(b.expensesOut + adj.amount);
  }

  return buckets;
}

export interface SevenDaySimulationResult {
  products: Product[];
  sales: SaleTransaction[];
  utangPayments: UtangPaymentTransaction[];
  shifts: DailyShiftRecord[];
  adjustments: CashDrawerAdjustment[];
}

/**
 * Generates a realistic 7-day operational simulation for Four Gifts Store:
 * - Daily opening floats (₱1,000.00 each morning)
 * - Cash, GCash, Utang, and Short-Cash Split-to-Utang sales across all 7 days
 * - Bulk haggled discounts & 1 voided return sale
 * - Partial & full Utang debt settlements (Cash & GCash)
 * - Petty cash store expenses (plastic bags, thermal paper rolls, tricycle delivery)
 * - Closing cash counts for Days 1–6 and an open active shift for Day 7 (Today)
 */
export function generateSevenDayStoreSimulation(
  referenceDate = new Date()
): SevenDaySimulationResult {
  const products: Product[] = INITIAL_PRODUCTS.map((p) => ({ ...p }));
  const simSampleCatalog: Product[] = [
    {
      id: 'sim-item-1',
      barcode: '1001',
      name: 'Sample Store Item A',
      category: 'General',
      capitalPrice: 10,
      sellingPrice: 15,
      stock: 45,
      note: '',
      updatedAt: '2026-11-01T08:00:00.000Z',
    },
    {
      id: 'sim-item-2',
      barcode: '1002',
      name: 'Sample Store Item B',
      category: 'General',
      capitalPrice: 10,
      sellingPrice: 15,
      stock: 60,
      note: '',
      updatedAt: '2026-11-01T08:00:00.000Z',
    },
    {
      id: 'sim-item-3',
      barcode: '1003',
      name: 'Sample Store Item C',
      category: 'General',
      capitalPrice: 10,
      sellingPrice: 15,
      stock: 30,
      note: '',
      updatedAt: '2026-11-01T08:00:00.000Z',
    },
    {
      id: 'sim-item-4',
      barcode: '1004',
      name: 'Sample Store Item D',
      category: 'General',
      capitalPrice: 10,
      sellingPrice: 15,
      stock: 4,
      note: '',
      updatedAt: '2026-11-01T08:00:00.000Z',
    },
    {
      id: 'sim-item-5',
      barcode: '1005',
      name: 'Sample Store Item E',
      category: 'General',
      capitalPrice: 10,
      sellingPrice: 15,
      stock: 80,
      note: '',
      updatedAt: '2026-11-01T08:00:00.000Z',
    },
    {
      id: 'sim-item-6',
      barcode: '1006',
      name: 'Sample Store Item F',
      category: 'General',
      capitalPrice: 10,
      sellingPrice: 15,
      stock: 25,
      note: '',
      updatedAt: '2026-11-01T08:00:00.000Z',
    },
  ];
  const sales: SaleTransaction[] = [];
  const utangPayments: UtangPaymentTransaction[] = [];
  const shifts: DailyShiftRecord[] = [];
  const adjustments: CashDrawerAdjustment[] = [];

  const baseDay = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );

  const makeTime = (daysAgo: number, hour: number, minute: number): Date => {
    const d = new Date(baseDay);
    d.setDate(baseDay.getDate() - daysAgo);
    d.setHours(hour, minute, 0, 0);
    return d;
  };

  const makeCartItem = (prodIndex: number, qty: number, customPrice?: number): CartItem => {
    const p = simSampleCatalog[prodIndex % simSampleCatalog.length];
    return {
      productId: p.id,
      barcode: p.barcode,
      name: p.name,
      category: p.category,
      unitPrice: customPrice ?? p.sellingPrice,
      originalSellingPrice: p.sellingPrice,
      capitalPrice: p.capitalPrice,
      quantity: qty,
      currentStock: p.stock,
    };
  };

  let receiptSeq = 1;
  let utangPaySeq = 1;

  const recordSale = (params: {
    daysAgo: number;
    hour: number;
    minute: number;
    items: CartItem[];
    discount?: number;
    paymentType: PaymentType;
    amountTendered: number;
    splitToUtang?: boolean;
    customerName?: string;
    gcashRefNo?: string;
    dueDateOrNote?: string;
    voided?: boolean;
  }) => {
    const dt = makeTime(params.daysAgo, params.hour, params.minute);
    const totals = calculateCartTotals(params.items, params.discount || 0);
    const settlement = computeCheckoutSettlement({
      grandTotal: totals.grandTotal,
      paymentType: params.paymentType,
      amountPaidInput: params.amountTendered,
      splitRemainderToUtang: Boolean(params.splitToUtang),
      customerName: params.customerName || '',
    });

    let cumulativeAfter: number | undefined;
    if (settlement.utangBalanceAdded > 0 && params.customerName) {
      const currentSummaries = aggregateCustomerUtang(sales, utangPayments);
      const norm = normalizeCustomerName(params.customerName);
      const existing = currentSummaries.find((c) => c.normalizedName === norm);
      cumulativeAfter = roundCurrency(
        (existing ? existing.currentBalance : 0) + settlement.utangBalanceAdded
      );
    }

    const sale: SaleTransaction = {
      id: `sim-sale-${receiptSeq}`,
      receiptNo: generateReceiptNumber(receiptSeq, dt),
      createdAt: dt.toISOString(),
      items: params.items,
      totalItems: totals.totalItems,
      subtotal: totals.subtotal,
      discount: totals.discountApplied,
      grandTotal: totals.grandTotal,
      totalCapital: totals.totalCapital,
      netProfit: totals.netProfit,
      paymentType: params.paymentType,
      amountTendered: settlement.amountTendered,
      cashCollected: settlement.cashCollected,
      gcashCollected: settlement.gcashCollected,
      changeGiven: settlement.changeGiven,
      utangAmount: settlement.utangBalanceAdded,
      splitToUtang: Boolean(params.splitToUtang),
      customerName: params.customerName,
      gcashRefNo: params.gcashRefNo,
      dueDateOrNote: params.dueDateOrNote,
      customerCumulativeUtangAfterSale: cumulativeAfter,
      voided: Boolean(params.voided),
      voidedAt: params.voided
        ? makeTime(params.daysAgo, params.hour + 1, 10).toISOString()
        : undefined,
    };

    receiptSeq += 1;
    sales.push(sale);
  };

  const recordUtangPayment = (params: {
    daysAgo: number;
    hour: number;
    minute: number;
    customerName: string;
    paymentMethod: 'CASH' | 'GCASH';
    amountPaid: number;
    gcashRefNo?: string;
    note?: string;
  }) => {
    const dt = makeTime(params.daysAgo, params.hour, params.minute);
    const currentSummaries = aggregateCustomerUtang(sales, utangPayments);
    const norm = normalizeCustomerName(params.customerName);
    const existing = currentSummaries.find((c) => c.normalizedName === norm);
    const prevBal = existing ? existing.currentBalance : params.amountPaid;
    const remBal = roundCurrency(Math.max(0, prevBal - params.amountPaid));

    utangPayments.push({
      id: `sim-utgpay-${utangPaySeq}`,
      receiptNo: `#UTG-${dt.getFullYear()}-${String(utangPaySeq).padStart(4, '0')}`,
      createdAt: dt.toISOString(),
      customerName: params.customerName,
      paymentMethod: params.paymentMethod,
      gcashRefNo: params.gcashRefNo,
      previousBalance: prevBal,
      amountPaid: params.amountPaid,
      remainingBalance: remBal,
      note: params.note,
    });
    utangPaySeq += 1;
  };

  // --- DAY 1 (6 Days Ago): Opening -> Cash & GCash Sales -> Plastic Bag Expense -> Closing ---
  recordSale({
    daysAgo: 6,
    hour: 9,
    minute: 15,
    items: [makeCartItem(0, 4), makeCartItem(1, 2)], // 90 PHP
    paymentType: 'CASH',
    amountTendered: 100,
  });
  recordSale({
    daysAgo: 6,
    hour: 14,
    minute: 30,
    items: [makeCartItem(2, 3), makeCartItem(5, 2)], // 75 PHP
    paymentType: 'GCASH',
    amountTendered: 75,
    gcashRefNo: '9011-220-341',
  });
  adjustments.push({
    id: 'sim-adj-1',
    createdAt: makeTime(6, 16, 0).toISOString(),
    type: 'EXPENSE_OUT',
    amount: 40,
    reason: 'Plastic sando bags & scotch tape',
  });

  // --- DAY 2 (5 Days Ago): Bulk Discount Sale + Aling Nena Utang ---
  recordSale({
    daysAgo: 5,
    hour: 10,
    minute: 20,
    items: [makeCartItem(4, 8), makeCartItem(0, 2)], // 150 PHP - 10 discount = 140 PHP
    discount: 10,
    paymentType: 'CASH',
    amountTendered: 150,
  });
  recordSale({
    daysAgo: 5,
    hour: 15,
    minute: 45,
    items: [makeCartItem(1, 3), makeCartItem(5, 2)], // 75 PHP Utang
    paymentType: 'UTANG',
    amountTendered: 0,
    customerName: 'Aling Nena',
    dueDateOrNote: 'Pay on Saturday market day',
  });

  // --- DAY 3 (4 Days Ago): Mang Kanor Split Cash+Utang + Aling Nena Partial Payment ---
  recordSale({
    daysAgo: 4,
    hour: 11,
    minute: 10,
    items: [makeCartItem(2, 4), makeCartItem(3, 2)], // 90 PHP, pays 50 Cash + 40 Utang
    paymentType: 'CASH',
    amountTendered: 50,
    splitToUtang: true,
    customerName: 'Mang Kanor',
    dueDateOrNote: 'Balance next week',
  });
  recordSale({
    daysAgo: 4,
    hour: 13,
    minute: 5,
    items: [makeCartItem(0, 5), makeCartItem(4, 3)], // 120 PHP
    paymentType: 'GCASH',
    amountTendered: 120,
    gcashRefNo: '9014-882-119',
  });
  recordUtangPayment({
    daysAgo: 4,
    hour: 16,
    minute: 20,
    customerName: 'Aling Nena',
    paymentMethod: 'CASH',
    amountPaid: 45,
    note: 'Partial payment in cash',
  });

  // --- DAY 4 (3 Days Ago): Busy Sales + 1 Voided Return Sale + Thermal Paper Expense ---
  recordSale({
    daysAgo: 3,
    hour: 9,
    minute: 40,
    items: [makeCartItem(0, 6), makeCartItem(1, 4), makeCartItem(2, 2)], // 180 PHP
    paymentType: 'CASH',
    amountTendered: 200,
  });
  recordSale({
    daysAgo: 3,
    hour: 12,
    minute: 15,
    items: [makeCartItem(3, 2)], // 30 PHP - Voided/Returned
    paymentType: 'CASH',
    amountTendered: 30,
    voided: true,
  });
  adjustments.push({
    id: 'sim-adj-2',
    createdAt: makeTime(3, 15, 0).toISOString(),
    type: 'EXPENSE_OUT',
    amount: 50,
    reason: '58mm thermal receipt paper rolls (2 pcs)',
  });

  // --- DAY 5 (2 Days Ago): Elena Cruz Utang with Downpayment + Cash Sales ---
  recordSale({
    daysAgo: 2,
    hour: 10,
    minute: 50,
    items: [makeCartItem(2, 4), makeCartItem(5, 4)], // 120 PHP, 20 downpayment, 100 Utang
    paymentType: 'UTANG',
    amountTendered: 20,
    customerName: 'Elena Cruz',
    dueDateOrNote: 'Brgy. Teacher - Payday 15th',
  });
  recordSale({
    daysAgo: 2,
    hour: 15,
    minute: 30,
    items: [makeCartItem(4, 6), makeCartItem(1, 4)], // 150 PHP
    paymentType: 'CASH',
    amountTendered: 200,
  });

  // --- DAY 6 (Yesterday): Weekend Rush + Mang Kanor & Elena Cruz Utang Payments ---
  recordSale({
    daysAgo: 1,
    hour: 9,
    minute: 30,
    items: [makeCartItem(0, 8), makeCartItem(1, 6)], // 210 PHP - 10 discount = 200 PHP
    discount: 10,
    paymentType: 'CASH',
    amountTendered: 200,
  });
  recordSale({
    daysAgo: 1,
    hour: 13,
    minute: 45,
    items: [makeCartItem(4, 4), makeCartItem(5, 4)], // 120 PHP
    paymentType: 'GCASH',
    amountTendered: 120,
    gcashRefNo: '9018-551-903',
  });
  recordUtangPayment({
    daysAgo: 1,
    hour: 15,
    minute: 10,
    customerName: 'Mang Kanor',
    paymentMethod: 'GCASH',
    amountPaid: 40,
    gcashRefNo: '9018-774-209',
    note: 'Full settlement via GCash',
  });
  recordUtangPayment({
    daysAgo: 1,
    hour: 17,
    minute: 0,
    customerName: 'Elena Cruz',
    paymentMethod: 'CASH',
    amountPaid: 40,
    note: 'Partial payment',
  });

  // --- DAY 7 (Today): Morning Shift Opened -> Cash, GCash & Utang Activity ---
  recordSale({
    daysAgo: 0,
    hour: 8,
    minute: 45,
    items: [makeCartItem(0, 4), makeCartItem(1, 2)], // 90 PHP Cash
    paymentType: 'CASH',
    amountTendered: 100,
  });
  recordSale({
    daysAgo: 0,
    hour: 10,
    minute: 15,
    items: [makeCartItem(2, 3), makeCartItem(5, 2)], // 75 PHP GCash
    paymentType: 'GCASH',
    amountTendered: 75,
    gcashRefNo: '9021-334-812',
  });
  recordSale({
    daysAgo: 0,
    hour: 11,
    minute: 30,
    items: [makeCartItem(4, 4)], // 60 PHP, paid 20 Cash, 40 Utang for Aling Nena
    paymentType: 'CASH',
    amountTendered: 20,
    splitToUtang: true,
    customerName: 'Aling Nena',
    dueDateOrNote: 'Added to Saturday tab',
  });
  adjustments.push({
    id: 'sim-adj-3',
    createdAt: makeTime(0, 12, 0).toISOString(),
    type: 'EXPENSE_OUT',
    amount: 35,
    reason: 'Tricycle delivery fee for wrapper restock',
  });

  // Build DailyShiftRecords for all 7 days (Days 6..1 closed with exact cash count; Day 0 open)
  for (let daysAgo = 6; daysAgo >= 0; daysAgo--) {
    const d = makeTime(daysAgo, 8, 0);
    const dateKey = formatLocalDateKey(d);
    const openingFloat = 1000;
    const tempShift: DailyShiftRecord = {
      dateKey,
      openingFloat,
      openedAt: d.toISOString(),
    };
    const dayMetrics = computeDailyDrawerMetrics(
      sales,
      utangPayments,
      dateKey,
      [tempShift],
      adjustments
    );

    if (daysAgo > 0) {
      tempShift.closedAt = makeTime(daysAgo, 19, 30).toISOString();
      tempShift.actualClosingCashCounted = dayMetrics.expectedCashInDrawer;
      tempShift.closingNote = 'Drawer balanced at store closing';
    }
    shifts.push(tempShift);
  }

  // Sort newest first for UI display
  sales.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  utangPayments.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  adjustments.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    products,
    sales,
    utangPayments,
    shifts,
    adjustments,
  };
}

/**
 * Validates the store access password required for every new device.
 * Accepts '/Calibara0911' (and 'Calibara0911' without the leading slash).
 */
export function isValidDeviceAccessPassword(input: string): boolean {
  const cleaned = String(input || '').trim();
  return cleaned === '/Calibara0911' || cleaned === 'Calibara0911';
}

/**
 * Validates the dedicated Store Owner password ('Jumong23') used for instant
 * direct device unlock (even when another approved device cannot confirm)
 * and owner-authorized actions.
 */
export function isValidOwnerPassword(input: string): boolean {
  const cleaned = String(input || '').trim();
  return cleaned === 'Jumong23';
}

/**
 * Generates a human-readable device label from a User-Agent string
 * so the owner can easily identify which PC, phone, or tablet is requesting access.
 */
export function detectReadableDeviceName(userAgent = ''): string {
  const ua = String(userAgent || '');
  let os = 'Device';
  if (/Windows/i.test(ua)) os = 'Windows PC';
  else if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android Phone';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'Mac';
  else if (/Linux/i.test(ua)) os = 'Linux PC';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  return `${os} · ${browser}`;
}

export function classifyPastPosCategory(
  name: string,
  csvCategory?: string
): string {
  const cat = (csvCategory || '').trim();
  if (cat) return cat.slice(0, 80);
  const n = (name || '').toLowerCase();
  if (
    /\b(camel|marlboro|winston|mighty|fortune|philip morris|hope|chesterfield|jackpot|marvels|more red|more menthol|lucky strike|cigartte|cigarette|vape|lighter)\b/i.test(
      n
    )
  ) {
    return /\blighter\b/i.test(n) ? 'General Merchandise' : 'Cigarettes';
  }
  if (
    /\b(diaper|pampers|eq\s|happy pants|happy\s|huggies|mamypoko|sweet baby|baby wipes|wipes|lactum|bonakid|promil|s-26|enfa|nestogen|cerelac|johnson baby|baby oil|baby powder|baby cologne|feeding bottle)\b/i.test(
      n
    )
  ) {
    return 'Diapers & Baby';
  }
  if (
    /\b(rice|bigas|sinandomeng|dinorado|jasmin|jasmine|angelica|wellmilled|malagkit|hotdog|tocino|longganisa|nuggets|bacon|ham|siomai|burger|patty|frozen|ice cream|selecta|cornetto|magnum|chicken|pork|beef|fish|tilapia|bangus)\b/i.test(
      n
    )
  ) {
    return 'Rice & Frozen';
  }
  if (
    /\b(coke|pepsi|sprite|royal|mountain dew|mt dew|7up|rc\s|soda|cola|water|wilkins|summit|nature.?s spring|absolute|mineral|juice|zesto|tang|nestea|c2|cobra|sting|red bull|gatorade|yakult|milk|bear brand|alaska|birch tree|nido|milo|ovaltine|energen|coffee|nescafe|kopiko|great taste|san mig|san miguel|red horse|gin|emperador|tanduay|fundador|beer|soju|chuckie|dutch mill|refresh|minute maid|del monte juice|pineapple juice|choco)\b/i.test(
      n
    )
  ) {
    return 'Beverages';
  }
  if (
    /\b(chip|piattos|nova|vcut|v-cut|chippy|mr chips|clover|oishi|cracklings|martys|kropek|chicharon|biscuit|skyflakes|fita|rebisco|hansel|cream-o|oreo|bingo|fudgee|lemon square|wafer|stick-o|stick o|candy|mentos|maxx|snow bear|lollipop|chupa|chocolate|cloud 9|flat tops|curly tops|goya|cadbury|kitkat|snickers|m&m|nuts|nagaraya|ding dong|boy bawang|popcorn|cake|bread|loaf|pandesal|cracker|pretzel|gummy|marshmallow|snack|choco much|knick knack|pillows|loaded|roller coaster|cheez|cheetos|doritos|lays|pringles|tortillos|patata|rinbee|moby|peewee|fishda|mang juan|vinegar pusit)\b/i.test(
      n
    )
  ) {
    return 'Snacks & Sweets';
  }
  if (
    /\b(shampoo|conditioner|sunsilk|palmolive|creamsilk|cream silk|head & shoulders|head and shoulders|clear\s|pantene|dove|safeguard|bioderm|silka|kojie|soap|bath|toothpaste|colgate|close up|closeup|hapee|toothbrush|deodorant|rexona|nivea|axe|ponds|eskinol|master|lotion|vaseline|alcohol|ethyl|isopropyl|sanitizer|cotton|napkin|whisper|modess|charmee|sisters|pantyliner|carefree|tissue|facial|cologne|perfume|powder|pulbo|razor|gillette|floss|mouthwash|listerine|biogesic|neozep|alaxan|bioflu|paracetamol|medicol|kremil|diatabs|solmux|tuseran|decolgen|vicks|efficascent|katinko|omega|band aid|plaster|betadine|salonpas|vitamin|ceelin|enervon)\b/i.test(
      n
    )
  ) {
    return 'Personal Care';
  }
  if (
    /\b(detergent|ariel|tide|surf|breeze|pride|downy|fabcon|fabric|zonrox|bleach|joy\s|dishwashing|smart\s|axion|sponge|scotch brite|steel wool|domex|lysol|mr muscle|baygon|katol|off lotion|mosquito|trash bag|garbage|plastic bag|sando bag|cellophane|foil|cling wrap|wax paper|paper plate|paper cup|plastic cup|spoon|fork|straw|candle|kandila|posporo|match|battery|eveready|energizer|bulb|led|broom|walis|mop|brush|hanger|clothespin|glue|tape|scotch|mighty bond|rugby)\b/i.test(
      n
    )
  ) {
    return 'Household';
  }
  if (
    /\b(sardines|ligo|555|mega|youngs town|century tuna|tuna|corned beef|argentina|purefoods|cdo|highlands|holiday|meat loaf|beef loaf|maling|spam|vienna sausage|noodle|lucky me|pancit canton|payless|nissin|cup noodles|ramen|pasta|spaghetti|macaroni|sauce|tomato|ketchup|ufc|del monte|jufran|mang tomas|soy sauce|toyo|datu puti|silver swan|vinegar|suka|patis|fish sauce|oyster|mama sita|knorr|maggi|magic sarap|ginisa|sinigang|ajinomoto|vetsin|salt|asin|sugar|asukal|oil|mantika|minola|baguio|golden fiesta|flour|harina|cornstarch|baking|butter|margarine|dari creme|star margarine|cheese|eden|cheez whiz|mayo|lady.?s choice|peanut butter|lily.?s|jam|spread|condensed|evap|cream|nestle cream|all purpose|oats|quaker|egg|itlog|garlic|onion|pepper|paminta|canned|pork & beans|ulalam|ulam|bagoong|atchara|bihon|misua|sotanghon)\b/i.test(
      n
    )
  ) {
    return 'Groceries & Canned';
  }
  return 'General Merchandise';
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const cleanText = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (cleanText[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/**
 * Parses a Past POS exported CSV (e.g. Stock_No, Name, Cost, Retail_Price, Quantity, Barcodes, Tags, ...)
 * into Firestore-safe Product records with unique IDs & primary barcodes.
 */
export function parsePastPosCsv(
  csvText: string,
  existingProducts: Product[] = []
): Product[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (names: string[]): number => {
    for (const n of names) {
      const i = header.indexOf(n);
      if (i !== -1) return i;
    }
    return -1;
  };

  const stockNoIdx = col(['stock_no', 'sku', 'code', 'id']);
  const nameIdx = col(['name', 'product_name', 'item_name', 'product']);
  const priceIdx = col(['retail_price', 'selling_price', 'price']);
  const qtyIdx = col(['quantity', 'stock', 'qty']);
  const barcodesIdx = col(['barcodes', 'barcode']);
  const tagsIdx = col(['tags', 'tag']);
  const descIdx = col(['description', 'note', 'notes']);
  const catIdx = col(['category_name', 'category', 'type']);

  if (nameIdx === -1 && stockNoIdx === -1) return [];

  const usedIds = new Set(existingProducts.map((p) => p.id.toLowerCase()));
  const usedBarcodes = new Set(
    existingProducts
      .map((p) => (p.barcode || '').trim().toLowerCase())
      .filter(Boolean)
  );

  const nowIso = new Date().toISOString();
  const parsed: Product[] = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length === 0) continue;

    const stockNo = stockNoIdx >= 0 ? (r[stockNoIdx] || '').trim() : '';
    const rawName = nameIdx >= 0 ? (r[nameIdx] || '').trim() : '';
    if (!stockNo && !rawName) continue;

    const rawPrice = priceIdx >= 0 ? parseFloat(r[priceIdx] || '0') : 0;
    const sellingPrice = Number.isFinite(rawPrice)
      ? Math.max(0, Math.min(10000000, roundCurrency(rawPrice)))
      : 0;

    const rawQty = qtyIdx >= 0 ? parseFloat(r[qtyIdx] || '0') : 0;
    const stock = Number.isFinite(rawQty)
      ? Math.max(-100000, Math.min(1000000, roundCurrency(rawQty)))
      : 0;

    const rawBarcodes = barcodesIdx >= 0 ? (r[barcodesIdx] || '').trim() : '';
    const barcodeList = rawBarcodes
      ? rawBarcodes
          .split(/[,;]/)
          .map((b) => b.trim())
          .filter(Boolean)
      : [];

    let primaryBarcode = (barcodeList[0] || stockNo || `SKU-${i}`).slice(0, 64);
    const altBarcodes = barcodeList.slice(1);
    if (usedBarcodes.has(primaryBarcode.toLowerCase())) {
      const collidingBc = primaryBarcode;
      if (stockNo && !usedBarcodes.has(stockNo.toLowerCase())) {
        primaryBarcode = stockNo.slice(0, 64);
        if (
          collidingBc &&
          collidingBc !== primaryBarcode &&
          !altBarcodes.includes(collidingBc)
        ) {
          altBarcodes.unshift(collidingBc);
        }
      } else {
        continue; // Already exists in catalog
      }
    }
    usedBarcodes.add(primaryBarcode.toLowerCase());

    const tags = tagsIdx >= 0 ? (r[tagsIdx] || '').trim() : '';
    const desc = descIdx >= 0 ? (r[descIdx] || '').trim() : '';
    if (
      /^\d{5,20}$/.test(tags) &&
      tags !== primaryBarcode &&
      !altBarcodes.includes(tags)
    ) {
      altBarcodes.push(tags);
    }
    if (
      /^\d{5,20}$/.test(desc) &&
      desc !== primaryBarcode &&
      !altBarcodes.includes(desc)
    ) {
      altBarcodes.push(desc);
    }

    const noteParts: string[] = [];
    if (stockNo) noteParts.push(`Stock No: ${stockNo}`);
    if (altBarcodes.length > 0) {
      noteParts.push(`Alt: ${altBarcodes.join(', ')}`);
    }
    if (/sc[\s/_-]*pwd|seniorcitizen|@senior/i.test(tags)) {
      noteParts.push('SC/PWD eligible');
    }

    const name = (rawName || `Item ${stockNo}`).slice(0, 160);
    const csvCat = catIdx >= 0 ? (r[catIdx] || '').trim() : '';
    const category = classifyPastPosCategory(name, csvCat);

    let slug = (stockNo || primaryBarcode)
      .replace(/\./g, '_dot')
      .replace(/[^a-zA-Z0-9_-]/g, '_');
    if (!slug) slug = `item_${i}`;
    let id = `pos-${slug}`.slice(0, 95);
    let suffix = 2;
    while (usedIds.has(id.toLowerCase())) {
      id = `${`pos-${slug}`.slice(0, 90)}_${suffix}`;
      suffix++;
    }
    usedIds.add(id.toLowerCase());

    parsed.push({
      id,
      barcode: primaryBarcode,
      name,
      category,
      capitalPrice: 0,
      sellingPrice,
      stock,
      note: noteParts.join(' · '),
      updatedAt: nowIso,
    });
  }

  return parsed;
}

export type UtangVoidOrRemoveRequest =
  | {
      kind: 'SALE';
      saleId: string;
      mode: 'VOID' | 'REMOVE';
      restoreStock: boolean;
    }
  | {
      kind: 'CUSTOMER';
      normalizedName: string;
      customerName: string;
      mode: 'VOID' | 'REMOVE';
      restoreStock: boolean;
    }
  | {
      kind: 'PAYMENT';
      paymentId: string;
    };

export interface UtangVoidOrRemoveResult {
  changed: boolean;
  nextProducts: Product[];
  restoredProductsForCloud: Product[];
  nextSales: SaleTransaction[];
  upsertSales: SaleTransaction[];
  deleteSaleIds: string[];
  nextUtangPayments: UtangPaymentTransaction[];
  deleteUtangPaymentIds: string[];
  affectedSalesCount: number;
  affectedPaymentsCount: number;
}

/**
 * Pure state transition for voiding or permanently removing Utang entries
 * (a single Utang receipt, an entire customer's Utang ledger, or an Utang payment).
 * Safely restores inventory stock only for non-voided sales when `restoreStock` is true.
 */
export function computeUtangVoidOrRemove(
  state: {
    products: Product[];
    sales: SaleTransaction[];
    utangPayments: UtangPaymentTransaction[];
  },
  request: UtangVoidOrRemoveRequest,
  nowIso: string = new Date().toISOString()
): UtangVoidOrRemoveResult {
  const restoreQtyByProductId = new Map<string, number>();
  const upsertSales: SaleTransaction[] = [];
  const deleteSaleIds: string[] = [];
  const deleteUtangPaymentIds: string[] = [];

  let nextSales = state.sales;
  let nextUtangPayments = state.utangPayments;
  let affectedSalesCount = 0;
  let affectedPaymentsCount = 0;

  if (request.kind === 'PAYMENT') {
    const exists = state.utangPayments.some((p) => p.id === request.paymentId);
    if (!exists) {
      return {
        changed: false,
        nextProducts: state.products,
        restoredProductsForCloud: [],
        nextSales: state.sales,
        upsertSales: [],
        deleteSaleIds: [],
        nextUtangPayments: state.utangPayments,
        deleteUtangPaymentIds: [],
        affectedSalesCount: 0,
        affectedPaymentsCount: 0,
      };
    }
    nextUtangPayments = state.utangPayments.filter((p) => p.id !== request.paymentId);
    deleteUtangPaymentIds.push(request.paymentId);
    affectedPaymentsCount = 1;
  } else if (request.kind === 'SALE') {
    const targetSale = state.sales.find((s) => s.id === request.saleId);
    if (!targetSale) {
      return {
        changed: false,
        nextProducts: state.products,
        restoredProductsForCloud: [],
        nextSales: state.sales,
        upsertSales: [],
        deleteSaleIds: [],
        nextUtangPayments: state.utangPayments,
        deleteUtangPaymentIds: [],
        affectedSalesCount: 0,
        affectedPaymentsCount: 0,
      };
    }
    if (request.mode === 'VOID' && targetSale.voided) {
      return {
        changed: false,
        nextProducts: state.products,
        restoredProductsForCloud: [],
        nextSales: state.sales,
        upsertSales: [],
        deleteSaleIds: [],
        nextUtangPayments: state.utangPayments,
        deleteUtangPaymentIds: [],
        affectedSalesCount: 0,
        affectedPaymentsCount: 0,
      };
    }

    if (request.restoreStock && !targetSale.voided) {
      for (const item of targetSale.items) {
        restoreQtyByProductId.set(
          item.productId,
          (restoreQtyByProductId.get(item.productId) || 0) + item.quantity
        );
      }
    }

    if (request.mode === 'VOID') {
      const voidedSale: SaleTransaction = {
        ...targetSale,
        voided: true,
        voidedAt: nowIso,
      };
      upsertSales.push(voidedSale);
      nextSales = state.sales.map((s) => (s.id === targetSale.id ? voidedSale : s));
    } else {
      deleteSaleIds.push(targetSale.id);
      nextSales = state.sales.filter((s) => s.id !== targetSale.id);
    }
    affectedSalesCount = 1;
  } else if (request.kind === 'CUSTOMER') {
    const targetNorm = normalizeCustomerName(request.normalizedName || request.customerName);
    const matchingSaleIds = new Set<string>();

    for (const s of state.sales) {
      if (s.utangAmount <= 0 && s.paymentType !== 'UTANG') continue;
      const saleNorm = normalizeCustomerName(s.customerName || 'Walk-in Customer');
      if (saleNorm !== targetNorm) continue;
      if (request.mode === 'VOID' && s.voided) continue;

      matchingSaleIds.add(s.id);
      if (request.restoreStock && !s.voided) {
        for (const item of s.items) {
          restoreQtyByProductId.set(
            item.productId,
            (restoreQtyByProductId.get(item.productId) || 0) + item.quantity
          );
        }
      }
    }

    if (matchingSaleIds.size > 0) {
      affectedSalesCount = matchingSaleIds.size;
      if (request.mode === 'VOID') {
        nextSales = state.sales.map((s) => {
          if (!matchingSaleIds.has(s.id)) return s;
          const voidedSale: SaleTransaction = {
            ...s,
            voided: true,
            voidedAt: nowIso,
          };
          upsertSales.push(voidedSale);
          return voidedSale;
        });
      } else {
        for (const id of matchingSaleIds) deleteSaleIds.push(id);
        nextSales = state.sales.filter((s) => !matchingSaleIds.has(s.id));
      }
    }

    const remainingPayments: UtangPaymentTransaction[] = [];
    for (const pay of state.utangPayments) {
      const payNorm = normalizeCustomerName(pay.customerName || '');
      if (payNorm === targetNorm) {
        deleteUtangPaymentIds.push(pay.id);
        affectedPaymentsCount += 1;
      } else {
        remainingPayments.push(pay);
      }
    }
    if (affectedPaymentsCount > 0) {
      nextUtangPayments = remainingPayments;
    }
  }

  let nextProducts = state.products;
  const restoredProductsForCloud: Product[] = [];
  if (restoreQtyByProductId.size > 0) {
    nextProducts = state.products.map((prod) => {
      const restoreQty = restoreQtyByProductId.get(prod.id);
      if (!restoreQty) return prod;
      const updatedProd: Product = {
        ...prod,
        stock: prod.stock + restoreQty,
        updatedAt: nowIso,
      };
      restoredProductsForCloud.push(updatedProd);
      return updatedProd;
    });
  }

  const changed = affectedSalesCount > 0 || affectedPaymentsCount > 0;
  return {
    changed,
    nextProducts,
    restoredProductsForCloud,
    nextSales,
    upsertSales,
    deleteSaleIds,
    nextUtangPayments,
    deleteUtangPaymentIds,
    affectedSalesCount,
    affectedPaymentsCount,
  };
}

export interface CatalogDelta {
  productOverrides: Product[];
  deletedProductIds: string[];
}

/**
 * Computes a compact delta between the live store catalog and the bundled 17,016-item baseline.
 * Only added, edited, or stock-adjusted items and explicitly deleted baseline IDs are included,
 * keeping Google Apps Script / Google Sheets cloud payloads tiny and fast (<50 KB).
 */
export function computeCatalogDelta(
  currentProducts: Product[],
  baselineProducts: Product[] = INITIAL_PRODUCTS
): CatalogDelta {
  const baselineById = new Map<string, Product>();
  for (let i = 0; i < baselineProducts.length; i++) {
    baselineById.set(baselineProducts[i].id, baselineProducts[i]);
  }

  const currentIds = new Set<string>();
  const productOverrides: Product[] = [];

  for (let i = 0; i < currentProducts.length; i++) {
    const p = currentProducts[i];
    currentIds.add(p.id);
    const base = baselineById.get(p.id);
    if (
      !base ||
      base.barcode !== p.barcode ||
      base.name !== p.name ||
      base.category !== p.category ||
      Number(base.capitalPrice) !== Number(p.capitalPrice) ||
      Number(base.sellingPrice) !== Number(p.sellingPrice) ||
      Number(base.stock) !== Number(p.stock) ||
      String(base.note || '') !== String(p.note || '')
    ) {
      productOverrides.push(p);
    }
  }

  const deletedProductIds: string[] = [];
  for (let i = 0; i < baselineProducts.length; i++) {
    const baseId = baselineProducts[i].id;
    if (!currentIds.has(baseId)) {
      deletedProductIds.push(baseId);
    }
  }

  return { productOverrides, deletedProductIds };
}

/**
 * Reconstructs the full store product list from the bundled baseline plus cloud overrides & deletions.
 */
export function applyCatalogDelta(
  baselineProducts: Product[],
  productOverrides: Product[] = [],
  deletedProductIds: string[] = []
): Product[] {
  const deletedSet = new Set(deletedProductIds);
  const overrideById = new Map<string, Product>();
  for (let i = 0; i < productOverrides.length; i++) {
    const ov = productOverrides[i];
    if (ov && ov.id && !deletedSet.has(ov.id)) {
      overrideById.set(ov.id, ov);
    }
  }

  const matchedIds = new Set<string>();
  const mergedBaseline: Product[] = [];
  for (let i = 0; i < baselineProducts.length; i++) {
    const base = baselineProducts[i];
    if (deletedSet.has(base.id)) continue;
    const ov = overrideById.get(base.id);
    if (ov) {
      matchedIds.add(base.id);
      mergedBaseline.push({
        ...base,
        ...ov,
        note: ov.note !== undefined ? ov.note : base.note,
      });
    } else {
      mergedBaseline.push(base);
    }
  }

  const customAdded: Product[] = [];
  for (let i = 0; i < productOverrides.length; i++) {
    const ov = productOverrides[i];
    if (ov && ov.id && !deletedSet.has(ov.id) && !matchedIds.has(ov.id)) {
      customAdded.push(ov);
    }
  }

  return customAdded.length > 0 ? [...customAdded, ...mergedBaseline] : mergedBaseline;
}

export interface RecordedDaySummary {
  dateKey: string; // YYYY-MM-DD
  label: string;
  shortLabel: string;
  isToday: boolean;
  salesCount: number;
  voidedCount: number;
  grossSales: number;
  cashCollected: number;
  gcashCollected: number;
  expectedCashInDrawer: number;
  hourlyChecksCount: number;
  manualChecksCount: number;
  isClosed: boolean;
}

export function formatDateKeyLabel(
  dateKey: string,
  todayKey: string
): { label: string; shortLabel: string; isToday: boolean } {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return { label: dateKey, shortLabel: dateKey, isToday: dateKey === todayKey };
  }
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  const fmt = d.toLocaleDateString('en-PH', {
    weekday: 'short',
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
  const shortFmt = d.toLocaleDateString('en-PH', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
  const isToday = dateKey === todayKey;
  return {
    label: isToday ? `Today (${fmt})` : fmt,
    shortLabel: isToday ? `Today · ${shortFmt}` : shortFmt,
    isToday,
  };
}

/**
 * Discovers EVERY recorded calendar day across all sales, Utang payments, shifts, and adjustments
 * (never truncated to 7 days), plus Today, sorted newest-first for permanent historical lookup.
 */
export function getAllRecordedDaysSummary(
  sales: SaleTransaction[],
  utangPayments: UtangPaymentTransaction[],
  shifts: DailyShiftRecord[],
  adjustments: CashDrawerAdjustment[],
  referenceDate = new Date()
): RecordedDaySummary[] {
  const todayKey = formatLocalDateKey(referenceDate);
  const dateKeySet = new Set<string>([todayKey]);

  for (const s of sales) {
    const dt = new Date(s.createdAt);
    if (!Number.isNaN(dt.getTime())) dateKeySet.add(formatLocalDateKey(dt));
  }
  for (const u of utangPayments) {
    const dt = new Date(u.createdAt);
    if (!Number.isNaN(dt.getTime())) dateKeySet.add(formatLocalDateKey(dt));
  }
  for (const sh of shifts) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(sh.dateKey)) {
      dateKeySet.add(sh.dateKey);
    }
  }
  for (const adj of adjustments) {
    const dt = new Date(adj.createdAt);
    if (!Number.isNaN(dt.getTime())) dateKeySet.add(formatLocalDateKey(dt));
  }

  const sortedKeys = Array.from(dateKeySet).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));

  return sortedKeys.map((dateKey) => {
    const metrics = computeDailyDrawerMetrics(
      sales,
      utangPayments,
      dateKey,
      shifts,
      adjustments
    );
    const shift = shifts.find((s) => s.dateKey === dateKey);
    const snapshots = shift?.hourlySnapshots || [];
    const { label, shortLabel, isToday } = formatDateKeyLabel(dateKey, todayKey);
    return {
      dateKey,
      label,
      shortLabel,
      isToday,
      salesCount: metrics.activeTransactionsCount,
      voidedCount: metrics.voidedTransactionsCount,
      grossSales: metrics.grossSalesToday,
      cashCollected: metrics.netCashFromSalesAndUtang,
      gcashCollected: metrics.gcashCollectedToday,
      expectedCashInDrawer: metrics.expectedCashInDrawer,
      hourlyChecksCount: snapshots.length,
      manualChecksCount: snapshots.filter((snap) => snap.source === 'MANUAL').length,
      isClosed: typeof metrics.actualClosingCashCounted === 'number',
    };
  });
}

export function formatHour12(hour24: number): string {
  const normalized = ((hour24 % 24) + 24) % 24;
  if (normalized === 0) return '12:00 AM';
  if (normalized < 12) return `${normalized}:00 AM`;
  if (normalized === 12) return '12:00 PM';
  return `${normalized - 12}:00 PM`;
}

export function formatHourWindowLabel(hour: number): {
  slotLabel: string;
  checkpointLabel: string;
} {
  if (hour < 0) {
    return {
      slotLabel: 'Opening Float (Panukli)',
      checkpointLabel: 'Store Opening',
    };
  }
  const startLabel = formatHour12(hour);
  const endLabel = formatHour12((hour + 1) % 24);
  return {
    slotLabel: `${startLabel} – ${endLabel}`,
    checkpointLabel: `As of ${endLabel}`,
  };
}

export interface HourlyCashTimelineRow {
  hour: number; // -1 for Opening, 0-23 for hour block
  slotLabel: string;
  checkpointLabel: string;
  transactionsCount: number;
  voidedCount: number;
  cashSalesInHour: number;
  cashUtangInHour: number;
  cashInInHour: number;
  expensesOutInHour: number;
  netCashInHour: number;
  gcashInHour: number;
  utangIssuedInHour: number;
  grossSalesInHour: number;
  cumulativeGrossSales: number;
  expectedCashInHand: number;
  hasActivity: boolean;
  isCurrentHour: boolean;
  autoSnapshot?: import('../types/pos').HourlyCashSnapshot;
  manualSnapshots: import('../types/pos').HourlyCashSnapshot[];
  latestManualSnapshot?: import('../types/pos').HourlyCashSnapshot;
}

/**
 * Computes the complete Opening + Hour-by-Hour Cash-in-Hand audit timeline for a single dateKey.
 * Shows exactly how much was made during each hour (e.g. 11 AM–12 PM, 12 PM–1 PM, 1 PM–2 PM)
 * and the exact running Expected Cash in Hand at every hour checkpoint, paired with any
 * saved AUTO or MANUAL cash-count snapshots.
 */
export function computeHourlyCashTimeline(params: {
  dateKey: string;
  sales: SaleTransaction[];
  utangPayments: UtangPaymentTransaction[];
  adjustments: CashDrawerAdjustment[];
  shift?: DailyShiftRecord;
  now?: Date;
  showAll24Hours?: boolean;
}): HourlyCashTimelineRow[] {
  const {
    dateKey,
    sales,
    utangPayments,
    adjustments,
    shift,
    now = new Date(),
    showAll24Hours = false,
  } = params;

  const openingFloat = roundCurrency(shift?.openingFloat || 0);
  const snapshots = shift?.hourlySnapshots || [];
  const todayKey = formatLocalDateKey(now);
  const isToday = dateKey === todayKey;
  const currentHour = now.getHours();

  // Accumulate per-hour buckets (0..23)
  const buckets = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    transactionsCount: 0,
    voidedCount: 0,
    cashSalesInHour: 0,
    cashUtangInHour: 0,
    cashInInHour: 0,
    expensesOutInHour: 0,
    gcashInHour: 0,
    utangIssuedInHour: 0,
    grossSalesInHour: 0,
  }));

  for (const sale of sales) {
    if (!isSameLocalDay(sale.createdAt, dateKey)) continue;
    const h = new Date(sale.createdAt).getHours();
    if (h < 0 || h > 23) continue;
    const b = buckets[h];
    if (sale.voided) {
      b.voidedCount += 1;
      continue;
    }
    b.transactionsCount += 1;
    b.cashSalesInHour += sale.cashCollected;
    b.gcashInHour += sale.gcashCollected;
    b.utangIssuedInHour += sale.utangAmount;
    b.grossSalesInHour += sale.grandTotal;
  }

  for (const pay of utangPayments) {
    if (!isSameLocalDay(pay.createdAt, dateKey)) continue;
    const h = new Date(pay.createdAt).getHours();
    if (h < 0 || h > 23) continue;
    const b = buckets[h];
    if (pay.paymentMethod === 'CASH') {
      b.cashUtangInHour += pay.amountPaid;
    } else {
      b.gcashInHour += pay.amountPaid;
    }
  }

  for (const adj of adjustments) {
    if (!isSameLocalDay(adj.createdAt, dateKey)) continue;
    const h = new Date(adj.createdAt).getHours();
    if (h < 0 || h > 23) continue;
    const b = buckets[h];
    if (adj.type === 'CASH_IN') {
      b.cashInInHour += adj.amount;
    } else {
      b.expensesOutInHour += adj.amount;
    }
  }

  const snapshotsByHour = new Map<number, import('../types/pos').HourlyCashSnapshot[]>();
  for (const snap of snapshots) {
    const arr = snapshotsByHour.get(snap.hour) || [];
    arr.push(snap);
    snapshotsByHour.set(snap.hour, arr);
  }
  for (const arr of snapshotsByHour.values()) {
    arr.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }

  // Build Opening row first (hour = -1)
  const openingSnaps = snapshotsByHour.get(-1) || [];
  const openingManuals = openingSnaps.filter((s) => s.source === 'MANUAL');
  const openingRow: HourlyCashTimelineRow = {
    hour: -1,
    slotLabel: 'Opening Float (Panukli)',
    checkpointLabel: shift?.openedAt
      ? `Opened ${new Date(shift.openedAt).toLocaleTimeString('en-PH', {
          hour: '2-digit',
          minute: '2-digit',
        })}`
      : 'Store Opening',
    transactionsCount: 0,
    voidedCount: 0,
    cashSalesInHour: 0,
    cashUtangInHour: 0,
    cashInInHour: 0,
    expensesOutInHour: 0,
    netCashInHour: 0,
    gcashInHour: 0,
    utangIssuedInHour: 0,
    grossSalesInHour: 0,
    cumulativeGrossSales: 0,
    expectedCashInHand: openingFloat,
    hasActivity: openingFloat > 0 || openingSnaps.length > 0,
    isCurrentHour: false,
    autoSnapshot: openingSnaps.find((s) => s.source === 'AUTO'),
    manualSnapshots: openingManuals,
    latestManualSnapshot: openingManuals[0],
  };

  let runningCash = openingFloat;
  let runningGross = 0;
  let minActiveHour = 24;
  let maxActiveHour = -1;

  const allHourRows: HourlyCashTimelineRow[] = buckets.map((b) => {
    const cashSalesInHour = roundCurrency(b.cashSalesInHour);
    const cashUtangInHour = roundCurrency(b.cashUtangInHour);
    const cashInInHour = roundCurrency(b.cashInInHour);
    const expensesOutInHour = roundCurrency(b.expensesOutInHour);
    const netCashInHour = roundCurrency(
      cashSalesInHour + cashUtangInHour + cashInInHour - expensesOutInHour
    );
    const gcashInHour = roundCurrency(b.gcashInHour);
    const utangIssuedInHour = roundCurrency(b.utangIssuedInHour);
    const grossSalesInHour = roundCurrency(b.grossSalesInHour);

    runningCash = roundCurrency(runningCash + netCashInHour);
    runningGross = roundCurrency(runningGross + grossSalesInHour);

    const hourSnaps = snapshotsByHour.get(b.hour) || [];
    const manualSnapshots = hourSnaps.filter((s) => s.source === 'MANUAL');
    const autoSnapshot = hourSnaps.find((s) => s.source === 'AUTO');
    const hasActivity =
      b.transactionsCount > 0 ||
      b.voidedCount > 0 ||
      cashUtangInHour > 0 ||
      gcashInHour > 0 ||
      cashInInHour > 0 ||
      expensesOutInHour > 0 ||
      hourSnaps.length > 0;

    if (hasActivity) {
      if (b.hour < minActiveHour) minActiveHour = b.hour;
      if (b.hour > maxActiveHour) maxActiveHour = b.hour;
    }

    const { slotLabel, checkpointLabel } = formatHourWindowLabel(b.hour);
    return {
      hour: b.hour,
      slotLabel,
      checkpointLabel,
      transactionsCount: b.transactionsCount,
      voidedCount: b.voidedCount,
      cashSalesInHour,
      cashUtangInHour,
      cashInInHour,
      expensesOutInHour,
      netCashInHour,
      gcashInHour,
      utangIssuedInHour,
      grossSalesInHour,
      cumulativeGrossSales: runningGross,
      expectedCashInHand: runningCash,
      hasActivity,
      isCurrentHour: isToday && b.hour === currentHour,
      autoSnapshot,
      manualSnapshots,
      latestManualSnapshot: manualSnapshots[0],
    };
  });

  if (showAll24Hours) {
    return [openingRow, ...allHourRows];
  }

  // Show store operating hours (8 AM – 9 PM by default, expanded to cover any earlier/later activity or current hour)
  const startHour = Math.min(8, minActiveHour < 24 ? minActiveHour : 8, isToday ? currentHour : 8);
  const endHour = Math.max(
    isToday ? Math.max(13, currentHour) : 20,
    maxActiveHour >= 0 ? maxActiveHour : 18
  );

  const visibleHours = allHourRows.filter(
    (row) => row.hasActivity || (row.hour >= startHour && row.hour <= endHour)
  );

  return [openingRow, ...visibleHours];
}

/**
 * Automatically creates or updates the system AUTO hourly cash-in-hand checkpoint for `targetHour`
 * on a DailyShiftRecord without ever overwriting manual physical cash counts or other hours.
 */
export function upsertAutoHourlySnapshot(params: {
  existingShift?: DailyShiftRecord;
  dateKey: string;
  targetHour: number;
  sales: SaleTransaction[];
  utangPayments: UtangPaymentTransaction[];
  adjustments: CashDrawerAdjustment[];
  now?: Date;
}): { shift: DailyShiftRecord; changed: boolean } {
  const {
    existingShift,
    dateKey,
    targetHour,
    sales,
    utangPayments,
    adjustments,
    now = new Date(),
  } = params;

  const baseShift: DailyShiftRecord = existingShift
    ? {
        ...existingShift,
        hourlySnapshots: [...(existingShift.hourlySnapshots || [])],
      }
    : {
        dateKey,
        openingFloat: 0,
        openedAt: now.toISOString(),
        hourlySnapshots: [],
      };

  const timeline = computeHourlyCashTimeline({
    dateKey,
    sales,
    utangPayments,
    adjustments,
    shift: baseShift,
    now,
    showAll24Hours: true,
  });

  const row = timeline.find((r) => r.hour === targetHour);
  if (!row) {
    return { shift: baseShift, changed: false };
  }

  const autoId = `auto-${dateKey}-h${targetHour}`;
  const existingAuto = (baseShift.hourlySnapshots || []).find(
    (s) => s.id === autoId || (s.source === 'AUTO' && s.hour === targetHour)
  );

  // Skip writing if identical auto snapshot already recorded
  if (
    existingAuto &&
    existingAuto.openingFloat === roundCurrency(baseShift.openingFloat) &&
    existingAuto.cashMadeThisHour === row.netCashInHour &&
    existingAuto.gcashThisHour === row.gcashInHour &&
    existingAuto.grossSalesThisHour === row.grossSalesInHour &&
    existingAuto.expensesThisHour === row.expensesOutInHour &&
    existingAuto.expectedCashInHand === row.expectedCashInHand
  ) {
    return { shift: baseShift, changed: false };
  }

  const nextSnapshot: import('../types/pos').HourlyCashSnapshot = {
    id: autoId,
    hour: targetHour,
    recordedAt: now.toISOString(),
    source: 'AUTO',
    openingFloat: roundCurrency(baseShift.openingFloat),
    cashMadeThisHour: row.netCashInHour,
    gcashThisHour: row.gcashInHour,
    grossSalesThisHour: row.grossSalesInHour,
    expensesThisHour: row.expensesOutInHour,
    expectedCashInHand: row.expectedCashInHand,
  };

  const filtered = (baseShift.hourlySnapshots || []).filter(
    (s) => !(s.source === 'AUTO' && s.hour === targetHour)
  );

  return {
    shift: {
      ...baseShift,
      hourlySnapshots: [...filtered, nextSnapshot],
    },
    changed: true,
  };
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Builds a spreadsheet-ready CSV of sales transactions for permanent external archiving.
 */
export function buildTransactionsCsv(sales: SaleTransaction[]): string {
  const headers = [
    'Date',
    'Time',
    'Receipt No',
    'Status',
    'Payment Type',
    'Customer',
    'Items Sold',
    'Total Qty',
    'Subtotal (PHP)',
    'Discount (PHP)',
    'Grand Total (PHP)',
    'Cash Collected (PHP)',
    'GCash Collected (PHP)',
    'Utang Added (PHP)',
  ];
  const rows = sales.map((s) => {
    const dt = new Date(s.createdAt);
    const dateStr = Number.isNaN(dt.getTime()) ? '' : formatLocalDateKey(dt);
    const timeStr = Number.isNaN(dt.getTime())
      ? ''
      : dt.toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const itemsDesc = s.items.map((i) => `${i.quantity}x ${i.name}`).join('; ');
    return [
      dateStr,
      timeStr,
      s.receiptNo,
      s.voided ? 'VOIDED' : 'COMPLETED',
      s.splitToUtang ? `${s.paymentType} + UTANG` : s.paymentType,
      s.customerName || '',
      itemsDesc,
      s.totalItems,
      s.subtotal.toFixed(2),
      s.discount.toFixed(2),
      s.grandTotal.toFixed(2),
      s.cashCollected.toFixed(2),
      s.gcashCollected.toFixed(2),
      s.utangAmount.toFixed(2),
    ].map(escapeCsvCell);
  });
  return [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
}

/**
 * Builds a spreadsheet-ready CSV of the hourly cash-in-hand audit table for a selected day.
 */
export function buildHourlyAuditCsv(
  dateKey: string,
  timeline: HourlyCashTimelineRow[]
): string {
  const headers = [
    'Date',
    'Time Slot',
    'Checkpoint',
    'Active Sales',
    'Voided Sales',
    'Cash Made This Hour (PHP)',
    'GCash This Hour (PHP)',
    'Expenses Out (PHP)',
    'Gross Sales This Hour (PHP)',
    'Expected Cash in Hand (PHP)',
    'Actual Cash Counted (PHP)',
    'Variance Short/Over (PHP)',
    'Cashier / Note',
  ];
  const rows = timeline.map((row) => {
    const manual = row.latestManualSnapshot;
    const noteText = manual
      ? [manual.cashierName ? `Cashier: ${manual.cashierName}` : '', manual.note || '']
          .filter(Boolean)
          .join(' | ')
      : row.autoSnapshot
      ? 'Auto-Saved Checkpoint'
      : '';
    return [
      dateKey,
      row.slotLabel,
      row.checkpointLabel,
      row.transactionsCount,
      row.voidedCount,
      row.netCashInHour.toFixed(2),
      row.gcashInHour.toFixed(2),
      row.expensesOutInHour.toFixed(2),
      row.grossSalesInHour.toFixed(2),
      row.expectedCashInHand.toFixed(2),
      manual && typeof manual.actualCashCounted === 'number'
        ? manual.actualCashCounted.toFixed(2)
        : '',
      manual && typeof manual.variance === 'number' ? manual.variance.toFixed(2) : '',
      noteText,
    ].map(escapeCsvCell);
  });
  return [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
}


