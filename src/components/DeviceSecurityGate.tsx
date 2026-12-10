import React, { useState } from 'react';
import {
  Fingerprint,
  Lock,
  Eye,
  EyeOff,
  Smartphone,
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  KeyRound,
  RefreshCw,
} from 'lucide-react';
import {
  isValidDeviceAccessPassword,
  isValidOwnerPassword,
} from '../utils/posLogic';
import { PosDeviceRecord } from '../services/cloudSync';

interface DeviceSecurityGateProps {
  storeName: string;
  deviceId: string;
  initialDeviceName: string;
  userAgent: string;
  gateStep: 'PASSWORD' | 'PENDING_CONFIRMATION' | 'REJECTED';
  isSubmitting: boolean;
  syncWarning?: string | null;
  onSubmitPasswordRequest: (deviceName: string) => Promise<void>;
  onOwnerDirectApproveSelf: (deviceName: string) => Promise<void>;
  onOwnerGoogleApproveSelf: (deviceName: string) => Promise<void>;
  onRetryCheckStatus: () => Promise<void>;
  onResetToPasswordStep: () => void;
}

export const DeviceSecurityGate: React.FC<DeviceSecurityGateProps> = ({
  storeName,
  deviceId,
  initialDeviceName,
  userAgent,
  gateStep,
  isSubmitting,
  syncWarning,
  onSubmitPasswordRequest,
  onOwnerDirectApproveSelf,
  onOwnerGoogleApproveSelf,
  onRetryCheckStatus,
  onResetToPasswordStep,
}) => {
  const [deviceName, setDeviceName] = useState(initialDeviceName);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [showOwnerOverride, setShowOwnerOverride] = useState(false);
  const isOwnerOverrideOpen = showOwnerOverride || Boolean(syncWarning);
  const [ownerConfirmPass, setOwnerConfirmPass] = useState('');
  const [showOwnerConfirmPass, setShowOwnerConfirmPass] = useState(false);
  const [ownerOverrideError, setOwnerOverrideError] = useState<string | null>(null);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!deviceName.trim()) {
      setErrorMsg('Please enter a name for this device (e.g., Store PC, Cashier Phone).');
      return;
    }

    // Dedicated Store Owner password unlocks the device immediately without waiting for another device
    if (isValidOwnerPassword(password)) {
      await onOwnerDirectApproveSelf(deviceName.trim());
      return;
    }

    if (!isValidDeviceAccessPassword(password)) {
      setErrorMsg('Incorrect password. Enter the store access password or owner password.');
      return;
    }

    await onSubmitPasswordRequest(deviceName.trim());
  };

  const handleOwnerPassOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    setOwnerOverrideError(null);
    if (!isValidOwnerPassword(ownerConfirmPass)) {
      setOwnerOverrideError('Incorrect owner password.');
      return;
    }
    await onOwnerDirectApproveSelf(deviceName.trim() || initialDeviceName);
  };

  return (
    <div className="min-h-screen bg-[#181818] flex flex-col justify-center items-center p-4 sm:p-6 text-[#181818]">
      <div className="w-full max-w-md bg-white rounded-2xl border border-neutral-800 overflow-hidden shadow-2xl">
        {/* Top Security Header */}
        <div className="bg-[#1F1F1F] text-white px-6 py-4 border-b border-neutral-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
              <Fingerprint className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl leading-7 font-semibold tracking-tight text-white truncate">
                {storeName || 'Four Gifts Store POS'}
              </h1>
              <p className="text-xs leading-4 font-medium text-neutral-400 mt-0.5">
                New Device Security Gate · Password &amp; Owner Confirmation
              </p>
            </div>
          </div>
        </div>

        {/* Step 1: Password Gate */}
        {gateStep === 'PASSWORD' && (
          <form onSubmit={handlePasswordSubmit} className="p-6 space-y-4">
            <div className="p-4 rounded-xl bg-[#F6F6F4] border border-neutral-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs leading-4 font-semibold text-[#181818] flex items-center gap-2">
                  <Smartphone className="w-3.5 h-3.5 text-neutral-600" />
                  <span>Step 1 of 2 · Unrecognized Device</span>
                </span>
                <span className="text-xs leading-4 font-mono font-medium text-neutral-500">
                  {deviceId.slice(0, 14)}
                </span>
              </div>
              <p className="text-xs leading-4 font-medium text-neutral-600">
                Every new device opening this POS requires the store password and owner confirmation before accessing store records.
              </p>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-xs leading-4 font-semibold text-red-700"
              >
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="device-label-input"
                className="block text-xs leading-4 font-medium text-neutral-700 mb-1"
              >
                Device Name / Label
              </label>
              <input
                id="device-label-input"
                type="text"
                required
                maxLength={80}
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="e.g., Owner PC, Cashier Phone, Counter Tablet"
                className="w-full px-3 py-2 text-sm leading-5 font-medium bg-[#F6F6F4] border border-neutral-300 rounded-xl text-[#181818] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#181818]"
              />
            </div>

            <div>
              <label
                htmlFor="device-password-input"
                className="block text-xs leading-4 font-medium text-neutral-700 mb-1"
              >
                Store Access or Owner Password
              </label>
              <div className="relative">
                <input
                  id="device-password-input"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter store or owner password"
                  className="w-full pl-3 pr-10 py-2 text-sm leading-5 font-medium bg-[#F6F6F4] border border-neutral-300 rounded-xl text-[#181818] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#181818]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-neutral-500 hover:text-[#181818] rounded-lg"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3 px-4 bg-[#181818] hover:bg-[#272727] disabled:opacity-60 text-white text-sm leading-5 font-semibold rounded-xl flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#181818] focus-visible:ring-offset-2"
            >
              <Lock className="w-4 h-4" />
              <span>
                {isSubmitting
                  ? 'Verifying & Requesting Access...'
                  : 'Verify Password & Request Confirmation'}
              </span>
            </button>
          </form>
        )}

        {/* Step 2: Waiting for Live Owner Confirmation */}
        {gateStep === 'PENDING_CONFIRMATION' && (
          <div className="p-6 space-y-4">
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
              <div className="flex items-center gap-2 text-amber-950 font-semibold text-sm leading-5">
                <Clock className="w-4 h-4 text-amber-600 animate-pulse shrink-0" />
                <span>Step 2 of 2 · Waiting for Owner Confirmation</span>
              </div>
              <p className="text-xs leading-4 font-medium text-amber-900">
                Password verified. A live confirmation request is now visible on your approved owner device. Select{' '}
                <strong className="font-semibold">&ldquo;Confirm &amp; Allow Device&rdquo;</strong> on your primary PC or phone to unlock this register immediately.
              </p>
            </div>

            {syncWarning && (
              <div
                role="alert"
                className="flex items-start gap-2 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs leading-4 font-semibold text-rose-800"
              >
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{syncWarning}</span>
              </div>
            )}

            <div className="p-4 rounded-xl bg-[#F6F6F4] border border-neutral-200 text-xs leading-4 space-y-2">
              <div className="flex justify-between gap-3">
                <span className="text-neutral-500 font-medium">Device Name</span>
                <span className="font-semibold text-[#181818]">{deviceName}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-neutral-500 font-medium">Device ID</span>
                <span className="font-mono font-medium text-neutral-700">{deviceId}</span>
              </div>
              {userAgent && (
                <div className="flex justify-between gap-4">
                  <span className="text-neutral-500 font-medium shrink-0">Browser</span>
                  <span className="text-neutral-600 truncate text-right">{userAgent}</span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRetryCheckStatus}
                disabled={isSubmitting}
                className="flex-1 py-2 px-3 bg-[#181818] hover:bg-[#272727] text-white text-xs leading-4 font-semibold rounded-xl flex items-center justify-center gap-2"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Check Confirmation Status Now</span>
              </button>
              <button
                type="button"
                onClick={onResetToPasswordStep}
                className="py-2 px-3 bg-white hover:bg-neutral-100 text-neutral-700 border border-neutral-300 text-xs leading-4 font-semibold rounded-xl"
              >
                Back
              </button>
            </div>

            {/* Owner Self-Confirm Fallback (when the owner is opening this device themselves) */}
            <div className="pt-2 border-t border-neutral-200">
              <button
                type="button"
                onClick={() => setShowOwnerOverride((prev) => !prev)}
                className="w-full text-left text-xs leading-4 font-semibold text-neutral-600 hover:text-[#181818] flex items-center justify-between py-1"
              >
                <span className="flex items-center gap-2">
                  <KeyRound className="w-3.5 h-3.5 text-neutral-500" />
                  <span>Are you the Store Owner opening this device yourself?</span>
                </span>
                <span className="text-xs leading-4 underline">
                  {isOwnerOverrideOpen ? 'Hide' : 'Confirm Here'}
                </span>
              </button>

              {isOwnerOverrideOpen && (
                <div className="mt-2 p-4 rounded-xl bg-[#F6F6F4] border border-neutral-200 space-y-3">
                  <p className="text-xs leading-4 font-medium text-neutral-600">
                    If your other approved PC or phone is not nearby, confirm this device directly as the store owner:
                  </p>

                  {ownerOverrideError && (
                    <div className="text-xs leading-4 font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                      {ownerOverrideError}
                    </div>
                  )}

                  <form onSubmit={handleOwnerPassOverride} className="space-y-2">
                    <label
                      htmlFor="owner-override-password-input"
                      className="block text-xs leading-4 font-medium text-neutral-700"
                    >
                      Enter Owner Password to Confirm This Device
                    </label>
                    <div className="flex gap-2">
                      <div className="relative flex-1 min-w-0">
                        <input
                          id="owner-override-password-input"
                          type={showOwnerConfirmPass ? 'text' : 'password'}
                          value={ownerConfirmPass}
                          onChange={(e) => {
                            setOwnerConfirmPass(e.target.value);
                            if (ownerOverrideError) setOwnerOverrideError(null);
                          }}
                          placeholder="Owner password"
                          className="w-full pl-3 pr-8 py-2 text-xs leading-4 border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#181818] bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => setShowOwnerConfirmPass((v) => !v)}
                          aria-label={
                            showOwnerConfirmPass
                              ? 'Hide owner password'
                              : 'Show owner password'
                          }
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-neutral-500 hover:text-[#181818]"
                        >
                          {showOwnerConfirmPass ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="px-3 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs leading-4 font-semibold rounded-lg whitespace-nowrap shrink-0"
                      >
                        Confirm Device
                      </button>
                    </div>
                  </form>

                  <button
                    type="button"
                    onClick={() =>
                      onOwnerGoogleApproveSelf(deviceName.trim() || initialDeviceName)
                    }
                    disabled={isSubmitting}
                    className="w-full py-2 px-3 bg-white hover:bg-neutral-100 text-[#181818] border border-neutral-300 text-xs leading-4 font-semibold rounded-lg"
                  >
                    Or Confirm with Owner Google Account
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Rejected State */}
        {gateStep === 'REJECTED' && (
          <div className="p-6 space-y-4">
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 space-y-2">
              <div className="flex items-center gap-2 text-red-900 font-semibold text-sm leading-5">
                <XCircle className="w-5 h-5 text-red-600 shrink-0" />
                <span>Device Access Denied by Store Owner</span>
              </div>
              <p className="text-xs leading-4 font-medium text-red-800">
                The store owner declined or revoked access for this device ({deviceName}). You cannot view or modify POS records without owner approval.
              </p>
            </div>

            <button
              type="button"
              onClick={onResetToPasswordStep}
              className="w-full py-2 px-4 bg-[#181818] hover:bg-[#272727] text-white text-xs leading-4 font-semibold rounded-xl"
            >
              Return to Password Screen &amp; Request Again
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

interface PendingDeviceApprovalBannerProps {
  pendingDevices: PosDeviceRecord[];
  onApproveDevice: (device: PosDeviceRecord) => Promise<void>;
  onRejectDevice: (device: PosDeviceRecord) => Promise<void>;
}

export const PendingDeviceApprovalBanner: React.FC<
  PendingDeviceApprovalBannerProps
> = ({ pendingDevices, onApproveDevice, onRejectDevice }) => {
  if (pendingDevices.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="New Device Access Requests"
      className="no-print bg-[#181818] text-white border-b border-neutral-800 px-4 sm:px-6 py-3"
    >
      <div className="max-w-[1440px] mx-auto flex flex-col gap-3">
        {pendingDevices.map((dev) => (
          <div
            key={dev.id}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#272727] rounded-xl px-4 py-3 border border-neutral-700"
          >
            <div className="flex items-start sm:items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
                <Smartphone className="w-4 h-4 text-amber-400" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs leading-4">
                  <span className="font-semibold text-amber-400">
                    New Device Confirmation Needed
                  </span>
                  <span className="text-neutral-500">·</span>
                  <span className="text-sm leading-5 font-semibold text-white">
                    {dev.deviceName}
                  </span>
                  <span className="text-neutral-500">·</span>
                  <span className="font-mono font-medium text-neutral-400">
                    {dev.id.slice(0, 14)}
                  </span>
                </div>
                <p className="text-xs leading-4 font-medium text-neutral-300 mt-1">
                  Entered valid store password · Waiting for your confirmation to access Four Gifts Store POS.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onApproveDevice(dev)}
                className="inline-flex items-center gap-2 px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs leading-4 font-semibold rounded-lg whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Confirm &amp; Allow Device</span>
              </button>
              <button
                type="button"
                onClick={() => onRejectDevice(dev)}
                className="inline-flex items-center gap-2 px-3 py-2 bg-red-600 hover:bg-red-500 text-white text-xs leading-4 font-semibold rounded-lg whitespace-nowrap"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Deny / Block</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
