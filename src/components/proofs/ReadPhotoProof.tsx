import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Loader2, RefreshCw, ShieldCheck, Timer } from 'lucide-react';
import { RiseUpAlarm } from '../../alarm/capacitorBridge';
import { compressPhotoToBase64, verifyReadPhoto, type ReadPhotoVerifyError } from '../../lib/photoProofApi';
import { isNativeAndroid } from '../../lib/runtimeConfig';

interface ReadPhotoProofProps {
  onVerified: () => void;
  onFallback: (reason: string) => void;
  customHabitName?: string;
  customHabitNotes?: string;
}

export const ReadPhotoProof: React.FC<ReadPhotoProofProps> = ({
  onVerified,
  onFallback,
  customHabitName,
  customHabitNotes,
}) => {
  const isCustomHabit = Boolean(customHabitName && customHabitName.trim().length >= 2);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [status, setStatus] = useState<'idle' | 'checking' | 'rejected' | 'error' | 'verified'>(
    'idle'
  );
  const [feedback, setFeedback] = useState<string>('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const clearPreview = () => {
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  };

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      clearPreview();
    };
  }, []);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input value so the user can retake the photo repeatedly
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setStatus('error');
      setFeedback('Please choose or take a photo (JPEG, PNG, or WebP).');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    clearPreview();
    const localPreview = URL.createObjectURL(file);
    setPreviewUrl(localPreview);
    setStatus('checking');
    setFeedback(isCustomHabit ? `Checking your photo for ${customHabitName}...` : 'Checking your page...');

    try {
      const { imageBase64, mimeType } = await compressPhotoToBase64(file);
      const result = await verifyReadPhoto(
        imageBase64,
        mimeType,
        controller.signal,
        isCustomHabit
          ? { habitName: customHabitName, habitNotes: customHabitNotes }
          : undefined
      );

      // Immediately release the in-memory preview photo once checked — never stored.
      clearPreview();

      if (result.isPage) {
        setStatus('verified');
        setFeedback(
          result.reason || (isCustomHabit ? `${customHabitName} confirmed!` : 'Reading page confirmed!')
        );
        try {
          navigator.vibrate?.([120, 80, 120]);
        } catch {
          // Ignore vibrate errors
        }
        onVerified();
      } else {
        setStatus('rejected');
        setFeedback(
          result.reason ||
            (isCustomHabit
              ? `Could not clearly match this photo to ${customHabitName}. Try again.`
              : 'Could not clearly see a page with text. Try again.')
        );
      }
    } catch (err) {
      clearPreview();
      const verifyErr = err as ReadPhotoVerifyError;
      setStatus('error');
      setFeedback(
        verifyErr?.message ||
          'Photo check could not run right now. Switch to timer and taps to continue.'
      );
    }
  };

  const openCameraPicker = async () => {
    if (isNativeAndroid()) {
      try {
        const perm = await RiseUpAlarm.requestCameraPermission();
        if (!perm.granted) {
          setStatus('error');
          setFeedback('Camera permission was denied. Enable Camera in Android Settings or switch to timer and taps.');
          return;
        }
      } catch {
        // Fall through to standard file picker if native check is unavailable
      }
    }
    try {
      inputRef.current?.click();
    } catch {
      onFallback('Camera could not be opened on this device.');
    }
  };

  return (
    <div className="w-full space-y-4 rounded-2xl border border-white/12 bg-[#0D131D]/90 p-5 text-center">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#C6FF00]/12 text-[#C6FF00]">
        {status === 'checking' ? (
          <Loader2 className="h-7 w-7 animate-spin" />
        ) : status === 'verified' ? (
          <CheckCircle2 className="h-7 w-7" />
        ) : (
          <Camera className="h-7 w-7" />
        )}
      </div>

      <div>
        <h2 className="font-display text-xl font-bold text-[#F4F7FB]">
          {status === 'verified'
            ? isCustomHabit
              ? 'Photo verified!'
              : 'Page verified!'
            : status === 'checking'
            ? 'Checking your photo...'
            : status === 'rejected'
            ? 'Photo not accepted'
            : status === 'error'
            ? 'Photo check failed'
            : isCustomHabit
            ? `Take a photo for ${customHabitName}`
            : 'Take a photo of an open page'}
        </h2>
        {status === 'rejected' || status === 'error' ? (
          <p className="mt-2 rounded-xl border border-[#FF4D2E]/35 bg-[#FF4D2E]/10 px-3.5 py-2.5 text-sm text-[#FFB4A6]">
            {feedback}
          </p>
        ) : (
          <p className="mt-1 text-sm text-[#CBD5E1]">
            {feedback ||
              (isCustomHabit
                ? `Show a clear photo that matches "${customHabitName}".`
                : 'Any real book page with readable words works — including illustrated storybooks with just a sentence or two.')}
          </p>
        )}
      </div>

      {/* Transient in-memory preview shown strictly during upload */}
      {status === 'checking' && previewUrl && (
        <div className="mx-auto h-36 w-full max-w-xs overflow-hidden rounded-xl border border-white/10 bg-black">
          <img
            src={previewUrl}
            alt="Temporary page preview being checked"
            className="h-full w-full object-cover opacity-80"
          />
        </div>
      )}

      <div className="flex items-center justify-center gap-1.5 text-xs text-[#8FA0B8]">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#C6FF00]" />
        <span>Checked right away and never saved.</span>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
        aria-label="Capture photo of a reading page"
      />

      {status !== 'verified' && (
        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            disabled={status === 'checking'}
            onClick={() => {
              void openCameraPicker();
            }}
            className="volt-glow inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C6FF00] px-5 text-base font-bold text-[#06090F] transition-transform active:scale-[0.98] disabled:opacity-60"
          >
            {status === 'rejected' || status === 'error' ? (
              <RefreshCw className="h-5 w-5" />
            ) : (
              <Camera className="h-5 w-5" />
            )}
            {status === 'checking'
              ? 'Checking...'
              : status === 'rejected' || status === 'error'
              ? 'Retake Photo'
              : 'Open Camera & Take Photo'}
          </button>

          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              clearPreview();
              onFallback(
                status === 'error' || status === 'rejected'
                  ? feedback
                  : 'Switched to timer and random taps check.'
              );
            }}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/5 px-4 text-sm font-medium text-[#CBD5E1] transition-colors hover:bg-white/10"
          >
            <Timer className="h-4 w-4 text-[#8FA0B8]" />
            {status === 'error' || status === 'rejected'
              ? 'Use 2-minute timer & taps instead'
              : 'Camera or AI unavailable? Use timer & taps'}
          </button>
        </div>
      )}
    </div>
  );
};
