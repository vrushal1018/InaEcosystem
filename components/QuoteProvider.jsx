"use client";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { applySuggestion, buildModel, calc, initialState, summaryText } from "@/lib/quote";

const Ctx = createContext(null);
export const useQuote = () => useContext(Ctx);

// Holds the client's selection for one proposal and keeps it in this browser between visits.
export default function QuoteProvider({ data, isPreview = false, children }) {
  const m = useMemo(() => buildModel(data), [data]);
  const key = "isw-quote-" + data.slug + "-r" + data.rev;
  const [st, setSt] = useState(() => initialState(m));
  const hydrated = useRef(false);
  const dirty = useRef(false);

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(key) || "null");
      if (s && s.inc && s.inc.length === m.L.length) setSt({ pick: {}, ...s });
    } catch (e) {}
    hydrated.current = true;
  }, [key, m]);

  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(st)); } catch (e) {}
  }, [key, st]);

  // Notify ISW via email once per session when a client opens/reads the proposal
  useEffect(() => {
    if (isPreview) return;
    try {
      const rk = "isw-read-" + data.slug;
      if (sessionStorage.getItem(rk)) return;
      sessionStorage.setItem(rk, "1");
      fetch("/api/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: data.slug, event: "read" }),
      }).catch(() => {});
    } catch {}
  }, [data.slug, isPreview]);

  const c = useMemo(() => calc(m, st), [m, st]);

  // Debounced notification to ISW when the client works on / updates the proposal
  useEffect(() => {
    if (isPreview || !hydrated.current || !dirty.current) return;
    const timer = setTimeout(() => {
      dirty.current = false;
      fetch("/api/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: data.slug,
          event: "worked",
          totals: { works: c.w },
          summary: summaryText(data, m, st, c),
        }),
      }).catch(() => {});
    }, 10000);
    return () => clearTimeout(timer);
  }, [st, c, data, m, isPreview]);

  const markDirty = () => { dirty.current = true; };

  const api = {
    data, m, st, c,
    summary: () => summaryText(data, m, st, c),
    toggleLine: (i, on) => {
      markDirty();
      setSt((s) => {
        const inc = [...s.inc]; inc[i] = on; const o = { ...s.on };
        (m.BYLINE[i] || []).forEach((g) => { if (g.effects[i] === 0 && on) o[g.id] = false; });
        return { ...s, inc, on: o };
      });
    },
    setSuggestion: (id, on) => { markDirty(); setSt((s) => applySuggestion(m, s, id, on)); },
    setPrice: (i, v) => { markDirty(); setSt((s) => { const p = { ...s.price }; if (v == null) delete p[i]; else p[i] = v; return { ...s, price: p }; }); },
    setSectionPrice: (k, v) => { markDirty(); setSt((s) => { const p = { ...s.sp }; if (v == null) delete p[k]; else p[k] = v; return { ...s, sp: p }; }); },
    pickPrice: (i, sourceKey) => {
      markDirty();
      setSt((s) => {
        const pick = { ...(s.pick || {}) };
        const price = { ...s.price };
        delete price[i];
        if (sourceKey === "isw") delete pick[i];
        else pick[i] = sourceKey;
        return { ...s, pick, price };
      });
    },
    pickAll: (sourceKey) => {
      markDirty();
      setSt((s) => {
        const pick = {};
        if (sourceKey !== "isw") {
          m.L.forEach((_, i) => { pick[i] = sourceKey; });
        }
        return { ...s, pick, price: {} };
      });
    },
    applyAll: () => { markDirty(); setSt(() => initialState(m)); },
    fullScope: () => { markDirty(); setSt((s) => ({ ...s, inc: m.L.map((r) => (r[6] > 0 || r[4] > 0)), on: {} })); },
  };
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}
