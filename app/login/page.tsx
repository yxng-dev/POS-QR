"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { ArrowRight, LockKeyhole } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";

export default function LoginPage() {
  const { t } = useI18n();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("reason") === "permission" ? t("noPermission") : "";
  });
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    const normalized = username.trim().toLowerCase();
    const email = normalized.includes("@") ? normalized : `${normalized}@staff.humami.de`;
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setMessage(t("invalidLogin"));
    else {
      const { data: { user } } = await supabase.auth.getUser();
      const { data: staff } = await supabase.from("staff").select("role").eq("id", user?.id ?? "").maybeSingle();
      if (!staff) {
        await supabase.auth.signOut();
        setMessage(t("noPermission"));
      } else {
        const destination = new URLSearchParams(window.location.search).get("next");
        window.location.href = destination?.startsWith("/") ? destination : staff.role === "kitchen" ? "/kitchen" : "/admin";
      }
    }
    setLoading(false);
  }

  return (
    <main className="landing-shell">
      <nav className="landing-nav"><Link className="brand" href="/">HUMAMI<span>●</span></Link><div className="nav-actions"><LanguageSwitcher /><Link className="ghost-btn" href="/">{t("backHome")}</Link></div></nav>
      <section className="landing-hero" style={{ paddingBottom: 30 }}>
        <p className="kicker">{t("staffOnly")}</p>
        <h1 style={{ fontSize: "clamp(52px, 7vw, 88px)" }}>{t("welcomeBack")}</h1>
      </section>
      <form className="modal" onSubmit={submit} style={{ boxShadow: "none", border: "1px solid var(--line)" }}>
        <div className="portal-icon"><LockKeyhole size={21} /></div>
        <div className="form-grid">
          <label className="form-group wide">Username<input className="form-input" autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)} /></label>
          <label className="form-group wide">{t("password")}<input className="form-input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        </div>
        {message && <p className="order-note">{message}</p>}
        <button className="primary-btn full" disabled={loading}>{loading ? t("signingIn") : t("login")}<ArrowRight size={15} /></button>
      </form>
    </main>
  );
}
