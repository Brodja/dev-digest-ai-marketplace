import { Injectable } from '@nestjs/common';
import type { Clock } from './clock';

@Injectable()
export class SystemClock implements Clock {
  today(): string {
    return new Date().toISOString().slice(0, 10);
  }
}
