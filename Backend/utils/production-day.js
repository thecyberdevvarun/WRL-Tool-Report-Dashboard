// The production day runs 08:00 -> 08:00. Before 08:00 we are still in
// yesterday's production day (night shift), so the window steps back a day.
export const getProductionDay = (now = new Date()) => {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 0, 0);
  if (now < start) start.setDate(start.getDate() - 1);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
};
