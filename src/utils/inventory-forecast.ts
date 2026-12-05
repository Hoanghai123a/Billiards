export function calculateInventoryForecast(
  available: number,
  output: number,
  salesDays: number,
) {
  const dailyUse = salesDays > 0 ? output / salesDays : 0;
  if (dailyUse <= 0) return { dailyUse: null, daysLeft: null, suggested: null };

  return {
    dailyUse,
    daysLeft: Math.max(0, available / dailyUse),
    suggested: Math.max(0, Math.ceil(dailyUse * 7 * 1.1 - available)),
  };
}
