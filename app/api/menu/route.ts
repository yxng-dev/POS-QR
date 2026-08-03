import { NextResponse } from "next/server";

export const revalidate = 60;

export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.json({ categories: [], menu: [] }, { status: 503 });

  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const [categoryResponse, menuResponse] = await Promise.all([
    fetch(`${url}/rest/v1/categories?select=*&order=sort_order.asc`, {
      headers,
      next: { revalidate: 60, tags: ["guest-menu"] },
    }),
    fetch(`${url}/rest/v1/menu_items?select=*&is_available=eq.true&order=name.asc`, {
      headers,
      next: { revalidate: 60, tags: ["guest-menu"] },
    }),
  ]);
  if (!categoryResponse.ok || !menuResponse.ok) {
    return NextResponse.json({ categories: [], menu: [] }, { status: 502 });
  }

  const [categories, menu] = await Promise.all([categoryResponse.json(), menuResponse.json()]);
  return NextResponse.json({ categories, menu }, {
    headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
  });
}
