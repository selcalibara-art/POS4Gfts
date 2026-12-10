import React, { useMemo, useState } from 'react';
import {
  Search,
  Wallet,
  Printer,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  X,
  Trash2,
  Lock,
  Eye,
  EyeOff,
  AlertTriangle,
} from 'lucide-react';
import {
  CustomerUtangSummary,
  SaleTransaction,
  UtangPaymentTransaction,
} from '../types/pos';
import {
  formatPHP,
  isValidDeviceAccessPassword,
  isValidOwnerPassword,
  roundCurrency,
  type UtangVoidOrRemoveRequest,
} from '../utils/posLogic';

type UtangRemovalTarget =
  | { kind: 'CUSTOMER'; customer: CustomerUtangSummary }
  | { kind: 'SALE'; customerName: string; sale: SaleTransaction }
  | { kind: 'PAYMENT'; customerName: string; payment: UtangPaymentTransaction };

interface UtangLedgerPageProps {
  customerSummaries: CustomerUtangSummary[];
  onRecordUtangPayment: (payload: {
    customerName: string;
    previousBalance: number;
    amountPaid: number;
    paymentMethod: 'CASH' | 'GCASH';
    gcashRefNo?: string;
    note?: string;
  }) => void;
  onVoidOrRemoveUtang: (request: UtangVoidOrRemoveRequest) => void;
  onReprintSaleReceipt: (sale: SaleTransaction) => void;
  onReprintPaymentReceipt: (payment: UtangPaymentTransaction) => void;
}

export const UtangLedgerPage: React.FC<UtangLedgerPageProps> = React.memo(({
  customerSummaries,
  onRecordUtangPayment,
  onVoidOrRemoveUtang,
  onReprintSaleReceipt,
  onReprintPaymentReceipt,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'UNPAID' | 'ALL'>('UNPAID');
  const [expandedCustomer, setExpandedCustomer] = useState<string | null>(null);

  // Settle / Record Payment Modal state
  const [paymentModalCustomer, setPaymentModalCustomer] =
    useState<CustomerUtangSummary | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'GCASH'>('CASH');
  const [amountPaidStr, setAmountPaidStr] = useState('');
  const [gcashRefNo, setGcashRefNo] = useState('');
  const [paymentNote, setPaymentNote] = useState('');

  const totalOutstandingStoreUtang = useMemo(
    () =>
      roundCurrency(
        customerSummaries.reduce((acc, c) => acc + c.currentBalance, 0)
      ),
    [customerSummaries]
  );

  const unpaidCustomersCount = useMemo(
    () => customerSummaries.filter((c) => c.currentBalance > 0.009).length,
    [customerSummaries]
  );

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customerSummaries.filter((c) => {
      if (statusFilter === 'UNPAID' && c.currentBalance <= 0.009) {
        return false;
      }
      if (!q) return true;
      return (
        c.customerName.toLowerCase().includes(q) ||
        c.dueDateOrNotes.some((n) => n.toLowerCase().includes(q))
      );
    });
  }, [customerSummaries, searchQuery, statusFilter]);

  const openPaymentModal = (customer: CustomerUtangSummary) => {
    setPaymentModalCustomer(customer);
    setPaymentMethod('CASH');
    setAmountPaidStr(customer.currentBalance.toFixed(2));
    setGcashRefNo('');
    setPaymentNote('');
  };

  // Password-Protected Void / Remove Utang Modal state
  const [removalTarget, setRemovalTarget] = useState<UtangRemovalTarget | null>(
    null
  );
  const [removalMode, setRemovalMode] = useState<'VOID' | 'REMOVE'>('VOID');
  const [restoreStock, setRestoreStock] = useState(true);
  const [voidPassword, setVoidPassword] = useState('');
  const [showVoidPassword, setShowVoidPassword] = useState(false);
  const [voidPasswordError, setVoidPasswordError] = useState<string | null>(
    null
  );

  const openRemovalModal = (target: UtangRemovalTarget) => {
    setRemovalTarget(target);
    setRemovalMode('VOID');
    setRestoreStock(true);
    setVoidPassword('');
    setShowVoidPassword(false);
    setVoidPasswordError(null);
  };

  const closeRemovalModal = () => {
    setRemovalTarget(null);
    setVoidPassword('');
    setShowVoidPassword(false);
    setVoidPasswordError(null);
  };

  const handleRemovalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!removalTarget) return;

    if (
      !isValidDeviceAccessPassword(voidPassword) &&
      !isValidOwnerPassword(voidPassword)
    ) {
      setVoidPasswordError(
        'Incorrect password. Please enter your store login or owner password.'
      );
      return;
    }

    if (removalTarget.kind === 'CUSTOMER') {
      onVoidOrRemoveUtang({
        kind: 'CUSTOMER',
        normalizedName: removalTarget.customer.normalizedName,
        customerName: removalTarget.customer.customerName,
        mode: removalMode,
        restoreStock,
      });
    } else if (removalTarget.kind === 'SALE') {
      onVoidOrRemoveUtang({
        kind: 'SALE',
        saleId: removalTarget.sale.id,
        mode: removalMode,
        restoreStock,
      });
    } else {
      onVoidOrRemoveUtang({
        kind: 'PAYMENT',
        paymentId: removalTarget.payment.id,
      });
    }

    closeRemovalModal();
  };

  const handlePaymentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalCustomer) return;
    const paid = roundCurrency(
      Math.min(
        paymentModalCustomer.currentBalance,
        Math.max(0.01, parseFloat(amountPaidStr) || 0)
      )
    );
    if (paid <= 0) return;

    onRecordUtangPayment({
      customerName: paymentModalCustomer.customerName,
      previousBalance: paymentModalCustomer.currentBalance,
      amountPaid: paid,
      paymentMethod,
      gcashRefNo: gcashRefNo.trim() || undefined,
      note: paymentNote.trim() || undefined,
    });

    setPaymentModalCustomer(null);
  };

  return (
    <div className="space-y-6">
      {/* Top Utang Summary & Filter Controls */}
      <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <div className="text-xs leading-4 font-medium text-neutral-500">
              Total Uncollected Store Utang
            </div>
            <div
              data-testid="total-outstanding-utang"
              className="font-mono text-3xl leading-9 font-semibold tabular-nums text-amber-700 mt-1"
            >
              {formatPHP(totalOutstandingStoreUtang)}
            </div>
          </div>

          <div className="h-8 w-px bg-neutral-200 hidden sm:block" />

          <div>
            <div className="text-xs leading-4 font-medium text-neutral-500">
              Customers with Active Balance
            </div>
            <div className="font-mono text-2xl leading-8 font-semibold tabular-nums text-[#181818] mt-1">
              {unpaidCustomersCount}{' '}
              <span className="text-xs leading-4 font-normal text-neutral-500 font-sans">
                of {customerSummaries.length} recorded
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px]">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search customer name or note..."
              aria-label="Search customer name or note"
              className="w-full pl-9 pr-3 py-2 text-sm leading-5 font-medium bg-[#F6F6F4] border border-neutral-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#181818]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#F6F6F4] border border-neutral-200 rounded-xl">
            <button
              type="button"
              onClick={() => setStatusFilter('UNPAID')}
              className={`px-3 py-2 text-xs leading-4 font-semibold rounded-lg whitespace-nowrap ${
                statusFilter === 'UNPAID'
                  ? 'bg-white text-[#181818] shadow-xs'
                  : 'text-neutral-600 hover:text-[#181818]'
              }`}
            >
              With Balance ({unpaidCustomersCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className={`px-3 py-2 text-xs leading-4 font-semibold rounded-lg whitespace-nowrap ${
                statusFilter === 'ALL'
                  ? 'bg-white text-[#181818] shadow-xs'
                  : 'text-neutral-600 hover:text-[#181818]'
              }`}
            >
              All Customers ({customerSummaries.length})
            </button>
          </div>
        </div>
      </div>

      {/* Customer Grouped Utang List */}
      {filteredCustomers.length === 0 ? (
        <div className="bg-white border border-neutral-200/90 rounded-2xl py-16 px-6 text-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-3" />
          <p className="text-base leading-6 font-semibold text-[#181818]">
            No unpaid customer Utang balances found
          </p>
          <p className="text-sm leading-5 font-normal text-neutral-500 mt-2 max-w-md mx-auto">
            When a customer checks out using "Utang (Credit)" or splits a short cash payment to Utang on the Cart Page, their itemized debt and payment history will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredCustomers.map((customer) => {
            const isExpanded =
              expandedCustomer === customer.normalizedName ||
              filteredCustomers.length === 1;
            const hasBalance = customer.currentBalance > 0.009;

            return (
              <div
                key={customer.normalizedName}
                className="bg-white border border-neutral-200/90 rounded-2xl overflow-hidden"
              >
                {/* Customer Summary Row */}
                <div className="p-4 sm:p-6 flex flex-wrap items-center justify-between gap-4 bg-[#F6F6F4]/60">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-xl leading-7 font-semibold text-[#181818]">
                        {customer.customerName}
                      </h3>
                      <span className="text-sm leading-5 font-medium text-neutral-500">
                        · {customer.sales.length} credit{' '}
                        {customer.sales.length === 1 ? 'purchase' : 'purchases'}
                      </span>
                    </div>
                    {customer.dueDateOrNotes.length > 0 && (
                      <div className="text-xs leading-4 font-medium text-neutral-600 mt-1">
                        Notes/Due: {customer.dueDateOrNotes.join(' · ')}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-6">
                    <div className="text-right">
                      <div className="text-xs leading-4 font-medium text-neutral-500">
                        Total Debt Taken / Paid
                      </div>
                      <div className="font-mono text-sm leading-5 font-semibold tabular-nums text-neutral-700 mt-1">
                        {formatPHP(customer.totalUtangIssued)} /{' '}
                        <span className="text-emerald-700">
                          {formatPHP(customer.totalUtangPaid)} paid
                        </span>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-xs leading-4 font-semibold text-neutral-600">
                        Total Combined Debt
                      </div>
                      <div
                        className={`font-mono text-2xl leading-8 font-semibold tabular-nums mt-0.5 ${
                          hasBalance ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatPHP(customer.currentBalance)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {hasBalance && (
                        <button
                          type="button"
                          onClick={() => openPaymentModal(customer)}
                          className="inline-flex items-center gap-2 px-3 py-2 bg-[#181818] hover:bg-[#272727] text-white text-sm leading-5 font-semibold rounded-xl whitespace-nowrap"
                        >
                          <Wallet className="w-4 h-4" />
                          <span>Record Payment / Settle Utang</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedCustomer(
                            expandedCustomer === customer.normalizedName
                              ? null
                              : customer.normalizedName
                          )
                        }
                        aria-label={`Toggle itemized history for ${customer.customerName}`}
                        className="inline-flex items-center gap-1 px-3 py-2 text-sm leading-5 font-semibold text-neutral-700 bg-white hover:bg-neutral-100 border border-neutral-300 rounded-xl whitespace-nowrap"
                      >
                        <span>Itemized History</span>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          openRemovalModal({ kind: 'CUSTOMER', customer })
                        }
                        aria-label={`Void or remove Utang for ${customer.customerName}`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-sm leading-5 font-semibold text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-xl whitespace-nowrap"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>Void / Remove</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Expandable Itemized Purchase & Payment History */}
                {isExpanded && (
                  <div className="p-4 sm:p-6 border-t border-neutral-200 grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Left: Credit Purchases & Items Taken */}
                    <div>
                      <h4 className="text-sm leading-5 font-semibold text-[#181818] mb-3">
                        Itemized Utang Purchases ({customer.sales.length})
                      </h4>
                      <div className="space-y-3">
                        {customer.sales.map((sale) => (
                          <div
                            key={sale.id}
                            className="p-4 border border-neutral-200 rounded-xl text-sm leading-5 space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono text-xs leading-4 font-semibold text-[#181818]">
                                {sale.receiptNo} ·{' '}
                                {new Date(sale.createdAt).toLocaleString(
                                  'en-PH',
                                  {
                                    month: 'short',
                                    day: '2-digit',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  }
                                )}
                              </span>
                              <div className="flex items-center gap-3 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => onReprintSaleReceipt(sale)}
                                  className="inline-flex items-center gap-1 text-xs leading-4 text-neutral-700 hover:text-[#181818] font-semibold underline"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                  <span>Print Slip</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    openRemovalModal({
                                      kind: 'SALE',
                                      customerName: customer.customerName,
                                      sale,
                                    })
                                  }
                                  aria-label={`Void or remove Utang receipt ${sale.receiptNo}`}
                                  className="inline-flex items-center gap-1 text-xs leading-4 text-rose-700 hover:text-rose-900 font-semibold"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Void / Remove</span>
                                </button>
                              </div>
                            </div>

                            <div className="divide-y divide-neutral-100 border-y border-neutral-100 py-2">
                              {sale.items.map((item, i) => (
                                <div
                                  key={`${item.productId}-${i}`}
                                  className="py-1 flex justify-between text-[#181818]"
                                >
                                  <span className="font-medium">
                                    {item.quantity}x {item.name}
                                  </span>
                                  <span className="font-mono font-semibold tabular-nums">
                                    {formatPHP(item.quantity * item.unitPrice)}
                                  </span>
                                </div>
                              ))}
                            </div>

                            <div className="flex justify-between font-semibold pt-1 text-xs leading-4">
                              <span className="text-neutral-600">
                                Total: {formatPHP(sale.grandTotal)} (Paid:{' '}
                                {formatPHP(sale.amountTendered)})
                              </span>
                              <span className="font-mono text-sm leading-5 text-amber-800 font-semibold tabular-nums">
                                Utang Added: {formatPHP(sale.utangAmount)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Right: Payment Collection History */}
                    <div>
                      <h4 className="text-sm leading-5 font-semibold text-[#181818] mb-3">
                        Utang Payments Collected ({customer.payments.length})
                      </h4>
                      {customer.payments.length === 0 ? (
                        <div className="p-4 border border-neutral-200 rounded-xl text-sm leading-5 font-normal text-neutral-500">
                          No payments recorded yet for {customer.customerName}.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {customer.payments.map((pay) => (
                            <div
                              key={pay.id}
                              className="p-4 border border-neutral-200 rounded-xl text-xs leading-4 flex items-center justify-between gap-4"
                            >
                              <div>
                                <div className="font-mono text-sm leading-5 font-semibold text-[#181818]">
                                  {pay.receiptNo} · {pay.paymentMethod}
                                  {pay.gcashRefNo ? ` (${pay.gcashRefNo})` : ''}
                                </div>
                                <div className="text-neutral-500 font-medium mt-1">
                                  {new Date(pay.createdAt).toLocaleString(
                                    'en-PH',
                                    {
                                      month: 'short',
                                      day: '2-digit',
                                      year: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    }
                                  )}
                                  {' · '}Prev:{' '}
                                  {formatPHP(pay.previousBalance)} → Rem:{' '}
                                  {formatPHP(pay.remainingBalance)}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="font-mono text-base leading-6 font-semibold tabular-nums text-emerald-700">
                                  +{formatPHP(pay.amountPaid)}
                                </div>
                                <div className="flex items-center justify-end gap-3 mt-1">
                                  <button
                                    type="button"
                                    onClick={() => onReprintPaymentReceipt(pay)}
                                    className="inline-flex items-center gap-1 text-xs leading-4 font-semibold text-neutral-700 hover:text-[#181818] underline"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                    <span>Receipt</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openRemovalModal({
                                        kind: 'PAYMENT',
                                        customerName: customer.customerName,
                                        payment: pay,
                                      })
                                    }
                                    aria-label={`Remove Utang payment ${pay.receiptNo}`}
                                    className="inline-flex items-center gap-1 text-xs leading-4 font-semibold text-rose-700 hover:text-rose-900"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Remove</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Record Payment / Settle Utang Modal */}
      {paymentModalCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181818]/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settle-utang-modal-title"
        >
          <div className="bg-white border border-neutral-200 rounded-2xl max-w-md w-full overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200 bg-[#F6F6F4]/70">
              <h2
                id="settle-utang-modal-title"
                className="text-xl leading-7 font-semibold text-[#181818]"
              >
                Record Payment / Settle Utang
              </h2>
              <button
                type="button"
                onClick={() => setPaymentModalCustomer(null)}
                aria-label="Close Settle Utang Modal"
                className="p-2 text-neutral-500 hover:text-[#181818] rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handlePaymentSubmit} className="p-6 space-y-4">
              <div className="p-4 bg-[#F6F6F4] border border-neutral-200 rounded-xl flex items-center justify-between">
                <div>
                  <div className="text-xs leading-4 font-medium text-neutral-500">
                    Customer Name
                  </div>
                  <div className="text-base leading-6 font-semibold text-[#181818] mt-0.5">
                    {paymentModalCustomer.customerName}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs leading-4 font-medium text-neutral-500">
                    Current Balance
                  </div>
                  <div className="font-mono text-xl leading-7 font-semibold tabular-nums text-amber-700 mt-0.5">
                    {formatPHP(paymentModalCustomer.currentBalance)}
                  </div>
                </div>
              </div>

              <div>
                <span className="block text-sm leading-5 font-semibold text-neutral-800 mb-2">
                  Payment Method
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('CASH')}
                    className={`py-2 px-3 rounded-xl text-sm leading-5 font-semibold border ${
                      paymentMethod === 'CASH'
                        ? 'bg-[#181818] text-white border-[#181818]'
                        : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-50'
                    }`}
                  >
                    Cash
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('GCASH')}
                    className={`py-2 px-3 rounded-xl text-sm leading-5 font-semibold border ${
                      paymentMethod === 'GCASH'
                        ? 'bg-[#181818] text-white border-[#181818]'
                        : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-50'
                    }`}
                  >
                    GCash
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label
                    htmlFor="utang-payment-amount"
                    className="text-sm leading-5 font-semibold text-neutral-800"
                  >
                    Amount Paid Today (₱) *
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setAmountPaidStr(
                        paymentModalCustomer.currentBalance.toFixed(2)
                      )
                    }
                    className="text-xs leading-4 font-semibold text-emerald-700 hover:underline"
                  >
                    Pay Full ({formatPHP(paymentModalCustomer.currentBalance)})
                  </button>
                </div>
                <input
                  id="utang-payment-amount"
                  type="number"
                  min="0.01"
                  max={paymentModalCustomer.currentBalance}
                  step="0.01"
                  required
                  value={amountPaidStr}
                  onChange={(e) => setAmountPaidStr(e.target.value)}
                  className="w-full px-4 py-3 font-mono text-2xl leading-8 font-semibold tabular-nums text-right border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                />
              </div>

              {paymentMethod === 'GCASH' && (
                <div>
                  <label
                    htmlFor="utang-gcash-ref"
                    className="block text-xs leading-4 font-medium text-neutral-700 mb-2"
                  >
                    GCash Reference No. (Optional)
                  </label>
                  <input
                    id="utang-gcash-ref"
                    type="text"
                    value={gcashRefNo}
                    onChange={(e) => setGcashRefNo(e.target.value)}
                    placeholder="e.g. 8091 223 4412"
                    className="w-full px-3 py-2 font-mono text-sm leading-5 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="utang-payment-note"
                  className="block text-xs leading-4 font-medium text-neutral-700 mb-2"
                >
                  Note (Optional)
                </label>
                <input
                  id="utang-payment-note"
                  type="text"
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  placeholder="e.g. Partial payment received by cashier"
                  className="w-full px-3 py-2 text-sm leading-5 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                />
              </div>

              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs leading-4 font-semibold text-emerald-950">
                <span>Remaining Balance After Payment:</span>
                <span className="font-mono text-base leading-6 font-semibold tabular-nums">
                  {formatPHP(
                    Math.max(
                      0,
                      paymentModalCustomer.currentBalance -
                        (parseFloat(amountPaidStr) || 0)
                    )
                  )}
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-200">
                <button
                  type="button"
                  onClick={() => setPaymentModalCustomer(null)}
                  className="px-3 py-2 text-sm leading-5 font-semibold text-neutral-600 hover:text-[#181818]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm leading-5 font-semibold rounded-xl"
                >
                  <Printer className="w-4 h-4" />
                  <span>Save &amp; Print Utang Payment Receipt</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Password-Protected Void / Remove Utang Modal */}
      {removalTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181818]/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="void-remove-utang-modal-title"
        >
          <div className="bg-white border border-neutral-200 rounded-2xl max-w-md w-full overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200 bg-rose-50/70">
              <div className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-rose-700 shrink-0" />
                <h2
                  id="void-remove-utang-modal-title"
                  className="text-lg leading-6 font-semibold text-[#181818]"
                >
                  {removalTarget.kind === 'PAYMENT'
                    ? 'Remove Utang Payment'
                    : 'Void or Remove Utang'}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeRemovalModal}
                aria-label="Close Void or Remove Utang Modal"
                className="p-2 text-neutral-500 hover:text-[#181818] rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRemovalSubmit} className="p-6 space-y-4">
              {/* Target Summary */}
              <div className="p-4 bg-[#F6F6F4] border border-neutral-200 rounded-xl space-y-1.5">
                {removalTarget.kind === 'CUSTOMER' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs leading-4 font-medium text-neutral-500">
                        Customer Utang Account
                      </span>
                      <span className="font-mono text-base leading-6 font-semibold tabular-nums text-amber-700">
                        {formatPHP(removalTarget.customer.currentBalance)}
                      </span>
                    </div>
                    <div className="text-base leading-6 font-semibold text-[#181818]">
                      {removalTarget.customer.customerName}
                    </div>
                    <div className="text-xs leading-4 text-neutral-600">
                      {removalTarget.customer.sales.length} credit{' '}
                      {removalTarget.customer.sales.length === 1
                        ? 'purchase'
                        : 'purchases'}
                      {removalTarget.customer.payments.length > 0
                        ? ` · ${removalTarget.customer.payments.length} recorded ${
                            removalTarget.customer.payments.length === 1
                              ? 'payment'
                              : 'payments'
                          }`
                        : ''}
                    </div>
                  </>
                )}

                {removalTarget.kind === 'SALE' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs leading-4 font-semibold text-neutral-600">
                        {removalTarget.sale.receiptNo}
                      </span>
                      <span className="font-mono text-base leading-6 font-semibold tabular-nums text-amber-700">
                        {formatPHP(removalTarget.sale.utangAmount)}
                      </span>
                    </div>
                    <div className="text-base leading-6 font-semibold text-[#181818]">
                      {removalTarget.customerName}
                    </div>
                    <div className="text-xs leading-4 text-neutral-600">
                      {removalTarget.sale.items.length}{' '}
                      {removalTarget.sale.items.length === 1 ? 'item' : 'items'}{' '}
                      · Total {formatPHP(removalTarget.sale.grandTotal)}
                    </div>
                  </>
                )}

                {removalTarget.kind === 'PAYMENT' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs leading-4 font-semibold text-neutral-600">
                        {removalTarget.payment.receiptNo}
                      </span>
                      <span className="font-mono text-base leading-6 font-semibold tabular-nums text-emerald-700">
                        +{formatPHP(removalTarget.payment.amountPaid)}
                      </span>
                    </div>
                    <div className="text-base leading-6 font-semibold text-[#181818]">
                      {removalTarget.customerName}
                    </div>
                    <div className="text-xs leading-4 text-neutral-600">
                      Removing this payment adds{' '}
                      {formatPHP(removalTarget.payment.amountPaid)} back to the
                      customer&apos;s Utang balance.
                    </div>
                  </>
                )}
              </div>

              {/* Action Mode Selector (Void vs Remove Permanently) for Customer & Sale */}
              {removalTarget.kind !== 'PAYMENT' && (
                <div className="space-y-3">
                  <span className="block text-sm leading-5 font-semibold text-neutral-800">
                    Choose Action
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setRemovalMode('VOID')}
                      className={`p-3 rounded-xl text-left border transition-colors ${
                        removalMode === 'VOID'
                          ? 'bg-[#181818] text-white border-[#181818]'
                          : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-50'
                      }`}
                    >
                      <div className="text-sm leading-5 font-semibold">
                        Void Utang
                      </div>
                      <div
                        className={`text-xs leading-4 mt-0.5 ${
                          removalMode === 'VOID'
                            ? 'text-neutral-300'
                            : 'text-neutral-500'
                        }`}
                      >
                        Clears balance &amp; marks VOIDED in reports
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setRemovalMode('REMOVE')}
                      className={`p-3 rounded-xl text-left border transition-colors ${
                        removalMode === 'REMOVE'
                          ? 'bg-rose-700 text-white border-rose-700'
                          : 'bg-white text-neutral-700 border-neutral-300 hover:bg-rose-50'
                      }`}
                    >
                      <div className="text-sm leading-5 font-semibold">
                        Remove Permanently
                      </div>
                      <div
                        className={`text-xs leading-4 mt-0.5 ${
                          removalMode === 'REMOVE'
                            ? 'text-rose-100'
                            : 'text-neutral-500'
                        }`}
                      >
                        Deletes record from ledger &amp; cloud
                      </div>
                    </button>
                  </div>

                  <label className="flex items-center gap-2.5 text-sm leading-5 font-medium text-neutral-800 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={restoreStock}
                      onChange={(e) => setRestoreStock(e.target.checked)}
                      className="w-4 h-4 rounded border-neutral-300 accent-[#181818]"
                    />
                    <span>Restore item quantities back to inventory stock</span>
                  </label>
                </div>
              )}

              {/* Login Password Confirmation */}
              <div>
                <label
                  htmlFor="utang-void-password"
                  className="block text-sm leading-5 font-semibold text-neutral-800 mb-1.5"
                >
                  Store Login Password *
                </label>
                <div className="relative">
                  <input
                    id="utang-void-password"
                    type={showVoidPassword ? 'text' : 'password'}
                    value={voidPassword}
                    onChange={(e) => {
                      setVoidPassword(e.target.value);
                      if (voidPasswordError) setVoidPasswordError(null);
                    }}
                    placeholder="Enter store login password..."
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
                    Password authorization (same as POS login) is required to
                    void or remove Utang records.
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-200">
                <button
                  type="button"
                  onClick={closeRemovalModal}
                  className="px-3 py-2 text-sm leading-5 font-semibold text-neutral-600 hover:text-[#181818]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-4 py-2 bg-rose-700 hover:bg-rose-800 text-white text-sm leading-5 font-semibold rounded-xl"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>
                    {removalTarget.kind === 'PAYMENT'
                      ? 'Confirm Remove Payment'
                      : removalMode === 'VOID'
                      ? 'Confirm Void Utang'
                      : 'Confirm Remove Permanently'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
});
