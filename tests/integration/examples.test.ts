import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SignalGuardService, SignalMutationError } from 'wisen-ngsignalguard';
import { createStrictCart } from '../../examples/testing';

describe('examples', () => {
  it('the cart store works in throw mode and protects its read-only view', () => {
    const store = createStrictCart();
    store.add({ id: 1, qty: 1, price: 10 });
    store.setQuantity(1, 3);
    store.applyCoupon('X');
    expect(store.total()).toBe(30);
    expect(() => store.cart().items.push({ id: 2, qty: 1, price: 1 })).toThrow(SignalMutationError);
    expect(TestBed.inject(SignalGuardService).diagnostics()).toHaveLength(1);
  });
});
