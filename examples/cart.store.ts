import { computed, Injectable } from '@angular/core';
import { guardedSignal, patchSignal } from 'wisen-ngsignalguard';

export interface CartItem {
  readonly id: number;
  readonly qty: number;
  readonly price: number;
}

@Injectable({ providedIn: 'root' })
export class CartStore {
  private readonly state = guardedSignal({ items: [] as CartItem[], coupon: '' }, { name: 'cart' });

  /** Consumers cannot call set(), and changing what they read is reported. */
  readonly cart = this.state.asReadonly();
  readonly total = computed(() => this.state().items.reduce((sum, i) => sum + i.qty * i.price, 0));

  add(item: CartItem): void {
    this.state.update((s) => ({ ...s, items: [...s.items, item] }));
  }

  setQuantity(id: number, qty: number): void {
    this.state.update((s) => ({ ...s, items: s.items.map((i) => (i.id === id ? { ...i, qty } : i)) }));
  }

  applyCoupon(coupon: string): void {
    patchSignal(this.state, { coupon });
  }
}
