"use client";

import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { FolderCog, ImageUp, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { z } from "zod";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";
import type { Category, MenuItem } from "@/lib/types";
import { useI18n } from "@/lib/i18n";
import { useWorkspaceSession } from "@/components/workspace-frame";
import { prepareMenuImage } from "@/lib/menu-image";
import { MenuImage } from "@/components/menu-image";

const postgresUuid = z.string().trim().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
const schema = z.object({
  name: z.string().trim().min(2),
  name_de: z.string().trim().max(160),
  price: z.coerce.number().min(0),
  included_in_buffet: z.boolean(),
  extra_price: z.coerce.number().min(0),
  category_id: postgresUuid,
  description: z.string().trim().max(500),
  description_de: z.string().trim().max(500),
  item_type: z.enum(["COMBO", "FOOD", "DRINK"]),
  image_url: z.string().url().or(z.literal("")),
});
type FormState = {
  name: string; name_de: string; price: string; category_id: string;
  description: string; description_de: string; item_type: "COMBO" | "FOOD" | "DRINK";
  image_url: string; included_in_buffet: boolean; extra_price: string;
};
const blank: FormState = { name: "", name_de: "", price: "0,00", category_id: "", description: "", description_de: "", item_type: "FOOD", image_url: "", included_in_buffet: true, extra_price: "0,00" };
const money = (value: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(value / 100);
const parseEuroInput = (value: string) => {
  const normalized = value.trim().replace(/\s|€/g, "");
  if (!normalized) return Number.NaN;
  const decimalSeparator = normalized.lastIndexOf(",") > normalized.lastIndexOf(".") ? "," : ".";
  const thousandsSeparator = decimalSeparator === "," ? /\./g : /,/g;
  return Number(normalized.replace(thousandsSeparator, "").replace(decimalSeparator, "."));
};

export default function AdminPage() {
  const { locale } = useI18n();
  const { cache } = useWorkspaceSession();
  const tr = useCallback((vi: string, de: string) => locale === "de" ? de : vi, [locale]);
  const cachedMenuAdmin = cache.get("admin:menu") as { items: MenuItem[]; categories: Category[] } | undefined;
  const [items, setItems] = useState<MenuItem[]>(cachedMenuAdmin?.items ?? []);
  const [categories, setCategories] = useState<Category[]>(cachedMenuAdmin?.categories ?? []);
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [form, setForm] = useState<FormState>(blank);
  const [modal, setModal] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(0);
  const [type, setType] = useState("ALL");
  const [categoryModal, setCategoryModal] = useState(false);
  const [categoryEditing, setCategoryEditing] = useState<Category | null>(null);
  const [categoryForm, setCategoryForm] = useState({ name: "", name_de: "", sort_order: 0 });
  const typeLabel = useCallback((value: string) => ({
    ALL: tr("Tất cả", "Alle"),
    FOOD: tr("Đồ ăn", "Speisen"),
    COMBO: tr("Combo / Set", "Combo / Set"),
    DRINK: tr("Đồ uống", "Getränke"),
  }[value] ?? value), [tr]);

  const load = useCallback(async () => {
    const [menuResult, categoryResult] = await Promise.all([
      supabase.from("menu_items").select("*").order("name"),
      supabase.from("categories").select("*").order("sort_order"),
    ]);
    if (menuResult.error) {
      setError(menuResult.error.message);
      return;
    }
    const itemRows = ((menuResult.data ?? []) as MenuItem[])
      .filter(item => !item.archived_at)
      .sort((left, right) => (left.sort_order ?? 9999) - (right.sort_order ?? 9999) || left.name.localeCompare(right.name));
    const categoryRows = ((categoryResult.data ?? []) as Category[]).filter(category => !category.archived_at);
    setItems(itemRows);
    setCategories(categoryRows);
    cache.set("admin:menu", { items: itemRows, categories: categoryRows });
  }, [cache]);
  useEffect(() => { queueMicrotask(load); }, [load]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return items.filter(item => (type === "ALL" || item.item_type === type) &&
      (!normalized || item.name.toLowerCase().includes(normalized) || (item.name_de || "").toLowerCase().includes(normalized)));
  }, [items, query, type]);
  const searchSuggestions = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase(locale);
    if (!normalized) return [];
    return items
      .filter(item => (type === "ALL" || item.item_type === type) &&
        (item.name.toLocaleLowerCase(locale).includes(normalized) || (item.name_de || "").toLocaleLowerCase(locale).includes(normalized)))
      .sort((left, right) => {
        const leftName = (locale === "de" && left.name_de ? left.name_de : left.name).toLocaleLowerCase(locale);
        const rightName = (locale === "de" && right.name_de ? right.name_de : right.name).toLocaleLowerCase(locale);
        return Number(rightName.startsWith(normalized)) - Number(leftName.startsWith(normalized));
      })
      .slice(0, 7);
  }, [items, locale, query, type]);

  function chooseSearchSuggestion(item: MenuItem) {
    setQuery(locale === "de" && item.name_de ? item.name_de : item.name);
    setSearchOpen(false);
    setActiveSuggestion(0);
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setSearchOpen(false);
      return;
    }
    if (!searchSuggestions.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSearchOpen(true);
      setActiveSuggestion(current => Math.min(current + 1, searchSuggestions.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSearchOpen(true);
      setActiveSuggestion(current => Math.max(current - 1, 0));
    } else if (event.key === "Enter" && searchOpen) {
      event.preventDefault();
      chooseSearchSuggestion(searchSuggestions[activeSuggestion] ?? searchSuggestions[0]);
    }
  }

  function open(item?: MenuItem) {
    setEditing(item ?? null);
    setForm(item ? {
      name: item.name, name_de: item.name_de ?? "", price: (item.price / 100).toFixed(2).replace(".", ","),
      category_id: item.category_id, description: item.description ?? "", description_de: item.description_de ?? "",
      item_type: item.item_type ?? "FOOD", image_url: item.image_url ?? "",
      included_in_buffet: item.included_in_buffet ?? true,
      extra_price: ((item.extra_price ?? 0) / 100).toFixed(2).replace(".", ","),
    } : { ...blank, category_id: categories[0]?.id ?? "" });
    setError("");
    setModal(true);
  }

  async function save() {
    const euroPrice = parseEuroInput(form.price);
    const extraPrice = parseEuroInput(form.extra_price);
    const categoryId = form.category_id || categories[0]?.id || "";
    if (form.name.trim().length < 2) {
      setError(tr("Tên món cần ít nhất 2 ký tự.", "Der Gerichtname benötigt mindestens 2 Zeichen."));
      return;
    }
    if (!categoryId) {
      setError(tr("Vui lòng chọn nhóm hiển thị trên menu.", "Bitte eine Menügruppe auswählen."));
      return;
    }
    if (!Number.isFinite(euroPrice) || euroPrice < 0) {
      setError(tr("Giá gốc không hợp lệ. Ví dụ: 7,26 hoặc 7.26.", "Der Referenzpreis ist ungültig, z. B. 7,26 oder 7.26."));
      return;
    }
    if (form.image_url.trim()) {
      try {
        const imageUrl = new URL(form.image_url.trim());
        if (!["http:", "https:"].includes(imageUrl.protocol)) throw new Error("Unsupported image URL protocol");
      } catch {
        setError(tr("Image URL chưa đúng định dạng. Hãy để trống hoặc nhập liên kết bắt đầu bằng http:// hay https://.", "Die Bild-URL ist ungültig. Leer lassen oder mit http:// bzw. https:// beginnen."));
        return;
      }
    }
    if (!form.included_in_buffet && (!Number.isFinite(extraPrice) || extraPrice <= 0)) {
      setError(tr("Món phụ thu cần có giá lớn hơn 0 €.", "Ein Zuschlag muss größer als 0 € sein."));
      return;
    }
    const parsed = schema.safeParse({
      ...form,
      category_id: categoryId,
      image_url: form.image_url.trim(),
      price: Math.round(euroPrice * 100),
      extra_price: form.included_in_buffet ? 0 : Math.round(extraPrice * 100),
    });
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      const labels: Record<string, string> = {
        category_id: tr("nhóm menu", "Menügruppe"),
        description: tr("mô tả tiếng Việt", "vietnamesische Beschreibung"),
        description_de: tr("mô tả tiếng Đức", "deutsche Beschreibung"),
        image_url: "Image URL",
        name: tr("tên món", "Gerichtname"),
        name_de: tr("tên tiếng Đức", "deutscher Name"),
        price: tr("giá gốc", "Referenzpreis"),
      };
      setError(tr(`Thông tin ${labels[String(field)] ?? "món"} chưa hợp lệ.`, `Die Angabe „${labels[String(field)] ?? "Gericht"}“ ist ungültig.`));
      return;
    }
    const payload = {
      ...parsed.data, name_de: parsed.data.name_de || null,
      description: parsed.data.description || null, description_de: parsed.data.description_de || null,
      image_url: parsed.data.image_url || null, is_available: editing?.is_available ?? true,
      extra_price: parsed.data.included_in_buffet ? 0 : parsed.data.extra_price,
    };
    const result = editing
      ? await supabase.from("menu_items").update(payload).eq("id", editing.id)
      : await supabase.from("menu_items").insert(payload);
    if (result.error) setError(result.error.message);
    else { setModal(false); await load(); }
  }

  async function remove(item: MenuItem) {
    if (!window.confirm(tr(`Xóa ${item.name}?`, `${item.name} löschen?`))) return;
    const { error } = await supabase.from("menu_items").delete().eq("id", item.id);
    if (error) {
      await supabase.from("menu_items").update({ is_available: false }).eq("id", item.id);
      setError(tr("Món đã có lịch sử nên được chuyển sang tạm hết thay vì xóa.", "Historisches Gericht wurde deaktiviert."));
    }
    await load();
  }

  async function toggle(item: MenuItem) {
    const { error } = await supabase.from("menu_items").update({ is_available: !item.is_available }).eq("id", item.id);
    if (error) setError(error.message); else await load();
  }

  async function upload(file: File) {
    setUploading(true);
    try {
      const image = await prepareMenuImage(file);
      const result = await supabase.storage.from("menu-images").upload(image.name, image, { contentType: image.type, cacheControl: "31536000" });
      if (result.error) throw result.error;
      setForm(current => ({ ...current, image_url: supabase.storage.from("menu-images").getPublicUrl(image.name).data.publicUrl }));
      setError("");
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      setError(code === "IMAGE_TYPE" ? tr("Vui lòng chọn ảnh JPEG, PNG, WebP hoặc AVIF.", "Bitte JPEG, PNG, WebP oder AVIF auswählen.")
        : code === "IMAGE_SIZE" ? tr("Vui lòng chọn ảnh nhỏ hơn 10 MB.", "Bitte ein Bild unter 10 MB auswählen.")
        : tr("Chưa xử lý hoặc tải được ảnh. Vui lòng thử ảnh khác.", "Bild konnte nicht verarbeitet oder hochgeladen werden. Bitte erneut versuchen."));
    } finally { setUploading(false); }
  }

  function openCategory(category?: Category) {
    setCategoryEditing(category ?? null);
    setCategoryForm(category
      ? { name: category.name, name_de: category.name_de ?? "", sort_order: category.sort_order }
      : { name: "", name_de: "", sort_order: categories.length });
    setError("");
    setCategoryModal(true);
  }

  async function saveCategory() {
    if (categoryForm.name.trim().length < 2) {
      setError(tr("Tên danh mục cần ít nhất 2 ký tự.", "Der Kategoriename benötigt mindestens 2 Zeichen."));
      return;
    }
    const payload = { name: categoryForm.name.trim(), name_de: categoryForm.name_de.trim() || null, sort_order: categoryForm.sort_order };
    const result = categoryEditing
      ? await supabase.from("categories").update(payload).eq("id", categoryEditing.id)
      : await supabase.from("categories").insert(payload);
    if (result.error) setError(result.error.message);
    else { setCategoryModal(false); await load(); }
  }

  async function removeCategory(category: Category) {
    if (items.some(item => item.category_id === category.id)) {
      setError(tr("Hãy chuyển các món sang danh mục khác trước khi xóa.", "Bitte verschieben Sie zuerst alle Gerichte in eine andere Kategorie."));
      return;
    }
    if (!window.confirm(tr(`Xóa danh mục ${category.name}?`, `Kategorie ${category.name} löschen?`))) return;
    const { error } = await supabase.from("categories").delete().eq("id", category.id);
    if (error) setError(error.message); else await load();
  }

  return <AdminShell active="/admin"><div className="menu-admin-page">
    <div className="admin-head"><div><p className="section-kicker">{tr("Quản lý thực đơn", "Speisekartenverwaltung")}</p><h1 className="page-title">{tr("Món ăn & đồ uống.", "Speisen & Getränke.")}</h1><p className="muted">{items.length} {tr("món trong", "Gerichte in")} {categories.length} {tr("danh mục", "Kategorien")}</p></div><div className="admin-head-actions"><button className="secondary-btn" onClick={() => openCategory()}><FolderCog size={16} />{tr("Danh mục", "Kategorien")}</button><button className="primary-btn" onClick={() => open()}><Plus size={16} />{tr("Thêm món", "Gericht hinzufügen")}</button></div></div>
    <div className="menu-admin-tools">
      <div className="menu-search-autocomplete" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setSearchOpen(false); }}>
        <label><Search size={15} /><input role="combobox" aria-autocomplete="list" aria-expanded={searchOpen && searchSuggestions.length > 0} aria-controls="menu-search-suggestions" aria-activedescendant={searchOpen && searchSuggestions.length ? `menu-suggestion-${searchSuggestions[activeSuggestion]?.id}` : undefined} placeholder={tr("Tìm tên món…", "Gericht suchen…")} value={query} onFocus={() => query.trim() && setSearchOpen(true)} onKeyDown={handleSearchKeyDown} onChange={event => { setQuery(event.target.value); setSearchOpen(true); setActiveSuggestion(0); }} /></label>
        {searchOpen && searchSuggestions.length > 0 && <div className="menu-search-suggestions" id="menu-search-suggestions" role="listbox">{searchSuggestions.map((item, index) => {
          const primaryName = locale === "de" && item.name_de ? item.name_de : item.name;
          const secondaryName = locale === "de" ? item.name : item.name_de;
          return <button className={index === activeSuggestion ? "active" : ""} id={`menu-suggestion-${item.id}`} role="option" aria-selected={index === activeSuggestion} type="button" key={item.id} onMouseDown={event => event.preventDefault()} onClick={() => chooseSearchSuggestion(item)}>
            <span className="menu-search-suggestion-thumb">{item.image_url && <MenuImage src={item.image_url} />}</span>
            <span><b>{primaryName}</b>{secondaryName && <small>{secondaryName}</small>}</span>
            <em>{typeLabel(item.item_type ?? "FOOD")}</em>
          </button>;
        })}</div>}
      </div>
      <div className="menu-type-filters">{["ALL", "COMBO", "FOOD", "DRINK"].map(value => <button className={type === value ? "active" : ""} key={value} onClick={() => { setType(value); setSearchOpen(Boolean(query.trim())); setActiveSuggestion(0); }}>{typeLabel(value)}</button>)}</div>
    </div>
    {error && <p className="order-note">{error}</p>}
    <div className="table-shell"><table className="data-table"><thead><tr><th>{tr("Món", "Gericht")}</th><th>{tr("Loại món", "Artikeltyp")}</th><th>{tr("Nhóm menu", "Menügruppe")}</th><th>{tr("Giá buffet", "Buffetpreis")}</th><th>{tr("Trạng thái", "Status")}</th><th /></tr></thead><tbody>{filtered.map(item => <tr key={item.id}><td className="menu-item-main"><div className="item-cell"><div className="thumb">{item.image_url && <MenuImage src={item.image_url} />}</div><div><strong>{locale === "de" && item.name_de ? item.name_de : item.name}</strong><div className="muted">{item.name_de && locale !== "de" ? item.name_de : item.description?.slice(0, 45)}</div></div></div></td><td className="menu-item-type" data-label={tr("Loại", "Typ")}><b>{typeLabel(item.item_type ?? "FOOD")}</b></td><td className="menu-item-category" data-label={tr("Nhóm", "Gruppe")}>{categories.find(category => category.id === item.category_id)?.name ?? "—"}</td><td className="menu-item-price" data-label={tr("Buffet", "Buffet")}><strong>{item.included_in_buffet !== false ? tr("Đã bao gồm", "Inklusive") : `+${money(item.extra_price ?? 0)}`}</strong></td><td className="menu-item-status"><button className={`availability ${!item.is_available ? "unavailable" : ""}`} onClick={() => toggle(item)}>{item.is_available ? tr("Đang bán", "Aktiv") : tr("Tạm hết", "Inaktiv")}</button></td><td className="menu-item-actions"><div className="nav-actions"><button className="icon-btn" aria-label={tr("Sửa món", "Gericht bearbeiten")} onClick={() => open(item)}><Pencil size={14} /></button><button className="icon-btn danger" aria-label={tr("Xóa món", "Gericht löschen")} onClick={() => remove(item)}><Trash2 size={14} /></button></div></td></tr>)}</tbody></table></div>
    {modal && <div className="modal-backdrop" onClick={() => setModal(false)}><div className="modal menu-edit-modal" onClick={event => event.stopPropagation()}><div className="drawer-head"><h2>{editing ? tr("Chỉnh sửa món", "Gericht bearbeiten") : tr("Thêm món", "Gericht hinzufügen")}</h2><button className="icon-btn" onClick={() => setModal(false)}><X size={17} /></button></div><div className="form-grid">
      <label className="form-group">Tên món (VI)<input className="form-input" value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label><label className="form-group">Name (DE)<input className="form-input" value={form.name_de} onChange={event => setForm({ ...form, name_de: event.target.value })} /></label>
      <label className="form-group">{tr("Giá gốc tham khảo (EUR)", "Referenzpreis (EUR)")}<input className="form-input" inputMode="decimal" placeholder="0,00" value={form.price} onChange={event => setForm({ ...form, price: event.target.value })} /><small>{tr("Không dùng để tính bill buffet.", "Wird nicht für die Buffetabrechnung verwendet.")}</small></label><label className="form-group">{tr("Nhóm hiển thị trên menu", "Menügruppe")}<select className="form-input" value={form.category_id || categories[0]?.id || ""} onChange={event => setForm({ ...form, category_id: event.target.value })}>{categories.map(category => <option value={category.id} key={category.id}>{locale === "de" ? category.name_de ?? category.name : category.name}</option>)}</select><small>{tr("Dùng để tạo các tab trên menu khách và POS.", "Erzeugt die Tabs im Gastmenü und POS.")}</small></label>
      <label className="form-group buffet-toggle"><span><input type="checkbox" checked={form.included_in_buffet} onChange={event => setForm({ ...form, included_in_buffet: event.target.checked, extra_price: event.target.checked ? "0,00" : form.extra_price })} /> {tr("Đã bao gồm trong buffet", "Im Buffet enthalten")}</span><small>{tr("Món thường sẽ không hiển thị giá và không cộng thêm vào bill.", "Normale Artikel werden nicht zusätzlich berechnet.")}</small></label>
      {!form.included_in_buffet && <label className="form-group">{tr("Giá phụ thu mỗi phần (EUR)", "Aufpreis pro Portion (EUR)")}<input className="form-input" inputMode="decimal" placeholder="3,00" value={form.extra_price} onChange={event => setForm({ ...form, extra_price: event.target.value })} /><small>{tr("Ví dụ Salmon Sashimi +3,00 €.", "Zum Beispiel Salmon Sashimi +3,00 €.")}</small></label>}
      <label className="form-group">{tr("Loại món", "Artikeltyp")}<select className="form-input" value={form.item_type} onChange={event => setForm({ ...form, item_type: event.target.value as FormState["item_type"] })}><option value="FOOD">{typeLabel("FOOD")}</option><option value="COMBO">{typeLabel("COMBO")}</option><option value="DRINK">{typeLabel("DRINK")}</option></select><small>{tr("Dùng để phân loại đồ ăn, combo và đồ uống; không tạo tab menu mới.", "Klassifiziert Speisen, Combos und Getränke; erzeugt keinen Menü-Tab.")}</small></label>
      <label className="form-group">Mô tả (VI)<textarea className="form-input" rows={3} value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} /></label><label className="form-group">Beschreibung (DE)<textarea className="form-input" rows={3} value={form.description_de} onChange={event => setForm({ ...form, description_de: event.target.value })} /></label>
      <label className="form-group wide">Image URL<input className="form-input" value={form.image_url} onChange={event => setForm({ ...form, image_url: event.target.value })} /></label><label className="secondary-btn"><ImageUp size={15} />{uploading ? "…" : tr("Tải ảnh lên", "Bild hochladen")}<input hidden type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={uploading} onChange={event => event.target.files?.[0] && upload(event.target.files[0])} /></label>
    </div>{error && <p className="order-note">{error}</p>}<div className="modal-actions"><button className="secondary-btn" onClick={() => setModal(false)}>{tr("Hủy", "Abbrechen")}</button><button className="primary-btn" onClick={save}><Plus size={14} />{tr("Lưu món", "Speichern")}</button></div></div></div>}
    {categoryModal && <div className="modal-backdrop" onClick={() => setCategoryModal(false)}><div className="modal category-edit-modal" onClick={event => event.stopPropagation()}>
      <div className="drawer-head"><h2>{tr("Quản lý danh mục", "Kategorien verwalten")}</h2><button className="icon-btn" onClick={() => setCategoryModal(false)}><X size={17} /></button></div>
      <div className="category-manager-list">{categories.map(category => <div key={category.id}><span><b>{category.name}</b><small>{category.name_de || "—"} · #{category.sort_order}</small></span><button className="icon-btn" onClick={() => openCategory(category)}><Pencil size={14} /></button><button className="icon-btn danger" onClick={() => removeCategory(category)}><Trash2 size={14} /></button></div>)}</div>
      <div className="form-grid"><label className="form-group">Tên (VI)<input className="form-input" value={categoryForm.name} onChange={event => setCategoryForm({ ...categoryForm, name: event.target.value })} /></label><label className="form-group">Name (DE)<input className="form-input" value={categoryForm.name_de} onChange={event => setCategoryForm({ ...categoryForm, name_de: event.target.value })} /></label><label className="form-group">{tr("Thứ tự", "Reihenfolge")}<input className="form-input" type="number" min={0} value={categoryForm.sort_order} onChange={event => setCategoryForm({ ...categoryForm, sort_order: Number(event.target.value) || 0 })} /></label></div>
      {error && <p className="order-note">{error}</p>}<div className="modal-actions"><button className="secondary-btn" onClick={() => { setCategoryEditing(null); setCategoryForm({ name: "", name_de: "", sort_order: categories.length }); }}>{tr("Tạo mới", "Neu")}</button><button className="primary-btn" onClick={saveCategory}>{categoryEditing ? tr("Lưu thay đổi", "Änderungen speichern") : tr("Thêm danh mục", "Kategorie hinzufügen")}</button></div>
    </div></div>}
  </div></AdminShell>;
}
