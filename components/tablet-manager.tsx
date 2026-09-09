"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";

type Device = { id: string; name: string; table_id: string; is_active: boolean };
export function TabletManager({ tables }: { tables: Array<{ id: string; number: string; label: string | null }> }) {
  const { locale } = useI18n();
  const [devices, setDevices] = useState<Device[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void supabase.from("ordering_tablets").select("id,name,table_id,is_active").order("name").then(result => {
      if (!active) return;
      if (result.error) setError(locale === "vi" ? "Chưa tải được thiết bị. Kiểm tra migration tablet." : "Tablets konnten nicht geladen werden.");
      else { setDevices(result.data ?? []); setError(""); }
    });
    return () => { active = false; };
  }, [refresh, locale]);
  async function revoke(device: Device) {
    if (busy || !window.confirm(locale === "vi" ? `Ngừng quyền gọi món của ${device.name}?` : `${device.name} deaktivieren?`)) return;
    setBusy(true);
    const result = await supabase.rpc("revoke_ordering_tablet", { p_tablet_id: device.id });
    setBusy(false);
    if (result.error) setError(locale === "vi" ? "Chưa thu hồi được thiết bị. Vui lòng thử lại." : "Tablet konnte nicht deaktiviert werden.");
    else setRefresh(value => value + 1);
  }
  return <section className="management-card" style={{ marginTop: 24 }}>
    <h2>{locale === "vi" ? "Tablet gọi món" : "Bestell-Tablets"}</h2>
    <p className="muted">{locale === "vi" ? "Mở /tablet/setup trên thiết bị để đăng nhập nhân viên và gán bàn. Thu hồi thiết bị không ảnh hưởng đơn và hóa đơn." : "Öffnen Sie /tablet/setup auf dem Gerät, um einen Tisch zuzuweisen. Deaktivierung verändert keine Rechnungen."}</p>
    {error && <p role="alert">{error}</p>}
    {!devices.length && !error && <p>{locale === "vi" ? "Chưa có tablet được thiết lập." : "Noch keine Tablets eingerichtet."}</p>}
    {devices.map(device => {
      const table = tables.find(t => t.id === device.table_id);
      return <div className="table-card-head" key={device.id} style={{ paddingBlock: 12, borderBottom: "1px solid #eee" }}>
        <span><b>{device.name}</b> · {locale === "vi" ? "Bàn" : "Tisch"} {table?.label || table?.number || "—"}</span>
        {device.is_active ? <button className="secondary-btn" disabled={busy} onClick={() => void revoke(device)}>{locale === "vi" ? "Thu hồi" : "Deaktivieren"}</button> : <small>{locale === "vi" ? "Đã thu hồi" : "Deaktiviert"}</small>}
      </div>;
    })}
  </section>;
}
