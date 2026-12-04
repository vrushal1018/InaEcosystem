# Ina SpaceWorks – online proposal (Next.js 14)

The client-facing proposal used for 1306 Sunrays, ready for the in-house developer to refine and deploy (Vercel or any Node host).

## Run it
```bash
npm install
cp .env.example .env.local   # fill in the keys (see below)
npm run dev                  # http://localhost:3000/p/sunrays-1306
npm run build && npm start
```

## How it is organised
| Path | What it does |
|---|---|
| `data/proposals/<slug>.json` | **One file per proposal.** Client, site, money, lines, suggestions, drawings, views, terms. A new proposal = a new JSON file + its images. |
| `app/p/[slug]/page.js` | The proposal page, built from the JSON. |
| `components/Sections.jsx` | Cover, About, Statement, Team, Brief, 2D, 3D, Terms, Journey, Footer. |
| `components/Quotation.jsx` | Quotation table (ISW / Tanishka / Recommended / Your price), section and line price boxes, sticky total bar, "Reaching ₹19 lakh" list. |
| `components/QuoteProvider.jsx`, `lib/quote.js` | Client selection state and all calculations (kept in the browser per proposal and revision). |
| `components/AcceptForm.jsx` | Acceptance form: name, mobile, email, full site address, Google Maps pin. Validates, builds the PDF, posts to the API. |
| `components/MapPicker.jsx` | Google Map with a draggable pin and place search; reverse-geocodes to fill City / State / PIN / area. |
| `lib/pdf.js` | Accepted copy on the ISW letterhead (`public/img/letterhead.jpg`), Poppins embedded, built in the browser with jsPDF. |
| `app/api/accept/route.js` | Saves the acceptance, emails the PDF from the company address to the client (copy to ISW), and sends it on WhatsApp from the ISW Business number. |
| `components/Brand.jsx` | Logo and the Ina "i" as vector paths. Never stretch, recolour, or cross them with lines. |
| `app/globals.css` | All styles. Brand: Poppins only, warm white `#F4F2EE`, ink `#111111`, Ina blue `#2495D3`. |

## Line data format
`lines` rows are `[section, item, location, unit, recQty, recRate, iswQty, iswRate, tanishkaQty, tanishkaRate]`.
`suggestions[].items[].effects` maps a line index to its amount when the suggestion is applied (`0` drops the line).
`lineNotes` adds a short note under a line. Lines with `recQty = 0` are shown unticked as "not recommended".

## Keys and services to set up
1. **Google Maps** – one browser key with Maps JavaScript API, Places API and Geocoding API, restricted to your domain. The map also needs a Map ID (`ISW_PROPOSAL` in `MapPicker.jsx`, create it in Google Cloud > Map Management) because the pin uses Advanced Markers.
2. **Company email** – SMTP for evolve@inaspaceworks.com (Microsoft 365: `smtp.office365.com`, port 587, an app password or SMTP AUTH enabled for the mailbox).
3. **WhatsApp** – Meta WhatsApp Business **Cloud API** for +91 9156 802 555 (the number must be moved from the WhatsApp Business app to the Cloud API, or use a second number).
   Create and get approved a **utility template** named `proposal_accepted` with a **Document** header and a body with two variables, e.g.
   `Hello {{1}}, thank you for accepting our proposal for {{2}}. Your accepted copy is attached. – Ina SpaceWorks`.
   Business-initiated messages must use an approved template.

Anything not configured is skipped, and the page says so to the client.

## Before going live (to do)
- **Storage:** `/api/accept` writes to `data/acceptances/` for local testing only. On Vercel the filesystem is read-only: store in a database (e.g. Supabase / Postgres) and the PDF in object storage, and add an admin view for ISW.
- **Security:** add rate limiting and a bot check (e.g. Cloudflare Turnstile) to `/api/accept`; protect or remove the index page at `/`; use unguessable slugs per client (e.g. `/p/sunrays-1306-k8f3q`).
- **Server-side PDF (optional):** the PDF is built in the browser and posted to the API. For a tamper-proof copy, rebuild it on the server from the saved selection.
- **Admin authoring:** the platform goal is that staff upload drawing PDFs and the BOQ Excel, and the JSON is generated. `data/proposals/sunrays-1306.json` is the target format for that importer.
- **Lock after acceptance:** optionally freeze the quotation once accepted, and issue a new revision (`rev`) for any change.
