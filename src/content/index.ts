import { act1 } from './act1';
import { act2 } from './act2';
import { act3 } from './act3';
import { act4 } from './act4';
import { act5 } from './act5';
import { act6 } from './act6';

export const ACTS = [act1, act2, act3, act4, act5, act6];
export const CHAPTERS = ACTS.flatMap((act) => act.chapters);

export const TOTAL_CHAPTERS = CHAPTERS.length;
