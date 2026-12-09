"use client";
import { useEffect, useState } from "react";
import { fmt } from "@/lib/format";

// Rupee input that formats Indian-style as the client types. Empty means "no suggestion".
export default function MoneyInput({ value, onChange, label, title, placeholder = "Enter ₹" }) {
  const [v, setV] = useState(value != null ? fmt(value) : "");
  useEffect(() => { setV(value != null ? fmt(value) : ""); }, [value]);
  return (
    <input type="text" inputMode="numeric" placeholder={placeholder} aria-label={label} title={title} value={v}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => { const d = e.target.value.replace(/[^0-9]/g, ""); setV(d ? (+d).toLocaleString("en-IN") : ""); onChange(d ? +d : null); }} />
  );
}
