import React, { useState } from 'react';
import { BookOpen, Flame, ListChecks, Mic, Sparkles } from 'lucide-react';
import { HABIT_CATALOG } from '../lib/habits';
import type { HabitId } from '../types/riseup';

interface HabitImageProps {
  habit: HabitId;
  className?: string;
}

export const HabitIcon: React.FC<{ habit: HabitId; className?: string }> = ({
  habit,
  className = 'h-5 w-5',
}) => {
  switch (habit) {
    case 'read':
      return <BookOpen className={className} />;
    case 'pray':
      return <Sparkles className={className} />;
    case 'sing':
      return <Mic className={className} />;
    case 'exercise':
      return <Flame className={className} />;
    case 'custom':
      return <ListChecks className={className} />;
  }
};

export const HabitImage: React.FC<HabitImageProps> = ({ habit, className = '' }) => {
  const [failed, setFailed] = useState(false);
  const meta = HABIT_CATALOG[habit];

  if (!meta.imageUrl || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-[#0F1724] ${className}`}
        style={{
          backgroundImage: `radial-gradient(circle at 28% 28%, ${meta.accentHex}24, transparent 68%)`,
        }}
      >
        <HabitIcon habit={habit} className="h-10 w-10 text-white/35" />
      </div>
    );
  }

  return (
    <img
      src={meta.imageUrl}
      alt={meta.label}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
};
