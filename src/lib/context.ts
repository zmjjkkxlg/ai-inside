import { createContext, useContext } from 'react';

export interface ProgressState {
  visited: string[];
  labs: string[];
}

export interface ProgressCtxValue extends ProgressState {
  markVisited: (id: string) => void;
  markLab: (id: string) => void;
}

export const ProgressContext = createContext<ProgressCtxValue>({
  visited: [],
  labs: [],
  markVisited: () => {},
  markLab: () => {},
});

export function useProgress() {
  return useContext(ProgressContext);
}

export const ChapterContext = createContext<{ id: string; accent: string }>({
  id: '',
  accent: '#ff5b35',
});

export function useChapterInfo() {
  return useContext(ChapterContext);
}
