import React, { useEffect, useRef, useState } from 'react';
import { Activity, CheckCircle2, Timer } from 'lucide-react';

interface ExerciseMotionProofProps {
  onVerified: () => void;
  onFallback: (reason: string) => void;
}

const TARGET_REPS = 20;
const MOTION_THRESHOLD = 2.8; // m/s² above smoothed gravity baseline
const COOLDOWN_MS = 350;
const NO_SENSOR_TIMEOUT_MS = 2800;

type DeviceMotionEventConstructor = typeof DeviceMotionEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

export const ExerciseMotionProof: React.FC<ExerciseMotionProofProps> = ({
  onVerified,
  onFallback,
}) => {
  const [status, setStatus] = useState<'idle' | 'active' | 'no_sensor' | 'denied' | 'verified'>(
    'idle'
  );
  const [count, setCount] = useState(0);
  const [intensity, setIntensity] = useState(0);
  const [message, setMessage] = useState('');

  const gravityRef = useRef({ x: 0, y: 0, z: 0 });
  const initializedRef = useRef(false);
  const lastRepAtRef = useRef(0);
  const countRef = useRef(0);
  const sawEventRef = useRef(false);
  const listenerRef = useRef<((e: DeviceMotionEvent) => void) | null>(null);
  const noSensorTimerRef = useRef<number | null>(null);
  const verifiedRef = useRef(false);

  const stopListening = () => {
    if (listenerRef.current) {
      window.removeEventListener('devicemotion', listenerRef.current);
      listenerRef.current = null;
    }
    if (noSensorTimerRef.current !== null) {
      window.clearTimeout(noSensorTimerRef.current);
      noSensorTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopListening();
  }, []);

  const beginListening = async () => {
    if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
      setStatus('no_sensor');
      setMessage('Motion sensors are not supported on this browser or device.');
      return;
    }

    const dme = DeviceMotionEvent as DeviceMotionEventConstructor;
    if (typeof dme.requestPermission === 'function') {
      try {
        const perm = await dme.requestPermission();
        if (perm !== 'granted') {
          setStatus('denied');
          setMessage('Motion sensor permission was denied.');
          return;
        }
      } catch {
        setStatus('denied');
        setMessage('Could not request motion sensor permission on this device.');
        return;
      }
    }

    stopListening();
    initializedRef.current = false;
    sawEventRef.current = false;
    lastRepAtRef.current = 0;
    verifiedRef.current = false;
    setStatus('active');
    setMessage('Hold your phone and move, march, jump, or do squats.');

    const handleMotion = (event: DeviceMotionEvent) => {
      const accel = event.acceleration ?? event.accelerationIncludingGravity;
      if (!accel) return;
      const ax = accel.x ?? 0;
      const ay = accel.y ?? 0;
      const az = accel.z ?? 0;

      // Ignore empty desktop stub events that always emit 0/null
      if (ax === 0 && ay === 0 && az === 0 && event.acceleration?.x === null) return;

      if (!sawEventRef.current) {
        sawEventRef.current = true;
        if (noSensorTimerRef.current !== null) {
          window.clearTimeout(noSensorTimerRef.current);
          noSensorTimerRef.current = null;
        }
      }

      let linMag = 0;
      if (
        event.acceleration &&
        (event.acceleration.x !== null ||
          event.acceleration.y !== null ||
          event.acceleration.z !== null)
      ) {
        linMag = Math.sqrt(ax * ax + ay * ay + az * az);
      } else {
        // High-pass filter to remove gravity component
        const alpha = 0.8;
        if (!initializedRef.current) {
          gravityRef.current = { x: ax, y: ay, z: az };
          initializedRef.current = true;
          return;
        }
        const g = gravityRef.current;
        g.x = alpha * g.x + (1 - alpha) * ax;
        g.y = alpha * g.y + (1 - alpha) * ay;
        g.z = alpha * g.z + (1 - alpha) * az;
        const lx = ax - g.x;
        const ly = ay - g.y;
        const lz = az - g.z;
        linMag = Math.sqrt(lx * lx + ly * ly + lz * lz);
      }

      const normalized = Math.min(1, linMag / 8);
      setIntensity(normalized);

      const now = performance.now();
      if (
        linMag >= MOTION_THRESHOLD &&
        now - lastRepAtRef.current >= COOLDOWN_MS &&
        !verifiedRef.current
      ) {
        lastRepAtRef.current = now;
        countRef.current = Math.min(TARGET_REPS, countRef.current + 1);
        setCount(countRef.current);
        try {
          navigator.vibrate?.(35);
        } catch {
          // Ignore vibrate errors
        }

        if (countRef.current >= TARGET_REPS) {
          verifiedRef.current = true;
          stopListening();
          setStatus('verified');
          setMessage('Movement goal complete!');
          try {
            navigator.vibrate?.([120, 80, 120]);
          } catch {
            // Ignore
          }
          onVerified();
        }
      }
    };

    listenerRef.current = handleMotion;
    window.addEventListener('devicemotion', handleMotion);

    noSensorTimerRef.current = window.setTimeout(() => {
      if (!sawEventRef.current && !verifiedRef.current) {
        stopListening();
        setStatus('no_sensor');
        setMessage('No motion sensor data was detected on this device.');
      }
    }, NO_SENSOR_TIMEOUT_MS);
  };

  const pct = Math.min(100, (count / TARGET_REPS) * 100);

  return (
    <div className="w-full space-y-4 rounded-2xl border border-white/12 bg-[#0D131D]/90 p-5 text-center">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#C6FF00]/12 text-[#C6FF00]">
        {status === 'verified' ? (
          <CheckCircle2 className="h-7 w-7" />
        ) : (
          <Activity className="h-7 w-7" />
        )}
      </div>

      <div>
        <h2 className="font-display text-xl font-bold text-[#F4F7FB]">
          {status === 'verified'
            ? 'Movement complete!'
            : `Count ${TARGET_REPS} movements`}
        </h2>
        <p className="mt-1 text-sm text-[#CBD5E1]">
          {message || 'Uses your phone motion sensor right on your device to count reps or steps.'}
        </p>
      </div>

      <div className="mx-auto flex flex-col items-center gap-2.5">
        <div className="flex items-baseline gap-1.5">
          <span className="tabular-clock text-6xl font-bold text-[#C6FF00]">{count}</span>
          <span className="font-mono text-lg text-[#8FA0B8]">/ {TARGET_REPS}</span>
        </div>

        <div className="h-2.5 w-full max-w-xs overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full bg-[#C6FF00] transition-all duration-200"
            style={{ width: `${pct}%` }}
          />
        </div>

        {status === 'active' && (
          <div className="flex items-center gap-2 text-xs text-[#8FA0B8]">
            <span>Sensor activity</span>
            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-[#00E5FF] transition-all duration-75"
                style={{ width: `${Math.round(intensity * 100)}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {status !== 'verified' && (
        <div className="space-y-2.5 pt-1">
          {(status === 'idle' || status === 'denied' || status === 'no_sensor') && (
            <button
              type="button"
              onClick={() => {
                void beginListening();
              }}
              className="volt-glow inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C6FF00] px-5 text-base font-bold text-[#06090F] transition-transform active:scale-[0.98]"
            >
              <Activity className="h-5 w-5" />
              {status === 'idle' ? 'Start Motion Counter' : 'Try Motion Sensor Again'}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              stopListening();
              onFallback(
                status === 'no_sensor' || status === 'denied'
                  ? message
                  : 'Switched to 2-minute timer and taps check.'
              );
            }}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/5 px-4 text-sm font-medium text-[#CBD5E1] transition-colors hover:bg-white/10"
          >
            <Timer className="h-4 w-4 text-[#8FA0B8]" />
            {status === 'no_sensor' || status === 'denied'
              ? 'Use 2-minute timer & taps instead'
              : 'Sensor not working? Use timer & taps'}
          </button>
        </div>
      )}
    </div>
  );
};
