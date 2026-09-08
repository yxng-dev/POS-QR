type ItemState = { status: string; menu_item_id: string | null; note: string | null };

export function activeOrderItems<T extends { status: string }>(items: T[]): T[] {
  return items.filter(item => item.status !== "cancelled" && item.status !== "paid");
}

export function draftMenuItems<T extends ItemState>(items: T[]): Map<string, T> {
  // A menu-card click edits the unsubmitted, unnoted line only. Other notes and
  // earlier rounds are separate kitchen tickets, even for the same menu item.
  return new Map(items.filter(item => item.status === "confirmed" && item.menu_item_id && !item.note)
    .map(item => [item.menu_item_id!, item]));
}

export function initialPosTable<T extends { id: string; status: string }>(tables: T[], requestedId: string | null, storedId: string | null): T | null {
  const requested = tables.find(table => table.id === requestedId);
  if (requested) return requested;
  const stored = tables.find(table => table.id === storedId);
  return (stored && stored.status !== "available" ? stored : tables.find(table => table.status !== "available")) ?? null;
}
