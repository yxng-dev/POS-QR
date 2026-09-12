import { NextResponse } from "next/server";

export const revalidate = 60;

export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.json({ categories: [], menu: [], buffetGuestTypes: [] }, { status: 503 });

  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const requestOptions = { headers, next: { revalidate: 60, tags: ["guest-menu"] } };
  const response = await fetch(`${url}/rest/v1/rpc/get_guest_menu`, requestOptions);
  if (!response.ok) {
    return NextResponse.json({ categories: [], menu: [], buffetGuestTypes: [] }, { status: 502 });
  }

  return NextResponse.json(await response.json(), {
    headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
  });
}
