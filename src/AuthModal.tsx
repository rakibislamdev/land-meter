import { useState } from "react";
import { X } from "lucide-react";
import { api, setToken } from "./api";
import { User } from "./types";

export default function AuthModal({ onDone, onClose }: { onDone: (u: User) => void; onClose: () => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setU] = useState(""); const [name, setN] = useState(""); const [pw, setP] = useState("");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setErr("");
    try { const r = mode === "login" ? await api.login(username, pw) : await api.register(username, name, pw); setToken(r.token); onDone(r.user); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn close" onClick={onClose}><X size={18} /></button>
        <h2>{mode === "login" ? "লগইন" : "নতুন অ্যাকাউন্ট"}</h2>
        <p className="muted">লগইন করলে দাগ যোগ/এডিট এবং জমি সংরক্ষণ করা যায়। না করলেও খোঁজা ও মাপা যাবে।</p>
        <label>Username<input autoFocus value={username} onChange={(e) => setU(e.target.value)} autoCapitalize="none" /></label>
        {mode === "register" && <label>আপনার নাম<input value={name} onChange={(e) => setN(e.target.value)} /></label>}
        <label>Password<input type="password" value={pw} onChange={(e) => setP(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} /></label>
        {err && <div className="err">{err}</div>}
        <button className="btn primary wide" disabled={busy} onClick={submit}>{mode === "login" ? "লগইন করুন" : "অ্যাকাউন্ট খুলুন"}</button>
        <button className="link" onClick={() => { setMode(mode === "login" ? "register" : "login"); setErr(""); }}>
          {mode === "login" ? "অ্যাকাউন্ট নেই? রেজিস্টার করুন" : "আগে থেকেই অ্যাকাউন্ট আছে? লগইন"}</button>
      </div>
    </div>
  );
}
