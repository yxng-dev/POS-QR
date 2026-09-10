"use client";

import Link from "next/link";
import { FormEvent, use, useState } from "react";
import { ArrowRight, UserPlus } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { LanguagePlugin } from "@/components/language-plugin";
import { supabase } from "@/lib/supabase";

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const { locale } = useI18n();
  const [form, setForm] = useState({ email: "", password: "" });
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    const signed = await supabase.auth.signUp({ email: form.email, password: form.password });
    if (signed.error) setMessage(signed.error.message);
    else if (!signed.data.session) setMessage(locale === "vi" ? "Kiểm tra email để xác nhận, sau đó mở lại link mời." : "Bitte E-Mail bestätigen und den Einladungslink erneut öffnen.");
    else {
      const { error } = await supabase.rpc("claim_staff_invite", { p_token: token });
      if (error) setMessage(error.message); else window.location.href = "/admin";
    }
    setLoading(false);
  }

  return <main className="landing-shell"><nav className="landing-nav"><Link className="brand" href="/">HUMAMI<span>●</span></Link><LanguagePlugin /></nav><section className="landing-hero compact-hero"><p className="kicker">{locale === "vi" ? "Lời mời nhân viên" : "Mitarbeitereinladung"}</p><h1>{locale === "vi" ? "Gia nhập Humami." : "Willkommen bei Humami."}</h1></section><form className="modal invite-signup" onSubmit={submit}><div className="portal-icon"><UserPlus size={20} /></div><div className="form-grid"><label className="form-group wide">Email<input className="form-input" type="email" required value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} /></label><label className="form-group wide">{locale === "vi" ? "Mật khẩu mới" : "Neues Passwort"}<input className="form-input" type="password" minLength={8} required value={form.password} onChange={event => setForm({ ...form, password: event.target.value })} /></label></div>{message && <p className="order-note">{message}</p>}<button className="primary-btn full" disabled={loading}>{loading ? "…" : locale === "vi" ? "Tạo tài khoản" : "Konto erstellen"}<ArrowRight size={15} /></button></form></main>;
}
