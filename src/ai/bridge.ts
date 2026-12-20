import type { AiBridge } from './types';

export function getBridge(): AiBridge | null {
  if (typeof window === 'undefined') return null;
  return window.aiInside?.ai ?? null;
}
