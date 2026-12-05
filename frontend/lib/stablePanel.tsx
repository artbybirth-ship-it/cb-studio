"use client";

import { memo, useRef, type ComponentType } from "react";

/** Plain data compared by content, up to a size limit (anything bigger, or not plain data, counts as changed). */
function sameValue(a: unknown, b: unknown, budget: { n: number }): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === "function" && typeof b === "function") return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (--budget.n < 0) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (!sameValue(a[i], b[i], budget)) return false;
    return true;
  }
  const pa = Object.getPrototypeOf(a), pb = Object.getPrototypeOf(b);
  if ((pa !== Object.prototype && pa !== null) || (pb !== Object.prototype && pb !== null)) return false;
  const ka = Object.keys(a as object), kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], budget)) return false;
  return true;
}

/**
 * A panel drawn again only when what it shows changes (not on every pan or zoom of the view around it): `identity` props are compared by
 * identity (big data its owner keeps while unchanged), the rest by content. Its callbacks are handed on as stable wrappers that always
 * call the latest one, so skipping a redraw never leaves the panel acting on an older state.
 */
export function stablePanel<P extends object>(View: ComponentType<P>, identity: string[] = []): ComponentType<P> {
  const ids = new Set(identity);
  const Memo = memo(View, (prev, next) => {
    const names = new Set([...Object.keys(prev), ...Object.keys(next)]);
    const budget = { n: 5000 };
    for (const name of names) {
      const a = (prev as Record<string, unknown>)[name], b = (next as Record<string, unknown>)[name];
      if (ids.has(name) ? !Object.is(a, b) : !sameValue(a, b, budget)) return false;
    }
    return true;
  });
  function Stable(props: P) {
    const latest = useRef(props);
    latest.current = props;
    const wrappers = useRef(new Map<string, (...args: unknown[]) => unknown>());
    const passed: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(props)) {
      if (typeof value !== "function") { passed[name] = value; continue; }
      let wrapper = wrappers.current.get(name);
      if (!wrapper) {
        wrapper = (...args: unknown[]) => ((latest.current as Record<string, unknown>)[name] as ((...a: unknown[]) => unknown) | undefined)?.(...args);
        wrappers.current.set(name, wrapper);
      }
      passed[name] = wrapper;
    }
    return <Memo {...(passed as P)} />;
  }
  return Stable;
}
