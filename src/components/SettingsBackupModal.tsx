import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Download,
  Upload,
  FileSpreadsheet,
  RotateCcw,
  Check,
  Printer,
  Cloud,
  RefreshCw,
  Fingerprint,
  Smartphone,
  Lock,
  Copy,
  AlertCircle,
} from 'lucide-react';
import {
  Product,
  SaleTransaction,
  StoreSettings,
  UtangPaymentTransaction,
} from '../types/pos';
import {
  CloudSyncState,
  DEFAULT_CLOUD_API_URL,
  PosDeviceRecord,
  SAMPLE_GOOGLE_APPS_SCRIPT_CODE,
  getStoredApiUrl,
  isCloudConfigured,
  resetApiUrlToDefault,
  setStoredApiUrl,
  testCloudConnection,
} from '../services/cloudSync';

interface SettingsBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: StoreSettings;
  onSaveSettings: (newSettings: StoreSettings) => void;
  products: Product[];
  sales: SaleTransaction[];
  utangPayments: UtangPaymentTransaction[];
  onRestoreBackup: (data: {
    products: Product[];
    sales: SaleTransaction[];
    utangPayments: UtangPaymentTransaction[];
    settings?: StoreSettings;
  }) => void;
  onResetSampleData: () => void;
  cloudSyncState?: CloudSyncState;
  lastSavedTime?: string | null;
  onCloudUrlChanged?: (newUrl: string) => void;
  onSyncCloudNow?: () => Promise<void>;
  onPullCloudNow?: () => Promise<void>;
  currentDeviceId?: string;
  registeredDevices?: PosDeviceRecord[];
  onApproveDevice?: (device: PosDeviceRecord) => Promise<void>;
  onRejectDevice?: (device: PosDeviceRecord) => Promise<void>;
  onRemoveDevice?: (deviceId: string) => Promise<void>;
  onLockCurrentDevice?: () => void;
}

export const SettingsBackupModal: React.FC<SettingsBackupModalProps> = React.memo(({
  isOpen,
  onClose,
  settings,
  onSaveSettings,
  products,
  sales,
  utangPayments,
  onRestoreBackup,
  onResetSampleData,
  cloudSyncState = 'UNCONFIGURED',
  lastSavedTime,
  onCloudUrlChanged,
  onSyncCloudNow,
  onPullCloudNow,
  currentDeviceId,
  registeredDevices = [],
  onApproveDevice,
  onRejectDevice,
  onRemoveDevice,
  onLockCurrentDevice,
}) => {
  const [formState, setFormState] = useState<StoreSettings>(settings);
  const [apiUrl, setApiUrl] = useState<string>(() => getStoredApiUrl());
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [showCodeSnippet, setShowCodeSnippet] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setFormState(settings);
      setApiUrl(getStoredApiUrl());
    }
  }, [isOpen, settings]);

  if (!isOpen) return null;

  const hasCloudUrl = isCloudConfigured(apiUrl);

  const handleSaveCloudUrl = () => {
    const cleaned = apiUrl.trim();
    setStoredApiUrl(cleaned);
    onCloudUrlChanged?.(cleaned);
    setTestResult({
      success: true,
      message: cleaned
        ? 'Google Apps Script Cloud URL saved! Auto-sync is now active.'
        : 'Cloud URL cleared. App will save locally until a URL is added.',
    });
    setTimeout(() => setTestResult(null), 4000);
  };

  const handleClearCloudUrl = () => {
    setApiUrl('');
    setStoredApiUrl('');
    onCloudUrlChanged?.('');
    setTestResult({
      success: true,
      message: 'Cloud URL cleared. Running in offline local cache mode.',
    });
    setTimeout(() => setTestResult(null), 3500);
  };

  const handleResetDefaultCloudUrl = () => {
    const defaultUrl = resetApiUrlToDefault();
    setApiUrl(defaultUrl);
    onCloudUrlChanged?.(defaultUrl);
    setTestResult({
      success: true,
      message: 'Restored built-in Store Cloud URL! Auto-sync is active.',
    });
    setTimeout(() => setTestResult(null), 4000);
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    const cleaned = apiUrl.trim();
    setStoredApiUrl(cleaned);
    onCloudUrlChanged?.(cleaned);
    const result = await testCloudConnection(cleaned);
    setTestResult(result);
    setIsTesting(false);
  };

  const handleCopyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(SAMPLE_GOOGLE_APPS_SCRIPT_CODE);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 3000);
    } catch {
      setStatusMessage('Copy failed. Please highlight and copy the script code manually.');
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings(formState);
    setStatusMessage(
      isCloudConfigured()
        ? 'Store & printer settings saved and synced to Google Sheets Cloud.'
        : 'Store & printer settings saved locally.'
    );
    setTimeout(() => setStatusMessage(null), 3000);
  };

  const handleExportJSON = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'Four Gifts Store POS',
      settings: formState,
      products,
      sales,
      utangPayments,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `four-gifts-store-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage('JSON backup downloaded.');
  };

  const handleExportCSV = () => {
    const headers = [
      'Barcode',
      'Product Name',
      'Category',
      'Capital Price (PHP)',
      'Selling Price (PHP)',
      'Unit Profit (PHP)',
      'Current Stock',
      'Note',
    ];
    const rows = products.map((p) => [
      `"${p.barcode.replace(/"/g, '""')}"`,
      `"${p.name.replace(/"/g, '""')}"`,
      `"${p.category.replace(/"/g, '""')}"`,
      p.capitalPrice.toFixed(2),
      p.sellingPrice.toFixed(2),
      (p.sellingPrice - p.capitalPrice).toFixed(2),
      String(p.stock),
      `"${(p.note || '').replace(/"/g, '""')}"`,
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `four-gifts-inventory-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage('Inventory CSV exported.');
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed.products)) {
          setStatusMessage('Invalid backup file: missing products list.');
          return;
        }
        onRestoreBackup({
          products: parsed.products,
          sales: Array.isArray(parsed.sales) ? parsed.sales : [],
          utangPayments: Array.isArray(parsed.utangPayments)
            ? parsed.utangPayments
            : [],
          settings: parsed.settings,
        });
        if (parsed.settings) {
          setFormState(parsed.settings);
        }
        setStatusMessage(
          isCloudConfigured()
            ? 'Backup restored and synced to Google Sheets Cloud.'
            : 'Backup restored to local storage.'
        );
      } catch {
        setStatusMessage('Failed to parse JSON backup file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const statusDotClass =
    cloudSyncState === 'CLOUD_SAVED'
      ? 'bg-emerald-500'
      : cloudSyncState === 'SYNCING'
      ? 'bg-amber-500 animate-pulse'
      : cloudSyncState === 'UNCONFIGURED'
      ? 'bg-neutral-400'
      : 'bg-rose-500';

  const statusHeading =
    cloudSyncState === 'CLOUD_SAVED'
      ? 'Real-time Google Sheets Auto-Sync Active'
      : cloudSyncState === 'SYNCING'
      ? 'Auto-Syncing with Google Apps Script...'
      : cloudSyncState === 'UNCONFIGURED'
      ? 'Local Storage Mode (Connect Google Sheet Below)'
      : cloudSyncState === 'OFFLINE'
      ? 'Offline Cache Active (LocalStorage)'
      : 'Cloud Sync Error (Saved Safely Locally)';

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#181818]/65 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="bg-white border border-neutral-200 rounded-2xl max-w-2xl w-full overflow-hidden shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200 bg-[#F6F6F4]/70">
          <div className="flex items-center gap-3">
            <Printer className="w-5 h-5 text-[#181818]" />
            <h2
              id="settings-modal-title"
              className="text-base leading-6 font-semibold text-[#181818]"
            >
              Receipt, Thermal Printer &amp; Google Sheets Cloud Sync
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings Modal"
            className="p-2 text-neutral-500 hover:text-[#181818] rounded-lg hover:bg-neutral-200/60"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 max-h-[80vh] overflow-y-auto space-y-6">
          {statusMessage && (
            <div className="flex items-center gap-2 px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs leading-4 font-semibold text-emerald-800">
              <Check className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{statusMessage}</span>
            </div>
          )}

          {/* Google Sheets & Apps Script Live Cloud Sync Section */}
          <div className="p-4 rounded-xl border border-neutral-200 bg-[#F6F6F4] space-y-4">
            {/* Status Banner */}
            <div className="p-3.5 rounded-xl border border-neutral-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className={`w-3 h-3 rounded-full shrink-0 mt-1 sm:mt-0 ${statusDotClass}`} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Cloud className="w-4 h-4 text-[#181818] shrink-0" />
                    <h3 className="text-sm leading-5 font-semibold text-[#181818]">
                      {statusHeading}
                    </h3>
                  </div>
                  <p className="text-xs leading-4 font-medium text-neutral-600 mt-0.5">
                    {lastSavedTime && hasCloudUrl
                      ? `Last auto-sync: ${lastSavedTime} · Auto-syncs on every sale, void, product edit, and every 2.5 min while idle`
                      : 'Pre-connected Google Sheets sync · Auto-syncs on every change and every 2.5 min while idle.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onSyncCloudNow && (
                  <button
                    type="button"
                    disabled={!hasCloudUrl || cloudSyncState === 'SYNCING'}
                    onClick={async () => {
                      await onSyncCloudNow();
                      setStatusMessage('Pushed this device state to Google Sheets Cloud.');
                      setTimeout(() => setStatusMessage(null), 3000);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#181818] hover:bg-[#272727] disabled:opacity-40 text-white text-xs leading-4 font-semibold rounded-lg whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${cloudSyncState === 'SYNCING' ? 'animate-spin' : ''}`}
                    />
                    <span>Sync Now</span>
                  </button>
                )}
                {onPullCloudNow && (
                  <button
                    type="button"
                    disabled={!hasCloudUrl || cloudSyncState === 'SYNCING'}
                    onClick={async () => {
                      await onPullCloudNow();
                      setStatusMessage('Pulled latest records from Google Sheets Cloud.');
                      setTimeout(() => setStatusMessage(null), 3000);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-neutral-50 disabled:opacity-40 text-[#181818] border border-neutral-300 text-xs leading-4 font-semibold rounded-lg whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Pull</span>
                  </button>
                )}
              </div>
            </div>

            {/* CLOUD_API_URL Configuration */}
            <div>
              <label
                htmlFor="cloud-api-url-input"
                className="block text-xs leading-4 font-semibold text-neutral-700 mb-1.5"
              >
                Google Apps Script Web App URL (CLOUD_API_URL)
              </label>
              <div className="flex gap-2">
                <input
                  id="cloud-api-url-input"
                  type="url"
                  value={apiUrl}
                  onChange={(e) => setApiUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="flex-1 text-xs leading-4 font-mono px-3 py-2 rounded-lg border border-neutral-300 focus:outline-none focus:ring-2 focus:ring-[#181818] bg-white"
                />
                <button
                  type="button"
                  onClick={handleSaveCloudUrl}
                  className="px-3.5 py-2 bg-[#181818] hover:bg-[#272727] text-white rounded-lg text-xs leading-4 font-semibold shrink-0"
                >
                  Save
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleClearCloudUrl}
                    className="text-xs leading-4 text-neutral-500 underline hover:text-[#181818]"
                  >
                    Clear URL (Local Mode)
                  </button>
                  {apiUrl.trim() !== DEFAULT_CLOUD_API_URL && (
                    <button
                      type="button"
                      onClick={handleResetDefaultCloudUrl}
                      className="text-xs leading-4 font-semibold text-[#181818] underline hover:text-neutral-600"
                    >
                      Use Store Default URL
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={isTesting}
                  className="text-xs leading-4 font-semibold text-emerald-700 hover:text-emerald-800 underline disabled:opacity-50"
                >
                  {isTesting ? 'Testing...' : 'Test Connection'}
                </button>
              </div>

              {testResult && (
                <div
                  role="status"
                  className={`mt-2.5 p-2.5 rounded-lg text-xs leading-4 font-medium flex items-start gap-2 ${
                    testResult.success
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-rose-50 text-rose-800 border border-rose-200'
                  }`}
                >
                  {testResult.success ? (
                    <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <span>{testResult.message}</span>
                </div>
              )}
            </div>

            {/* 6-Step Google Sheets Setup Instructions & Copyable Script */}
            <div className="bg-white p-3.5 rounded-xl border border-neutral-200 text-xs leading-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h4 className="font-semibold text-[#181818]">
                  How to Connect Your Google Sheet (Free, No Limits)
                </h4>
                <button
                  type="button"
                  onClick={() => setShowCodeSnippet((prev) => !prev)}
                  className="text-xs leading-4 text-emerald-700 hover:text-emerald-900 underline font-semibold"
                >
                  {showCodeSnippet ? 'Hide Script Code' : 'View & Copy Apps Script Code'}
                </button>
              </div>
              <ol className="list-decimal list-inside space-y-1 text-neutral-600 text-xs leading-5">
                <li>Create a new spreadsheet in Google Sheets.</li>
                <li>
                  Go to <strong className="text-[#181818]">Extensions &gt; Apps Script</strong>.
                </li>
                <li>Copy and paste the Apps Script code below into the editor.</li>
                <li>
                  Click <strong className="text-[#181818]">Deploy &gt; New deployment</strong> and choose type{' '}
                  <strong className="text-[#181818]">Web app</strong>.
                </li>
                <li>
                  Set <em>Execute as:</em> <strong className="text-[#181818]">Me</strong> and{' '}
                  <em>Who has access:</em> <strong className="text-[#181818]">Anyone</strong>.
                </li>
                <li>
                  Copy the Web App URL ending in <code className="font-mono font-semibold text-[#181818]">/exec</code> and paste it above.
                </li>
              </ol>

              {showCodeSnippet && (
                <div className="mt-3">
                  <div className="flex items-center justify-between bg-[#181818] text-white px-3 py-2 rounded-t-lg">
                    <span className="font-mono text-xs leading-4">
                      GoogleAppsScript_FourGiftsPOS.gs
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyAppsScript}
                      className="inline-flex items-center gap-1.5 text-xs leading-4 text-emerald-300 hover:text-white font-semibold"
                    >
                      {copiedCode ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedCode ? 'Copied to Clipboard!' : 'Copy Code'}</span>
                    </button>
                  </div>
                  <pre className="p-3 bg-neutral-900 text-neutral-200 text-[11px] leading-4 font-mono rounded-b-lg overflow-x-auto max-h-52">
                    {SAMPLE_GOOGLE_APPS_SCRIPT_CODE}
                  </pre>
                </div>
              )}
            </div>
          </div>

          {/* Connected & Pending Devices (Password + Owner Confirmation Manager) */}
          <div className="p-4 rounded-xl border border-neutral-200 bg-[#F6F6F4] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <Fingerprint className="w-4 h-4 text-[#181818] shrink-0" />
                  <h3 className="text-sm leading-5 font-semibold text-[#181818]">
                    Device Access &amp; Owner Confirmation Gate
                  </h3>
                </div>
                <p className="text-xs leading-4 font-medium text-neutral-600 mt-1">
                  Staff devices use store password{' '}
                  <code className="font-mono font-semibold text-[#181818]">
                    /Calibara0911
                  </code>{' '}
                  + Owner Confirmation, or unlock directly with your Owner Password.
                </p>
              </div>
              {onLockCurrentDevice && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onLockCurrentDevice();
                  }}
                  className="inline-flex items-center gap-2 px-3 py-2 bg-[#181818] hover:bg-[#272727] text-white text-xs leading-4 font-semibold rounded-lg whitespace-nowrap shrink-0"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Lock This Device</span>
                </button>
              )}
            </div>

            {registeredDevices.length > 0 && (
              <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                {registeredDevices.map((dev) => {
                  const isThis = dev.id === currentDeviceId;
                  return (
                    <div
                      key={dev.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-neutral-200 rounded-lg px-3 py-2 text-xs leading-4"
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <Smartphone className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                        <span className="font-semibold text-[#181818] truncate">
                          {dev.deviceName}
                        </span>
                        {isThis && (
                          <span className="px-2 py-0.5 rounded bg-[#181818] text-white text-xs leading-4 font-semibold shrink-0">
                            This Device
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded text-xs leading-4 font-semibold shrink-0 ${
                            dev.status === 'APPROVED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : dev.status === 'PENDING'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {dev.status}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {dev.status !== 'APPROVED' && onApproveDevice && (
                          <button
                            type="button"
                            onClick={() => void onApproveDevice(dev)}
                            className="px-3 py-1 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-md"
                          >
                            Confirm &amp; Allow
                          </button>
                        )}
                        {!isThis && dev.status === 'APPROVED' && onRejectDevice && (
                          <button
                            type="button"
                            onClick={() => void onRejectDevice(dev)}
                            className="px-3 py-1 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-semibold rounded-md"
                          >
                            Revoke Access
                          </button>
                        )}
                        {!isThis && dev.status === 'REJECTED' && onRemoveDevice && (
                          <button
                            type="button"
                            onClick={() => void onRemoveDevice(dev.id)}
                            className="px-2 py-1 text-neutral-500 hover:text-[#181818] font-medium"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Store & Receipt Header Configuration */}
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="store-name-input"
                  className="block text-xs leading-4 font-medium text-neutral-700 mb-1"
                >
                  Store Header Name
                </label>
                <input
                  id="store-name-input"
                  type="text"
                  required
                  value={formState.storeName}
                  onChange={(e) =>
                    setFormState({ ...formState, storeName: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm leading-5 font-medium border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                />
              </div>

              <div>
                <label
                  htmlFor="store-contact-input"
                  className="block text-xs leading-4 font-medium text-neutral-700 mb-1"
                >
                  Contact / Phone #
                </label>
                <input
                  id="store-contact-input"
                  type="text"
                  value={formState.contactNumber}
                  onChange={(e) =>
                    setFormState({ ...formState, contactNumber: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm leading-5 font-medium border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="store-subtitle-input"
                  className="block text-xs leading-4 font-medium text-neutral-700 mb-1"
                >
                  Store Tagline / Subtitle
                </label>
                <input
                  id="store-subtitle-input"
                  type="text"
                  value={formState.subtitle}
                  onChange={(e) =>
                    setFormState({ ...formState, subtitle: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm leading-5 font-medium border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                />
              </div>

              <div>
                <label
                  htmlFor="store-address-input"
                  className="block text-xs leading-4 font-medium text-neutral-700 mb-1"
                >
                  Store Address
                </label>
                <input
                  id="store-address-input"
                  type="text"
                  value={formState.address}
                  onChange={(e) =>
                    setFormState({ ...formState, address: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm leading-5 font-medium border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="store-footer-input"
                className="block text-xs leading-4 font-medium text-neutral-700 mb-1"
              >
                Receipt Footer Message
              </label>
              <input
                id="store-footer-input"
                type="text"
                value={formState.footerMessage}
                onChange={(e) =>
                  setFormState({ ...formState, footerMessage: e.target.value })
                }
                className="w-full px-3 py-2 text-sm leading-5 font-medium border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#181818]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <span className="block text-xs leading-4 font-medium text-neutral-700 mb-1">
                  Thermal Printer Paper Width
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFormState({ ...formState, paperSize: '58mm' })}
                    className={`flex-1 py-2 px-3 rounded-xl text-xs leading-4 font-semibold border ${
                      formState.paperSize === '58mm'
                        ? 'bg-[#181818] text-white border-[#181818]'
                        : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-50'
                    }`}
                  >
                    58mm Roll (Standard Mini)
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormState({ ...formState, paperSize: '80mm' })}
                    className={`flex-1 py-2 px-3 rounded-xl text-xs leading-4 font-semibold border ${
                      formState.paperSize === '80mm'
                        ? 'bg-[#181818] text-white border-[#181818]'
                        : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-50'
                    }`}
                  >
                    80mm Roll (Wide Desktop)
                  </button>
                </div>
              </div>

              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={formState.autoPrint}
                    onChange={(e) =>
                      setFormState({ ...formState, autoPrint: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-neutral-300 text-[#181818] focus:ring-[#181818]"
                  />
                  <span className="text-xs leading-4 font-semibold text-neutral-800">
                    Auto-trigger browser print dialog after checkout
                  </span>
                </label>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                className="px-4 py-2 bg-[#181818] hover:bg-[#272727] text-white text-sm leading-5 font-semibold rounded-xl"
              >
                Save Store &amp; Printer Settings
              </button>
            </div>
          </form>

          <hr className="border-neutral-200" />

          {/* LocalStorage Backup & Restore Section */}
          <div className="space-y-3">
            <div>
              <h3 className="text-sm leading-5 font-semibold text-[#181818]">
                Offline Data Backup &amp; Restore
              </h3>
              <p className="text-xs leading-4 font-medium text-neutral-600 mt-1">
                Export all products, sales history, and Utang ledger records to a file or restore from a previous backup.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportJSON}
                className="inline-flex items-center gap-2 px-3 py-2 bg-[#181818] hover:bg-[#272727] text-white text-xs leading-4 font-semibold rounded-xl whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>Export Backup (.json)</span>
              </button>

              <button
                type="button"
                onClick={handleExportCSV}
                className="inline-flex items-center gap-2 px-3 py-2 bg-white hover:bg-neutral-50 text-[#181818] border border-neutral-300 text-xs leading-4 font-semibold rounded-xl whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Export Inventory (.csv)</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-3 py-2 bg-white hover:bg-neutral-50 text-[#181818] border border-neutral-300 text-xs leading-4 font-semibold rounded-xl whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                <span>Restore Backup (.json)</span>
              </button>

              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex items-center gap-2 px-3 py-2 text-red-700 hover:bg-red-50 border border-red-200 text-xs leading-4 font-semibold rounded-xl whitespace-nowrap ml-auto"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Sample Data</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => {
                      onResetSampleData();
                      setConfirmReset(false);
                      setStatusMessage('Reset store sales & restored default product catalog.');
                    }}
                    className="px-3 py-2 bg-red-600 hover:bg-red-700 text-white text-xs leading-4 font-semibold rounded-xl whitespace-nowrap"
                  >
                    Confirm Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-3 py-2 text-xs leading-4 font-medium text-neutral-600 hover:text-[#181818]"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
