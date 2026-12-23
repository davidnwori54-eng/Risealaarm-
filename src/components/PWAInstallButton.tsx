import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => {
          void install();
        }}
        className={
          compact
            ? 'inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-medium text-[#F4F7FB] transition-colors hover:border-[#C6FF00]/50 hover:text-[#C6FF00] whitespace-nowrap shrink-0'
            : 'inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-2xl border border-[#C6FF00]/35 bg-[#C6FF00]/10 px-5 text-sm font-semibold text-[#C6FF00] transition-all hover:bg-[#C6FF00]/15 active:scale-[0.98]'
        }
      >
        <Download className="h-4 w-4 shrink-0" />
        Install RiseUp
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-medium text-[#F4F7FB] transition-colors hover:border-[#C6FF00]/50 whitespace-nowrap shrink-0'
              : 'inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-2xl border border-white/12 bg-white/5 px-5 text-sm font-medium text-[#F4F7FB] transition-colors hover:border-[#C6FF00]/40'
          }
        >
          <Share className="h-4 w-4 shrink-0" />
          Add to Home Screen
        </button>

        {showIOSGuide &&
          createPortal(
            <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/75 p-4 backdrop-blur-sm sm:items-center">
              <div className="w-full max-w-sm rounded-3xl border border-white/12 bg-[#0D131D] p-6 animate-fade-up">
                <div className="flex items-start justify-between gap-4">
                  <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F7FB]">
                    Install on iPhone or iPad
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    aria-label="Close install instructions"
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-[#8FA0B8] hover:bg-white/10 hover:text-[#F4F7FB]"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <ol className="mt-4 space-y-3 text-sm leading-relaxed text-[#CBD5E1]">
                  <li>1. Tap the Share button in Safari.</li>
                  <li>2. Scroll down and select Add to Home Screen.</li>
                  <li>3. Tap Add to launch RiseUp full-screen.</li>
                </ol>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="mt-6 min-h-[48px] w-full rounded-2xl bg-[#C6FF00] text-sm font-semibold text-[#06090F]"
                >
                  Got it
                </button>
              </div>
            </div>,
            document.body
          )}
      </>
    );
  }

  return null;
};
