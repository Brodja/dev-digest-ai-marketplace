export const CLOCK = Symbol('Clock');

export interface Clock {
  /** The current day of the library, `YYYY-MM-DD`. */
  today(): string;
}
