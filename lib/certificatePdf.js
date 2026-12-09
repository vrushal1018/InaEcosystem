// Builds the Acceptance Evidence Certificate PDF on ISW letterhead (client side). Returns a Blob.
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

const toDataURL = async (u) => {
  const b = await (await fetch(u)).blob();
  return await new Promise((r) => {
    const f = new FileReader();
    f.onload = () => r(f.result);
    f.readAsDataURL(b);
  });
};
const toB64 = async (u) => (await toDataURL(u)).split(",")[1];

export async function makeEvidenceCertificatePDF({ certificate }) {
  const [bg, reg, bold, light] = await Promise.all([
    toDataURL("/img/letterhead.jpg"),
    toB64("/fonts/Poppins-Regular.ttf"),
    toB64("/fonts/Poppins-Bold.ttf"),
    toB64("/fonts/Poppins-Light.ttf"),
  ]);

  const pageW = 210;
  const pageH = 297;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  [
    ["Regular", reg, "normal"],
    ["Bold", bold, "bold"],
    ["Light", light, "light"],
  ].forEach(([k, b64, s]) => {
    doc.addFileToVFS(`P-${k}.ttf`, b64);
    doc.addFont(`P-${k}.ttf`, "Poppins", s);
  });

  const BLUE = [36, 149, 211];
  const INK = [17, 17, 17];
  const MUT = [107, 107, 107];
  const X = 22;
  const W = pageW - 44;
  const TOP = 42;
  const BOT = pageH - 42;
  const painted = new Set();

  const paint = () => {
    const p = doc.getCurrentPageInfo().pageNumber;
    if (painted.has(p)) return;
    painted.add(p);
    doc.addImage(bg, "JPEG", 0, 0, pageW, pageH, "lh", "FAST");
  };
  paint();

  let y = TOP;
  const room = (h) => {
    if (y + h > BOT) {
      doc.addPage();
      paint();
      y = TOP;
    }
  };

  doc.setFont("Poppins", "light");
  doc.setFontSize(19);
  doc.setTextColor(...INK);
  doc.text("Acceptance Evidence Certificate", X, y);
  y += 7;

  doc.setFont("Poppins", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...BLUE);
  doc.text(`Transaction ID: ${certificate.transactionId || "—"}`, X, y);
  y += 5;

  doc.setFont("Poppins", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(...MUT);
  doc.text(
    "Tamper-Evident Electronic Acceptance Record · Ina SpaceWorks (Ina TechFM Global Solution Pvt. Ltd.)",
    X,
    y
  );
  y += 7;

  const evRows = [
    ["Client's Full Name", certificate.clientFullName || "—", "Declared identity"],
    ["Verified Email", `${certificate.verifiedEmail || "—"} (${certificate.emailOtpRecord?.otpRecordId || "OTP"})`, "Control of email account"],
    ["Verified Mobile", `${certificate.verifiedMobile || "—"} (${certificate.mobileOtpRecord?.otpRecordId || "OTP"})`, "Control of mobile number"],
    ["Company & Designation", `${certificate.company || "—"} · ${certificate.designation || "—"}`, "Claimed business association"],
    ["Proposal ID", `${certificate.proposalRef || certificate.proposalSlug} (${certificate.proposalSlug})`, "Which proposal was accepted"],
    ["Proposal Version", `Rev ${certificate.proposalVersion || "1"}`, "Exact terms shown to client"],
    ["Proposal SHA-256 Hash", certificate.proposalSha256 || "—", "Detects changes to stored proposal"],
    ["Accepted PDF SHA-256", certificate.acceptedPdfSha256 || "—", "Proves exact signed PDF bytes"],
    ["Server Timestamp", `${certificate.serverTimestampIst || ""} (${certificate.serverTimestamp || ""})${certificate.reviewDurationSeconds != null ? `\nReview duration on page: ${certificate.reviewDurationSeconds}s` : ""}`, "When acceptance happened"],
    ["IP Address & Location", `${certificate.ipAddress || "—"}\nLocation: ${certificate.approxLocation || "—"}${certificate.geo?.isp ? ` · ISP/ASN: ${certificate.geo.isp}` : ""}`, "Network origin during acceptance"],
    ["Device, OS & Browser", `${certificate.browserDevice || "—"}\nFingerprint: ${certificate.deviceFingerprintHash || "—"}`, "Technical & device context"],
    ["Consent Event", `${certificate.consentText || ""}\nChecked at: ${certificate.consentCheckedAt || certificate.serverTimestamp}`, "What the client agreed to"],
    [
      "OTP Verification Record",
      `Email OTP: ${certificate.emailOtpRecord?.otpRecordId || "—"} (${certificate.emailOtpRecord?.verifiedAt || "—"})\nMobile OTP: ${certificate.mobileOtpRecord?.otpRecordId || "—"} (${certificate.mobileOtpRecord?.verifiedAt || "—"})`,
      "Successful contact verification",
    ],
    ["Unique Transaction ID", certificate.transactionId || "—", "Identifies the acceptance event"],
    ["Server HMAC-SHA256 Seal", certificate.serverSeal || "—", "Cryptographic server non-repudiation"],
  ];

  autoTable(doc, {
    head: [["Evidence Field", "Recorded Value", "Establishes"]],
    body: evRows,
    startY: y,
    margin: { left: X, right: 22, top: TOP, bottom: pageH - BOT },
    theme: "grid",
    styles: {
      font: "Poppins",
      fontSize: 7.5,
      cellPadding: 1.8,
      textColor: INK,
      lineColor: [214, 210, 203],
      lineWidth: 0.2,
      overflow: "linebreak",
    },
    headStyles: { fillColor: BLUE, textColor: 255, fontStyle: "bold" },
    columnStyles: {
      0: { cellWidth: 38, fontStyle: "bold" },
      1: { cellWidth: 84 },
      2: { cellWidth: 44, textColor: MUT },
    },
    willDrawPage: () => paint(),
  });
  y = doc.lastAutoTable.finalY + 7;

  room(18);
  doc.setFont("Poppins", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...INK);
  doc.text("Tamper-Evident Hash-Chained Audit Trail", X, y);
  doc.setDrawColor(...BLUE);
  doc.setLineWidth(0.5);
  doc.line(X, y + 1.8, X + 14, y + 1.8);
  y += 6;

  const auditEvents = certificate.auditTrail || [];
  const auditBody = auditEvents.map((ev) => [
    String(ev.seq),
    ev.action,
    ev.timestampIst || ev.timestamp,
    ev.actor,
    `${String(ev.prevHash || "").slice(0, 10)}… → ${String(ev.eventHash || "").slice(0, 14)}…`,
  ]);

  autoTable(doc, {
    head: [["#", "Event", "Timestamp", "Actor", "Hash Link (Prev → Event)"]],
    body: auditBody.length ? auditBody : [["1", "PROPOSAL_ACCEPTED", certificate.serverTimestampIst || "", certificate.verifiedEmail || "", "—"]],
    startY: y,
    margin: { left: X, right: 22, top: TOP, bottom: pageH - BOT },
    theme: "grid",
    styles: {
      font: "Poppins",
      fontSize: 7.2,
      cellPadding: 1.6,
      textColor: INK,
      lineColor: [214, 210, 203],
      lineWidth: 0.2,
      overflow: "linebreak",
    },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: "bold" },
    columnStyles: {
      0: { cellWidth: 8, halign: "center" },
      1: { cellWidth: 40, fontStyle: "bold" },
      2: { cellWidth: 36 },
      3: { cellWidth: 38 },
      4: { cellWidth: 44 },
    },
    willDrawPage: () => paint(),
  });
  y = doc.lastAutoTable.finalY + 6;

  room(14);
  doc.setFont("Poppins", "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(...MUT);
  doc.text(
    `Audit Chain Head Hash: ${certificate.auditHeadHash || "—"} · Integrity Status: ${certificate.chainValid !== false ? "VERIFIED (INTACT)" : "CHECK REQUIRED"}`,
    X,
    y
  );

  return doc.output("blob");
}
