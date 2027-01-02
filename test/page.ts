import * as vm from 'node:vm';
import { getWebClientJs } from '../src/web-assets.js';

type Handler = (ev?: unknown) => unknown;

/** Runs the real page script on a stand-in document; `api` answers its requests. */
export async function openPage(api: (method: string, url: string, body: any) => unknown) {
  const element = () => {
    const classes = new Set<string>();
    const handlers: Record<string, Handler> = {};
    const el: any = {
      value: '', textContent: '', innerHTML: '', className: '', disabled: false, dataset: {}, style: {}, options: [], handlers,
      classList: {
        add: (c: string) => classes.add(c),
        remove: (c: string) => classes.delete(c),
        contains: (c: string) => classes.has(c),
        toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)),
      },
      addEventListener: (name: string, fn: Handler) => (handlers[name] = fn),
      setAttribute: () => {}, getAttribute: () => null, focus: () => {}, reset: () => {}, querySelector: () => null,
      querySelectorAll: (selector: string) =>
        selector !== 'select[data-retarget]'
          ? []
          : [...String(el.innerHTML).matchAll(/data-retarget="([^"]+)"/g)].map((m) => {
              const select = element();
              select.dataset.retarget = m[1];
              selects.set(m[1], select);
              return select;
            }),
    };
    return el;
  };
  const selects = new Map<string, any>();
  const elements = new Map<string, any>();
  const $ = (id: string) => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  };
  // In the real page the dialogs start hidden.
  $('edit-modal').classList.add('hidden');
  $('delete-modal').classList.add('hidden');
  const doc = { ...element(), documentElement: element(), getElementById: $ };
  let pending = 0;
  const fetch = async (url: string, init: { method?: string; body?: string } = {}) => {
    pending++;
    try {
      const data = await api(init.method || 'GET', url, init.body ? JSON.parse(init.body) : undefined);
      return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(data ?? {})) };
    } finally {
      pending--;
    }
  };
  vm.runInNewContext(getWebClientJs(), { document: doc, window: {}, fetch, console, setTimeout, clearTimeout, URLSearchParams });
  const settle = async () => {
    for (let quiet = 0; quiet < 5; quiet = pending === 0 ? quiet + 1 : 0) await new Promise((r) => setTimeout(r, 2));
  };
  await settle();
  return {
    $,
    async fire(id: string, name = 'click') {
      await $(id).handlers[name]({ preventDefault: () => {} });
      await settle();
    },
    async key(key: string) {
      await doc.handlers.keydown({ key, target: {}, preventDefault: () => {} });
      await settle();
    },
    /** A click on a button of the list that carries this data attribute. */
    async press(data: Record<string, string>) {
      $('proposal-list').handlers.click({ target: { closest: () => ({ dataset: data }) } });
      await settle();
    },
    async retarget(id: string, space: string) {
      const select = selects.get(id);
      select.value = space;
      await select.handlers.change();
      await settle();
    },
  };
}
