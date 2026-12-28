const pad = (part: number) => String(part).padStart(2, "0");

/** Today plus some days, in local time, as a date input holds it. */
export function daysFromToday(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-");
}
