import type { AlarmTone, BuiltInHabitId, HabitId } from '../types/riseup';

export interface HabitMeta {
  id: HabitId;
  label: string;
  shortAction: string;
  description: string;
  proofMethod: string;
  accentHex: string;
  imageUrl?: string;
  promptCopy: string;
}

export const HABIT_CATALOG: Record<HabitId, HabitMeta> = {
  read: {
    id: 'read',
    label: 'Read',
    shortAction: 'Read a page',
    description: 'Start your morning with focused reading instead of scrolling.',
    proofMethod: 'Page photo check (coming next) · Timer & tap check-in active',
    accentHex: '#00E5FF',
    imageUrl: '/src/assets/images/habit_read_card_1797968785626.jpg',
    promptCopy: 'Open your book and read the first paragraph out loud.',
  },
  pray: {
    id: 'pray',
    label: 'Pray',
    shortAction: 'Begin prayer',
    description: 'Ground yourself with quiet reflection and gratitude first thing.',
    proofMethod: 'Guided timer with taps',
    accentHex: '#FFB800',
    imageUrl: '/src/assets/images/habit_pray_card_1797968785571.jpg',
    promptCopy: 'Sit up tall, take a slow breath, and begin your morning prayer.',
  },
  sing: {
    id: 'sing',
    label: 'Sing',
    shortAction: 'Warm up vocals',
    description: 'Wake your voice and energy immediately with morning song.',
    proofMethod: 'Microphone check (coming next) · Timer & tap check-in active',
    accentHex: '#FF3B9A',
    imageUrl: '/src/assets/images/habit_sing_card_1797968785130.jpg',
    promptCopy: 'Stand up and hum or sing the first chorus of your morning song.',
  },
  exercise: {
    id: 'exercise',
    label: 'Exercise',
    shortAction: 'Move your body',
    description: 'Get blood flowing right out of bed with quick morning movement.',
    proofMethod: 'Motion check (coming next) · Timer & tap check-in active',
    accentHex: '#C6FF00',
    imageUrl: '/src/assets/images/habit_exercise_card_1797968786621.jpg',
    promptCopy: 'Step off the bed and start 10 jumping jacks or light stretches.',
  },
  custom: {
    id: 'custom',
    label: 'Other',
    shortAction: 'Custom habit',
    description: 'Your own personal morning routine with guided steps.',
    proofMethod: 'Timer and taps',
    accentHex: '#C6FF00',
    promptCopy: 'Follow your saved morning steps to get started right away.',
  },
};

export const HABIT_ORDER: BuiltInHabitId[] = ['read', 'pray', 'sing', 'exercise'];

export const GOAL_OPTIONS: string[] = [
  'Stop hitting snooze',
  'Wake up at the same time',
  'Build a spiritual routine',
  'Read before checking my phone',
  'Train consistently in the morning',
  'Feel energized earlier',
];

export interface ToneOption {
  id: AlarmTone;
  label: string;
  description: string;
  intensity: string;
}

export const TONE_OPTIONS: ToneOption[] = [
  {
    id: 'baby_cry',
    label: 'Crying Baby',
    description: 'Rising, warbling infant wail cadence',
    intensity: 'Extreme',
  },
  {
    id: 'siren',
    label: 'Hard Wake Siren',
    description: 'Urgent alternating sawtooth sweep',
    intensity: 'Extreme',
  },
  {
    id: 'klaxon',
    label: 'Submarine Klaxon',
    description: 'Heavy dual-horn emergency blasts',
    intensity: 'Extreme',
  },
  {
    id: 'buzzer',
    label: 'Classic Buzzer',
    description: 'Relentless square-wave alarm clock',
    intensity: 'Loud',
  },
  {
    id: 'rooster',
    label: 'Morning Rooster',
    description: 'Piercing rising-trill crow burst',
    intensity: 'Loud',
  },
  {
    id: 'radar',
    label: 'Radar Sonar',
    description: 'Rapid triple-ping high alert',
    intensity: 'Loud',
  },
  {
    id: 'foghorn',
    label: 'Deep Foghorn',
    description: 'Booming low-frequency ship horn',
    intensity: 'Heavy',
  },
  {
    id: 'pulse',
    label: 'Volt Pulse',
    description: 'Sharp rhythmic double-beep + high chime',
    intensity: 'Punchy',
  },
  {
    id: 'chime',
    label: 'Steel Chime',
    description: 'Crisp piercing metallic bell triad',
    intensity: 'Sharp',
  },
  {
    id: 'horizon',
    label: 'Rising Dawn',
    description: 'Climbing brassy harmonic swell',
    intensity: 'Steady',
  },
];

export const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const DAY_SHORT = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
