import { auth } from './firebase';
import { apiUrl } from './runtimeConfig';
import type { HabitSourceLink } from '../types/riseup';

export interface GeneratedHabitStepsResponse {
  steps: string[];
  sources: HabitSourceLink[];
  grounded: boolean;
  mode: 'search' | 'ai_no_search';
  notice?: string;
}

export const HABIT_STEPS_TIMEOUT_MS = 15_000;

export function buildDefaultHabitSteps(habitName: string): string[] {
  const label = habitName.trim().slice(0, 50) || 'your morning habit';
  return [
    'Sit up, place both feet on the floor, and take 3 slow deep breaths.',
    'Drink a small glass of water to wake up your body.',
    `Prepare what you need for ${label} before opening other apps.`,
    `Begin ${label} for 2 to 3 focused minutes to build morning momentum.`,
  ];
}

export async function generateHabitSteps(params: {
  habitName: string;
  notes?: string;
  signal?: AbortSignal;
}): Promise<GeneratedHabitStepsResponse> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to generate steps.');
  }

  const controller = new AbortController();
  let timedOut = false;

  const timerId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, HABIT_STEPS_TIMEOUT_MS);

  const forwardAbort = () => controller.abort();
  if (params.signal) {
    if (params.signal.aborted) {
      window.clearTimeout(timerId);
      throw new DOMException('Cancelled', 'AbortError');
    }
    params.signal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    const token = await user.getIdToken();
    const response = await fetch(apiUrl('/api/habit-steps'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        habitName: params.habitName.trim().slice(0, 50),
        notes: (params.notes ?? '').trim().slice(0, 200),
      }),
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as {
      steps?: string[];
      sources?: HabitSourceLink[];
      grounded?: boolean;
      mode?: 'search' | 'ai_no_search' | 'failed';
      notice?: string;
      error?: string;
    };

    if (!response.ok) {
      throw new Error(
        data.error ||
          'Could not generate steps right now. Use simple default steps or type your own below.'
      );
    }

    if (!Array.isArray(data.steps) || data.steps.length === 0) {
      throw new Error(
        'No steps were returned. Use simple default steps or type your own below.'
      );
    }

    const sources = Array.isArray(data.sources) ? data.sources.slice(0, 8) : [];
    const grounded = Boolean(data.grounded) && sources.length > 0;

    return {
      steps: data.steps.slice(0, 7),
      sources,
      grounded,
      mode: grounded ? 'search' : 'ai_no_search',
      notice:
        data.notice ??
        (grounded ? undefined : 'AI suggestions, not from web search'),
    };
  } catch (err) {
    if (timedOut) {
      throw new Error(
        'Stopped waiting after 15 seconds. Tap Retry, use simple default steps, or type your own below.'
      );
    }
    if (err instanceof TypeError) {
      throw new Error(
        'Could not reach the server right now. Check your connection, tap Retry, or type your own steps below.'
      );
    }
    throw err;
  } finally {
    window.clearTimeout(timerId);
    params.signal?.removeEventListener('abort', forwardAbort);
  }
}
