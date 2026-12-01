import {
  DEFAULT_TODO_TITLE,
  FALLBACK_CONTACT_ICON,
  formatMessagePreview,
  parseTodoList,
  type Contact,
  type LocalMessage,
} from '@chatpad/shared';
import {
  ArrowDown,
  ArrowUp,
  Fingerprint,
  KeyRound,
  Lock,
  LockOpen,
  Pencil,
  Pin,
  PinOff,
  SendHorizontal,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  applyDesktopUpdate,
  checkForDesktopUpdates,
  promptBiometricAuth,
  setupMasterPin,
  updateAppLockSetting,
  verifyMasterPin,
} from '../lib/security';
import type { DesktopUpdaterStatus, SecurityStatus } from '../types/electron';

const PRESET_EMOJIS = [
  '📌',
  '📝',
  '💡',
  '💻',
  '🚀',
  '📚',
  '🛒',
  '🎯',
  '🔒',
  '🧾',
  '🛠️',
  '🧠',
];

function useEscapeClose(onClose: () => void) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);
}

// ============================================================================
// 1. Contact Create / Edit Modal
// ============================================================================

interface ContactFormModalProps {
  initialContact: Contact | null;
  hasPinConfigured: boolean;
  onClose: () => void;
  onRequirePinSetup: () => void;
  onSave: (values: {
    name: string;
    icon: string;
    is_pinned: boolean;
    is_locked: boolean;
  }) => Promise<void>;
}

export function ContactFormModal({
  initialContact,
  hasPinConfigured,
  onClose,
  onRequirePinSetup,
  onSave,
}: ContactFormModalProps) {
  useEscapeClose(onClose);

  const [name, setName] = useState(initialContact?.name ?? '');
  const [icon, setIcon] = useState(initialContact?.icon ?? FALLBACK_CONTACT_ICON);
  const [isPinned, setIsPinned] = useState(initialContact?.is_pinned ?? false);
  const [isLocked, setIsLocked] = useState(initialContact?.is_locked ?? false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Nama ruang atau kontak wajib diisi.');
      return;
    }
    if (isLocked && !hasPinConfigured) {
      setError(
        'Atur Master PIN terlebih dahulu di Pengaturan Keamanan sebelum mengunci kontak.',
      );
      return;
    }
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        icon: icon.trim() || FALLBACK_CONTACT_ICON,
        is_pinned: isPinned,
        is_locked: isLocked,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan kontak.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="contact-modal-title"
    >
      <div className="w-full max-w-md rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 id="contact-modal-title" className="text-base font-semibold">
            {initialContact ? 'Edit Kontak Catatan' : 'Tambah Kontak Catatan'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--ink-secondary)]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label
              htmlFor="contact-name-input"
              className="block text-xs font-medium mb-1 text-[var(--ink-primary)]"
            >
              Nama kontak / topik
            </label>
            <input
              id="contact-name-input"
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Proyek Klien, Keuangan, Jurnal"
              className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)]"
            />
          </div>

          <div>
            <label
              htmlFor="contact-icon-input"
              className="block text-xs font-medium mb-1 text-[var(--ink-primary)]"
            >
              Ikon emoji
            </label>
            <div className="flex items-center gap-2 mb-2">
              <input
                id="contact-icon-input"
                type="text"
                maxLength={4}
                value={icon}
                onChange={(e) => setIcon(e.target.value)}
                className="w-16 text-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-1.5 text-lg"
              />
              <span className="text-xs text-[var(--ink-secondary)]">
                Pilih cepat di bawah atau ketik emoji sendiri
              </span>
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {PRESET_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => setIcon(emoji)}
                  aria-label={`Pilih ikon ${emoji}`}
                  className={`py-1.5 rounded-lg text-base border ${
                    icon === emoji
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <label className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-default)] p-2.5 bg-[var(--bg-canvas)]">
              <span className="text-sm font-medium">Sematkan di daftar atas</span>
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent-primary)]"
              />
            </label>

            <label className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-default)] p-2.5 bg-[var(--bg-canvas)]">
              <div>
                <span className="text-sm font-medium block">
                  Kunci kontak dengan Biometrik / PIN
                </span>
                <span className="text-xs text-[var(--ink-secondary)]">
                  Menyembunyikan pratinjau & mewajibkan verifikasi saat dibuka
                </span>
              </div>
              <input
                type="checkbox"
                checked={isLocked}
                onChange={(e) => setIsLocked(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent-primary)]"
              />
            </label>
          </div>

          {isLocked && !hasPinConfigured && (
            <div className="rounded-lg border border-[var(--idea-border)] bg-[var(--idea-bg)] p-3 text-xs text-[var(--idea-ink)] flex items-center justify-between gap-2">
              <span>Master PIN belum diatur untuk cadangan kunci kontak.</span>
              <button
                type="button"
                onClick={onRequirePinSetup}
                className="shrink-0 rounded-md px-2.5 py-1 font-semibold bg-[var(--bg-surface)] border border-[var(--idea-border)]"
              >
                Atur PIN
              </button>
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs font-medium text-[var(--urgent-ink)]">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3.5 py-2 text-sm font-medium border border-[var(--border-default)] hover:bg-[var(--bg-subtle)]"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg px-4 py-2 text-sm font-medium bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white disabled:opacity-60"
            >
              {saving
                ? 'Menyimpan...'
                : initialContact
                  ? 'Simpan Perubahan'
                  : 'Buat Kontak'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// 2. Delete Contact Modal (Double Confirmation + Biometric/PIN if is_locked)
// ============================================================================

interface DeleteContactModalProps {
  contact: Contact;
  biometricSupported: boolean;
  onClose: () => void;
  onConfirmDelete: () => Promise<void>;
}

export function DeleteContactModal({
  contact,
  biometricSupported,
  onClose,
  onConfirmDelete,
}: DeleteContactModalProps) {
  useEscapeClose(onClose);

  const [step, setStep] = useState<1 | 2>(1);
  const [typedName, setTypedName] = useState('');
  const [pin, setPin] = useState('');
  const [authVerified, setAuthVerified] = useState(!contact.is_locked);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleBiometricVerify = async () => {
    setError('');
    setBusy(true);
    try {
      const res = await promptBiometricAuth(
        `Verifikasi penghapusan kontak terkunci "${contact.name}"`,
      );
      if (res.ok) {
        setAuthVerified(true);
      } else {
        setError(
          'Windows Hello tidak tersedia atau dibatalkan. Gunakan Master PIN di bawah.',
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleFinalDelete = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (typedName.trim() !== contact.name) {
      setError(`Ketik persis "${contact.name}" untuk konfirmasi akhir.`);
      return;
    }

    setBusy(true);
    try {
      if (contact.is_locked && !authVerified) {
        const pinCheck = await verifyMasterPin(pin);
        if (!pinCheck.ok) {
          setError(pinCheck.error ?? 'Verifikasi Master PIN gagal.');
          setBusy(false);
          return;
        }
        setAuthVerified(true);
      }

      await onConfirmDelete();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus kontak.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-contact-title"
    >
      <div className="w-full max-w-md rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h2
            id="delete-contact-title"
            className="text-base font-semibold text-[var(--urgent-ink)] flex items-center gap-2"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            Hapus Kontak ({step}/2)
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog hapus"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--ink-secondary)]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {step === 1 ? (
          <div className="space-y-4">
            <p className="text-sm text-[var(--ink-primary)] leading-relaxed">
              Anda akan menghapus ruang{' '}
              <strong>
                {contact.icon} {contact.name}
              </strong>{' '}
              beserta <strong>seluruh pesan, daftar tugas, dan kode</strong> di
              dalamnya secara permanen dari perangkat ini dan server sinkronisasi.
            </p>
            {contact.is_locked && (
              <div className="rounded-lg border border-[var(--urgent-border)] bg-[var(--urgent-bg)] p-3 text-xs text-[var(--urgent-ink)]">
                Kontak ini berstatus terkunci. Anda wajib memverifikasi Biometrik
                atau Master PIN pada langkah berikutnya.
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg px-3.5 py-2 text-sm font-medium border border-[var(--border-default)] hover:bg-[var(--bg-subtle)]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="rounded-lg px-4 py-2 text-sm font-medium bg-[var(--urgent-ink)] text-white hover:opacity-90"
              >
                Lanjut ke Konfirmasi Akhir
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleFinalDelete(e)} className="space-y-4">
            <div>
              <label
                htmlFor="confirm-contact-name"
                className="block text-xs font-medium mb-1 text-[var(--ink-primary)]"
              >
                Ketik ulang nama kontak <strong>{contact.name}</strong>
              </label>
              <input
                id="confirm-contact-name"
                type="text"
                autoFocus
                value={typedName}
                onChange={(e) => setTypedName(e.target.value)}
                placeholder={contact.name}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </div>

            {contact.is_locked && (
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    Verifikasi Kunci Kontak
                  </span>
                  {authVerified && (
                    <span className="text-xs font-semibold text-[var(--accent-primary)] dark:text-[var(--accent-ink)]">
                      Terverifikasi
                    </span>
                  )}
                </div>

                {!authVerified && (
                  <>
                    {biometricSupported && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleBiometricVerify()}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold bg-[var(--accent-soft)] text-[var(--accent-ink)] border border-[var(--border-default)]"
                      >
                        <Fingerprint className="w-4 h-4" aria-hidden="true" />
                        Verifikasi dengan Windows Hello
                      </button>
                    )}
                    <div>
                      <label
                        htmlFor="delete-contact-pin"
                        className="block text-xs font-medium mb-1"
                      >
                        Atau masukkan Master PIN
                      </label>
                      <input
                        id="delete-contact-pin"
                        type="password"
                        inputMode="numeric"
                        value={pin}
                        onChange={(e) => setPin(e.target.value)}
                        placeholder="4-8 angka PIN"
                        className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm"
                      />
                    </div>
                  </>
                )}
              </div>
            )}

            {error && (
              <p role="alert" className="text-xs font-medium text-[var(--urgent-ink)]">
                {error}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="rounded-lg px-3.5 py-2 text-sm font-medium border border-[var(--border-default)] hover:bg-[var(--bg-subtle)]"
              >
                Kembali
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg px-4 py-2 text-sm font-medium bg-[var(--urgent-ink)] text-white hover:opacity-90 disabled:opacity-60"
              >
                {busy ? 'Menghapus...' : 'Hapus Kontak Permanen'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 3. Forward Message Modal
// ============================================================================

interface ForwardMessageModalProps {
  message: LocalMessage;
  contacts: Contact[];
  onClose: () => void;
  onForwardTo: (targetContactId: string) => Promise<void>;
}

export function ForwardMessageModal({
  message,
  contacts,
  onClose,
  onForwardTo,
}: ForwardMessageModalProps) {
  useEscapeClose(onClose);
  const [busyId, setBusyId] = useState<string | null>(null);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="forward-modal-title"
    >
      <div className="w-full max-w-md rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 id="forward-modal-title" className="text-base font-semibold">
            Teruskan Catatan ke Kontak Lain
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog teruskan"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--ink-secondary)]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--ink-secondary)] mb-3">
          {formatMessagePreview(message, 96)}
        </div>

        <div className="max-h-64 overflow-y-auto space-y-1.5">
          {contacts.map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={busyId !== null}
              onClick={() => {
                setBusyId(c.id);
                void onForwardTo(c.id).finally(() => {
                  setBusyId(null);
                  onClose();
                });
              }}
              className="w-full flex items-center justify-between rounded-lg border border-[var(--border-default)] px-3 py-2.5 text-left text-sm hover:bg-[var(--bg-subtle)] disabled:opacity-60"
            >
              <span className="flex items-center gap-2.5 font-medium truncate">
                <span aria-hidden="true">{c.icon}</span>
                <span className="truncate">{c.name}</span>
              </span>
              <span className="text-xs font-medium text-[var(--accent-primary)] dark:text-[var(--accent-ink)]">
                {busyId === c.id ? 'Mengirim...' : 'Kirim'}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 4. Security Settings Modal (Master PIN via safeStorage & App Lock)
// ============================================================================

interface SecuritySettingsModalProps {
  status: SecurityStatus;
  updaterStatus?: DesktopUpdaterStatus | null;
  onUpdaterChange?: (next: DesktopUpdaterStatus) => void;
  onClose: () => void;
  onRefreshStatus: () => Promise<void>;
  onLockAppNow: () => void;
}

export function SecuritySettingsModal({
  status,
  updaterStatus,
  onUpdaterChange,
  onClose,
  onRefreshStatus,
  onLockAppNow,
}: SecuritySettingsModalProps) {
  useEscapeClose(onClose);

  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [enableAppLock, setEnableAppLock] = useState(status.appLockEnabled);
  const [togglePinPrompt, setTogglePinPrompt] = useState('');
  const [feedback, setFeedback] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const handleManualUpdateCheck = async () => {
    setCheckingUpdate(true);
    try {
      const next = await checkForDesktopUpdates();
      onUpdaterChange?.(next);
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleSavePin = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSaving(true);
    try {
      const res = await setupMasterPin({
        pin: newPin,
        currentPin: status.hasPin ? currentPin : undefined,
        enableAppLock,
      });
      if (!res.ok) {
        setFeedback({ kind: 'err', text: res.error ?? 'Gagal menyimpan PIN.' });
        return;
      }
      setCurrentPin('');
      setNewPin('');
      await onRefreshStatus();
      setFeedback({
        kind: 'ok',
        text: 'Master PIN berhasil disimpan secara terenkripsi.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAppLockOnly = async (nextEnabled: boolean) => {
    setFeedback(null);
    if (!status.hasPin) {
      setEnableAppLock(nextEnabled);
      return;
    }
    if (!togglePinPrompt.trim()) {
      setFeedback({
        kind: 'err',
        text: 'Masukkan Master PIN pada kolom verifikasi untuk mengubah status App Lock.',
      });
      return;
    }
    const res = await updateAppLockSetting({
      enabled: nextEnabled,
      pin: togglePinPrompt,
    });
    if (!res.ok) {
      setFeedback({ kind: 'err', text: res.error ?? 'Verifikasi PIN gagal.' });
      return;
    }
    setEnableAppLock(nextEnabled);
    setTogglePinPrompt('');
    await onRefreshStatus();
    setFeedback({
      kind: 'ok',
      text: nextEnabled
        ? 'App Lock diaktifkan.'
        : 'App Lock dinonaktifkan.',
    });
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="security-modal-title"
    >
      <div className="w-full max-w-md rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2
            id="security-modal-title"
            className="text-base font-semibold flex items-center gap-2"
          >
            <ShieldCheck
              className="w-4 h-4 text-[var(--accent-primary)] dark:text-[var(--accent-ink)]"
              aria-hidden="true"
            />
            Keamanan Biometrik & Master PIN
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan keamanan"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--ink-secondary)]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs space-y-1 text-[var(--ink-secondary)]">
          <p>
            Status Vault:{' '}
            <strong className="text-[var(--ink-primary)]">
              {status.safeStorageAvailable
                ? 'Terenkripsi OS (Electron safeStorage / Windows DPAPI)'
                : 'Penyimpanan Lokal (Mode Pratinjau Browser)'}
            </strong>
          </p>
          <p>
            Master PIN:{' '}
            <strong className="text-[var(--ink-primary)]">
              {status.hasPin ? 'Sudah aktif' : 'Belum diatur'}
            </strong>
          </p>
        </div>

        {updaterStatus && (
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs space-y-2">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-[var(--ink-primary)]">
                Pembaruan Aplikasi (OTA & Updater)
              </strong>
              <span className="text-[var(--ink-secondary)]">
                Runtime v{updaterStatus.runtimeVersion} ·{' '}
                {updaterStatus.activeSource === 'ota'
                  ? `OTA #${updaterStatus.activeBundleId.slice(0, 8)}`
                  : updaterStatus.activeSource === 'embedded'
                    ? `Embedded #${updaterStatus.activeBundleId.slice(0, 8)}`
                    : 'Mode Dev'}
              </span>
            </div>
            {updaterStatus.lastCheckMessage && (
              <p className="text-[var(--ink-secondary)]">
                {updaterStatus.lastCheckMessage}
              </p>
            )}
            {updaterStatus.pendingReady ? (
              <button
                type="button"
                onClick={() => void applyDesktopUpdate()}
                className="w-full rounded-lg py-2 text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white"
              >
                {updaterStatus.pendingKind === 'native'
                  ? 'Pasang Installer Baru & Mulai Ulang'
                  : 'Muat Ulang & Terapkan Paket OTA'}
              </button>
            ) : (
              <button
                type="button"
                disabled={checkingUpdate || updaterStatus.checking}
                onClick={() => void handleManualUpdateCheck()}
                className="w-full rounded-lg py-2 text-xs font-semibold border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--ink-primary)] disabled:opacity-60"
              >
                {checkingUpdate || updaterStatus.checking
                  ? 'Memeriksa pembaruan...'
                  : 'Periksa Pembaruan Sekarang'}
              </button>
            )}
          </div>
        )}

        {/* App Lock Switch when PIN already exists */}
        {status.hasPin && (
          <div className="rounded-lg border border-[var(--border-default)] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium">App Lock (Kunci Saat Buka)</p>
                <p className="text-xs text-[var(--ink-secondary)]">
                  Mewajibkan Windows Hello atau Master PIN saat aplikasi dibuka
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={status.appLockEnabled}
                onClick={() =>
                  void handleToggleAppLockOnly(!status.appLockEnabled)
                }
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  status.appLockEnabled
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'bg-[var(--bg-subtle)] text-[var(--ink-primary)] border border-[var(--border-default)]'
                }`}
              >
                {status.appLockEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>
            <div>
              <label
                htmlFor="verify-applock-pin"
                className="block text-xs font-medium mb-1"
              >
                PIN konfirmasi perubahan App Lock
              </label>
              <input
                id="verify-applock-pin"
                type="password"
                inputMode="numeric"
                value={togglePinPrompt}
                onChange={(e) => setTogglePinPrompt(e.target.value)}
                placeholder="Masukkan Master PIN saat ini"
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                onLockAppNow();
                onClose();
              }}
              className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] py-1.5 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              Kunci Aplikasi Sekarang
            </button>
          </div>
        )}

        {/* Set / Change Master PIN Form */}
        <form onSubmit={(e) => void handleSavePin(e)} className="space-y-3">
          <h3 className="text-xs font-semibold text-[var(--ink-secondary)] flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
            {status.hasPin ? 'Ubah Master PIN' : 'Buat Master PIN Baru'}
          </h3>

          {status.hasPin && (
            <div>
              <label
                htmlFor="current-master-pin"
                className="block text-xs font-medium mb-1"
              >
                Master PIN lama
              </label>
              <input
                id="current-master-pin"
                type="password"
                inputMode="numeric"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value)}
                placeholder="4-8 angka"
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="new-master-pin"
              className="block text-xs font-medium mb-1"
            >
              Master PIN baru (4-8 angka)
            </label>
            <input
              id="new-master-pin"
              type="password"
              inputMode="numeric"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              placeholder="Contoh: 123456"
              className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>

          {!status.hasPin && (
            <label className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] p-2.5 bg-[var(--bg-canvas)]">
              <span className="text-xs font-medium">
                Langsung aktifkan App Lock saat aplikasi dibuka
              </span>
              <input
                type="checkbox"
                checked={enableAppLock}
                onChange={(e) => setEnableAppLock(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent-primary)]"
              />
            </label>
          )}

          {feedback && (
            <p
              role="alert"
              className={`text-xs font-medium ${
                feedback.kind === 'ok'
                  ? 'text-[var(--accent-primary)] dark:text-[var(--accent-ink)]'
                  : 'text-[var(--urgent-ink)]'
              }`}
            >
              {feedback.text}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3.5 py-2 text-sm font-medium border border-[var(--border-default)] hover:bg-[var(--bg-subtle)]"
            >
              Tutup
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg px-4 py-2 text-sm font-medium bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white disabled:opacity-60"
            >
              {saving ? 'Menyimpan...' : 'Simpan Master PIN'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// 5. WhatsApp Poll-Style Multi-Item To-Do Composer Modal
// ============================================================================

interface DraftTodoRow {
  key: string;
  text: string;
  completed: boolean;
}

interface TodoListComposerModalProps {
  initialMessage: LocalMessage | null;
  defaultPriority?: boolean;
  onClose: () => void;
  onSubmit: (values: {
    title: string;
    items: { text: string; completed: boolean }[];
    isPriority: boolean;
  }) => Promise<void>;
}

export function TodoListComposerModal({
  initialMessage,
  defaultPriority = false,
  onClose,
  onSubmit,
}: TodoListComposerModalProps) {
  useEscapeClose(onClose);

  const initialParsed = initialMessage
    ? parseTodoList(initialMessage.content, initialMessage.is_completed)
    : null;

  const [title, setTitle] = useState(() => {
    if (!initialParsed) return '';
    return initialParsed.title === DEFAULT_TODO_TITLE
      ? ''
      : initialParsed.title;
  });

  const [rows, setRows] = useState<DraftTodoRow[]>(() => {
    if (initialParsed && initialParsed.items.length > 0) {
      return [
        ...initialParsed.items.map((item) => ({
          key: crypto.randomUUID(),
          text: item.text,
          completed: item.completed,
        })),
        { key: crypto.randomUUID(), text: '', completed: false },
      ];
    }
    return [
      { key: crypto.randomUUID(), text: '', completed: false },
      { key: crypto.randomUUID(), text: '', completed: false },
    ];
  });

  const [isPriority, setIsPriority] = useState(
    initialMessage?.is_priority ?? defaultPriority,
  );
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const rowRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  const handleRowChange = (key: string, nextText: string) => {
    setRows((prev) => {
      const updated = prev.map((r) =>
        r.key === key ? { ...r, text: nextText } : r,
      );
      // Auto-append a blank row at the bottom whenever the last row has text (WhatsApp Poll UX)
      const last = updated[updated.length - 1];
      if (last && last.text.trim().length > 0 && updated.length < 25) {
        updated.push({
          key: crypto.randomUUID(),
          text: '',
          completed: false,
        });
      }
      return updated;
    });
  };

  const handleMoveRow = (index: number, direction: -1 | 1) => {
    setRows((prev) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(targetIndex, 0, moved);
      return copy;
    });
  };

  const handleRemoveRow = (key: string) => {
    setRows((prev) => {
      const next = prev.filter((r) => r.key !== key);
      if (next.length < 2) {
        next.push({ key: crypto.randomUUID(), text: '', completed: false });
      }
      return next;
    });
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const filledItems = rows
      .map((r) => ({ text: r.text.trim(), completed: r.completed }))
      .filter((r) => r.text.length > 0);

    if (filledItems.length === 0) {
      setError('Isi minimal satu item tugas pada bagian Daftar Tugas.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        title: title.trim() || DEFAULT_TODO_TITLE,
        items: filledItems,
        isPriority,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan daftar To-Do.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="todo-poll-modal-title"
    >
      <form
        onSubmit={(e) => void handleSave(e)}
        className="w-full max-w-md max-h-[88vh] flex flex-col rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xl overflow-hidden"
      >
        {/* Top Header */}
        <div className="shrink-0 flex items-center gap-2 px-4 py-3 border-b border-[var(--border-default)]">
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pembuat daftar To-Do"
            className="inline-flex items-center justify-center p-2 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--ink-secondary)]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
          <h2 id="todo-poll-modal-title" className="text-base font-bold">
            {initialMessage ? 'Edit Daftar To-Do' : 'Buat Daftar To-Do'}
          </h2>
        </div>

        {/* Scrollable Poll-Style Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {/* Judul Section (matches "Question") */}
          <div>
            <label
              htmlFor="todo-poll-title-input"
              className="block text-sm font-bold mb-2 text-[var(--ink-primary)]"
            >
              Judul
            </label>
            <input
              id="todo-poll-title-input"
              type="text"
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Tulis judul daftar tugas..."
              className="w-full bg-transparent border-0 border-b-2 border-[var(--border-strong)] focus:border-[var(--accent-primary)] focus:outline-none px-0.5 py-2 text-sm text-[var(--ink-primary)]"
            />
          </div>

          {/* Options / Tasks Section */}
          <div className="space-y-3">
            <p className="text-sm font-bold text-[var(--ink-primary)]">
              Daftar Tugas
            </p>

            <div className="space-y-2.5">
              {rows.map((row, index) => {
                const hasText = row.text.trim().length > 0;
                return (
                  <div
                    key={row.key}
                    className="flex items-center gap-2 border-b border-[var(--border-default)] focus-within:border-[var(--accent-primary)] pb-1"
                  >
                    <label
                      htmlFor={`todo-row-${row.key}`}
                      className="text-xs font-mono text-[var(--ink-secondary)] w-5 shrink-0"
                    >
                      {index + 1}.
                    </label>
                    <input
                      id={`todo-row-${row.key}`}
                      ref={(el) => {
                        if (el) rowRefs.current.set(row.key, el);
                        else rowRefs.current.delete(row.key);
                      }}
                      type="text"
                      value={row.text}
                      onChange={(e) => handleRowChange(row.key, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const nextRow = rows[index + 1];
                          if (nextRow) {
                            rowRefs.current.get(nextRow.key)?.focus();
                          }
                        }
                      }}
                      placeholder="+ Tambah tugas"
                      className="flex-1 bg-transparent border-0 focus:outline-none py-1.5 text-sm text-[var(--ink-primary)]"
                    />

                    {hasText && (
                      <div className="flex items-center shrink-0">
                        {index > 0 && (
                          <button
                            type="button"
                            onClick={() => handleMoveRow(index, -1)}
                            aria-label={`Geser tugas ${index + 1} ke atas`}
                            title="Geser ke atas"
                            className="inline-flex items-center justify-center rounded-md text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                          >
                            <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                        {index < rows.length - 2 && (
                          <button
                            type="button"
                            onClick={() => handleMoveRow(index, 1)}
                            aria-label={`Geser tugas ${index + 1} ke bawah`}
                            title="Geser ke bawah"
                            className="inline-flex items-center justify-center rounded-md text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                          >
                            <ArrowDown
                              className="w-3.5 h-3.5"
                              aria-hidden="true"
                            />
                          </button>
                        )}
                        {rows.length > 2 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(row.key)}
                            aria-label={`Hapus baris tugas ${index + 1}`}
                            title="Hapus baris"
                            className="inline-flex items-center justify-center rounded-md text-[var(--ink-secondary)] hover:text-[var(--urgent-ink)] hover:bg-[var(--urgent-bg)]"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Priority Switch Row (matches "Allow multiple answers" switch row) */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <div>
              <p className="text-sm font-medium text-[var(--ink-primary)]">
                Tandai sebagai Prioritas Tinggi
              </p>
              <p className="text-xs text-[var(--ink-secondary)]">
                Menampilkan aksen urgent pada kartu daftar tugas
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isPriority}
              aria-label="Tandai sebagai Prioritas Tinggi"
              onClick={() => setIsPriority((v) => !v)}
              className="inline-flex items-center justify-center rounded-lg p-1"
            >
              <span
                aria-hidden="true"
                className={`w-11 h-6 rounded-full px-0.5 inline-flex items-center transition-colors border ${
                  isPriority
                    ? 'bg-[var(--todo-fill-bg)] border-[var(--todo-fill-bg)] justify-end'
                    : 'bg-[var(--bg-subtle)] border-[var(--border-strong)] justify-start'
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-white shadow-xs block" />
              </span>
            </button>
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-[var(--urgent-ink)]">
              {error}
            </p>
          )}
        </div>

        {/* Bottom Send Bar with Prominent Circular Green Button */}
        <div className="shrink-0 px-5 py-3 bg-[var(--bg-sidebar)] border-t border-[var(--border-default)] flex items-center justify-between">
          <span className="text-xs text-[var(--ink-secondary)]">
            {rows.filter((r) => r.text.trim().length > 0).length} item siap
            disimpan
          </span>
          <button
            type="submit"
            disabled={submitting}
            aria-label={
              initialMessage ? 'Simpan perubahan daftar To-Do' : 'Kirim daftar To-Do'
            }
            title={initialMessage ? 'Simpan Perubahan' : 'Kirim Daftar To-Do'}
            className="w-12 h-12 rounded-full bg-[var(--todo-fill-bg)] hover:opacity-90 text-white inline-flex items-center justify-center shadow-lg disabled:opacity-50"
          >
            <SendHorizontal className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </form>
    </div>
  );
}

// ============================================================================
// 6. Contact Quick Actions Modal (Right-Click / Three-Dot Menu on Contact Row)
// ============================================================================

interface ContactQuickActionsModalProps {
  contact: Contact;
  isUnlocked: boolean;
  hasPinConfigured: boolean;
  biometricSupported: boolean;
  onClose: () => void;
  onTogglePin: (contact: Contact) => void;
  onEdit: (contact: Contact) => void;
  onToggleLock: (contact: Contact, nextLocked: boolean) => void;
  onRelockSession: (contact: Contact) => void;
  onRequirePinSetup: () => void;
  onDelete: (contact: Contact) => void;
  onMarkUnlocked: (contactId: string) => void;
}

export function ContactQuickActionsModal({
  contact,
  isUnlocked,
  hasPinConfigured,
  biometricSupported,
  onClose,
  onTogglePin,
  onEdit,
  onToggleLock,
  onRelockSession,
  onRequirePinSetup,
  onDelete,
  onMarkUnlocked,
}: ContactQuickActionsModalProps) {
  useEscapeClose(onClose);

  const [pendingProtected, setPendingProtected] = useState<
    'edit' | 'disable_lock' | null
  >(null);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  const runAfterAuth = (target: 'edit' | 'disable_lock') => {
    onMarkUnlocked(contact.id);
    onClose();
    if (target === 'edit') {
      onEdit(contact);
    } else {
      onToggleLock(contact, false);
    }
  };

  const requestProtected = async (target: 'edit' | 'disable_lock') => {
    if (!contact.is_locked || isUnlocked) {
      runAfterAuth(target);
      return;
    }
    if (biometricSupported) {
      const res = await promptBiometricAuth(
        `Verifikasi akses kontak "${contact.name}"`,
      );
      if (res.ok) {
        runAfterAuth(target);
        return;
      }
    }
    setPendingProtected(target);
    setPinInput('');
    setPinError('');
  };

  const handlePinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingProtected) return;
    setPinError('');
    const check = await verifyMasterPin(pinInput);
    if (!check.ok) {
      setPinError(check.error ?? 'Master PIN salah.');
      return;
    }
    runAfterAuth(pendingProtected);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="contact-actions-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-sm rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-default)] bg-[var(--bg-sidebar)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-9 h-9 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-default)] flex items-center justify-center text-lg shrink-0"
              aria-hidden="true"
            >
              {contact.icon}
            </span>
            <div className="min-w-0">
              <h2
                id="contact-actions-modal-title"
                className="text-sm font-bold text-[var(--ink-primary)] truncate"
              >
                {contact.name}
              </h2>
              <p className="text-[11px] text-[var(--ink-secondary)] truncate">
                {contact.is_locked
                  ? isUnlocked
                    ? 'Terbuka sementara · Aksi cepat kontak'
                    : 'Kontak terkunci · Aksi cepat kontak'
                  : 'Aksi cepat kontak'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup menu aksi kontak"
            className="p-1.5 rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {pendingProtected ? (
          <form onSubmit={handlePinSubmit} className="p-4 space-y-3">
            <label
              htmlFor="contact-action-pin"
              className="block text-xs font-semibold text-[var(--ink-primary)]"
            >
              Masukkan Master PIN untuk{' '}
              {pendingProtected === 'edit'
                ? 'mengedit kontak terkunci'
                : 'mematikan kunci kontak'}
            </label>
            <input
              id="contact-action-pin"
              type="password"
              inputMode="numeric"
              autoFocus
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="4-8 angka Master PIN"
              className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)]"
            />
            {pinError && (
              <p role="alert" className="text-xs font-medium text-[var(--urgent-ink)]">
                {pinError}
              </p>
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingProtected(null)}
                className="rounded-lg px-3 py-1.5 text-xs font-medium border border-[var(--border-default)] hover:bg-[var(--bg-subtle)]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg px-3.5 py-1.5 text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white"
              >
                Verifikasi
              </button>
            </div>
          </form>
        ) : (
          <div className="p-2 space-y-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onTogglePin(contact);
              }}
              className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] text-left"
            >
              {contact.is_pinned ? (
                <PinOff className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <Pin className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {contact.is_pinned
                  ? 'Lepas Sematan Kontak'
                  : 'Sematkan di Daftar Atas'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void requestProtected('edit')}
              className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] text-left"
            >
              <Pencil className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Edit Nama & Ikon Kontak</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!contact.is_locked) {
                  if (!hasPinConfigured) {
                    onClose();
                    onRequirePinSetup();
                    return;
                  }
                  onClose();
                  onToggleLock(contact, true);
                  return;
                }
                void requestProtected('disable_lock');
              }}
              className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] text-left"
            >
              {contact.is_locked ? (
                <LockOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {contact.is_locked
                  ? 'Matikan Kunci Kontak'
                  : 'Kunci dengan Biometrik / PIN'}
              </span>
            </button>

            {contact.is_locked && isUnlocked && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRelockSession(contact);
                }}
                className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] text-left"
              >
                <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Kunci Kembali Sesi Ini</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                onDelete(contact);
              }}
              className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold text-[var(--urgent-ink)] hover:bg-[var(--urgent-bg)] text-left"
            >
              <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Hapus Kontak</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
