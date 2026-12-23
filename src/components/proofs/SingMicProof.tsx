import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Mic, MicOff, ShieldCheck, Timer } from 'lucide-react';
import { RiseUpAlarm } from '../../alarm/capacitorBridge';
import { isNativeAndroid } from '../../lib/runtimeConfig';

interface SingMicProofProps {
  onListeningChange: (listening: boolean) => void;
  onVerified: () => void;
  onFallback: (reason: string) => void;
}

const TARGET_VOICE_MS = 12_000; // 12 seconds of sustained voice / singing
const RMS_THRESHOLD = 0.045;
const VOICE_BAND_RATIO_MIN = 0.35; // focus on ~120 Hz–1800 Hz voice range

export const SingMicProof: React.FC<SingMicProofProps> = ({
  onListeningChange,
  onVerified,
  onFallback,
}) => {
  const [status, setStatus] = useState<'idle' | 'listening' | 'denied' | 'error' | 'verified'>(
    'idle'
  );
  const [voiceMs, setVoiceMs] = useState(0);
  const [level, setLevel] = useState(0);
  const [voiceDetected, setVoiceDetected] = useState(false);
  const [message, setMessage] = useState('');

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const voiceAccumRef = useRef(0);
  const verifiedRef = useRef(false);
  const onListeningChangeRef = useRef(onListeningChange);

  useEffect(() => {
    onListeningChangeRef.current = onListeningChange;
  }, [onListeningChange]);

  const stopMic = useCallback((notifyPauseEnd = true) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setVoiceDetected(false);
    setLevel(0);
    if (notifyPauseEnd) {
      onListeningChangeRef.current(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      stopMic(!verifiedRef.current);
    };
  }, [stopMic]);

  const startListening = async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setStatus('error');
      setMessage('Microphone access is not available in this browser.');
      return;
    }

    stopMic(false);
    setMessage('');

    try {
      if (isNativeAndroid()) {
        try {
          const perm = await RiseUpAlarm.requestMicrophonePermission();
          if (!perm.granted) {
            setStatus('denied');
            setMessage('Microphone permission was denied. Enable Microphone in Settings or use timer and taps.');
            return;
          }
        } catch {
          // Continue to WebView getUserMedia fallback
        }
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
        },
        video: false,
      });

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);

      streamRef.current = stream;
      audioCtxRef.current = ctx;
      lastFrameRef.current = performance.now();
      verifiedRef.current = false;

      // Briefly pause alarm output while mic actively listens so speaker doesn't trigger itself.
      onListeningChangeRef.current(true);
      setStatus('listening');
      setMessage('Sing or hum steadily. Alarm sound pauses while listening.');

      const timeData = new Float32Array(analyser.fftSize);
      const freqData = new Uint8Array(analyser.frequencyBinCount);
      const binHz = ctx.sampleRate / analyser.fftSize;
      const lowBin = Math.max(1, Math.floor(120 / binHz));
      const highBin = Math.min(freqData.length - 1, Math.ceil(1800 / binHz));

      const loop = (now: number) => {
        if (!streamRef.current || verifiedRef.current) return;
        const dt = Math.min(200, Math.max(0, now - lastFrameRef.current));
        lastFrameRef.current = now;

        analyser.getFloatTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i += 1) {
          sumSq += timeData[i] * timeData[i];
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        setLevel(Math.min(1, rms / 0.2));

        analyser.getByteFrequencyData(freqData);
        let totalEnergy = 0;
        let voiceEnergy = 0;
        for (let i = 1; i < freqData.length; i += 1) {
          const val = freqData[i];
          totalEnergy += val;
          if (i >= lowBin && i <= highBin) {
            voiceEnergy += val;
          }
        }
        const voiceRatio = totalEnergy > 0 ? voiceEnergy / totalEnergy : 0;
        const isVoice = rms >= RMS_THRESHOLD && voiceRatio >= VOICE_BAND_RATIO_MIN;
        setVoiceDetected(isVoice);

        if (isVoice) {
          voiceAccumRef.current = Math.min(TARGET_VOICE_MS, voiceAccumRef.current + dt);
          setVoiceMs(voiceAccumRef.current);
          if (voiceAccumRef.current >= TARGET_VOICE_MS) {
            verifiedRef.current = true;
            stopMic(false);
            setStatus('verified');
            setMessage('Sustained singing detected!');
            try {
              navigator.vibrate?.([120, 80, 120]);
            } catch {
              // Ignore
            }
            onVerified();
            return;
          }
        }

        rafRef.current = requestAnimationFrame(loop);
      };

      rafRef.current = requestAnimationFrame(loop);
    } catch (err) {
      stopMic(true);
      const isDenied =
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
      setStatus(isDenied ? 'denied' : 'error');
      setMessage(
        isDenied
          ? 'Microphone permission was denied.'
          : 'Could not access the microphone on this device.'
      );
    }
  };

  const progressPct = Math.min(100, (voiceMs / TARGET_VOICE_MS) * 100);
  const secondsDone = (voiceMs / 1000).toFixed(1);
  const secondsGoal = (TARGET_VOICE_MS / 1000).toFixed(0);

  return (
    <div className="w-full space-y-4 rounded-2xl border border-white/12 bg-[#0D131D]/90 p-5 text-center">
      <div
        className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ${
          status === 'verified'
            ? 'bg-[#C6FF00]/15 text-[#C6FF00]'
            : voiceDetected
            ? 'bg-[#C6FF00]/20 text-[#C6FF00]'
            : status === 'denied' || status === 'error'
            ? 'bg-[#FF4D2E]/15 text-[#FF4D2E]'
            : 'bg-white/10 text-[#F4F7FB]'
        }`}
      >
        {status === 'verified' ? (
          <CheckCircle2 className="h-7 w-7" />
        ) : status === 'denied' || status === 'error' ? (
          <MicOff className="h-7 w-7" />
        ) : (
          <Mic className="h-7 w-7" />
        )}
      </div>

      <div>
        <h2 className="font-display text-xl font-bold text-[#F4F7FB]">
          {status === 'verified'
            ? 'Voice verified!'
            : `Sing or hum for ${secondsGoal} seconds`}
        </h2>
        <p className="mt-1 text-sm text-[#CBD5E1]">
          {status === 'listening'
            ? voiceDetected
              ? 'Voice detected — keep going!'
              : 'Sing or hum a little louder so the mic hears you.'
            : message || 'Detects sustained voice live on your device. No audio is ever recorded or saved.'}
        </p>
      </div>

      <div className="mx-auto flex flex-col items-center gap-2.5">
        <div className="flex items-baseline gap-1.5">
          <span className="tabular-clock text-5xl font-bold text-[#C6FF00]">{secondsDone}s</span>
          <span className="font-mono text-base text-[#8FA0B8]">/ {secondsGoal}s</span>
        </div>

        <div className="h-2.5 w-full max-w-xs overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full bg-[#C6FF00] transition-all duration-150"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {status === 'listening' && (
          <div className="flex items-center gap-2 text-xs text-[#8FA0B8]">
            <span>Mic level</span>
            <div className="h-2 w-24 overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full transition-all duration-75 ${
                  voiceDetected ? 'bg-[#C6FF00]' : 'bg-[#00E5FF]'
                }`}
                style={{ width: `${Math.round(level * 100)}%` }}
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-center gap-1.5 text-xs text-[#8FA0B8]">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#C6FF00]" />
        <span>Live level check only — audio is never saved.</span>
      </div>

      {status !== 'verified' && (
        <div className="space-y-2.5 pt-1">
          {status !== 'listening' ? (
            <button
              type="button"
              onClick={() => {
                void startListening();
              }}
              className="volt-glow inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C6FF00] px-5 text-base font-bold text-[#06090F] transition-transform active:scale-[0.98]"
            >
              <Mic className="h-5 w-5" />
              {status === 'idle' ? 'Start Microphone Check' : 'Try Microphone Again'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                stopMic(true);
                setStatus('idle');
                setMessage('Listening paused. Alarm sound resumed.');
              }}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/8 px-4 text-sm font-semibold text-[#F4F7FB] hover:bg-white/12"
            >
              Stop Listening
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              stopMic(true);
              onFallback(
                status === 'denied' || status === 'error'
                  ? message
                  : 'Switched to 2-minute timer and taps check.'
              );
            }}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/5 px-4 text-sm font-medium text-[#CBD5E1] transition-colors hover:bg-white/10"
          >
            <Timer className="h-4 w-4 text-[#8FA0B8]" />
            {status === 'denied' || status === 'error'
              ? 'Use 2-minute timer & taps instead'
              : 'Mic not working? Use timer & taps'}
          </button>
        </div>
      )}
    </div>
  );
};
