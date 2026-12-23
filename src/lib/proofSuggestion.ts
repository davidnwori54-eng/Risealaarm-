import type { CustomHabitProofType } from '../types/riseup';

const MOTION_KEYWORDS = [
  'exercise',
  'workout',
  'work out',
  'gym',
  'pushup',
  'push-up',
  'push up',
  'squat',
  'plank',
  'stretch',
  'yoga',
  'pilates',
  'run',
  'jog',
  'walk',
  'step',
  'jump',
  'cardio',
  'dance',
  'bike',
  'cycle',
  'lift',
  'weight',
  'move',
  'mobility',
  'burpee',
  'lunge',
  'dog',
];

const VOICE_KEYWORDS = [
  'sing',
  'hum',
  'voice',
  'vocal',
  'speak',
  'talk',
  'affirm',
  'chant',
  'mantra',
  'recite',
  'aloud',
  'out loud',
  'speech',
  'rap',
  'choir',
  'pitch',
  'read aloud',
  'practice language',
];

const PHOTO_KEYWORDS = [
  'read',
  'book',
  'journal',
  'write',
  'diary',
  'study',
  'note',
  'water',
  'hydrate',
  'drink',
  'coffee',
  'tea',
  'breakfast',
  'eat',
  'cook',
  'meal',
  'fruit',
  'vitamin',
  'med',
  'pill',
  'bed',
  'tidy',
  'clean',
  'desk',
  'skin',
  'brush',
  'teeth',
  'floss',
  'plant',
  'bible',
  'draw',
  'sketch',
  'paint',
  'devotional',
  'newspaper',
  'magazine',
  'flashcard',
  'guitar',
  'piano',
  'shower',
];

const TIMER_KEYWORDS = [
  'pray',
  'meditat',
  'breath',
  'mindful',
  'still',
  'silent',
  'silence',
  'reflect',
  'gratitude',
  'plan',
  'focus',
  'quiet',
  'think',
  'sit',
  'rest',
  'calm',
];

/**
 * Suggests a sensible default proof check from a custom habit's name.
 */
export function suggestProofType(habitName: string): CustomHabitProofType {
  const lower = habitName.trim().toLowerCase();
  if (!lower) return 'timer';

  if (TIMER_KEYWORDS.some((kw) => lower.includes(kw))) return 'timer';
  if (VOICE_KEYWORDS.some((kw) => lower.includes(kw))) return 'voice';
  if (MOTION_KEYWORDS.some((kw) => lower.includes(kw))) return 'motion';
  if (PHOTO_KEYWORDS.some((kw) => lower.includes(kw))) return 'photo';
  return 'timer';
}

export const PROOF_TYPE_OPTIONS: Array<{
  id: CustomHabitProofType;
  label: string;
  description: string;
}> = [
  {
    id: 'photo',
    label: 'Photo check',
    description: 'Take a photo verified by AI to match this habit (never saved).',
  },
  {
    id: 'motion',
    label: 'Movement',
    description: 'Counts 20 movements using your phone sensor.',
  },
  {
    id: 'voice',
    label: 'Voice',
    description: 'Detects 12s of steady voice or humming (never saved).',
  },
  {
    id: 'timer',
    label: 'Timer & taps',
    description: '2-minute check-in with random “tap to confirm” prompts.',
  },
];
