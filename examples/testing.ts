import { TestBed } from '@angular/core/testing';
import { provideSignalGuard } from 'wisen-ngsignalguard';
import { CartStore } from './cart.store';

/** In tests, `throw` mode turns every accidental mutation into a failing test. */
export function createStrictCart(): CartStore {
  TestBed.configureTestingModule({ providers: [provideSignalGuard({ mode: 'throw' })] });
  return TestBed.inject(CartStore);
}
