/**
 * Firefly writes the schedule sentence itself, and for monthly repeats it comes
 * out with the suffix unresolved: "Every month on the 14(st/nd/rd/th) day".
 * Pick the suffix; leave everything else exactly as it was sent.
 */
export function tidySchedule(text: string): string {
  return text.replace(/(\d+)\(st\/nd\/rd\/th\)/g, (_, day: string) => {
    const n = Number.parseInt(day, 10);
    const teen = n % 100 >= 11 && n % 100 <= 13;
    const suffix = teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
    return `${day}${suffix}`;
  });
}
