import {
  BookOpen,
  Check,
  Compass,
  Cpu,
  GraduationCap,
  History,
  Layers,
  Lightbulb,
  Pencil,
  Sparkles,
  Target,
  Zap,
  type LucideIcon,
} from 'lucide-react';

const MAP: Record<string, LucideIcon> = {
  lightbulb: Lightbulb,
  'graduation-cap': GraduationCap,
  check: Check,
  cpu: Cpu,
  history: History,
  book: BookOpen,
  zap: Zap,
  sparkles: Sparkles,
  pencil: Pencil,
  layers: Layers,
  compass: Compass,
  target: Target,
};

export function SkillIcon({ name, size = 13 }: { name: string; size?: number }) {
  const Icon = MAP[name] ?? Sparkles;
  return <Icon size={size} />;
}
