// Usual: data layer for the standalone app.
// Gives the page the same small API it had inside Claude (collection().doc().set/update/delete,
// onSnapshot, where().get()), backed by one Supabase table, one row per document, per user.
(function(){
  const CFG = window.USUAL_CONFIG || {};
  const ready = CFG.supabaseUrl && CFG.supabaseKey && !/YOUR_/.test(CFG.supabaseUrl + CFG.supabaseKey);
  const sb = ready ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } }) : null;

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
      const { data, error } = await sb.from("docs").select("col,id,data").eq("user_id", uid).range(from, from + page - 1);
      if (error) throw error;
      for (const r of data) col(r.col).set(r.id, r.data || {});
      if (data.length < page) break;
    }
  }
  function live(){
    sb.channel("docs-" + uid)
      .on("postgres_changes", { event: "*", schema: "public", table: "docs", filter: "user_id=eq." + uid }, p => {
        const r = p.new && p.new.col ? p.new : p.old;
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
  function loginScreen(){
    return new Promise(resolve => {
      const box = document.getElementById("login");
      box.hidden = false;
      const sp = document.getElementById("splash"); if (sp) sp.remove();
      const f = document.getElementById("lg-form"), msg = document.getElementById("lg-msg"), btn = document.getElementById("lg-go"), sw = document.getElementById("lg-switch");
      let mode = "in";
      const setMode = m => { mode = m; btn.textContent = m === "in" ? "כניסה" : "יצירת חשבון"; sw.textContent = m === "in" ? "אין לך חשבון? יצירת חשבון" : "יש לך חשבון? כניסה"; msg.textContent = ""; };
      sw.addEventListener("click", () => setMode(mode === "in" ? "up" : "in"));
      f.addEventListener("submit", async e => {
        e.preventDefault();
        const email = f.email.value.trim(), password = f.password.value;
        if (!email || password.length < 6){ msg.textContent = "כתוב אימייל וסיסמה של 6 תווים לפחות."; return; }
        btn.disabled = true; msg.textContent = mode === "in" ? "נכנס…" : "יוצר חשבון…";
        const r = mode === "in" ? await sb.auth.signInWithPassword({ email, password }) : await sb.auth.signUp({ email, password });
        btn.disabled = false;
        if (r.error){ msg.textContent = /Invalid login/i.test(r.error.message) ? "האימייל או הסיסמה לא נכונים." : /already registered/i.test(r.error.message) ? "כבר יש חשבון עם האימייל הזה. עבור לכניסה." : "לא הצלחתי: " + r.error.message; return; }
        if (!r.data.session){ msg.textContent = "שלחנו לך אימייל לאישור. אשר אותו וחזור לכאן כדי להיכנס."; setMode("in"); return; }
        box.hidden = true; resolve(r.data.session);
      });
    });
  }

  let dbPromise = null;
  async function getDb(){
    if (!sb) return null;
    let { data: { session } } = await sb.auth.getSession();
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
