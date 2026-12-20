import type { ComponentType, ReactNode } from 'react';

export interface QuizQuestion {
  q: string;
  options: string[];
  answer: number;
  explain: string;
}

export interface GlossaryItem {
  term: string;
  def: string;
}

export interface Chapter {
  id: string;
  act: number;
  title: string;
  en: string;
  tagline: string;
  summary: string;
  minutes: number;
  level: string;
  tags: string[];
  labTitle: string;
  labTeaser: string;
  labHint: string;
  objectives: string[];
  glossary: GlossaryItem[];
  analogy: { title: string; body: string };
  reality: string;
  myth: { wrong: string; right: string; why: string };
  takeaways: string[];
  quiz: QuizQuestion[];
  Principles: ComponentType;
  Lab: ComponentType;
  onResetRef?: ReactNode;
}

export interface Act {
  number: number;
  roman: string;
  name: string;
  en: string;
  blurb: string;
  color: string;
  chapters: Chapter[];
}
