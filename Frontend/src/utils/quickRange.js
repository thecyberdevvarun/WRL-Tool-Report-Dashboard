/** Yesterday 08:00–today 08:00 / today 08:00–now / 1st 08:00–now. */
// Shared quick-filter ranges for report pages.
export const quickRange = (key) => {
  const now = new Date();
  const t8 = new Date(now);
  t8.setHours(8, 0, 0, 0);
  // Before 08:00 the night shift still belongs to yesterday's production day
  if (now < t8) t8.setDate(t8.getDate() - 1);
  if (key === "yday") {
    const y8 = new Date(t8);
    y8.setDate(t8.getDate() - 1);
    return [y8, t8];
  }
  if (key === "today") return [t8, now];
  return [new Date(t8.getFullYear(), t8.getMonth(), 1, 8, 0, 0), now];
};
