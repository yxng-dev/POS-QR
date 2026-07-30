"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { ArrowRight, LockKeyhole } from "lucide-react";
import { supabase } from "@/lib/supabase";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setMessage("Email hoặc mật khẩu chưa đúng.");
    else window.location.href = "/admin";
    setLoading(false);
  }

  return (
    <main className="landing-shell">
      <nav className="landing-nav"><Link className="brand" href="/">MỘC<span>●</span></Link><Link className="ghost-btn" href="/">Về trang chủ</Link></nav>
      <section className="landing-hero" style={{ paddingBottom: 30 }}>
        <p className="kicker">Dành cho nhân viên</p>
        <h1 style={{ fontSize: "clamp(52px, 7vw, 88px)" }}>Chào mừng<br />trở lại.</h1>
      </section>
      <form className="modal" onSubmit={submit} style={{ boxShadow: "none", border: "1px solid var(--line)" }}>
        <div className="portal-icon"><LockKeyhole size={21} /></div>
        <div className="form-grid">
          <label className="form-group wide">Email<input className="form-input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="form-group wide">Mật khẩu<input className="form-input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        </div>
        {message && <p className="order-note">{message}</p>}
        <button className="primary-btn full" disabled={loading}>{loading ? "Đang đăng nhập…" : "Đăng nhập"}<ArrowRight size={15} /></button>
      </form>
    </main>
  );
}
