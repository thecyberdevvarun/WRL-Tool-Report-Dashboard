/**
 * Unloading Pending report — every morning at 09:00 mails the list of FG units
 * label-printed since 1 Aug 2026 but not yet scanned at FG Unloading to every
 * active recipient ticked for "Unloading Pending" in Mail Management.
 */
import cron from "node-cron";
import { buildAndSendUnloadingPendingMail } from "../emailTemplates/dispatch-system/unloadingPendingReport.template.js";
import { getRecipientEmails } from "../services/mail-recipients.service.js";

const sendDailyReport = async () => {
  const pool = global.pool1;
  if (!pool) return;

  try {
    const emails = await getRecipientEmails("unloading_pending");
    if (!emails.length) {
      console.log("[UnloadingPendingReport] No active recipients configured — skipping.");
      return;
    }
    const total = await buildAndSendUnloadingPendingMail(pool, emails);
    console.log(
      `[UnloadingPendingReport] Sent (${total} pending) to ${emails.length} recipient(s).`,
    );
  } catch (err) {
    console.error("[UnloadingPendingReport] Failed:", err.message);
  }
};

export const startUnloadingPendingReportCron = () => {
  cron.schedule("0 9 * * *", sendDailyReport, { timezone: "Asia/Kolkata" });
  console.log("[UnloadingPendingReport] Cron started — daily at 09:00 IST.");
};
