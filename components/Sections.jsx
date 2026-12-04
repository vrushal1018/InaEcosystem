import { Divider, IMark, LogoStack } from "./Brand";
import Gallery from "./Gallery";
import { fmt } from "@/lib/format";

const I_PATH = "M158.7 103.6H0L3.3 106.4L183.7 263.1V468.3H294V215.3Z";

export function Cover({ data }) {
  const m = data.money;
  return (
    <section className="cover" id="top"><div className="wrap">
      <div>
        <div className="for">Exclusive proposal for</div>
        <h1><span>{data.client.name}</span><b>{data.project.title}</b></h1>
        <p className="site">{data.project.site}. {data.project.role}, from layout to handover.</p>
        <div className="meta"><span>Contract value <b>₹{fmt(m.contractValue)}</b></span><span>Our fee <b>₹{fmt(m.fee)}</b></span><span>GST <b>extra, if applicable</b></span></div>
        <div className="meta" style={{ marginTop: 6 }}><span>Ref <b>{data.ref} R{data.rev}</b></span><span>Date <b>{data.date}</b></span><span>Valid <b>{data.validDays} days</b></span></div>
      </div>
      <div className="hero">
        <svg className="imark" viewBox="-4 -6 308 480" role="img" aria-label="Your living room, framed by the Ina i">
          <defs><clipPath id="ib"><path d={I_PATH} /></clipPath><clipPath id="id"><circle cx="238.7" cy="61.3" r="61" /></clipPath></defs>
          <image href="/img/v02.jpg" x="-260" y="100" width="600" height="375" preserveAspectRatio="xMidYMid slice" clipPath="url(#ib)" />
          <path d={I_PATH} fill="none" stroke="#2495D3" strokeWidth="3" />
          <image href="/img/v03.jpg" x="140" y="0" width="200" height="125" preserveAspectRatio="xMidYMid slice" clipPath="url(#id)" />
          <circle cx="238.7" cy="61.3" r="61" fill="none" stroke="#2495D3" strokeWidth="3" />
        </svg>
        <div className="badge"><IMark w={12} h={19} /><span>Backed by Ina TechFM · 12 cities · 46+ sites</span></div>
      </div>
    </div></section>
  );
}

export function About() {
  const works = [["design", "Space planning, layouts, materials and lighting, renders and working drawings."], ["build", "Design & Build: one team takes the design to a finished, furnished space."], ["manage", "Project Management Consultancy: brief, budget, quality and timeline protected on site.", true], ["care", "Repairs, upkeep and retrofits after handover, with quick-response visits."]];
  const pics = [["detail.jpg", "A design detail"], ["review.jpg", "A site review with the client"], ["site.jpg", "A site in progress"], ["team.jpg", "Our team at work on site"]];
  return (
    <section className="band greyband" id="about"><div className="wrap">
      <div className="card c">
        <h2 className="t2">About <b>Ina SpaceWorks</b></h2><Divider />
        <p>Ina SpaceWorks designs, builds and looks after interiors for homes and workplaces. One team, from the first sketch to the years after.</p>
        <p>You see every room in 3D before anything is built. Electrical and plumbing work is checked by our own engineers, and after you move in, help with repairs is a call away.</p>
        <div className="works">{works.map(([w, t, on]) => <div key={w} className={on ? "on" : ""}><h3><span>{w}</span><b>works</b></h3><p>{t}</p>{on && <small>Your engagement</small>}</div>)}</div>
        <div className="strip">{pics.map(([f, t]) => <figure key={f}><img src={"/img/" + f} alt={t} loading="lazy" /><figcaption>{t}</figcaption></figure>)}</div>
      </div>
    </div></section>
  );
}

export function Statement() {
  return (
    <section className="band stmt"><div className="wrap"><div className="stmtg">
      <h2>We pick <span className="up">up.</span><br />We show <span className="up">up.</span><br />We finish <span className="up last">up.</span></h2>
      <p>One team owns your project from the first measurement to the last snag. You call one person; we answer, turn up when we said we would, and close every item before we hand over the keys.</p>
    </div></div></section>
  );
}

export function Team({ data }) {
  const team = data.team || [];
  return (
    <section className="band greyband"><div className="wrap c">
      <h2 className="t2">Our <b>team</b></h2><Divider />
      <div className="team">
        <div className="person lead"><img className="av" src={data.lead?.photo?.startsWith("/") ? data.lead.photo : "/img/" + (data.lead?.photo || "jai.jpg")} alt={data.lead?.name || "Lead"} style={{ objectFit: "cover" }} /><div><h3>{data.lead?.name}</h3><p>{data.lead?.title}</p></div></div>
        {team.map(([t, s]) => <div className="person" key={t}><div className="av"><IMark w={16} h={25} /></div><div><h3>{t}</h3><p>{s}</p></div></div>)}
      </div>
    </div></section>
  );
}

export function Brief({ data }) {
  const brief = data.brief || [];
  return (
    <section className="band greyband" id="brief"><div className="wrap c">
      <div className="eyebrow">Your brief</div>
      <h2 className="t2">Your home, <b>as you described it.</b></h2><Divider />
      <div className="brief">{brief.map(([h, t]) => <div key={h}><h3>{h}</h3><p>{t}</p></div>)}</div>
    </div></section>
  );
}

export function Drawings({ data }) {
  const items = (data.drawings || []).map(([s, full, t, meta]) => ({
    src: String(s).startsWith("/") ? s : "/img/" + s,
    full: String(full || s).startsWith("/") ? (full || s) : "/img/" + (full || s),
    title: t,
    cap: t,
    meta,
  }));
  return (
    <section className="band" id="drawings"><div className="wrap c">
      <h2 className="t2">2D <b>designs</b></h2><Divider />
      <Gallery id="g2" items={items} sheet />
      <span className="ph">Final plan dated {data.project.finalPlanDate}. Tap any sheet to open it full size.</span>
    </div></section>
  );
}

export function Views({ data }) {
  const views = data.views || [];
  const items = views.map(([r, s, customSrc], i) => ({
    src: customSrc || `/img/v${String(i + 1).padStart(2, "0")}.jpg`,
    room: r,
    title: r,
    sub: s,
    cap: `${r} · ${s}`,
  }));
  const rooms = [...new Set(views.map((v) => v[0]))];
  return (
    <section className="band greyband" id="views"><div className="wrap c">
      <h2 className="t2">See it <b>before it&apos;s built</b></h2><Divider />
      <Gallery id="g3" items={items} rooms={rooms} />
      <span className="ph">Tap a view to open it full size. Colours and finishes are indicative, for layout review.</span>
    </div></section>
  );
}

export function Terms({ data }) {
  const m = data.money;
  return (
    <section id="terms">
      <div className="tband"><div className="wrap c"><h2>Terms &amp; <b>Conditions</b></h2></div></div>
      <div className="band" style={{ paddingTop: 44 }}><div className="wrap"><div className="narrow">
        <ol className="tc">{(data.terms || []).map((t) => <li key={t}>{t}</li>)}</ol>
        <div className="warranty" style={{ marginTop: 50 }}>
          <h2>1 year <b>warranty</b></h2><p style={{ marginTop: 10 }}>Covering workmanship on:</p>
          <div className="wl">{(data.warranty?.items || []).map((w, i) => <div key={w}>{i + 1}. {w}</div>)}</div><p>{data.warranty?.text}</p>
        </div>
        <h2 className="t2" style={{ marginTop: 56, fontSize: "clamp(26px,3.4vw,38px)" }}>Our fee <b>₹{fmt(m.fee)}</b></h2>
        <p style={{ marginTop: 8 }}>Fixed fee for {data.project.role}, GST extra if applicable.</p>
        <div className="pay p3">{(m.feeSchedule || []).map(([p, a, w]) => <div key={w}><strong>{p}%</strong><span className="num">₹{fmt(a)}</span>{w}</div>)}</div>
        <p className="note" style={{ marginTop: 10 }}>Works are paid by you directly to the contractor, only against bills certified by us.</p>
        <h2 className="t2" style={{ marginTop: 56, fontSize: "clamp(26px,3.4vw,38px)" }}>Terms for the <b>contractor</b></h2>
        <p style={{ marginTop: 8 }}>In brief. These form part of the contractor&apos;s work order, and we enforce them on your behalf.</p>
        <ol className="tc ct">{(data.contractorTerms || []).map((t) => { const i = t.indexOf(". "); return <li key={t}><b>{t.slice(0, i + 1)}</b>{t.slice(i + 1)}</li>; })}</ol>
        <div className="cols" style={{ marginTop: 44 }}>
          <div><h3>Included</h3><ul>{(data.included || []).map((x) => <li key={x}>{x}</li>)}</ul></div>
          <div><h3>Not included</h3><ul>{(data.excluded || []).map((x) => <li key={x}>{x}</li>)}</ul></div>
        </div>
      </div></div></div>
    </section>
  );
}

export function Journey({ data }) {
  const journey = data.journey || [];
  return (
    <section className="band greyband" id="journey"><div className="wrap c">
      <h2 className="t2">Your project <b>journey</b></h2><Divider />
      <ol className="jr">{journey.map(([h, p], i) => {
        const last = i === journey.length - 1;
        return (
          <li key={h} className={(i === data.journeyNow ? "now" : "") + (last ? " last" : "")}>
            <span className="dot">{last && <IMark w={16} h={25} />}</span>
            <div className="tx"><div className="n">{i + 1}</div><h3>{h}</h3><p>{p}</p></div>
          </li>
        );
      })}</ol>
    </div></section>
  );
}

export function Footer({ data }) {
  const co = data.company;
  return (
    <footer><div className="wrap">
      <div className="fg">
        <div><LogoStack /><p style={{ marginTop: 18 }}>An interior vertical of Ina TechFM</p></div>
        <div className="wl2">{["design", "build", "manage", "care"].map((w) => <div key={w}><span>{w}</span><b>works</b></div>)}</div>
        <div className="ct"><a href={"tel:+" + co.whatsapp}>{co.phone}</a><a href={"mailto:" + co.email}>{co.email}</a><span>{co.address}</span></div>
      </div>
      <div className="bot"><span>© 2026 Ina SpaceWorks · Design • Build • Evolve</span><span>Ina SpaceWorks is a brand of {co.legal}</span></div>
    </div><IMark className="wm" w={46} h={72} /></footer>
  );
}
