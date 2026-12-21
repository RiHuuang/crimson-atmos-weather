import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Share,
  Smartphone,
  Sparkles,
  PlusSquare,
  X,
} from 'lucide-react';
import { ANDROID_APK_URL, CLOUD_PWA_URL } from '../../constants/distribution';
import { EASE_IN_ACCEL, TACTILE_SPRING } from '../../lib/motionPresets';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface MobileDownloadModalProps {
  open: boolean;
  onClose: () => void;
  installPromptEvent: BeforeInstallPromptEvent | null;
  onClearInstallPrompt: () => void;
}

export const MobileDownloadModal: React.FC<MobileDownloadModalProps> = ({
  open,
  onClose,
  installPromptEvent,
  onClearInstallPrompt,
}) => {
  const [qrSvg, setQrSvg] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    if (!open) return;
    QRCode.toString(CLOUD_PWA_URL, {
      type: 'svg',
      margin: 1,
      width: 164,
      color: {
        dark: '#FFF3EE',
        light: '#1B050C',
      },
    })
      .then((svg) => setQrSvg(svg))
      .catch(() => setQrSvg(''));
  }, [open]);

  const handleInstallPwa = async () => {
    if (!installPromptEvent) return;
    await installPromptEvent.prompt();
    const result = await installPromptEvent.userChoice;
    if (result.outcome === 'accepted') {
      onClearInstallPrompt();
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(CLOUD_PWA_URL);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      setCopiedUrl(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="download-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: EASE_IN_ACCEL }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
        >
          <motion.div
            key="download-card"
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={TACTILE_SPRING}
            onClick={(e) => e.stopPropagation()}
            className="maroon-glass-active relative max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-[32px] p-6"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close mobile download hub"
              className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[#20060F]/85 text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#D9385A] to-[#6E0E23] shadow-lg">
                <Smartphone className="h-5 w-5 text-[#FFF3EE]" />
              </div>
              <div>
                <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
                  Get Crimson Atmos on Your Phone
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Works 24/7 anywhere on 4G/5G — no PC required.
                </p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-[200px_1fr]">
              {/* QR Code Card */}
              <div className="flex flex-col items-center justify-center gap-2.5 rounded-3xl border border-[var(--border-strong)] bg-[#14040A]/85 p-4 text-center">
                {qrSvg ? (
                  <div
                    className="h-[156px] w-[156px] overflow-hidden rounded-2xl border border-[#F3A68E]/25 bg-[#1B050C] p-1"
                    dangerouslySetInnerHTML={{ __html: qrSvg }}
                  />
                ) : (
                  <div className="maroon-skeleton h-[156px] w-[156px] rounded-2xl" />
                )}
                <span className="text-[11px] font-semibold text-[var(--accent-warm)]">
                  Scan with Phone Camera
                </span>
                <button
                  type="button"
                  onClick={copyLink}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-white/[0.05] px-3 py-1 text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {copiedUrl ? (
                    <>
                      <Check className="h-3 w-3 text-[var(--ok-mint)]" /> Link Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" /> Copy Live URL
                    </>
                  )}
                </button>
              </div>

              {/* Download & Install Options */}
              <div className="flex flex-col gap-3">
                {/* Android Direct APK */}
                <div className="rounded-2xl border border-[var(--border-strong)] bg-[#1B050C]/75 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[var(--accent-warm)]">
                      Android · Standalone APK
                    </span>
                    <span className="rounded-full bg-[#5EF2B6]/15 px-2 py-0.5 text-[10px] font-bold text-[var(--ok-mint)]">
                      Includes Home Widget
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Signed native Android app with 15-source on-device fusion and a resizable Velvet Maroon home-screen weather widget.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <a
                      href={ANDROID_APK_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#D9385A] to-[#800020] px-4 py-2 text-xs font-bold text-[#FFF3EE] shadow-lg transition hover:scale-[1.03]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download CrimsonAtmos.apk
                    </a>
                    {installPromptEvent && (
                      <button
                        type="button"
                        onClick={handleInstallPwa}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-white/10 px-4 py-2 text-xs font-semibold text-[#FFF3EE] hover:bg-white/15 cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-[var(--accent-warm)]" />
                        One-Tap Web Install
                      </button>
                    )}
                  </div>
                </div>

                {/* iPhone / iOS Safari Install Guide */}
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[#16040A]/75 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                      iPhone (iOS) · Install Web App
                    </span>
                    <a
                      href={CLOUD_PWA_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--accent-warm)] hover:underline"
                    >
                      Open Link <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>
                  <ol className="mt-2.5 space-y-1.5 text-xs text-[var(--text-secondary)]">
                    <li className="flex items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--maroon-primary)] font-mono-num text-[10px] font-bold text-[#FFF3EE]">
                        1
                      </span>
                      <span>Scan the QR code or open the link in <strong className="text-[var(--text-primary)]">Safari</strong>.</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--maroon-primary)] font-mono-num text-[10px] font-bold text-[#FFF3EE]">
                        2
                      </span>
                      <span className="inline-flex items-center gap-1">
                        Tap the <Share className="inline h-3.5 w-3.5 text-[var(--accent-warm)]" /> <strong className="text-[var(--text-primary)]">Share</strong> button at the bottom.
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--maroon-primary)] font-mono-num text-[10px] font-bold text-[#FFF3EE]">
                        3
                      </span>
                      <span className="inline-flex items-center gap-1">
                        Tap <PlusSquare className="inline h-3.5 w-3.5 text-[var(--accent-warm)]" /> <strong className="text-[var(--text-primary)]">Add to Home Screen</strong>.
                      </span>
                    </li>
                  </ol>
                </div>
              </div>
            </div>

            <div className="mt-4 truncate rounded-xl border border-[var(--border-subtle)] bg-[#110308]/80 px-3 py-2 text-center font-mono-num text-[11px] text-[var(--text-muted)]">
              Live 24/7 URL: {CLOUD_PWA_URL}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
