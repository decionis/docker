/**
 * The one way this extension writes a moment: "16 Dec, 15:27". The table,
 * the queue, deadlines and the "Updated" line all use it, so times read the
 * same wherever they appear. Full stamps stay in tooltips and details.
 */
export function shortTime(value: string | Date): string | null {
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
