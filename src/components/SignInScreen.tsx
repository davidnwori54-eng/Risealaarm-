import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface SignInScreenProps {
  onSignIn: () => Promise<void>;
  error: string | null;
}

export const SignInScreen: React.FC<SignInScreenProps> = ({ onSignIn, error }) => {
  const [isLoading, setIsLoading] = useState(false);
  const [heroFailed, setHeroFailed] = useState(false);

  const handleClick = async () => {
    setIsLoading(true);
    try {
      await onSignIn();
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col justify-between overflow-hidden bg-[#06090F] text-[#F4F7FB]">
      {/* Full-bleed atmospheric dawn artwork */}
      {!heroFailed && (
        <img
          src="/src/assets/images/riseup_hero_dawn_1797968784234.jpg"
          alt="Pre-dawn horizon with first light"
          referrerPolicy="no-referrer"
          onError={() => setHeroFailed(true)}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-70"
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06090F] via-[#06090F]/75 to-[#06090F]/45"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#06090F]/95 via-[#06090F]/65 to-transparent"
      />

      {/* Minimal top wordmark */}
      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-6 pt-8 pt-safe lg:px-12">
        <span className="font-display text-2xl font-bold tracking-tight text-[#F4F7FB] whitespace-nowrap">
          RiseUp
        </span>
      </header>

      {/* Main split hero */}
      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 items-center px-6 py-12 lg:px-12">
        <div className="grid w-full items-end gap-12 lg:grid-cols-12 lg:items-center">
          <div className="animate-fade-up lg:col-span-7">
            <p className="text-sm font-medium text-[#C6FF00]">
              Read · Pray · Sing · Exercise
            </p>
            <h1 className="mt-4 max-w-xl font-display text-[clamp(3.25rem,8vw,5.75rem)] font-bold leading-[0.95] tracking-tight text-[#F4F7FB] [text-wrap:balance]">
              An alarm that refuses to quit until you rise.
            </h1>
            <p className="mt-6 max-w-md text-base leading-relaxed text-[#CBD5E1] lg:text-lg">
              Set your wake-up time and pick the habit that starts your day. Keep your streak alive with real accountability.
            </p>

            <div className="mt-10 flex max-w-sm flex-col gap-3.5">
              <button
                type="button"
                disabled={isLoading}
                onClick={() => {
                  void handleClick();
                }}
                className="volt-glow inline-flex min-h-[60px] w-full items-center justify-center gap-3 rounded-2xl bg-[#C6FF00] px-6 text-base font-bold text-[#06090F] transition-transform hover:brightness-105 active:scale-[0.98] disabled:opacity-60"
              >
                <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#06090F"
                    d="M21.35 11.1H12v2.98h5.37c-.23 1.24-.94 2.29-2 2.99v2.49h3.23c1.89-1.74 2.98-4.31 2.98-7.36 0-.7-.06-1.39-.23-2.1Z"
                  />
                  <path
                    fill="#06090F"
                    d="M12 22c2.7 0 4.96-.9 6.61-2.44l-3.23-2.49c-.9.6-2.04.96-3.38.96-2.6 0-4.8-1.75-5.58-4.11H3.08v2.57A10 10 0 0 0 12 22Z"
                  />
                  <path
                    fill="#06090F"
                    d="M6.42 13.92A6 6 0 0 1 6.1 12c0-.67.12-1.31.32-1.92V7.51H3.08A10 10 0 0 0 2 12c0 1.61.39 3.14 1.08 4.49l3.34-2.57Z"
                  />
                  <path
                    fill="#06090F"
                    d="M12 5.97c1.47 0 2.79.5 3.83 1.5l2.87-2.87C16.95 2.98 14.69 2 12 2a10 10 0 0 0-8.92 5.51l3.34 2.57C7.2 7.72 9.4 5.97 12 5.97Z"
                  />
                </svg>
                <span>{isLoading ? 'Signing in...' : 'Continue with Google'}</span>
                <ArrowRight className="h-5 w-5 shrink-0" />
              </button>

              <PWAInstallButton />

              {error && (
                <p role="alert" className="mt-1 text-sm font-medium text-[#FF6B52]">
                  {error}
                </p>
              )}
            </div>
          </div>

          <div className="hidden lg:col-span-5 lg:block">
            <div className="border-t border-white/15 pt-6">
              <div className="grid grid-cols-2 gap-x-8 gap-y-6 text-sm">
                <div>
                  <p className="font-display text-3xl font-bold tabular-nums text-[#F4F7FB]">06:00</p>
                  <p className="mt-1 text-[#8FA0B8]">Persistent open-app alarm</p>
                </div>
                <div>
                  <p className="font-display text-3xl font-bold tabular-nums text-[#C6FF00]">10 sec</p>
                  <p className="mt-1 text-[#8FA0B8]">Emergency hold breaks streak</p>
                </div>
                <div>
                  <p className="font-display text-3xl font-bold text-[#F4F7FB]">4 habits</p>
                  <p className="mt-1 text-[#8FA0B8]">Read, pray, sing, or exercise</p>
                </div>
                <div>
                  <p className="font-display text-3xl font-bold text-[#F4F7FB]">Private</p>
                  <p className="mt-1 text-[#8FA0B8]">Secured with Firebase rules</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="relative z-10 mx-auto w-full max-w-6xl px-6 pb-8 pb-safe text-xs text-[#8FA0B8] lg:px-12">
        Installable Progressive Web App · Ready for Android & iOS
      </footer>
    </div>
  );
};
