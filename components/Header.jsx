"use client";
import { useState } from "react";
import { LogoLine } from "./Brand";
import { useQuote } from "./QuoteProvider";

export default function Header() {
  const [open, setOpen] = useState(false);
  const q = useQuote();
  const hasOptions = (q?.data?.suggestions || []).length > 0;

  const links = [
    ["about", "About us"],
    ["brief", "Your brief"],
    ["drawings", "2D designs"],
    ["views", "3D views"],
    ["quote", "Quotation"],
    ...(hasOptions ? [["options", "Value options"]] : []),
    ["terms", "Terms & payment"],
    ["journey", "Your journey"],
    ["accept", "Accept"],
  ];

  return (
    <div className="hdr-wrap">
      <header className="bar"><div className="wrap">
        <a href="#top" aria-label="Ina SpaceWorks, back to top"><LogoLine /></a>
        <button className="menuBtn" aria-expanded={open} aria-controls="dr" onClick={() => setOpen(!open)}>MENU <span><i /><i /></span></button>
      </div></header>
      <nav className={"drawer" + (open ? " on" : "")} id="dr" aria-label="Proposal sections"><div className="wrap">
        {links.map(([id, t], i) => <a key={id} href={"#" + id} onClick={() => setOpen(false)}><b>{String(i + 1).padStart(2, "0")}</b>{t}</a>)}
      </div></nav>
    </div>
  );
}
