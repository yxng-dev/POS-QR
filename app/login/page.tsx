"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { ArrowRight, Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { LanguagePlugin } from "@/components/language-plugin";
import { homeForRole } from "@/lib/role-routes";

export default function LoginPage() {
  const { t } = useI18n();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("reason") === "permission" ? t("noPermission") : "";
  });
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        if (active) setChecking(false);
        return;
      }
      const { data: staff } = await supabase.from("staff").select("role").eq("id", user.id).maybeSingle();
      if (staff) window.location.replace(homeForRole(staff.role));
      else {
        await supabase.auth.signOut();
        if (active) {
          setMessage(t("noPermission"));
          setChecking(false);
        }
      }
    }
    restoreSession();
    return () => { active = false; };
  }, [t]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setMessage("");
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
        window.location.replace(homeForRole(staff.role));
      }
    }
    setLoading(false);
  }

  return (
    <main className="login-page">
      <div className="login-image" aria-hidden="true" />
      <header className="login-header">
        <Link className="login-brand" href="/login">HUMAMI<span>●</span></Link>
        <LanguagePlugin />
      </header>
      <section className="login-layout">
        <div className="login-story">
          <p className="login-kicker">SUSHI BAR · POS</p>
          <h1>{t("welcomeBack")}</h1>
          <p>{t("staffOnly")} · Việt Nam × Deutschland</p>
        </div>
        <form className="login-card" onSubmit={submit}>
          <div className="login-card-heading">
            <span className="login-lock"><LockKeyhole size={19} /></span>
            <div><p>HUMAMI TEAM</p><h2>{t("login")}</h2></div>
          </div>
          <label className="login-field">
            <span>{t("username")}</span>
            <div><UserRound size={17} /><input autoFocus autoComplete="username" required placeholder="admin" value={username} onChange={(e) => setUsername(e.target.value)} /></div>
          </label>
          <label className="login-field">
            <span>{t("password")}</span>
            <div><LockKeyhole size={17} /><input type={showPassword ? "text" : "password"} autoComplete="current-password" required placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} /><button type="button" aria-label={showPassword ? t("hidePassword") : t("showPassword")} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
          </label>
          {message && <p className="login-error">{message}</p>}
          <button className="login-submit" disabled={loading || checking}>{checking ? "..." : loading ? t("signingIn") : t("login")}<ArrowRight size={17} /></button>
          <p className="login-note">{t("accessByRole")}</p>
        </form>
      </section>
      <footer className="login-footer"><span>HUMAMI SUSHI BAR</span><span>SAIGON · 2026</span></footer>
    </main>
  );
}
