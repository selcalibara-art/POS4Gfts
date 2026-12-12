import React, { useMemo, useState } from 'react';
import {
  Printer,
  RotateCcw,
  Search,
  Banknote,
  Smartphone,
  BookOpen,
  TrendingUp,
  Wallet,
  PlusCircle,
  CheckCircle2,
  FileText,
  X,
  Trash2,
  Lock,
  Eye,
  EyeOff,
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  History,
} from 'lucide-react';
import {
  CashDrawerAdjustment,
  DailyShiftRecord,
  HourlyCashSnapshot,
  SaleTransaction,
  UtangPaymentTransaction,
  ZReadingReportData,
} from '../types/pos';
import {
  buildTransactionsCsv,
  computeDailyDrawerMetrics,
  formatDateKeyLabel,
  formatLocalDateKey,
  formatPHP,
  getAllRecordedDaysSummary,
  getTodayLocalDateString,
  isSameLocalDay,
  isValidOwnerPassword,
} from '../utils/posLogic';
import { SalesAnalyticsChart } from './SalesAnalyticsChart';
import { HourlyCashAuditPanel } from './HourlyCashAuditPanel';

interface TransactionsReportPageProps {
  sales: SaleTransaction[];
  utangPayments: UtangPaymentTransaction[];
  shifts: DailyShiftRecord[];
  adjustments: CashDrawerAdjustment[];
  onReprintSaleReceipt: (sale: SaleTransaction) => void;
  onVoidSale: (saleId: string) => void;
  onUpdateShiftRecord: (record: DailyShiftRecord) => void;
  onAddCashAdjustment: (adj: Omit<CashDrawerAdjustment, 'id'>) => void;
  onDeleteCashAdjustment: (adjId: string) => void;
  onPrintZReading: (zData: ZReadingReportData) => void;
}

export const TransactionsReportPage: React.FC<TransactionsReportPageProps> = React.memo(({
  sales,
  utangPayments,
  shifts,
  adjustments,
  onReprintSaleReceipt,
  onVoidSale,
  onUpdateShiftRecord,
  onAddCashAdjustment,
  onDeleteCashAdjustment,
  onPrintZReading,
}) => {
  const todayStr = getTodayLocalDateString();
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayStr);
  const [searchQuery, setSearchQuery] = useState('');
  const [voidTargetSale, setVoidTargetSale] = useState<SaleTransaction | null>(null);
  const [voidPassword, setVoidPassword] = useState('');
  const [showVoidPassword, setShowVoidPassword] = useState(false);
  const [voidPasswordError, setVoidPasswordError] = useState<string | null>(null);

  const openVoidSaleModal = (sale: SaleTransaction) => {
    setVoidTargetSale(sale);
    setVoidPassword('');
    setShowVoidPassword(false);
    setVoidPasswordError(null);
  };

  const closeVoidSaleModal = () => {
    setVoidTargetSale(null);
    setVoidPassword('');
    setShowVoidPassword(false);
    setVoidPasswordError(null);
  };

  const handleConfirmVoidSaleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTargetSale) return;
    if (!isValidOwnerPassword(voidPassword)) {
      setVoidPasswordError(
        'Incorrect owner password. Only the store owner password can void a transaction.'
      );
      return;
    }
    onVoidSale(voidTargetSale.id);
    closeVoidSaleModal();
  };

  // Collapsible All Recorded Days Archive drawer + Owner-Protected Expense Delete modal
  const [showAllDaysArchive, setShowAllDaysArchive] = useState(false);
  const [deleteAdjTarget, setDeleteAdjTarget] = useState<CashDrawerAdjustment | null>(null);
  const [deleteAdjPassword, setDeleteAdjPassword] = useState('');
  const [deleteAdjError, setDeleteAdjError] = useState<string | null>(null);

  // Modals for Opening Float, Petty Cash Expense, and Closing Cash Count
  const [isFloatModalOpen, setIsFloatModalOpen] = useState(false);
  const [openingFloatStr, setOpeningFloatStr] = useState('1000');

  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [adjType, setAdjType] = useState<'EXPENSE_OUT' | 'CASH_IN'>(
    'EXPENSE_OUT'
  );
  const [adjAmountStr, setAdjAmountStr] = useState('');
  const [adjReason, setAdjReason] = useState('');

  const [isClosingModalOpen, setIsClosingModalOpen] = useState(false);
  const [closingCountStr, setClosingCountStr] = useState('');
  const [closingNote, setClosingNote] = useState('');

  // Discover EVERY recorded calendar day across all history (never truncated to 7 days)
  const allRecordedDays = useMemo(
    () =>
      getAllRecordedDaysSummary(sales, utangPayments, shifts, adjustments),
    [sales, utangPayments, shifts, adjustments]
  );

  // Ensure the dropdown always includes the currently selected calendar date (even if empty)
  const dropdownDayOptions = useMemo(() => {
    const exists =
      selectedDateKey === 'ALL' ||
      allRecordedDays.some((d) => d.dateKey === selectedDateKey);
    if (exists) return allRecordedDays;
    const { label, shortLabel, isToday } = formatDateKeyLabel(
      selectedDateKey,
      todayStr
    );
    return [
      {
        dateKey: selectedDateKey,
        label,
        shortLabel,
        isToday,
        salesCount: 0,
        voidedCount: 0,
        grossSales: 0,
        cashCollected: 0,
        gcashCollected: 0,
        expectedCashInDrawer: 0,
        hourlyChecksCount: 0,
        manualChecksCount: 0,
        isClosed: false,
      },
      ...allRecordedDays,
    ].sort((a, b) => (a.dateKey < b.dateKey ? 1 : a.dateKey > b.dateKey ? -1 : 0));
  }, [allRecordedDays, selectedDateKey, todayStr]);

  const shiftSelectedDayBy = (deltaDays: number) => {
    const baseKey = selectedDateKey === 'ALL' ? todayStr : selectedDateKey;
    const [y, m, d] = baseKey.split('-').map(Number);
    const next = new Date(y, m - 1, d + deltaDays);
    setSelectedDateKey(formatLocalDateKey(next));
  };

  const targetDateFilter =
    selectedDateKey === 'ALL' ? undefined : selectedDateKey;

  const selectedDateLabel = useMemo(() => {
    if (selectedDateKey === 'ALL') return 'All Recorded Days (Full History)';
    const matched = dropdownDayOptions.find((d) => d.dateKey === selectedDateKey);
    return matched ? matched.label : formatDateKeyLabel(selectedDateKey, todayStr).label;
  }, [selectedDateKey, dropdownDayOptions, todayStr]);

  const metrics = useMemo(
    () =>
      computeDailyDrawerMetrics(
        sales,
        utangPayments,
        targetDateFilter,
        shifts,
        adjustments
      ),
    [sales, utangPayments, targetDateFilter, shifts, adjustments]
  );

  const currentShift = useMemo(
    () =>
      targetDateFilter
        ? shifts.find((s) => s.dateKey === targetDateFilter)
        : undefined,
    [shifts, targetDateFilter]
  );

  const filteredAdjustments = useMemo(
    () =>
      adjustments.filter((adj) =>
        isSameLocalDay(adj.createdAt, targetDateFilter)
      ),
    [adjustments, targetDateFilter]
  );

  const filteredSales = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sales.filter((s) => {
      if (!isSameLocalDay(s.createdAt, targetDateFilter)) return false;
      if (!q) return true;
      return (
        s.receiptNo.toLowerCase().includes(q) ||
        (s.customerName || '').toLowerCase().includes(q) ||
        s.paymentType.toLowerCase().includes(q) ||
        s.items.some((i) => i.name.toLowerCase().includes(q))
      );
    });
  }, [sales, searchQuery, targetDateFilter]);

  const handleOpenFloatModal = () => {
    setOpeningFloatStr(String(metrics.openingFloat || 1000));
    setIsFloatModalOpen(true);
  };

  const handleSaveOpeningFloat = (e: React.FormEvent) => {
    e.preventDefault();
    const dateKey = targetDateFilter || todayStr;
    const floatVal = Math.max(0, parseFloat(openingFloatStr) || 0);
    onUpdateShiftRecord({
      dateKey,
      openingFloat: floatVal,
      openedAt: currentShift?.openedAt || new Date().toISOString(),
      closedAt: currentShift?.closedAt,
      actualClosingCashCounted: currentShift?.actualClosingCashCounted,
      closingNote: currentShift?.closingNote,
      hourlySnapshots: currentShift?.hourlySnapshots || [],
    });
    setIsFloatModalOpen(false);
  };

  const handleSaveHourlySnapshot = (snapshot: HourlyCashSnapshot) => {
    const dateKey = targetDateFilter || todayStr;
    const existingSnapshots = currentShift?.hourlySnapshots || [];
    onUpdateShiftRecord({
      dateKey,
      openingFloat: currentShift?.openingFloat ?? metrics.openingFloat,
      openedAt: currentShift?.openedAt || new Date().toISOString(),
      closedAt: currentShift?.closedAt,
      actualClosingCashCounted: currentShift?.actualClosingCashCounted,
      closingNote: currentShift?.closingNote,
      hourlySnapshots: [...existingSnapshots, snapshot],
    });
  };

  const handleDeleteHourlySnapshot = (snapshotId: string) => {
    const dateKey = targetDateFilter || todayStr;
    const existingSnapshots = currentShift?.hourlySnapshots || [];
    onUpdateShiftRecord({
      dateKey,
      openingFloat: currentShift?.openingFloat ?? metrics.openingFloat,
      openedAt: currentShift?.openedAt || new Date().toISOString(),
      closedAt: currentShift?.closedAt,
      actualClosingCashCounted: currentShift?.actualClosingCashCounted,
      closingNote: currentShift?.closingNote,
      hourlySnapshots: existingSnapshots.filter((s) => s.id !== snapshotId),
    });
  };

  const handleExportTransactionsCsv = (exportAll: boolean) => {
    const targetSales = exportAll ? sales : filteredSales;
    const csv = buildTransactionsCsv(targetSales);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportAll
      ? `four-gifts-all-transactions-history-${todayStr}.csv`
      : `four-gifts-transactions-${selectedDateKey === 'ALL' ? 'all' : selectedDateKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmDeleteAdj = (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteAdjTarget) return;
    if (!isValidOwnerPassword(deleteAdjPassword)) {
      setDeleteAdjError(
        'Incorrect owner password. Only the store owner password can delete a cash drawer entry.'
      );
      return;
    }
    onDeleteCashAdjustment(deleteAdjTarget.id);
    setDeleteAdjTarget(null);
    setDeleteAdjPassword('');
    setDeleteAdjError(null);
  };

  const handleSaveExpenseAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.max(0.01, parseFloat(adjAmountStr) || 0);
    if (!adjReason.trim()) return;
    const dateKey = targetDateFilter || todayStr;
    const now = new Date();
    const [y, m, d] = dateKey.split('-').map(Number);
    const stampedDate = new Date(
      y,
      m - 1,
      d,
      now.getHours(),
      now.getMinutes(),
      now.getSeconds()
    );
    onAddCashAdjustment({
      createdAt: stampedDate.toISOString(),
      type: adjType,
      amount: amt,
      reason: adjReason.trim(),
    });
    setAdjAmountStr('');
    setAdjReason('');
    setIsExpenseModalOpen(false);
  };

  const handleOpenClosingModal = () => {
    setClosingCountStr(
      typeof currentShift?.actualClosingCashCounted === 'number'
        ? String(currentShift.actualClosingCashCounted)
        : metrics.expectedCashInDrawer.toFixed(2)
    );
    setClosingNote(currentShift?.closingNote || '');
    setIsClosingModalOpen(true);
  };

  const buildZReportData = (
    overrideActualCount?: number
  ): ZReadingReportData => {
    const dateKey = targetDateFilter || todayStr;
    const actualCount =
      overrideActualCount !== undefined
        ? overrideActualCount
        : metrics.actualClosingCashCounted;
    const variance =
      typeof actualCount === 'number'
        ? actualCount - metrics.expectedCashInDrawer
        : undefined;

    return {
      dateLabel: selectedDateLabel,
      dateKey,
      openingFloat: metrics.openingFloat,
      cashSales: metrics.cashSalesToday,
      cashUtangCollected: metrics.cashUtangCollectedToday,
      cashInAdjustments: metrics.cashInAdjustments,
      expenseOutAdjustments: metrics.expenseOutAdjustments,
      expectedCashInDrawer: metrics.expectedCashInDrawer,
      actualCashCounted: actualCount,
      cashVariance: variance,
      gcashSales: metrics.gcashSalesToday,
      gcashUtangCollected: metrics.gcashUtangCollectedToday,
      totalGcashCollected: metrics.gcashCollectedToday,
      newUtangIssued: metrics.newUtangIssuedToday,
      grossSales: metrics.grossSalesToday,
      grossProfit: metrics.realizedNetProfit,
      netProfitAfterExpenses: metrics.netProfitAfterExpenses,
      activeSalesCount: metrics.activeTransactionsCount,
      voidedSalesCount: metrics.voidedTransactionsCount,
    };
  };

  const handleSaveClosingAndPrintZ = (e: React.FormEvent) => {
    e.preventDefault();
    const dateKey = targetDateFilter || todayStr;
    const counted = Math.max(0, parseFloat(closingCountStr) || 0);
    onUpdateShiftRecord({
      dateKey,
      openingFloat: metrics.openingFloat,
      openedAt: currentShift?.openedAt || new Date().toISOString(),
      closedAt: new Date().toISOString(),
      actualClosingCashCounted: counted,
      closingNote: closingNote.trim() || undefined,
      hourlySnapshots: currentShift?.hourlySnapshots || [],
    });
    setIsClosingModalOpen(false);
    onPrintZReading(buildZReportData(counted));
  };

  return (
    <div className="space-y-6">
      {/* Top Filter & Permanent All-Days History Selection Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl leading-7 font-semibold text-[#181818]">
            Daily Cash Drawer, Hourly Audit &amp; Permanent Sales History
          </h2>
          <p className="text-sm leading-5 font-normal text-neutral-500 mt-1">
            All {allRecordedDays.length} recorded day{allRecordedDays.length === 1 ? '' : 's'} are saved permanently in Google Sheets — pick any past date or audit cash hour-by-hour
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Quick Prev / Date Picker / Next / Today Controls */}
          <div className="inline-flex items-center bg-white border border-neutral-300 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => shiftSelectedDayBy(-1)}
              aria-label="Previous Day"
              title="Previous Day"
              className="p-2 text-neutral-600 hover:text-[#181818] hover:bg-neutral-100 border-r border-neutral-200"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <label className="relative inline-flex items-center px-2.5 py-1.5 gap-1.5 cursor-pointer">
              <Calendar className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
              <span className="sr-only">Jump to any calendar date</span>
              <input
                id="jump-to-date-input"
                type="date"
                aria-label="Jump to any calendar date"
                value={selectedDateKey === 'ALL' ? todayStr : selectedDateKey}
                onChange={(e) => {
                  if (e.target.value) setSelectedDateKey(e.target.value);
                }}
                className="text-xs leading-4 font-semibold text-[#181818] bg-transparent focus:outline-none cursor-pointer"
              />
            </label>
            <button
              type="button"
              onClick={() => shiftSelectedDayBy(1)}
              aria-label="Next Day"
              title="Next Day"
              className="p-2 text-neutral-600 hover:text-[#181818] hover:bg-neutral-100 border-l border-neutral-200"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <select
            aria-label="Select Shift Day to Inspect"
            value={selectedDateKey}
            onChange={(e) => setSelectedDateKey(e.target.value)}
            className="px-3 py-2 text-sm leading-5 font-semibold bg-white border border-neutral-300 rounded-xl text-[#181818] focus:outline-none focus:ring-2 focus:ring-[#181818] max-w-xs"
          >
            {dropdownDayOptions.map((opt) => (
              <option key={opt.dateKey} value={opt.dateKey}>
                {opt.label}
                {opt.salesCount > 0 ? ` · ${opt.salesCount} sales (${formatPHP(opt.grossSales)})` : ''}
              </option>
            ))}
            <option value="ALL">
              All Recorded Days ({allRecordedDays.length} Days · Full History)
            </option>
          </select>

          <button
            type="button"
            onClick={() => setShowAllDaysArchive((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-sm leading-5 font-semibold rounded-xl border whitespace-nowrap ${
              showAllDaysArchive
                ? 'bg-[#181818] text-white border-[#181818]'
                : 'bg-white text-[#181818] border-neutral-300 hover:bg-neutral-50'
            }`}
          >
            <History className="w-4 h-4" />
            <span>All Days Archive ({allRecordedDays.length})</span>
          </button>

          <button
            type="button"
            onClick={() => handleExportTransactionsCsv(selectedDateKey === 'ALL')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm leading-5 font-semibold bg-white hover:bg-neutral-50 text-[#181818] border border-neutral-300 rounded-xl whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => onPrintZReading(buildZReportData())}
            className="inline-flex items-center gap-2 px-3 py-2 text-sm leading-5 font-semibold bg-[#181818] hover:bg-[#272727] text-white rounded-xl whitespace-nowrap"
          >
            <FileText className="w-4 h-4" />
            <span>Print Z-Reading</span>
          </button>
        </div>
      </div>

      {/* Permanent All-Days History Archive Table (Collapsible) */}
      {showAllDaysArchive && (
        <section
          aria-label="All Recorded Transaction Days Archive"
          className="bg-white border border-neutral-200/90 rounded-2xl overflow-hidden"
        >
          <div className="p-4 sm:p-5 border-b border-neutral-200 bg-[#F6F6F4]/70 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base leading-6 font-semibold text-[#181818]">
                Permanent Daily History Archive ({allRecordedDays.length} Recorded Days)
              </h3>
              <p className="text-xs leading-4 text-neutral-600 mt-0.5">
                No past day is ever auto-deleted — every transaction and hourly cash count is archived in your Google Sheet.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleExportTransactionsCsv(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs leading-4 font-semibold bg-[#181818] hover:bg-[#272727] text-white rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Full History CSV</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAllDaysArchive(false)}
                aria-label="Close Daily History Archive"
                className="p-1.5 text-neutral-500 hover:text-[#181818] rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-[#F6F6F4] border-b border-neutral-200 text-xs leading-4 font-medium text-neutral-500">
                <tr>
                  <th className="py-2.5 px-4 sm:px-6">Date</th>
                  <th className="py-2.5 px-3 text-center">Sales</th>
                  <th className="py-2.5 px-3 text-right">Gross Sales (₱)</th>
                  <th className="py-2.5 px-3 text-right">Cash Collected (₱)</th>
                  <th className="py-2.5 px-3 text-right">GCash (₱)</th>
                  <th className="py-2.5 px-3 text-right">Expected Drawer (₱)</th>
                  <th className="py-2.5 px-3 text-center">Hourly Checks</th>
                  <th className="py-2.5 px-4 sm:px-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200/80 text-sm leading-5">
                {allRecordedDays.map((day) => {
                  const isSelected = selectedDateKey === day.dateKey;
                  return (
                    <tr
                      key={day.dateKey}
                      className={isSelected ? 'bg-emerald-50/50' : 'hover:bg-[#F6F6F4]/60'}
                    >
                      <td className="py-3 px-4 sm:px-6 font-semibold text-[#181818] whitespace-nowrap">
                        {day.label}
                        {day.isClosed && (
                          <span className="ml-2 px-1.5 py-0.5 text-[11px] leading-4 bg-emerald-100 text-emerald-800 rounded font-semibold">
                            Closed
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center font-mono tabular-nums">
                        {day.salesCount}
                        {day.voidedCount > 0 && (
                          <span className="text-xs text-rose-600 ml-1">
                            ({day.voidedCount} void)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-[#181818]">
                        {formatPHP(day.grossSales)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700">
                        {formatPHP(day.cashCollected)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-blue-700">
                        {formatPHP(day.gcashCollected)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-[#181818]">
                        {formatPHP(day.expectedCashInDrawer)}
                      </td>
                      <td className="py-3 px-3 text-center text-xs leading-4 text-neutral-600">
                        {day.hourlyChecksCount > 0
                          ? `${day.hourlyChecksCount} saved (${day.manualChecksCount} counted)`
                          : '—'}
                      </td>
                      <td className="py-3 px-4 sm:px-6 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDateKey(day.dateKey);
                            setShowAllDaysArchive(false);
                          }}
                          className={`px-3 py-1.5 text-xs leading-4 font-semibold rounded-lg ${
                            isSelected
                              ? 'bg-[#181818] text-white'
                              : 'bg-[#F6F6F4] hover:bg-neutral-200 text-[#181818] border border-neutral-300'
                          }`}
                        >
                          {isSelected ? 'Viewing' : 'Inspect Day'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Store Opening-to-Closing Shift Register Bar */}
      {selectedDateKey !== 'ALL' && (
        <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-6">
            <div>
              <div className="text-xs leading-4 font-medium text-neutral-500">
                Morning Opening Float (Panukli)
              </div>
              <div className="flex items-center gap-2 mt-1">
                <span
                  data-testid="shift-opening-float"
                  className="font-mono text-xl leading-7 font-semibold tabular-nums text-[#181818]"
                >
                  {formatPHP(metrics.openingFloat)}
                </span>
                <button
                  type="button"
                  onClick={handleOpenFloatModal}
                  className="text-xs leading-4 font-semibold text-neutral-600 hover:text-[#181818] underline"
                >
                  Edit Float
                </button>
              </div>
            </div>

            <div className="h-8 w-px bg-neutral-200 hidden sm:block" />

            <div>
              <div className="text-xs leading-4 font-medium text-neutral-500">
                Petty Cash Expenses / Cash In
              </div>
              <div className="font-mono text-base leading-6 font-semibold tabular-nums mt-1">
                <span className="text-red-600">
                  -{formatPHP(metrics.expenseOutAdjustments)} out
                </span>
                {metrics.cashInAdjustments > 0 && (
                  <span className="text-emerald-700 ml-2">
                    +{formatPHP(metrics.cashInAdjustments)} in
                  </span>
                )}
              </div>
            </div>

            <div className="h-8 w-px bg-neutral-200 hidden sm:block" />

            <div>
              <div className="text-xs leading-4 font-medium text-neutral-500">
                Shift Closing Status
              </div>
              <div className="flex items-center gap-2 mt-1">
                {typeof metrics.actualClosingCashCounted === 'number' ? (
                  <span className="inline-flex items-center gap-1 text-sm leading-5 font-semibold text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      Closed · Counted {formatPHP(metrics.actualClosingCashCounted)}{' '}
                      (
                      {metrics.cashVariance === 0
                        ? 'Exact'
                        : (metrics.cashVariance || 0) > 0
                        ? `Over +${formatPHP(metrics.cashVariance || 0)}`
                        : `Short ${formatPHP(metrics.cashVariance || 0)}`}
                      )
                    </span>
                  </span>
                ) : (
                  <span className="text-sm leading-5 font-semibold text-amber-700">
                    Shift Open · Pending Closing Cash Count
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsExpenseModalOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-2 text-sm leading-5 font-semibold text-[#181818] bg-[#F6F6F4] hover:bg-neutral-200/80 border border-neutral-300 rounded-xl whitespace-nowrap"
            >
              <PlusCircle className="w-4 h-4" />
              <span>+ Log Petty Cash / Expense</span>
            </button>

            <button
              type="button"
              onClick={handleOpenClosingModal}
              className="inline-flex items-center gap-2 px-3 py-2 text-sm leading-5 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl whitespace-nowrap"
            >
              <Wallet className="w-4 h-4" />
              <span>Close Shift &amp; Count Drawer</span>
            </button>
          </div>
        </div>
      )}

      {/* 4 Financial Metric Cards (Heading 4: text-3xl leading-9 font-semibold tabular-nums) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {/* 1. Expected Cash in Drawer */}
        <div className="bg-white border border-neutral-200/90 rounded-2xl p-6 space-y-2">
          <div className="flex items-center justify-between text-xs leading-4 font-medium text-neutral-600">
            <span>1. Expected Cash in Drawer (₱)</span>
            <Banknote className="w-4 h-4 text-emerald-700" />
          </div>
          <div
            data-testid="metric-expected-cash"
            className="font-mono text-3xl leading-9 font-semibold tabular-nums text-[#181818]"
          >
            {formatPHP(metrics.expectedCashInDrawer)}
          </div>
          <div className="text-xs leading-4 font-normal text-neutral-500">
            Float: {formatPHP(metrics.openingFloat)} · Cash Sales:{' '}
            {formatPHP(metrics.cashSalesToday)} · Utang Paid:{' '}
            {formatPHP(metrics.cashUtangCollectedToday)}
            {metrics.expenseOutAdjustments > 0
              ? ` · Exp: -${formatPHP(metrics.expenseOutAdjustments)}`
              : ''}
          </div>
        </div>

        {/* 2. GCash Collected Today */}
        <div className="bg-white border border-neutral-200/90 rounded-2xl p-6 space-y-2">
          <div className="flex items-center justify-between text-xs leading-4 font-medium text-neutral-600">
            <span>2. GCash Collected (₱)</span>
            <Smartphone className="w-4 h-4 text-blue-600" />
          </div>
          <div
            data-testid="metric-gcash-collected"
            className="font-mono text-3xl leading-9 font-semibold tabular-nums text-[#181818]"
          >
            {formatPHP(metrics.gcashCollectedToday)}
          </div>
          <div className="text-xs leading-4 font-normal text-neutral-500">
            GCash Sales: {formatPHP(metrics.gcashSalesToday)} · Utang Paid
            (GCash): {formatPHP(metrics.gcashUtangCollectedToday)}
          </div>
        </div>

        {/* 3. New Utang Issued Today */}
        <div className="bg-white border border-neutral-200/90 rounded-2xl p-6 space-y-2">
          <div className="flex items-center justify-between text-xs leading-4 font-medium text-neutral-600">
            <span>3. New Utang Issued (₱)</span>
            <BookOpen className="w-4 h-4 text-amber-600" />
          </div>
          <div
            data-testid="metric-new-utang"
            className="font-mono text-3xl leading-9 font-semibold tabular-nums text-amber-700"
          >
            {formatPHP(metrics.newUtangIssuedToday)}
          </div>
          <div className="text-xs leading-4 font-normal text-neutral-500">
            Uncollected credit issued during selected period
          </div>
        </div>

        {/* 4. Gross Sales Today */}
        <div className="bg-white border border-neutral-200/90 rounded-2xl p-6 space-y-2">
          <div className="flex items-center justify-between text-xs leading-4 font-medium text-neutral-600">
            <span>4. Gross Sales (₱)</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div
            data-testid="metric-gross-sales"
            className="font-mono text-3xl leading-9 font-semibold tabular-nums text-emerald-700"
          >
            {formatPHP(metrics.grossSalesToday)}
          </div>
          <div className="text-xs leading-4 font-normal text-neutral-500">
            Active Sales: {metrics.activeTransactionsCount} · Exp Out:{' '}
            {formatPHP(metrics.expenseOutAdjustments)}
          </div>
        </div>
      </div>

      {/* Hourly Cash-in-Hand & Cashier Audit Panel */}
      {selectedDateKey !== 'ALL' ? (
        <HourlyCashAuditPanel
          dateKey={selectedDateKey}
          dateLabel={selectedDateLabel}
          sales={sales}
          utangPayments={utangPayments}
          adjustments={adjustments}
          shift={currentShift}
          onSaveHourlySnapshot={handleSaveHourlySnapshot}
          onDeleteHourlySnapshot={handleDeleteHourlySnapshot}
        />
      ) : (
        <div className="bg-white border border-neutral-200/90 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm leading-5 text-neutral-700">
            <span className="font-semibold text-[#181818]">Hourly Cash-in-Hand Audit:</span>{' '}
            Select a specific date above to inspect Opening Float, hour-by-hour cash made (12:00 PM, 1:00 PM, etc.), and log physical drawer counts.
          </div>
          <button
            type="button"
            onClick={() => setSelectedDateKey(todayStr)}
            className="px-3.5 py-2 text-xs leading-4 font-semibold bg-[#181818] hover:bg-[#272727] text-white rounded-xl"
          >
            Jump to Today&apos;s Hourly Audit
          </button>
        </div>
      )}

      {/* Daily & Weekly Sales & Profit Chart */}
      <SalesAnalyticsChart
        sales={sales}
        utangPayments={utangPayments}
        adjustments={adjustments}
        selectedDayKey={selectedDateKey}
        onSelectDayKey={(dayKey) => setSelectedDateKey(dayKey)}
      />

      {/* Petty Cash / Store Expenses List for Selected Period (if any) */}
      {filteredAdjustments.length > 0 && (
        <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-6">
          <div className="text-sm leading-5 font-semibold text-[#181818] mb-3">
            Petty Cash &amp; Drawer Adjustments ({filteredAdjustments.length})
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredAdjustments.map((adj) => (
              <div
                key={adj.id}
                className="p-3 bg-[#F6F6F4] border border-neutral-200 rounded-xl flex items-center justify-between gap-2 text-sm leading-5"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[#181818] truncate">
                    {adj.reason}
                  </div>
                  <div className="text-xs leading-4 font-medium text-neutral-500 mt-0.5">
                    {new Date(adj.createdAt).toLocaleString('en-PH', {
                      month: 'short',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`font-mono text-base leading-6 font-semibold tabular-nums ${
                      adj.type === 'EXPENSE_OUT'
                        ? 'text-red-600'
                        : 'text-emerald-700'
                    }`}
                  >
                    {adj.type === 'EXPENSE_OUT' ? '-' : '+'}
                    {formatPHP(adj.amount)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Delete adjustment ${adj.reason}`}
                    title="Owner password required to remove drawer entry"
                    onClick={() => {
                      setDeleteAdjTarget(adj);
                      setDeleteAdjPassword('');
                      setDeleteAdjError(null);
                    }}
                    className="p-1 text-neutral-400 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Transaction History Table */}
      <div className="bg-white border border-neutral-200/90 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-4 bg-[#F6F6F4]/60">
          <div>
            <h3 className="text-base leading-6 font-semibold text-[#181818]">
              Transaction History ({filteredSales.length})
            </h3>
            <p className="text-xs leading-4 font-normal text-neutral-500 mt-1">
              Reprint any thermal receipt or void a returned sale to restore product stock
            </p>
          </div>

          <div className="relative min-w-[260px] sm:w-80">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Receipt #, Customer, or Item..."
              aria-label="Search transactions by Receipt #, Customer, or Item"
              className="w-full pl-9 pr-3 py-2 text-sm leading-5 font-medium bg-white border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 bg-[#F6F6F4]/70 text-xs leading-4 font-medium text-neutral-500">
                <th className="py-3 px-4 sm:px-6">Receipt No.</th>
                <th className="py-3 px-3">Date &amp; Time</th>
                <th className="py-3 px-4">Items Sold</th>
                <th className="py-3 px-3">Payment / Customer</th>
                <th className="py-3 px-4 text-right">Total (₱)</th>
                <th className="py-3 px-3 text-right">Paid / Utang</th>
                <th className="py-3 px-4 sm:px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200/80">
              {filteredSales.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-12 px-6 text-center text-sm leading-5 font-normal text-neutral-500"
                  >
                    No transactions recorded for this date filter. Switch to "All Recorded Sessions" or complete a sale on the Cart Page.
                  </td>
                </tr>
              ) : (
                filteredSales.map((sale) => {
                  const dt = new Date(sale.createdAt);
                  return (
                    <tr
                      key={sale.id}
                      className={`transition-colors ${
                        sale.voided
                          ? 'bg-neutral-100/70 text-neutral-400'
                          : 'hover:bg-[#F6F6F4]/60'
                      }`}
                    >
                      <td className="py-4 px-4 sm:px-6 font-mono text-sm leading-5 font-semibold text-[#181818]">
                        <div className={sale.voided ? 'line-through' : ''}>
                          {sale.receiptNo}
                        </div>
                        {sale.voided && (
                          <span className="text-xs leading-4 font-sans font-semibold text-red-600">
                            VOIDED (Stock Restored)
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-3 text-xs leading-4 font-medium text-neutral-600 whitespace-nowrap">
                        {dt.toLocaleDateString('en-PH', {
                          month: 'short',
                          day: '2-digit',
                        })}{' '}
                        {dt.toLocaleTimeString('en-PH', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-4 px-4 max-w-xs">
                        <div className="truncate text-base leading-6 font-semibold text-[#181818]">
                          {sale.items
                            .map((i) => `${i.quantity}x ${i.name}`)
                            .join(', ')}
                        </div>
                        <div className="text-xs leading-4 font-medium text-neutral-500 mt-0.5">
                          {sale.totalItems} pcs total
                        </div>
                      </td>
                      <td className="py-4 px-3 text-xs leading-4">
                        <div className="font-semibold text-[#181818]">
                          {sale.paymentType}
                          {sale.splitToUtang ? ' + UTANG SPLIT' : ''}
                        </div>
                        {sale.customerName && (
                          <div className="text-neutral-600 font-medium mt-0.5">
                            Customer: {sale.customerName}
                          </div>
                        )}
                      </td>
                      <td className="py-4 px-4 text-right font-mono text-base leading-6 font-semibold tabular-nums text-[#181818]">
                        {formatPHP(sale.grandTotal)}
                      </td>
                      <td className="py-4 px-3 text-right font-mono text-xs leading-4 tabular-nums">
                        <div className="font-medium text-neutral-700">
                          Paid: {formatPHP(sale.amountTendered)}
                        </div>
                        {sale.utangAmount > 0 && (
                          <div className="text-amber-700 font-semibold mt-0.5">
                            Utang: {formatPHP(sale.utangAmount)}
                          </div>
                        )}
                      </td>
                      <td className="py-4 px-4 sm:px-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => onReprintSaleReceipt(sale)}
                            className="inline-flex items-center gap-1 px-3 py-2 text-xs leading-4 font-semibold text-[#181818] bg-[#F6F6F4] hover:bg-neutral-200 border border-neutral-300 rounded-lg"
                          >
                            <Printer className="w-4 h-4" />
                            <span>Reprint Receipt</span>
                          </button>

                          {!sale.voided && (
                            <button
                              type="button"
                              onClick={() => openVoidSaleModal(sale)}
                              className="inline-flex items-center gap-1 px-3 py-2 text-xs leading-4 font-semibold text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-lg"
                            >
                              <RotateCcw className="w-4 h-4" />
                              <span>Void / Return Sale</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal 1: Edit Morning Opening Float (Panukli) */}
      {isFloatModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181818]/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="float-modal-title"
        >
          <div className="bg-white border border-neutral-200 rounded-2xl max-w-sm w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 id="float-modal-title" className="text-lg leading-7 font-semibold text-[#181818]">
                Set Morning Opening Cash Float (Panukli)
              </h3>
              <button
                type="button"
                onClick={() => setIsFloatModalOpen(false)}
                aria-label="Close Float Modal"
                className="p-1 text-neutral-400 hover:text-[#181818]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveOpeningFloat} className="space-y-4">
              <div>
                <label
                  htmlFor="opening-float-input"
                  className="block text-sm leading-5 font-medium text-neutral-700 mb-2"
                >
                  Starting Cash / Coins in Drawer (₱)
                </label>
                <input
                  id="opening-float-input"
                  type="number"
                  min="0"
                  step="1"
                  required
                  value={openingFloatStr}
                  onChange={(e) => setOpeningFloatStr(e.target.value)}
                  className="w-full px-3 py-2 font-mono text-xl leading-7 font-semibold tabular-nums border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsFloatModalOpen(false)}
                  className="px-3 py-2 text-sm leading-5 font-semibold text-neutral-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#181818] hover:bg-[#272727] text-white text-sm leading-5 font-semibold rounded-xl"
                >
                  Save Opening Float
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Log Petty Cash Expense / Cash In-Out */}
      {isExpenseModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181818]/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="expense-modal-title"
        >
          <div className="bg-white border border-neutral-200 rounded-2xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 id="expense-modal-title" className="text-lg leading-7 font-semibold text-[#181818]">
                Log Petty Cash Expense or Drawer Cash-In
              </h3>
              <button
                type="button"
                onClick={() => setIsExpenseModalOpen(false)}
                aria-label="Close Petty Cash Modal"
                className="p-1 text-neutral-400 hover:text-[#181818]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveExpenseAdjustment} className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAdjType('EXPENSE_OUT')}
                  className={`py-2 px-3 rounded-xl text-sm leading-5 font-semibold border ${
                    adjType === 'EXPENSE_OUT'
                      ? 'bg-red-600 text-white border-red-600'
                      : 'bg-white text-neutral-700 border-neutral-300'
                  }`}
                >
                  Cash Out (Store Expense)
                </button>
                <button
                  type="button"
                  onClick={() => setAdjType('CASH_IN')}
                  className={`py-2 px-3 rounded-xl text-sm leading-5 font-semibold border ${
                    adjType === 'CASH_IN'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-neutral-700 border-neutral-300'
                  }`}
                >
                  Cash In (Add Change)
                </button>
              </div>

              <div>
                <label
                  htmlFor="adj-amount-input"
                  className="block text-sm leading-5 font-medium text-neutral-700 mb-2"
                >
                  Amount (₱) *
                </label>
                <input
                  id="adj-amount-input"
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={adjAmountStr}
                  onChange={(e) => setAdjAmountStr(e.target.value)}
                  placeholder="e.g. 50.00"
                  className="w-full px-3 py-2 font-mono text-xl leading-7 font-semibold tabular-nums border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                />
              </div>

              <div>
                <label
                  htmlFor="adj-reason-input"
                  className="block text-sm leading-5 font-medium text-neutral-700 mb-2"
                >
                  Reason / Description *
                </label>
                <input
                  id="adj-reason-input"
                  type="text"
                  required
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="e.g. Plastic sando bags, tricycle delivery, thermal roll..."
                  className="w-full px-3 py-2 text-sm leading-5 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsExpenseModalOpen(false)}
                  className="px-3 py-2 text-sm leading-5 font-semibold text-neutral-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#181818] hover:bg-[#272727] text-white text-sm leading-5 font-semibold rounded-xl"
                >
                  Save Drawer Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Close Shift & Count Physical Cash Drawer */}
      {isClosingModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181818]/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="closing-modal-title"
        >
          <div className="bg-white border border-neutral-200 rounded-2xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 id="closing-modal-title" className="text-lg leading-7 font-semibold text-[#181818]">
                Close Shift &amp; Reconcile Physical Cash Drawer
              </h3>
              <button
                type="button"
                onClick={() => setIsClosingModalOpen(false)}
                aria-label="Close Shift Modal"
                className="p-1 text-neutral-400 hover:text-[#181818]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveClosingAndPrintZ} className="space-y-4">
              <div className="p-4 bg-[#F6F6F4] border border-neutral-200 rounded-xl space-y-2 text-xs leading-4">
                <div className="flex justify-between">
                  <span className="text-neutral-600">Opening Float (Panukli):</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatPHP(metrics.openingFloat)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600">
                    + Cash Sales &amp; Cash Utang Collected:
                  </span>
                  <span className="font-mono font-semibold tabular-nums">
                    +{formatPHP(metrics.netCashFromSalesAndUtang)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600">- Petty Cash Expenses:</span>
                  <span className="font-mono font-semibold tabular-nums text-red-600">
                    -{formatPHP(metrics.expenseOutAdjustments)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-neutral-200 font-semibold text-[#181818] text-sm leading-5">
                  <span>Expected Cash in Drawer:</span>
                  <span className="font-mono text-base leading-6 tabular-nums">
                    {formatPHP(metrics.expectedCashInDrawer)}
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="closing-cash-counted-input"
                  className="block text-sm leading-5 font-semibold text-neutral-800 mb-2"
                >
                  Actual Physical Cash Counted in Box (₱) *
                </label>
                <input
                  id="closing-cash-counted-input"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={closingCountStr}
                  onChange={(e) => setClosingCountStr(e.target.value)}
                  className="w-full px-4 py-3 font-mono text-2xl leading-8 font-semibold tabular-nums text-right border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                />
              </div>

              <div>
                <label
                  htmlFor="closing-note-input"
                  className="block text-xs leading-4 font-medium text-neutral-700 mb-2"
                >
                  Closing Note (Optional)
                </label>
                <input
                  id="closing-note-input"
                  type="text"
                  value={closingNote}
                  onChange={(e) => setClosingNote(e.target.value)}
                  placeholder="e.g. Left ₱1,000 float for tomorrow morning"
                  className="w-full px-3 py-2 text-sm leading-5 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-neutral-200">
                <button
                  type="button"
                  onClick={() => setIsClosingModalOpen(false)}
                  className="px-3 py-2 text-sm leading-5 font-semibold text-neutral-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm leading-5 font-semibold rounded-xl"
                >
                  <Printer className="w-4 h-4" />
                  <span>Close Shift &amp; Print Z-Reading</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 4: Owner-Password Protected Void / Return Transaction Modal */}
      {voidTargetSale && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181818]/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="void-sale-modal-title"
        >
          <div className="bg-white border border-neutral-200 rounded-2xl max-w-md w-full overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200 bg-rose-50/70">
              <div className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-rose-700 shrink-0" />
                <h3
                  id="void-sale-modal-title"
                  className="text-lg leading-6 font-semibold text-[#181818]"
                >
                  Void / Return Sale Transaction
                </h3>
              </div>
              <button
                type="button"
                onClick={closeVoidSaleModal}
                aria-label="Close Void Transaction Modal"
                className="p-2 text-neutral-500 hover:text-[#181818] rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmVoidSaleSubmit} className="p-6 space-y-4">
              <div className="p-4 bg-[#F6F6F4] border border-neutral-200 rounded-xl space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs leading-4 font-semibold text-neutral-600">
                    {voidTargetSale.receiptNo}
                  </span>
                  <span className="font-mono text-base leading-6 font-semibold tabular-nums text-[#181818]">
                    {formatPHP(voidTargetSale.grandTotal)}
                  </span>
                </div>
                <div className="text-sm leading-5 font-semibold text-[#181818]">
                  {voidTargetSale.paymentType}
                  {voidTargetSale.customerName
                    ? ` · ${voidTargetSale.customerName}`
                    : ''}
                </div>
                <div className="text-xs leading-4 text-neutral-600">
                  Voiding this sale restores {voidTargetSale.totalItems} item
                  {voidTargetSale.totalItems === 1 ? '' : 's'} back to inventory
                  stock and marks the receipt as VOIDED.
                </div>
              </div>

              <div>
                <label
                  htmlFor="txn-void-owner-password"
                  className="block text-sm leading-5 font-semibold text-neutral-800 mb-1.5"
                >
                  Owner Password *
                </label>
                <div className="relative">
                  <input
                    id="txn-void-owner-password"
                    type={showVoidPassword ? 'text' : 'password'}
                    value={voidPassword}
                    onChange={(e) => {
                      setVoidPassword(e.target.value);
                      if (voidPasswordError) setVoidPasswordError(null);
                    }}
                    placeholder="Enter owner password..."
                    autoComplete="current-password"
                    autoFocus
                    required
                    className={`w-full pl-3.5 pr-10 py-2.5 text-sm leading-5 font-medium border rounded-xl focus:outline-none focus:ring-2 ${
                      voidPasswordError
                        ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500'
                        : 'border-neutral-300 bg-white focus:ring-[#181818]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowVoidPassword((v) => !v)}
                    aria-label={
                      showVoidPassword ? 'Hide password' : 'Show password'
                    }
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-neutral-500 hover:text-[#181818]"
                  >
                    {showVoidPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>

                {voidPasswordError ? (
                  <p
                    role="alert"
                    className="mt-2 flex items-center gap-1.5 text-xs leading-4 font-semibold text-rose-700"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{voidPasswordError}</span>
                  </p>
                ) : (
                  <p className="mt-1.5 text-xs leading-4 text-neutral-500">
                    Owner password authorization is required to void a sale
                    transaction.
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-200">
                <button
                  type="button"
                  onClick={closeVoidSaleModal}
                  className="px-3 py-2 text-sm leading-5 font-semibold text-neutral-600 hover:text-[#181818]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-4 py-2 bg-rose-700 hover:bg-rose-800 text-white text-sm leading-5 font-semibold rounded-xl"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Confirm Void Sale</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 5: Owner-Password Protected Delete Cash Drawer Adjustment */}
      {deleteAdjTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181818]/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-adj-modal-title"
        >
          <div className="bg-white border border-neutral-200 rounded-2xl max-w-md w-full overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200 bg-rose-50/70">
              <div className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-rose-700" />
                <h3
                  id="delete-adj-modal-title"
                  className="text-base leading-6 font-semibold text-[#181818]"
                >
                  Delete Petty Cash / Drawer Entry
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDeleteAdjTarget(null);
                  setDeleteAdjPassword('');
                  setDeleteAdjError(null);
                }}
                aria-label="Close Delete Drawer Entry Modal"
                className="p-1.5 text-neutral-500 hover:text-[#181818] rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmDeleteAdj} className="p-6 space-y-4">
              <div className="p-3.5 bg-[#F6F6F4] border border-neutral-200 rounded-xl text-xs leading-5 text-neutral-700">
                <div className="font-semibold text-[#181818]">
                  {deleteAdjTarget.reason} ({formatPHP(deleteAdjTarget.amount)})
                </div>
                <div>Enter your store owner password to remove this cash drawer record.</div>
              </div>
              <div>
                <label
                  htmlFor="delete-adj-owner-password"
                  className="block text-sm leading-5 font-semibold text-neutral-800 mb-1.5"
                >
                  Owner Password *
                </label>
                <input
                  id="delete-adj-owner-password"
                  type="password"
                  value={deleteAdjPassword}
                  onChange={(e) => {
                    setDeleteAdjPassword(e.target.value);
                    if (deleteAdjError) setDeleteAdjError(null);
                  }}
                  placeholder="Enter owner password..."
                  autoFocus
                  required
                  className="w-full px-3.5 py-2.5 text-sm leading-5 font-medium border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                />
                {deleteAdjError && (
                  <p role="alert" className="mt-2 text-xs leading-4 font-semibold text-rose-700">
                    {deleteAdjError}
                  </p>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-neutral-200">
                <button
                  type="button"
                  onClick={() => {
                    setDeleteAdjTarget(null);
                    setDeleteAdjPassword('');
                    setDeleteAdjError(null);
                  }}
                  className="px-3 py-2 text-sm leading-5 font-semibold text-neutral-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-rose-700 hover:bg-rose-800 text-white text-sm leading-5 font-semibold rounded-xl"
                >
                  Confirm Delete
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
});
