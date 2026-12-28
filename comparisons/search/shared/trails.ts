/** What each version reads from the URL. */
export interface Filters {
  readonly q: string;
  readonly level: readonly string[];
  readonly maxKm: number | undefined;
  readonly dogs: boolean;
}

export const levels = ["easy", "moderate", "hard"];

const trails = [
  { name: "Heron Loop", place: "Mill Lake", level: "easy", km: 4, dogs: true },
  { name: "Old Quarry Path", place: "Stonebridge", level: "easy", km: 6, dogs: false },
  { name: "Lake Ridge", place: "Mill Lake", level: "moderate", km: 9, dogs: true },
  { name: "Cedar Gap", place: "North Forest", level: "moderate", km: 12, dogs: true },
  { name: "Windy Saddle", place: "Stonebridge", level: "moderate", km: 14, dogs: false },
  { name: "Three Summits", place: "North Forest", level: "hard", km: 18, dogs: false },
  { name: "Falcon Traverse", place: "High Moor", level: "hard", km: 24, dogs: true },
];

export function findTrails({ q, level, maxKm, dogs }: Filters) {
  const query = q.trim().toLowerCase();
  // A level that doesn't exist, as in an edited URL, is ignored.
  const wanted = levels.filter((name) => level.includes(name));
  return trails.filter(
    (trail) =>
      `${trail.name} ${trail.place}`.toLowerCase().includes(query) &&
      (wanted.length === 0 || wanted.includes(trail.level)) &&
      (maxKm === undefined || trail.km <= maxKm) &&
      (!dogs || trail.dogs),
  );
}
