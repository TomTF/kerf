/** A day with its time: `Heute, 16:09`, `Samstag, 19. Dezember, 18:20`. */
import { clockTime } from '../job/preflight';
import { dayText, type DayStyle } from './day';

export const momentText = (at: number, inText = false, style: DayStyle = 'long') => `${dayText(at, style, Date.now(), inText)}, ${clockTime(at)}`;
