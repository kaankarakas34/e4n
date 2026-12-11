/* Açılışta titreme olmasın diye: hazır (önceden üretilmiş) sayfa ekrandayken React onu aynı görünümle devralır. */
import React, { type ComponentType } from 'react';

const modules = import.meta.glob<Record<string, ComponentType>>(['./pages/*.tsx', '!./pages/LandingPage.tsx', '!./pages/NotFound.tsx']);
const ready: Record<string, PromiseLike<{ default: ComponentType }>> = {};
const load = (name: string) => modules[`./pages/${name}.tsx`]().then(m => ({ default: m[name] }));

/** İndirilmiş sayfa "yükleniyor" yazısı göstermeden, anında çizilir. */
export const publicPage = (name: string) => React.lazy(() => (ready[name] ?? load(name)) as Promise<{ default: ComponentType }>);

export async function preloadPage(name: string) {
  if (!modules[`./pages/${name}.tsx`]) return;
  const module = await load(name);
  ready[name] = { then: done => { done?.(module); return ready[name] as never; } };
}

let firstScreen = typeof document !== 'undefined' && !!document.getElementById('root')?.firstElementChild;

/** İlk açılışta ekranda zaten görünen parça giriş animasyonu yapmamalı (yoksa kaybolup geri gelir). */
export const alreadyShown = (element: Element | null) => {
  if (!firstScreen || !element) return false;
  setTimeout(() => { firstScreen = false; }, 0);
  return element.getBoundingClientRect().top < window.innerHeight;
};
