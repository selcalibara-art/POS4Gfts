import React, { useMemo, useState } from 'react';
import {
  Clock,
  ShieldCheck,
  Download,
  PlusCircle,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Lock,
  Eye,
  EyeOff,
  X,
} from 'lucide-react';
import {
  CashDrawerAdjustment,
  DailyShiftRecord,
  HourlyCashSnapshot,
  SaleTransaction,
  UtangPaymentTransaction,
} from '../types/pos';
import {
  buildHourlyAuditCsv,
  computeHourlyCashTimeline,
  formatHourWindowLabel,
  formatPHP,
  isValidOwnerPassword,
  roundCurrency,
} from '../utils/posLogic';

interface HourlyCashAuditPanelProps {
  dateKey: string;
  dateLabel: string;
  sales: SaleTransaction[];
  utangPayments: UtangPaymentTransaction[];
  adjustments: CashDrawerAdjustment[];
  shift?: DailyShiftRecord;
  onSaveHourlySnapshot: (snapshot: HourlyCashSnapshot) => void;
  onDeleteHourlySnapshot: (snapshotId: string) => void;
}

export const HourlyCashAuditPanel: React.FC<HourlyCashAuditPanelProps> = React.memo(
  ({
    dateKey,
    dateLabel,
    sales,
    utangPayments,
    adjustments,
    shift,
    onSaveHourlySnapshot,
    onDeleteHourlySnapshot,
  }) => {
    const [showAll24Hours, setShowAll24Hours] = useState(false);

    // Log Manual Cash-in-Hand Spot Check Modal state
    const [isCountModalOpen, setIsCountModalOpen] = useState(false);
    const [selectedHour, setSelectedHour] = useState<number>(() => new Date().getHours());
    const [actualCashStr, setActualCashStr] = useState('');
    const [cashierName, setCashierName] = useState('');
    const [countNote, setCountNote] = useState('');

    // Owner-Password Protected Delete Snapshot Modal state
    const [deleteTarget, setDeleteTarget] = useState<HourlyCashSnapshot | null>(null);
    const [deletePassword, setDeletePassword] = useState('');
    const [showDeletePassword, setShowDeletePassword] = useState(false);
    const [deletePasswordError, setDeletePasswordError] = useState<string | null>(null);

    const fullTimeline = useMemo(
      () =>
        computeHourlyCashTimeline({
          dateKey,
          sales,
          utangPayments,
          adjustments,
          shift,
          showAll24Hours: true,
        }),
      [dateKey, sales, utangPayments, adjustments, shift]
    );

    const visibleTimeline = useMemo(
      () =>
        showAll24Hours
          ? fullTimeline
          : computeHourlyCashTimeline({
              dateKey,
              sales,
              utangPayments,
              adjustments,
              shift,
              showAll24Hours: false,
            }),
      [showAll24Hours, fullTimeline, dateKey, sales, utangPayments, adjustments, shift]
    );

    const manualCountTotal = useMemo(
      () => (shift?.hourlySnapshots || []).filter((s) => s.source === 'MANUAL').length,
      [shift]
    );

    const autoCountTotal = useMemo(
      () => (shift?.hourlySnapshots || []).filter((s) => s.source === 'AUTO').length,
      [shift]
    );

    const selectedHourRow = useMemo(
      () => fullTimeline.find((r) => r.hour === selectedHour) || fullTimeline[0],
      [fullTimeline, selectedHour]
    );

    const openCountModalForHour = (hour: number) => {
      const row = fullTimeline.find((r) => r.hour === hour);
      setSelectedHour(hour);
      setActualCashStr(row ? row.expectedCashInHand.toFixed(2) : '0.00');
      setCashierName(row?.latestManualSnapshot?.cashierName || '');
      setCountNote('');
      setIsCountModalOpen(true);
    };

    const parsedActualCash = parseFloat(actualCashStr);
    const liveVariance =
      !Number.isNaN(parsedActualCash) && selectedHourRow
        ? roundCurrency(parsedActualCash - selectedHourRow.expectedCashInHand)
        : null;

    const handleSubmitManualCount = (e: React.FormEvent) => {
      e.preventDefault();
      if (!selectedHourRow) return;
      const counted = Math.max(0, roundCurrency(parseFloat(actualCashStr) || 0));
      const expected = roundCurrency(selectedHourRow.expectedCashInHand);
      const variance = roundCurrency(counted - expected);

      const snapshot: HourlyCashSnapshot = {
        id: `manual-${dateKey}-h${selectedHour}-${Date.now()}`,
        hour: selectedHour,
        recordedAt: new Date().toISOString(),
        source: 'MANUAL',
        openingFloat: roundCurrency(shift?.openingFloat || 0),
        cashMadeThisHour: selectedHourRow.netCashInHour,
        gcashThisHour: selectedHourRow.gcashInHour,
        grossSalesThisHour: selectedHourRow.grossSalesInHour,
        expensesThisHour: selectedHourRow.expensesOutInHour,
        expectedCashInHand: expected,
        actualCashCounted: counted,
        variance,
        cashierName: cashierName.trim() || undefined,
        note: countNote.trim() || undefined,
      };

      onSaveHourlySnapshot(snapshot);
      setIsCountModalOpen(false);
    };

    const openDeleteSnapshotModal = (snap: HourlyCashSnapshot) => {
      setDeleteTarget(snap);
      setDeletePassword('');
      setShowDeletePassword(false);
      setDeletePasswordError(null);
    };

    const closeDeleteSnapshotModal = () => {
      setDeleteTarget(null);
      setDeletePassword('');
      setShowDeletePassword(false);
      setDeletePasswordError(null);
    };

    const handleConfirmDeleteSnapshot = (e: React.FormEvent) => {
      e.preventDefault();
      if (!deleteTarget) return;
      if (!isValidOwnerPassword(deletePassword)) {
        setDeletePasswordError(
          'Incorrect owner password. Only the store owner password can remove an hourly cash audit entry.'
        );
        return;
      }
      onDeleteHourlySnapshot(deleteTarget.id);
      closeDeleteSnapshotModal();
    };

    const handleExportHourlyCsv = () => {
      const csv = buildHourlyAuditCsv(dateKey, fullTimeline);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `four-gifts-hourly-cash-audit-${dateKey}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    };

    return (
      <section
        aria-label="Hourly Cash-in-Hand and Cashier Audit"
        className="bg-white border border-neutral-200/90 rounded-2xl overflow-hidden"
      >
        <div className="p-4 sm:p-6 border-b border-neutral-200 bg-[#F6F6F4]/60 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#181818] shrink-0" />
              <h3 className="text-base leading-6 font-semibold text-[#181818]">
                Hourly Cash-in-Hand &amp; Cashier Audit ({dateLabel})
              </h3>
            </div>
            <p className="text-xs leading-4 font-normal text-neutral-600 mt-1">
              Track opening float, how much was made every hour (e.g. 12:00 PM, 1:00 PM), and expected cash in drawer.{' '}
              <span className="font-semibold text-[#181818]">
                {autoCountTotal} auto-saved
              </span>{' '}
              ·{' '}
              <span className="font-semibold text-emerald-700">
                {manualCountTotal} physical count{manualCountTotal === 1 ? '' : 's'} logged
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAll24Hours((v) => !v)}
              className="px-3 py-2 text-xs leading-4 font-semibold text-neutral-700 bg-white hover:bg-neutral-50 border border-neutral-300 rounded-xl whitespace-nowrap"
            >
              {showAll24Hours ? 'Show Store Hours' : 'Show All 24 Hours'}
            </button>

            <button
              type="button"
              onClick={handleExportHourlyCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs leading-4 font-semibold text-[#181818] bg-white hover:bg-neutral-50 border border-neutral-300 rounded-xl whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Hourly CSV</span>
            </button>

            <button
              type="button"
              onClick={() => openCountModalForHour(new Date().getHours())}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs leading-4 font-semibold text-white bg-[#181818] hover:bg-[#272727] rounded-xl whitespace-nowrap"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Save Cash-in-Hand Count</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 bg-[#F6F6F4]/70 text-xs leading-4 font-medium text-neutral-500">
                <th className="py-3 px-4 sm:px-6">Hour Window / Checkpoint</th>
                <th className="py-3 px-3 text-center">Sales</th>
                <th className="py-3 px-4 text-right">Made This Hour (Cash / Gross)</th>
                <th className="py-3 px-4 text-right">Expected Cash in Hand (₱)</th>
                <th className="py-3 px-4">Saved Physical Count &amp; Variance</th>
                <th className="py-3 px-4 sm:px-6 text-right">Audit Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200/80">
              {visibleTimeline.map((row) => {
                const manual = row.latestManualSnapshot;
                const isOpening = row.hour < 0;
                const isShort =
                  manual && typeof manual.variance === 'number' && manual.variance < -0.009;
                const isOver =
                  manual && typeof manual.variance === 'number' && manual.variance > 0.009;
                const isExact =
                  manual && typeof manual.variance === 'number' && Math.abs(manual.variance) <= 0.009;

                return (
                  <tr
                    key={row.hour}
                    data-testid={`hourly-row-${row.hour}`}
                    className={`transition-colors ${
                      isOpening
                        ? 'bg-[#F6F6F4]/80'
                        : row.isCurrentHour
                        ? 'bg-emerald-50/40'
                        : row.hasActivity
                        ? 'bg-white hover:bg-[#F6F6F4]/50'
                        : 'bg-white/60 text-neutral-400'
                    }`}
                  >
                    <td className="py-3.5 px-4 sm:px-6 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-sm leading-5 font-semibold ${
                            isOpening || row.hasActivity || row.isCurrentHour
                              ? 'text-[#181818]'
                              : 'text-neutral-500'
                          }`}
                        >
                          {row.slotLabel}
                        </span>
                        {row.isCurrentHour && (
                          <span className="px-2 py-0.5 text-[11px] leading-4 font-semibold bg-[#181818] text-white rounded">
                            NOW
                          </span>
                        )}
                      </div>
                      <div className="text-xs leading-4 text-neutral-500 mt-0.5">
                        {row.checkpointLabel}
                        {row.autoSnapshot && (
                          <span className="ml-2 text-emerald-700 font-medium">
                            · Auto-Saved{' '}
                            {new Date(row.autoSnapshot.recordedAt).toLocaleTimeString('en-PH', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3.5 px-3 text-center whitespace-nowrap">
                      {isOpening ? (
                        <span className="text-xs leading-4 font-medium text-neutral-500">—</span>
                      ) : (
                        <div className="space-y-0.5">
                          <div
                            className={`font-mono text-sm leading-5 font-semibold tabular-nums ${
                              row.transactionsCount > 0 ? 'text-[#181818]' : 'text-neutral-400'
                            }`}
                          >
                            {row.transactionsCount}
                          </div>
                          {row.voidedCount > 0 && (
                            <div className="text-[11px] leading-4 font-semibold text-rose-600">
                              {row.voidedCount} void{row.voidedCount === 1 ? '' : 's'}
                            </div>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right whitespace-nowrap font-mono tabular-nums">
                      {isOpening ? (
                        <span className="text-xs leading-4 font-sans font-medium text-neutral-500">
                          Starting Panukli
                        </span>
                      ) : (
                        <div>
                          <div
                            className={`text-sm leading-5 font-semibold ${
                              row.netCashInHour > 0
                                ? 'text-emerald-700'
                                : row.netCashInHour < 0
                                ? 'text-rose-600'
                                : 'text-neutral-400'
                            }`}
                          >
                            {row.netCashInHour > 0 ? '+' : ''}
                            {formatPHP(row.netCashInHour)}
                          </div>
                          {(row.grossSalesInHour > 0 ||
                            row.gcashInHour > 0 ||
                            row.expensesOutInHour > 0) && (
                            <div className="text-[11px] leading-4 text-neutral-500 mt-0.5">
                              Gross {formatPHP(row.grossSalesInHour)}
                              {row.gcashInHour > 0 ? ` · GCash ${formatPHP(row.gcashInHour)}` : ''}
                              {row.expensesOutInHour > 0
                                ? ` · Exp -${formatPHP(row.expensesOutInHour)}`
                                : ''}
                            </div>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div
                        data-testid={`hourly-expected-${row.hour}`}
                        className="font-mono text-base leading-6 font-semibold tabular-nums text-[#181818]"
                      >
                        {formatPHP(row.expectedCashInHand)}
                      </div>
                      {!isOpening && row.cumulativeGrossSales > 0 && (
                        <div className="font-mono text-[11px] leading-4 tabular-nums text-neutral-500 mt-0.5">
                          Day Gross: {formatPHP(row.cumulativeGrossSales)}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      {manual ? (
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-sm leading-5 font-semibold tabular-nums text-[#181818]">
                                Counted {formatPHP(manual.actualCashCounted || 0)}
                              </span>
                              {isExact && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs leading-4 font-semibold bg-emerald-100 text-emerald-800 rounded">
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>EXACT</span>
                                </span>
                              )}
                              {isShort && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs leading-4 font-semibold bg-rose-100 text-rose-800 rounded">
                                  <AlertTriangle className="w-3 h-3" />
                                  <span>SHORT {formatPHP(manual.variance || 0)}</span>
                                </span>
                              )}
                              {isOver && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs leading-4 font-semibold bg-amber-100 text-amber-900 rounded">
                                  <span>OVER +{formatPHP(manual.variance || 0)}</span>
                                </span>
                              )}
                            </div>
                            <div className="text-xs leading-4 text-neutral-600">
                              Saved{' '}
                              {new Date(manual.recordedAt).toLocaleTimeString('en-PH', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                              {manual.cashierName ? ` · Cashier: ${manual.cashierName}` : ''}
                              {manual.note ? ` · ${manual.note}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => openDeleteSnapshotModal(manual)}
                            aria-label={`Delete cash count for ${row.slotLabel}`}
                            title="Owner password required to remove audit check"
                            className="p-1 text-neutral-400 hover:text-rose-600 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs leading-4 text-neutral-400">
                          {row.autoSnapshot ? 'System auto-logged' : 'No physical count yet'}
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 sm:px-6 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openCountModalForHour(row.hour)}
                        aria-label={`Count cash for ${row.slotLabel}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs leading-4 font-semibold text-[#181818] bg-[#F6F6F4] hover:bg-neutral-200 border border-neutral-300 rounded-lg"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>{manual ? 'Re-Count' : 'Count Cash'}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Modal: Save Physical Hourly Cash-in-Hand Spot Check */}
        {isCountModalOpen && selectedHourRow && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#181818]/65 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="hourly-count-modal-title"
          >
            <div className="bg-white border border-neutral-200 rounded-2xl max-w-md w-full overflow-hidden shadow-xl">
              <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200 bg-[#F6F6F4]/70">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[#181818]" />
                  <h3
                    id="hourly-count-modal-title"
                    className="text-base leading-6 font-semibold text-[#181818]"
                  >
                    Save Hourly Cash-in-Hand Count
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCountModalOpen(false)}
                  aria-label="Close Hourly Cash Count Modal"
                  className="p-1.5 text-neutral-500 hover:text-[#181818] rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSubmitManualCount} className="p-6 space-y-4">
                <div>
                  <label
                    htmlFor="hourly-slot-select"
                    className="block text-xs leading-4 font-semibold text-neutral-700 mb-1.5"
                  >
                    Hour Checkpoint
                  </label>
                  <select
                    id="hourly-slot-select"
                    value={selectedHour}
                    onChange={(e) => {
                      const nextHr = Number(e.target.value);
                      setSelectedHour(nextHr);
                      const matched = fullTimeline.find((r) => r.hour === nextHr);
                      if (matched) {
                        setActualCashStr(matched.expectedCashInHand.toFixed(2));
                      }
                    }}
                    className="w-full px-3 py-2 text-sm leading-5 font-semibold bg-white border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                  >
                    {fullTimeline.map((r) => (
                      <option key={r.hour} value={r.hour}>
                        {r.slotLabel} ({r.checkpointLabel})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="p-4 bg-[#F6F6F4] border border-neutral-200 rounded-xl space-y-1.5 text-xs leading-4">
                  <div className="flex justify-between">
                    <span className="text-neutral-600">Opening Float (Panukli):</span>
                    <span className="font-mono font-semibold tabular-nums text-[#181818]">
                      {formatPHP(shift?.openingFloat || 0)}
                    </span>
                  </div>
                  {selectedHour >= 0 && (
                    <div className="flex justify-between">
                      <span className="text-neutral-600">
                        Net Cash Made ({selectedHourRow.slotLabel}):
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-emerald-700">
                        {selectedHourRow.netCashInHour >= 0 ? '+' : ''}
                        {formatPHP(selectedHourRow.netCashInHour)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between pt-2 border-t border-neutral-200 text-sm leading-5 font-semibold text-[#181818]">
                    <span>Expected Cash in Hand:</span>
                    <span className="font-mono text-base leading-6 tabular-nums">
                      {formatPHP(selectedHourRow.expectedCashInHand)}
                    </span>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="hourly-actual-cash-input"
                    className="block text-sm leading-5 font-semibold text-neutral-800 mb-1.5"
                  >
                    Actual Physical Cash Counted (₱) *
                  </label>
                  <input
                    id="hourly-actual-cash-input"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={actualCashStr}
                    onChange={(e) => setActualCashStr(e.target.value)}
                    className="w-full px-4 py-2.5 font-mono text-2xl leading-8 font-semibold tabular-nums text-right border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                  />
                  {liveVariance !== null && (
                    <div
                      className={`mt-2 text-xs leading-4 font-semibold ${
                        liveVariance < -0.009
                          ? 'text-rose-700'
                          : liveVariance > 0.009
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                      }`}
                    >
                      {Math.abs(liveVariance) <= 0.009
                        ? 'Exact match with expected drawer cash.'
                        : liveVariance < 0
                        ? `Drawer is SHORT by ${formatPHP(Math.abs(liveVariance))}!`
                        : `Drawer is OVER by +${formatPHP(liveVariance)}.`}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="hourly-cashier-name-input"
                      className="block text-xs leading-4 font-medium text-neutral-700 mb-1"
                    >
                      Cashier on Duty
                    </label>
                    <input
                      id="hourly-cashier-name-input"
                      type="text"
                      value={cashierName}
                      onChange={(e) => setCashierName(e.target.value)}
                      placeholder="e.g. Maria, Juan"
                      className="w-full px-3 py-2 text-sm leading-5 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="hourly-count-note-input"
                      className="block text-xs leading-4 font-medium text-neutral-700 mb-1"
                    >
                      Note (Optional)
                    </label>
                    <input
                      id="hourly-count-note-input"
                      type="text"
                      value={countNote}
                      onChange={(e) => setCountNote(e.target.value)}
                      placeholder="e.g. 12pm spot check"
                      className="w-full px-3 py-2 text-sm leading-5 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-200">
                  <button
                    type="button"
                    onClick={() => setIsCountModalOpen(false)}
                    className="px-3 py-2 text-sm leading-5 font-semibold text-neutral-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-[#181818] hover:bg-[#272727] text-white text-sm leading-5 font-semibold rounded-xl"
                  >
                    Save Audit Count
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Owner-Password Protected Delete Hourly Count */}
        {deleteTarget && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#181818]/65 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-hourly-modal-title"
          >
            <div className="bg-white border border-neutral-200 rounded-2xl max-w-md w-full overflow-hidden shadow-xl">
              <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200 bg-rose-50/70">
                <div className="flex items-center gap-2">
                  <Lock className="w-5 h-5 text-rose-700" />
                  <h3
                    id="delete-hourly-modal-title"
                    className="text-base leading-6 font-semibold text-[#181818]"
                  >
                    Remove Hourly Cash Audit Entry
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={closeDeleteSnapshotModal}
                  aria-label="Close Delete Audit Modal"
                  className="p-1.5 text-neutral-500 hover:text-[#181818] rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleConfirmDeleteSnapshot} className="p-6 space-y-4">
                <div className="p-3.5 bg-[#F6F6F4] border border-neutral-200 rounded-xl text-xs leading-5 text-neutral-700">
                  <div className="font-semibold text-[#181818]">
                    {formatHourWindowLabel(deleteTarget.hour).slotLabel} · Counted{' '}
                    {formatPHP(deleteTarget.actualCashCounted || 0)}
                  </div>
                  <div>
                    Cashiers cannot erase saved drawer counts. Enter your owner password to remove this audit entry.
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="hourly-delete-owner-password"
                    className="block text-sm leading-5 font-semibold text-neutral-800 mb-1.5"
                  >
                    Owner Password *
                  </label>
                  <div className="relative">
                    <input
                      id="hourly-delete-owner-password"
                      type={showDeletePassword ? 'text' : 'password'}
                      value={deletePassword}
                      onChange={(e) => {
                        setDeletePassword(e.target.value);
                        if (deletePasswordError) setDeletePasswordError(null);
                      }}
                      placeholder="Enter owner password..."
                      autoFocus
                      required
                      className={`w-full pl-3.5 pr-10 py-2.5 text-sm leading-5 font-medium border rounded-xl focus:outline-none focus:ring-2 ${
                        deletePasswordError
                          ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500'
                          : 'border-neutral-300 bg-white focus:ring-[#181818]'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowDeletePassword((v) => !v)}
                      aria-label={showDeletePassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-neutral-500 hover:text-[#181818]"
                    >
                      {showDeletePassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  {deletePasswordError && (
                    <p
                      role="alert"
                      className="mt-2 flex items-center gap-1.5 text-xs leading-4 font-semibold text-rose-700"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{deletePasswordError}</span>
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-200">
                  <button
                    type="button"
                    onClick={closeDeleteSnapshotModal}
                    className="px-3 py-2 text-sm leading-5 font-semibold text-neutral-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-rose-700 hover:bg-rose-800 text-white text-sm leading-5 font-semibold rounded-xl"
                  >
                    Confirm Remove
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </section>
    );
  }
);
