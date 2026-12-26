import { Component, computed, inject, signal, type WritableSignal } from '@angular/core';
import { JsonPipe } from '@angular/common';
import { SignalGuardService, guardedReadonly, guardedSignal, immutableSignal, patchSignal, unguard, type SignalGuardMode } from 'wisen-ngsignalguard';

interface Item {
  id: number;
  name: string;
}
interface Shop {
  user: { name: string; address: { city: string } };
  role: string;
  items: Item[];
  self?: Shop;
}
interface Scenario {
  title: string;
  group: 'Correct' | 'Mutations' | 'Updates' | 'Guards and limits';
  run: () => void;
}

const MODES: readonly SignalGuardMode[] = ['warn', 'throw', 'freeze', 'off'];

@Component({
  selector: 'pg-root',
  imports: [JsonPipe],
  templateUrl: './app.html',
})
export class App {
  protected readonly guard = inject(SignalGuardService);
  protected readonly modes = MODES;
  protected readonly groups = ['Correct', 'Mutations', 'Updates', 'Guards and limits'] as const;
  protected readonly mode = signal<SignalGuardMode>('warn');
  protected readonly message = signal('');
  protected readonly json = signal('');
  protected readonly history = computed(() => [...this.guard.diagnostics()].reverse());

  protected shop!: WritableSignal<Shop>;
  protected readonly shown = signal(0);
  /** What a consumer sees: it only changes when the signal notifies. */
  protected consumer = computed(() => '');
  /** The object as it is now, including changes nobody was notified about. */
  protected actual = '';

  private readonly count = this.guard.signal(0, { name: 'counter' });
  private nextId = 3;

  constructor() {
    this.reset('warn');
  }

  protected reset(mode: SignalGuardMode): void {
    this.mode.set(mode);
    const value: Shop = { user: { name: 'John', address: { city: 'Chennai' } }, role: 'viewer', items: [{ id: 1, name: 'Laptop' }, { id: 2, name: 'Mouse' }] };
    const shop = this.guard.signal(value, { name: 'shop', mode });
    this.shop = shop;
    this.consumer = computed(() => this.print(shop()));
    this.message.set(`State recreated in ${mode} mode.`);
    this.refresh();
  }

  protected inGroup(group: string): Scenario[] {
    return this.scenarios.filter((s) => s.group === group);
  }

  protected run(s: Scenario): void {
    this.json.set('');
    this.message.set(`${s.title}: done.`);
    try {
      s.run();
    } catch (e) {
      this.message.set(`${(e as Error).name}: ${(e as Error).message}`);
    }
    this.refresh();
  }

  protected export(): void {
    this.json.set(this.guard.exportJSON({ pretty: true }));
  }

  private refresh(): void {
    this.actual = this.print(this.shop());
    this.shown.update((n) => n + 1);
  }

  private print({ self, ...rest }: Shop): string {
    return JSON.stringify({ ...rest, ...(self ? { self: '(circular)' } : {}) }, null, 1);
  }

  private newItem(): Item {
    return { id: this.nextId, name: `Item ${this.nextId++}` };
  }

  private readonly scenarios: Scenario[] = [
    { group: 'Correct', title: 'Primitive update', run: () => this.count.update((n) => n + 1) },
    { group: 'Correct', title: 'Immutable nested update', run: () => this.shop.update((s) => ({ ...s, user: { ...s.user, address: { city: 'Madurai' } } })) },
    { group: 'Correct', title: 'Immutable append', run: () => this.shop.update((s) => ({ ...s, items: [...s.items, this.newItem()] })) },
    { group: 'Correct', title: 'patchSignal()', run: () => patchSignal(this.shop, (s) => ({ role: s.role === 'admin' ? 'viewer' : 'admin' })) },

    { group: 'Mutations', title: 'Direct: shop().role = …', run: () => (this.shop().role = `role-${this.nextId++}`) },
    { group: 'Mutations', title: 'Nested: user.address.city = …', run: () => (this.shop().user.address.city = `City ${this.nextId++}`) },
    { group: 'Mutations', title: 'items.push()', run: () => this.shop().items.push(this.newItem()) },
    { group: 'Mutations', title: 'items[0] = …', run: () => (this.shop().items[0] = this.newItem()) },
    { group: 'Mutations', title: 'items.sort()', run: () => this.shop().items.sort((a, b) => b.id - a.id) },
    {
      group: 'Mutations',
      title: 'Set.add()',
      run: () => {
        const ids = this.guard.signal(new Set([1]), { name: 'selectedIds', mode: this.mode() });
        ids().add(10);
      },
    },
    {
      group: 'Mutations',
      title: 'Through a read-only signal',
      run: () => {
        const view = guardedReadonly(this.shop.asReadonly(), { name: 'shopView' });
        view().user.name = `Name ${this.nextId++}`;
      },
    },

    {
      group: 'Updates',
      title: 'Same reference after a mutation',
      run: () => {
        const s = this.shop();
        s.role = `same-${this.nextId++}`;
        this.shop.set(s);
      },
    },
    {
      group: 'Updates',
      title: 'Mutable update callback',
      run: () =>
        this.shop.update((s) => {
          s.items.push(this.newItem());
          return s;
        }),
    },
    {
      group: 'Updates',
      title: 'Reentrant update',
      run: () =>
        this.count.update((n) => {
          this.count.set(100);
          return n + 1;
        }),
    },
    {
      group: 'Updates',
      title: 'Equality suppresses an update',
      run: () => {
        const customer = this.guard.signal({ id: 1, name: 'John' }, { name: 'customer', equal: (a, b) => a.id === b.id });
        customer.set({ id: 1, name: 'David' });
        this.message.set(`The name is still ${customer().name}: only ids are compared.`);
      },
    },
    { group: 'Updates', title: '150 writes in a loop', run: () => { for (let i = 0; i < 150; i++) this.count.set(i); } },
    {
      group: 'Updates',
      title: 'Stale reference',
      run: () => {
        const s = this.guard.signal({ count: 0 }, { name: 'counterState', mode: this.mode() });
        const old = s();
        s.set({ count: 10 });
        old.count = 20;
        this.message.set(`The current count is ${s().count}; the write went to an old object.`);
      },
    },

    {
      group: 'Guards and limits',
      title: 'immutableSignal()',
      run: () => {
        const settings = immutableSignal({ theme: { dark: true } });
        (settings() as { theme: { dark: boolean } }).theme.dark = false;
      },
    },
    {
      group: 'Guards and limits',
      title: 'Raw reference (not detected)',
      run: () => {
        const original = { name: 'John' };
        const s = this.guard.signal(original, { name: 'shared' });
        original.name = 'David';
        this.message.set(`s().name is ${s().name}, without a diagnostic. ownership: 'clone' prevents this.`);
      },
    },
    { group: 'Guards and limits', title: 'Circular reference', run: () => { this.shop.update((s) => { const next: Shop = { ...s }; next.self = next; return next; }); this.shop().self!.self!.role = `loop-${this.nextId++}`; } },
    {
      group: 'Guards and limits',
      title: 'Off, as in production',
      run: () => {
        const value = { n: 1 };
        const s = guardedSignal(value, { mode: 'off' });
        const g = this.guard.signal(value, { name: 'on', mode: 'warn' });
        s().n = 2;
        this.message.set(`Off: s() === value is ${s() === value}. Guarded: ${g() === value}, but unguard(g()) === value is ${unguard(g()) === value}.`);
      },
    },
  ];
}
