"use client";
import { useEffect, useRef, useState } from "react";

// Swipeable gallery with progress bar, optional room filter and a full-size viewer.
export default function Gallery({ id, items, rooms, sheet }) {
  const ref = useRef(null);
  const [prog, setProg] = useState(0);
  const [room, setRoom] = useState(rooms ? rooms[0] : null);
  const [zoom, setZoom] = useState(null);
  const [big, setBig] = useState(false);
  const update = () => { const g = ref.current; if (!g) return; const mx = g.scrollWidth - g.clientWidth; const v = g.clientWidth / g.scrollWidth; setProg((v + (1 - v) * (mx > 0 ? g.scrollLeft / mx : 1)) * 100); };
  useEffect(() => { update(); const ro = new ResizeObserver(update); ro.observe(ref.current); return () => ro.disconnect(); }, []);
  useEffect(() => { const k = (e) => { if (e.key === "Escape") setZoom(null); }; document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }, []);
  const step = (d) => { const g = ref.current, f = g.querySelector("figure"); g.scrollBy({ left: d * (f.offsetWidth + 20), behavior: "smooth" }); };
  const goRoom = (r) => { setRoom(r); const f = ref.current.querySelector(`figure[data-r="${r}"]`); if (f) ref.current.scrollTo({ left: f.offsetLeft - ref.current.offsetLeft, behavior: "smooth" }); };
  return (
    <>
      {rooms && <div className="tabs2">{rooms.map((r) => <button key={r} type="button" aria-pressed={room === r} onClick={() => goRoom(r)}>{r}</button>)}</div>}
      <div className="car" id={id} ref={ref} tabIndex={0} onScroll={update} onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); step(e.key === "ArrowRight" ? 1 : -1); } }}>
        {items.map((it, i) => (
          <figure key={i} data-r={it.room}>
            <button className="zoom" type="button" onClick={() => { setZoom(it); setBig(false); }} aria-label={"Open " + it.cap + " full size"}>
              <img className={sheet ? "sheet" : ""} src={it.src} alt={it.cap} loading="lazy" />
            </button>
            <figcaption><span style={{ color: "var(--ink)" }}><b>{it.title}</b>{it.sub ? " · " + it.sub : ""}</span><span>{it.meta || `${i + 1} / ${items.length}`}</span></figcaption>
          </figure>
        ))}
      </div>
      <div className="cnav"><button className="arr" onClick={() => step(-1)} aria-label="Previous">←</button><div className="prog"><i style={{ width: prog + "%" }} /></div><button className="arr" onClick={() => step(1)} aria-label="Next">→</button></div>
      {zoom && (
        <div className="lb" role="dialog" aria-modal="true" aria-label="Full-size view">
          <div className="lbbar"><span>{zoom.cap}</span><button autoFocus onClick={() => setZoom(null)}>Close ✕</button></div>
          <div className={"lbi" + (big ? " big" : "")}><img src={zoom.full || zoom.src} alt={zoom.cap} onClick={() => setBig(!big)} /></div>
        </div>
      )}
    </>
  );
}
