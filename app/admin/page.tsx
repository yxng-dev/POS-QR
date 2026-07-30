"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BarChart3, ChefHat, History, ImageUp, LayoutGrid, LogOut, Pencil, Plus, ReceiptText, Trash2, Users, UtensilsCrossed, X } from "lucide-react";
import { z } from "zod";
import { demoCategories, demoMenu } from "@/lib/demo-data";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { Category, MenuItem } from "@/lib/types";
import { LanguageSwitcher } from "@/lib/i18n";
import { useStaffAuth } from "@/lib/use-staff-auth";

const schema = z.object({
  name: z.string().trim().min(2, "Tên món cần ít nhất 2 ký tự"),
  price: z.coerce.number().positive("Giá phải lớn hơn 0"),
  category_id: z.string().min(1),
  description: z.string().trim().max(300),
  image_url: z.string().url("URL ảnh chưa hợp lệ").or(z.literal("")),
});
const blank = { name: "", price: "590", category_id: "cat-signature", description: "", image_url: "" };
const money = (value: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(value / 100);

export default function AdminPage() {
  const { staff, loading: authLoading, signOut } = useStaffAuth(["admin"]);
  const [items, setItems] = useState<MenuItem[]>(demoMenu);
  const [categories, setCategories] = useState<Category[]>(demoCategories);
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [form, setForm] = useState(blank);
  const [modal, setModal] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    Promise.all([supabase.from("menu_items").select("*").order("name"), supabase.from("categories").select("*").order("sort_order")]).then(([menu, cats]) => {
      if (menu.data?.length) setItems(menu.data);
      if (cats.data?.length) setCategories(cats.data);
    });
  }, []);

  function open(item?: MenuItem) {
    setEditing(item ?? null);
    setForm(item ? { name: item.name, price: String(item.price), category_id: item.category_id, description: item.description ?? "", image_url: item.image_url ?? "" } : { ...blank, category_id: categories[0]?.id ?? "" });
    setError("");
    setModal(true);
  }

  async function save() {
    const parsed = schema.safeParse(form);
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    const payload = { ...parsed.data, image_url: parsed.data.image_url || null, is_available: editing?.is_available ?? true };
    if (editing) {
      setItems((current) => current.map((item) => item.id === editing.id ? { ...item, ...payload } : item));
      if (isSupabaseConfigured && !editing.id.startsWith("m")) await supabase.from("menu_items").update(payload).eq("id", editing.id);
    } else {
      const optimistic = { id: crypto.randomUUID(), ...payload } as MenuItem;
      setItems((current) => [optimistic, ...current]);
      if (isSupabaseConfigured) {
        const { data } = await supabase.from("menu_items").insert(payload).select("*").single();
        if (data) setItems((current) => current.map((item) => item.id === optimistic.id ? data : item));
      }
    }
    setModal(false);
  }

  async function remove(item: MenuItem) {
    setItems((current) => current.filter((x) => x.id !== item.id));
    if (isSupabaseConfigured && !item.id.startsWith("m")) await supabase.from("menu_items").delete().eq("id", item.id);
  }

  async function toggle(item: MenuItem) {
    setItems((current) => current.map((x) => x.id === item.id ? { ...x, is_available: !x.is_available } : x));
    if (isSupabaseConfigured && !item.id.startsWith("m")) await supabase.from("menu_items").update({ is_available: !item.is_available }).eq("id", item.id);
  }

  async function upload(file: File) {
    setUploading(true);
    setError("");
    const path = `${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9.-]/g, "-")}`;
    const result = await supabase.storage.from("menu-images").upload(path, file, { upsert: false });
    if (result.error) setError("Bạn cần đăng nhập nhân viên trước khi tải ảnh.");
    else setForm((current) => ({ ...current, image_url: supabase.storage.from("menu-images").getPublicUrl(path).data.publicUrl }));
    setUploading(false);
  }

  if (authLoading) return <main className="auth-loading"><span className="brand">HUMAMI<span>●</span></span><p>Đang xác thực · Authentifizierung…</p></main>;

  return (
    <main className="app-shell">
      <nav className="app-nav"><Link className="brand" href="/">HUMAMI<span>●</span></Link><div className="nav-actions"><LanguageSwitcher /><span className="status-pill">{staff?.name} · {staff?.role}</span><button className="secondary-btn" onClick={signOut}><LogOut size={14} /> Đăng xuất</button></div></nav>
      <div className="admin-layout">
        <aside className="sidebar">
          <Link className="active" href="/admin"><UtensilsCrossed size={16} /> Thực đơn</Link>
          <Link href="/kitchen"><ChefHat size={16} /> Màn hình bếp</Link>
          <Link href="/admin/orders"><ReceiptText size={16} /> Đơn hàng</Link>
          <Link href="/admin/history"><History size={16} /> Lịch sử hóa đơn</Link>
          <Link href="/admin/tables"><LayoutGrid size={16} /> Bàn & QR</Link>
          <Link href="/admin/stats"><BarChart3 size={16} /> Doanh thu</Link>
          <Link href="/admin/staff"><Users size={16} /> Nhân viên</Link>
        </aside>
        <section className="admin-content">
          <div className="admin-head">
            <div><p className="section-kicker">Quản lý thực đơn</p><h1 className="page-title">Món ăn & đồ uống.</h1><p className="muted">{items.length} món trong {categories.length} danh mục</p></div>
            <button className="primary-btn" onClick={() => open()}><Plus size={16} /> Thêm món mới</button>
          </div>
          <div className="table-shell">
            <table className="data-table">
              <thead><tr><th>Món</th><th>Danh mục</th><th>Giá</th><th>Trạng thái</th><th /></tr></thead>
              <tbody>{items.map((item) => <tr key={item.id}>
                <td><div className="item-cell"><div className="thumb" style={{ backgroundImage: `url("${item.image_url}")` }} /><div><strong>{item.name}</strong><div className="muted">{item.description?.slice(0, 38)}{(item.description?.length ?? 0) > 38 ? "…" : ""}</div></div></div></td>
                <td>{categories.find((category) => category.id === item.category_id)?.name ?? "Khác"}</td>
                <td><strong>{money(item.price)}</strong></td>
                <td><button className={`availability ${!item.is_available ? "unavailable" : ""}`} onClick={() => toggle(item)}>{item.is_available ? "Đang bán" : "Tạm hết"}</button></td>
                <td><div className="nav-actions"><button className="icon-btn" onClick={() => open(item)} aria-label="Sửa món"><Pencil size={14} /></button><button className="icon-btn" onClick={() => remove(item)} aria-label="Xóa món"><Trash2 size={14} /></button></div></td>
              </tr>)}</tbody>
            </table>
          </div>
        </section>
      </div>
      {modal && <div className="modal-backdrop" onClick={() => setModal(false)}>
        <div className="modal" onClick={(e) => e.stopPropagation()}>
          <div className="drawer-head"><h2>{editing ? "Chỉnh sửa món" : "Thêm món mới"}</h2><button className="icon-btn" onClick={() => setModal(false)}><X size={17} /></button></div>
          <div className="form-grid">
            <label className="form-group wide">Tên món<input className="form-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label className="form-group">Giá bán<input className="form-input" inputMode="numeric" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></label>
            <label className="form-group">Danh mục<select className="form-input" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}>{categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label>
            <label className="form-group wide">Mô tả<textarea className="form-input" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
            <label className="form-group wide">URL ảnh<input className="form-input" placeholder="https://…" value={form.image_url} onChange={(e) => setForm({ ...form, image_url: e.target.value })} /></label>
            <label className="secondary-btn"><ImageUp size={15} /> {uploading ? "Đang tải…" : "Tải ảnh lên"}<input hidden type="file" accept="image/*" disabled={uploading} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>
          </div>
          {error && <p className="order-note">{error}</p>}
          <div className="modal-actions"><button className="secondary-btn" onClick={() => setModal(false)}>Hủy</button><button className="primary-btn" onClick={save}>Lưu món</button></div>
        </div>
      </div>}
    </main>
  );
}
