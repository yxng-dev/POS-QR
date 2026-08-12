import { NextResponse } from "next/server";

export const revalidate = 60;

export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.json({ categories: [], menu: [], buffetGuestTypes: [] }, { status: 503 });

  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const requestOptions = { headers, next: { revalidate: 60, tags: ["guest-menu"] } };
  const [categoryResponse, menuResponse, guestTypeResponse, assignmentResponse] = await Promise.all([
    fetch(`${url}/rest/v1/categories?select=*&order=sort_order.asc`, {
      ...requestOptions,
    }),
    fetch(`${url}/rest/v1/menu_items?select=*&is_available=eq.true&order=name.asc`, {
      ...requestOptions,
    }),
    fetch(`${url}/rest/v1/buffet_guest_types?select=id,name_vi,name_de,sort_order&is_active=eq.true&order=sort_order.asc`, {
      ...requestOptions,
    }),
    fetch(`${url}/rest/v1/buffet_guest_type_menu_items?select=guest_type_id,menu_item_id`, {
      ...requestOptions,
    }),
  ]);
  if (!categoryResponse.ok || !menuResponse.ok || !guestTypeResponse.ok || !assignmentResponse.ok) {
    return NextResponse.json({ categories: [], menu: [], buffetGuestTypes: [] }, { status: 502 });
  }

  const [categories, rawMenu, buffetGuestTypes, assignments] = await Promise.all([
    categoryResponse.json(), menuResponse.json(), guestTypeResponse.json(), assignmentResponse.json(),
  ]) as [unknown[], Array<Record<string, unknown>>, unknown[], Array<{ guest_type_id: string; menu_item_id: string }>];
  const guestTypesByMenuItem = new Map<string, string[]>();
  for (const assignment of assignments) {
    const current = guestTypesByMenuItem.get(assignment.menu_item_id) ?? [];
    current.push(assignment.guest_type_id);
    guestTypesByMenuItem.set(assignment.menu_item_id, current);
  }
  const menu = rawMenu.map(item => ({
    ...item,
    buffet_guest_type_ids: guestTypesByMenuItem.get(String(item.id)) ?? [],
  }));
  return NextResponse.json({ categories, menu, buffetGuestTypes }, {
    headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
  });
}
