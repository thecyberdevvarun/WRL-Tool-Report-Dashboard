import transporter from "../../config/email.config.js";
import {
  getUnloadingPendingRows,
  summarizeByMonth,
  buildUnloadingPendingExcel,
} from "../../services/unloading-pending-report.service.js";

// Email-safe layout: tables + inline styles only (Outlook ignores flex/grid).
const FONT = "font-family:'Segoe UI',Arial,Helvetica,sans-serif;";
const NAVY = "#12336b";
// Very long lists stay readable in mail clients; the Excel always has all rows.
const MAX_BODY_ROWS = 300; // ~250 bytes/row keeps the mail under Gmail's ~102 KB clip

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);

// Age buckets — same thresholds as the report page colouring.
const ageTone = (d) =>
  d > 30
    ? { fg: "#b91c1c", bg: "#fee2e2" }
    : d > 7
      ? { fg: "#b45309", bg: "#fef3c7" }
      : { fg: "#047857", bg: "#d1fae5" };

const fmtIST = (d) =>
  d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });

const kpiCard = (label, value, sub, color) => `
  <td width="25%" style="padding:0 6px;" valign="top">
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0;border-top:4px solid ${color};border-radius:8px;">
      <tr><td style="padding:14px 16px;${FONT}">
        <div style="font-size:11px;letter-spacing:.6px;text-transform:uppercase;color:#64748b;">${label}</div>
        <div style="font-size:26px;font-weight:700;color:${color};margin-top:4px;line-height:1.1;">${value}</div>
        <div style="font-size:11px;color:#94a3b8;margin-top:4px;">${sub}</div>
      </td></tr>
    </table>
  </td>`;

const sectionTitle = (text) =>
  `<div style="${FONT}font-size:13px;font-weight:700;color:#1e293b;margin:28px 0 10px;padding-left:8px;border-left:3px solid ${NAVY};">${text}</div>`;

const buildMonthStrip = (summary) => `
  <table cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border-spacing:6px 0;margin-left:-6px;">
    <tr>
      ${summary
        .map(
          (s) => `
        <td align="center" style="${FONT}background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 14px;min-width:64px;">
          <div style="font-size:11px;color:#64748b;">${escapeHtml(s.month)}</div>
          <div style="font-size:18px;font-weight:700;color:${NAVY};margin-top:2px;">${s.count}</div>
        </td>`,
        )
        .join("")}
    </tr>
  </table>`;

const DETAIL_COLUMNS = [
  ["ModelName", "Model Name"],
  ["FGSerialNo", "FG Serial No."],
  ["AssetTag", "Asset Tag"],
  ["CustomerQR", "Customer QR"],
  ["NFC_UID", "NFC UID"],
  ["Month", "Month"],
  ["AgeDays", "Age (Days)"],
];

// Rows carry almost no inline CSS (padding comes from the table's cellpadding,
// font/colour are inherited) to keep the mail small — Gmail clips bodies over
// ~102 KB, which a few hundred fully-styled rows would exceed.
const td = (content, extra = "") =>
  extra ? `<td style="${extra}">${content}</td>` : `<td>${content}</td>`;

// Flat serial-wise table (oldest first), zebra rows, colour-coded age pill.
const buildDetailTable = (details) => {
  const shown = details.slice(0, MAX_BODY_ROWS);
  const body = shown
    .map((r, i) => {
      const tone = ageTone(r.AgeDays);
      return `<tr${i % 2 ? ' bgcolor="#f8fafc"' : ""}>${td(`<b>${escapeHtml(r.ModelName)}</b>`)}${td(escapeHtml(r.FGSerialNo), "color:#1d4ed8")}${td(escapeHtml(r.AssetTag))}${td(escapeHtml(r.CustomerQR))}${td(escapeHtml(r.NFC_UID))}${td(escapeHtml(r.Month))}${td(`<b>${r.AgeDays ?? ""}</b>`, `text-align:center;background:${tone.bg};color:${tone.fg}`)}</tr>`;
    })
    .join("\n");
  const more =
    details.length > shown.length
      ? `<div style="${FONT}margin-top:8px;color:#64748b;font-size:12px;">Showing the oldest ${shown.length} of ${details.length} — the attached Excel has the full list.</div>`
      : "";
  return `
    <table width="100%" cellpadding="7" cellspacing="0" border="0" style="${FONT}border-collapse:collapse;border:1px solid #e2e8f0;font-size:11.5px;color:#334155;white-space:nowrap;">
      <tr style="background:${NAVY};">
        ${DETAIL_COLUMNS.map(
          ([k, label]) =>
            `<th style="${FONT}padding:9px 10px;font-size:11px;font-weight:600;color:#ffffff;text-align:${k === "AgeDays" ? "center" : "left"};white-space:nowrap;letter-spacing:.3px;">${label}</th>`,
        ).join("")}
      </tr>
      ${body}
    </table>${more}`;
};

/** Daily Unloading Pending mail: KPIs, month breakdown, serial-wise list + Excel. */
export const sendUnloadingPendingReportMail = async ({
  to,
  summary,
  details = [],
  total,
  generatedAt,
  attachment,
}) => {
  const ages = details.map((r) => r.AgeDays ?? 0);
  const over30 = ages.filter((d) => d > 30).length;
  const mid = ages.filter((d) => d > 7 && d <= 30).length;
  const recent = ages.filter((d) => d <= 7).length;
  const oldest = ages.length ? Math.max(...ages) : 0;

  const content = total
    ? `
      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 -6px;">
        <tr>
          ${kpiCard("Total Pending", total, `Oldest: ${oldest} day(s)`, NAVY)}
          ${kpiCard("Over 30 Days", over30, "Needs follow-up", "#dc2626")}
          ${kpiCard("8 – 30 Days", mid, "Ageing", "#d97706")}
          ${kpiCard("Within 7 Days", recent, "Recent", "#059669")}
        </tr>
      </table>
      ${sectionTitle("Pending by Month")}
      ${buildMonthStrip(summary)}
      ${sectionTitle("Pending Units")}
      ${buildDetailTable(details)}
      <div style="${FONT}margin-top:14px;font-size:12px;color:#64748b;">📎 The same list is attached as Excel.</div>`
    : `<div style="${FONT}text-align:center;padding:36px 0;">
        <div style="font-size:20px;font-weight:700;color:#059669;">All clear</div>
        <div style="font-size:13px;color:#64748b;margin-top:6px;">Every FG printed since 1 Aug 2026 has been scanned at unloading.</div>
      </div>`;

  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#eef2f7;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#eef2f7;">
    <tr><td align="center" style="padding:24px 12px;">
      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:1000px;background:#ffffff;border-radius:12px;overflow:hidden;">
        <tr><td style="background:${NAVY};padding:22px 28px;${FONT}">
          <table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
            <td style="${FONT}color:#ffffff;">
              <div style="font-size:11px;letter-spacing:1.5px;font-weight:700;color:#93c5fd;">WRL MES · LOGISTICS</div>
              <div style="font-size:22px;font-weight:700;margin-top:6px;">Unloading Pending Report</div>
              <div style="font-size:12px;color:#cbd5e1;margin-top:4px;">FG label printed since 1 Aug 2026 &middot; not yet scanned at FG Unloading</div>
            </td>
            <td align="right" valign="top" style="${FONT}color:#cbd5e1;font-size:11px;white-space:nowrap;">
              Generated<br/><span style="color:#ffffff;font-size:13px;font-weight:600;">${fmtIST(generatedAt)}</span>
            </td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:24px 28px 28px;">${content}</td></tr>
        <tr><td style="${FONT}padding:16px 28px;text-align:center;border-top:1px solid #e2e8f0;background:#f8fafc;color:#94a3b8;font-size:11px;line-height:17px;">
          Western Refrigeration Pvt. Ltd. &bull; MES Team<br/>This is an automated notification. Please do not reply.
        </td></tr>
      </table>
    </td></tr>
  </table>
  </body></html>`;

  await transporter.sendMail({
    from: `"WRL Dashboard" <${process.env.SMTP_USER}>`,
    to,
    subject: `Unloading Pending Report – ${total} unit(s) pending`,
    html,
    attachments:
      attachment && total
        ? [
            {
              filename: `UnloadingPending_${generatedAt.toISOString().slice(0, 10)}.xlsx`,
              content: attachment,
              contentType:
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            },
          ]
        : [],
  });
  return true;
};

/** Builds the report from the DB and mails it to `to` (one address or a list). */
export const buildAndSendUnloadingPendingMail = async (pool, to) => {
  const generatedAt = new Date();
  const rows = await getUnloadingPendingRows(pool);
  const attachment = rows.length
    ? await buildUnloadingPendingExcel(rows, generatedAt)
    : null;
  await sendUnloadingPendingReportMail({
    to,
    summary: summarizeByMonth(rows),
    details: rows,
    total: rows.length,
    generatedAt,
    attachment,
  });
  return rows.length;
};
