// Usual: data layer for the standalone app.
// Gives the page the same small API it had inside Claude (collection().doc().set/update/delete,
// onSnapshot, where().get()), backed by one Supabase table, one row per document, per user.
(function(){
  const CFG = window.USUAL_CONFIG || {};
  const ready = CFG.supabaseUrl && CFG.supabaseKey && !/YOUR_/.test(CFG.supabaseUrl + CFG.supabaseKey);
  // a password-reset email opens the app with "type=recovery" in the address: remember it before the client reads it
  let RECOVERY = /type=recovery/.test(location.hash + location.search);
  let LINK_EXPIRED = /otp_expired|access_denied/.test(location.hash + location.search);
  const sb = ready ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, ...(CFG.storageKey ? { storageKey: CFG.storageKey } : {}) } }) : null;

  if (sb) sb.auth.onAuthStateChange(ev => { if (ev === "PASSWORD_RECOVERY") RECOVERY = true; });
  const cache = new Map();      // collection -> Map(id -> data)
  const subs = new Map();       // collection -> Set(callback)
  let uid = null;

  const col = c => { if (!cache.has(c)) cache.set(c, new Map()); return cache.get(c); };
  const snap = c => ({ docs: [...col(c)].map(([id, d]) => ({ id, data: () => ({ ...d }) })) });
  function emit(c){ const s = subs.get(c); if (s) for (const cb of s) { try { cb(snap(c)); } catch(e){ console.error(e); } } }

  async function loadAll(){
    cache.clear();
    const page = 1000;
    for (let from = 0; ; from += page){
      const { data, error } = await sb.from("docs").select("col,id,data").eq("user_id", uid).order("col").order("id").range(from, from + page - 1);
      if (error) throw error;
      for (const r of data) col(r.col).set(r.id, r.data || {});
      if (data.length < page) break;
    }
  }
  function live(){
    sb.channel("docs-" + uid)
      .on("postgres_changes", { event: "*", schema: "public", table: "docs", filter: "user_id=eq." + uid }, p => {
        const r = p.new && p.new.col ? p.new : p.old;
        if (!r || r.user_id !== uid) return;   // delete events reach every listener: act only on our own rows
        if (!r || !r.col) return;
        if (p.eventType === "DELETE") col(r.col).delete(r.id); else col(r.col).set(r.id, p.new.data || {});
        emit(r.col);
      }).subscribe();
  }
  async function put(c, id, data){
    const { error } = await sb.from("docs").upsert({ user_id: uid, col: c, id, data, updated_at: new Date().toISOString() }, { onConflict: "user_id,col,id" });
    if (error) throw error;
    col(c).set(id, data); emit(c);
  }
  function clean(o){ const out = {}; for (const k in o){ const v = o[k]; if (v && typeof v === "object" && v.__delete__) continue; out[k] = v; } return out; }

  const api = {
    collection(c){
      return {
        doc(id){
          id = String(id);
          return {
            set: data => put(c, id, clean(data)),
            update: patch => { const cur = col(c).get(id); if (!cur) return Promise.reject(new Error("not_found")); const next = { ...cur, ...patch }; for (const k in patch) if (patch[k] && patch[k].__delete__) delete next[k]; return put(c, id, next); },
            delete: async () => { const { error } = await sb.from("docs").delete().eq("user_id", uid).eq("col", c).eq("id", id); if (error) throw error; col(c).delete(id); emit(c); },
            get: async () => { const d = col(c).get(id); return { id, exists: !!d, data: () => d ? { ...d } : undefined }; }
          };
        },
        onSnapshot(cb, err){
          if (!subs.has(c)) subs.set(c, new Set());
          subs.get(c).add(cb);
          setTimeout(() => { try { cb(snap(c)); } catch(e){ if (err) err(e); } }, 0);
          return () => subs.get(c).delete(cb);
        },
        where(field, op, value){
          return { get: async () => ({ docs: snap(c).docs.filter(d => op === "==" ? d.data()[field] === value : false) }) };
        }
      };
    },
    // first-run restore: many rows at once
    async bulk(c, rows, onProgress){
      for (let i = 0; i < rows.length; i += 400){
        const part = rows.slice(i, i + 400).map(({ id, ...data }) => ({ user_id: uid, col: c, id: String(id), data, updated_at: new Date().toISOString() }));
        const { error } = await sb.from("docs").upsert(part, { onConflict: "user_id,col,id" });
        if (error) throw error;
        for (const r of part) col(c).set(r.id, r.data);
        if (onProgress) onProgress(Math.min(i + 400, rows.length));
      }
      emit(c);
    },
    signOut: async () => { await sb.auth.signOut(); location.reload(); }
  };

  // ---------- login screen
  function loginScreen(start){
    return new Promise(resolve => {
      const box = document.getElementById("login");
      box.hidden = false;
      const sp = document.getElementById("splash"); if (sp) sp.remove();
      const f = document.getElementById("lg-form"), msg = document.getElementById("lg-msg"), btn = document.getElementById("lg-go"), sw = document.getElementById("lg-switch"), fg = document.getElementById("lg-forgot");
      const emailRow = f.email.closest("label"), pwRow = f.password.closest("label"), pwLbl = document.getElementById("lg-pwl");
      let mode = "in";
      const setMode = m => {
        mode = m; msg.textContent = ""; msg.classList.remove("ok");
        btn.textContent = {in:"כניסה", up:"יצירת חשבון", forgot:"שלח לי קישור לאיפוס", reset:"שמור סיסמה חדשה"}[m];
        sw.textContent = m === "up" ? "יש לך חשבון? כניסה" : m === "in" ? "אין לך חשבון? יצירת חשבון" : "חזרה לכניסה";
        sw.hidden = m === "reset"; fg.hidden = m !== "in";
        emailRow.hidden = m === "reset"; pwRow.hidden = m === "forgot";
        pwLbl.textContent = m === "reset" ? "סיסמה חדשה" : "סיסמה";
        f.password.autocomplete = m === "in" ? "current-password" : "new-password";
        if (m === "reset") f.password.value = "";
      };
      const ok = t => { msg.textContent = t; msg.classList.add("ok"); };
      sw.addEventListener("click", () => setMode(mode === "in" ? "up" : "in"));
      fg.addEventListener("click", () => setMode("forgot"));
      setMode(start || "in");
      if (LINK_EXPIRED){ LINK_EXPIRED = false; msg.textContent = "הקישור לאיפוס פג תוקף או כבר נוצל. בקש קישור חדש."; history.replaceState(null, "", location.pathname); }
      f.addEventListener("submit", async e => {
        e.preventDefault();
        const email = f.email.value.trim(), password = f.password.value;
        if (mode === "forgot"){
          if (!/^\S+@\S+\.\S+$/.test(email)){ msg.textContent = "כתוב את האימייל שאיתו נרשמת."; return; }
          btn.disabled = true; msg.textContent = "שולח…";
          const r = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
          btn.disabled = false;
          if (r.error){ msg.textContent = /rate|seconds/i.test(r.error.message) ? "נשלחו יותר מדי בקשות. נסה שוב בעוד כמה דקות." : "לא הצלחתי לשלוח: " + r.error.message; return; }
          ok("אם יש חשבון עם האימייל הזה, שלחנו אליו קישור. פתח אותו מהטלפון הזה ובחר סיסמה חדשה."); return;
        }
        if (mode === "reset"){
          if (password.length < 6){ msg.textContent = "סיסמה של 6 תווים לפחות."; return; }
          btn.disabled = true; msg.textContent = "שומר…";
          const r = await sb.auth.updateUser({ password });
          btn.disabled = false;
          if (r.error){ msg.textContent = /different|same/i.test(r.error.message) ? "זו הסיסמה הקודמת. בחר סיסמה אחרת." : "לא הצלחתי: " + r.error.message; return; }
          RECOVERY = false; history.replaceState(null, "", location.pathname);
          const { data: { session } } = await sb.auth.getSession();
          box.hidden = true; resolve(session); return;
        }
        if (!email || password.length < 6){ msg.textContent = "כתוב אימייל וסיסמה של 6 תווים לפחות."; return; }
        btn.disabled = true; msg.textContent = mode === "in" ? "נכנס…" : "יוצר חשבון…";
        const r = mode === "in" ? await sb.auth.signInWithPassword({ email, password }) : await sb.auth.signUp({ email, password });
        btn.disabled = false;
        if (r.error){ msg.textContent = /Invalid login/i.test(r.error.message) ? "האימייל או הסיסמה לא נכונים." : /already registered/i.test(r.error.message) ? "כבר יש חשבון עם האימייל הזה. עבור לכניסה." : "לא הצלחתי: " + r.error.message; return; }
        if (!r.data.session){ ok("שלחנו לך אימייל לאישור. אשר אותו וחזור לכאן כדי להיכנס."); setMode("in"); return; }
        box.hidden = true; resolve(r.data.session);
      });
    });
  }

  let dbPromise = null;
  async function getDb(){
    if (!sb) return null;
    let { data: { session } } = await sb.auth.getSession();
    if (RECOVERY && session) session = await loginScreen("reset");   // came from a reset email: choose a new password first
    else if (RECOVERY) { history.replaceState(null, "", location.pathname); session = await loginScreen("in"); }   // the link expired
    if (!session) session = await loginScreen();
    uid = session.user.id;
    window.USUAL_SB = sb; window.USUAL_UID = uid;   // for the NFC sign-ups table
    await loadAll();
    live();
    return api;
  }
  // the page asks for its database the same way it did inside Claude
  window.claude = { use: async name => name === "db" ? (dbPromise || (dbPromise = getDb())) : null };
  window.USUAL_DB_READY = ready;
})();
