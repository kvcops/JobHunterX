// Single import point for the Preact runtime + htm tagged templates.
// Loaded from a free key-less CDN when on a server, else (or when the CDN fails) from the vendored copy: see vendor.js.
// htm escapes all interpolated values: never build markup from strings.
import { loadPreact } from './vendor.js';

const { mods, source } = await loadPreact();
const { h, render, Fragment, createContext, Component } = mods.preact;
const htm = mods.htm.default;
export const vendorSource = source;

export { h, render, Fragment, createContext };
export const { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useReducer, useId, useContext } = mods.hooks;

export const html = htm.bind(h);

const shallowEqual = (a, b) => {
  for (const k in a) if (a[k] !== b[k]) return false;
  for (const k in b) if (!(k in a)) return false;
  return true;
};

/** Like preact/compat's memo: the component re-renders only when a prop changes (its own hooks still update it). */
export function memo(fn, equal = shallowEqual) {
  class Memo extends Component {
    shouldComponentUpdate(next) { return !equal(this.props, next); }
    render(props) { return h(fn, props); }
  }
  Memo.displayName = `memo(${fn.displayName || fn.name})`;
  return Memo;
}
