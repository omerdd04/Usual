#!/usr/bin/env python3
"""Build the standalone Usual app (index.html) from the Claude artifact source.

The artifact page stays the source of truth for screens and logic. This script
wraps it as an installable phone app: real <head>, app icons and manifest,
login, the Supabase data layer (db.js), a first-run backup restore, and offline caching.

  python3 build.py ../usual/usual_app.html
"""
import sys, re, pathlib

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
STAGING = "--staging" in sys.argv   # build the test copy into staging/ (fake barbers, separate login) instead of the real app
SRC = pathlib.Path(ARGS[0] if ARGS else "../usual/usual_app.html")
HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE/("staging/index.html" if STAGING else "index.html")
s = SRC.read_text(encoding="utf-8")

def swap(old, new, count=1):
    global s
    n = s.count(old)
    assert n == count, f"expected {count} of: {old[:70]!r}, found {n}"
    s = s.replace(old, new)

# 1. drop the artifact-only head bits; the real <head> is written below
swap('<title>Usual</title>\n', '')
swap('<meta name="claude:viewport-fit-sides" content="cover">\n', '')

# 2. file import reads notes with Claude, which only exists inside Claude: hide it in the app for now
s = re.sub(r'\n    <button type="button" class="bigact" data-act="plus-import">.*?</button>', '', s, count=1, flags=re.S)
s = re.sub(r',\n  \["import","ייבוא מקובץ".*?\]\n\];', '\n];', s, count=1, flags=re.S)

# 3. first run on an empty account: offer to restore a backup file instead of the artifact seed
start = s.index('    if(first===0){\n      $("sub").textContent="מעתיק נתונים מהמערכת הקודמת…";')
end = s.index('  }catch(e){ $("sub").textContent=', start)
s = s[:start] + '    if(first===0 && DB.bulk) setTimeout(restoreFlow, 2400);\n' + s[end:]

RESTORE = r'''
// ---------- first run: restore from a backup file (JSON with clients, visits, messages, absences, expenses, settings)
function restoreFlow(){
  openSheet(`
    <div class="sh-head"><div style="flex:1"><h3>החשבון ריק</h3><div class="meta">יש לך קובץ גיבוי של הלקוחות? בחר אותו וכל הנתונים ייכנסו לחשבון.</div></div><button type="button" class="btn ghost sm" data-act="close">אחר כך</button></div>
    <label class="imp-drop"><input id="rs-file" type="file" accept=".json,application/json"><b>בחר קובץ גיבוי</b><span>קובץ JSON שקיבלת</span></label>
    <div id="rs-status" class="meta" aria-live="polite"></div>`);
  $("rs-file").addEventListener("change", async e=>{
    const f = e.target.files[0]; if (!f) return;
    const say = t => { $("rs-status").textContent = t; };
    try{
      const data = JSON.parse(await f.text());
      const cols = ["clients","visits","messages","absences","expenses","sales"].filter(c=>Array.isArray(data[c]));
      if (!cols.length) { say("הקובץ לא נראה כמו גיבוי של Usual."); return; }
      const total = cols.reduce((a,c)=>a+data[c].length,0); let base = 0;
      for (const c of cols){ await DB.bulk(c, data[c], n=>say(`מכניס נתונים… ${base+n} מתוך ${total}`)); base += data[c].length; }
      const st = (data.settings||[]).find(x=>x.id==="main"); if (st){ const {id,...d} = st; await DB.collection("settings").doc("main").set(d); }
      closeSheet(); toast(`נכנסו ${total} רשומות`);
    }catch(err){ say("לא הצלחתי לקרוא את הקובץ. נסה שוב."); }
  });
}
document.addEventListener("click", e=>{ if (e.target.id==="signOut" && DB && DB.signOut) DB.signOut(); });
// ---------- any time: load a data file prepared by Claude (notes photos -> clients and visits). Adds or updates by id, never deletes.
function importFileFlow(){
  openSheet(`
    <div class="sh-head"><div style="flex:1"><h3>טעינת קובץ נתונים</h3><div class="meta">קובץ שקיבלת מ-Claude אחרי ששלחת לו צילום של הפתקים. הלקוחות והביקורים נכנסים לחשבון. שום דבר לא נמחק.</div></div><button type="button" class="btn ghost sm" data-act="close">סגור</button></div>
    <label class="imp-drop"><input id="if-file" type="file" accept=".json,application/json"><b>בחר קובץ</b><span>קובץ JSON שקיבלת</span></label>
    <div id="if-status" class="meta" aria-live="polite"></div>`);
  $("if-file").addEventListener("change", async e=>{
    const f = e.target.files[0]; if (!f) return;
    const say = t => { $("if-status").textContent = t; };
    try{
      const data = JSON.parse(await f.text());
      const cols = ["clients","visits","absences","expenses","sales"].filter(c=>Array.isArray(data[c]));
      if (!cols.length) { say("הקובץ לא נראה כמו קובץ נתונים של Usual."); return; }
      const total = cols.reduce((a,c)=>a+data[c].length,0); let base = 0;
      for (const c of cols){ await DB.bulk(c, data[c], n=>say(`מכניס… ${base+n} מתוך ${total}`)); base += data[c].length; }
      if (data.settingsPatch && typeof data.settingsPatch==="object"){ S = {...S, ...data.settingsPatch}; const keep = {...S}; Object.keys(keep).forEach(k=>{ if (typeof keep[k]==="function") delete keep[k]; }); await DB.collection("settings").doc("main").set(keep); }
      closeSheet(); toast(`נכנסו ${total} רשומות`);
    }catch(err){ say("לא הצלחתי לקרוא את הקובץ. נסה שוב."); }
  });
}
window.importFileFlow = importFileFlow;
const APP_VERSION = "__APP_VERSION__";
if ("serviceWorker" in navigator) window.addEventListener("load", ()=>navigator.serviceWorker.register("sw.js", {updateViaCache:"none"}).catch(()=>{}));
// the home-screen app stays open in the background, so look for a new release whenever it comes back to the screen
async function checkUpdate(){
  try{
    const t = await (await fetch("sw.js?v="+Date.now(), {cache:"no-store"})).text();
    const m = t.match(/VERSION = "([^"]+)"/);
    if (m && m[1]!==APP_VERSION && !sessionStorage.getItem("upd-"+m[1])){
      sessionStorage.setItem("upd-"+m[1], "1");
      const r = await navigator.serviceWorker?.getRegistration(); if (r) await r.update().catch(()=>{});
      location.reload();
    }
  }catch(e){}
}
document.addEventListener("visibilitychange", ()=>{ if (document.visibilityState==="visible") checkUpdate(); });
window.addEventListener("load", ()=>setTimeout(checkUpdate, 1500));
'''
import re as _re
_ver = _re.search(r'VERSION = "([^"]+)"', (HERE/("staging/sw.js" if STAGING else "sw.js")).read_text()).group(1)
RESTORE = RESTORE.replace('__APP_VERSION__', _ver)
j = s.rindex('</script>')
s = s[:j] + RESTORE + s[j:]

# 4. sign-out at the bottom of settings
swap('<button type="button" class="btn ghost" id="backupBtn" style="justify-self:start">שמור גיבוי של כל הנתונים</button>', '<button type="button" class="btn ghost" id="backupBtn" style="justify-self:start">שמור גיבוי של כל הנתונים</button>\n    <button type="button" class="btn ghost" id="signOut" style="justify-self:start">התנתק מהחשבון</button>')

HEAD = '''<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Usual</title>
<meta name="theme-color" content="#1A120F">
<meta name="description" content="יומן לקוחות חוזרים">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" type="image/png" sizes="192x192" href="icons/icon-192.png">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Usual">
<style>:root{color-scheme:dark;box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}html{scroll-padding-top:env(safe-area-inset-top,0px);background:#1A120F}body{margin:0;padding:0;font:14px -apple-system,BlinkMacSystemFont,sans-serif;background:#1A120F;color:#F3F1EE}img{max-width:100%}[hidden]:not([hidden=until-found i]){display:none!important}</style>
</head>
<body>
'''

LOGIN = '''
<div id="login" hidden dir="rtl"><style>
#login{position:fixed;inset:0;z-index:10000;background:#1A120F;color:#F3F1EE;display:grid;place-items:center;padding:24px max(20px,env(safe-area-inset-right,0px)) 24px max(20px,env(safe-area-inset-left,0px));font-family:"IBM Plex Sans Hebrew",system-ui,sans-serif}
#login .lg{width:min(360px,100%);display:grid;gap:14px;justify-items:stretch}
#login svg{width:72px;height:72px;justify-self:center}
#login h1{margin:0 0 6px;text-align:center;font:700 34px/1 "Familjen Grotesk",system-ui,sans-serif;letter-spacing:-.02em}
#login label{display:grid;gap:6px;font-size:14px;color:#B9AEA6}
#login input{font:inherit;font-size:16px;color:#F3F1EE;background:#241914;border:1px solid #33251E;border-radius:14px;padding:13px 14px;direction:ltr;text-align:left}
#login input:focus{outline:2px solid #8CCBEA;outline-offset:1px}
#login button{font:inherit;font-weight:600;font-size:16px;border:0;border-radius:14px;padding:14px;cursor:pointer}
#lg-go{background:#8CCBEA;color:#14100E}
#lg-go:disabled{opacity:.6}
#lg-switch{background:none;color:#B9AEA6;text-decoration:underline;padding:6px}
#lg-forgot{background:none;color:#8CCBEA;padding:4px;font-weight:500;font-size:15px}
#login label[hidden],#login button[hidden]{display:none}
#lg-msg.ok{color:#9AD8B0}
#lg-msg{min-height:1.4em;font-size:14px;color:#F6A893;text-align:center;margin:0}
</style><form class="lg" id="lg-form" novalidate>
  <svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#2A1D17"/><path d="M19 16v18a13 13 0 0 0 26 0V16" fill="none" stroke="#8CCBEA" stroke-width="8" stroke-linecap="round"/></svg>
  <h1>usual</h1>
  <label>אימייל<input name="email" type="email" autocomplete="email" inputmode="email" required></label>
  <label><span id="lg-pwl">סיסמה</span><input name="password" type="password" autocomplete="current-password" minlength="6" required></label>
  <button type="submit" id="lg-go">כניסה</button>
  <p id="lg-msg" aria-live="polite"></p>
  <button type="button" id="lg-forgot">שכחתי סיסמה</button>
  <button type="button" id="lg-switch">אין לך חשבון? יצירת חשבון</button>
</form></div>
<script src="vendor/supabase.js"></script>
<script src="config.js"></script>
<script src="db.js"></script>
'''

# login + data layer go right before the app's main script
k = s.index('<script>\nconst DAY')  if '<script>\nconst DAY' in s else s.index('<script>')
s = s[:k] + LOGIN + s[k:]

if STAGING:
    # same app, one folder down: shared files come from the parent folder, the login is kept apart from the real app
    s = s.replace('<script src="vendor/supabase.js"></script>', '<script src="../vendor/supabase.js"></script>')
    s = s.replace('<script src="db.js"></script>', '<script src="../db.js"></script>')
    HEAD = HEAD.replace('<title>Usual</title>', '<title>Usual בדיקות</title>').replace('href="icons/', 'href="../icons/').replace('content="Usual">', 'content="Usual בדיקות">')
    BANNER = """<div id="stg-banner" style="position:fixed;top:0;left:0;right:0;z-index:20000;background:#E8590C;color:#fff;font:700 12px/1.2 system-ui,sans-serif;text-align:center;padding:calc(env(safe-area-inset-top,0px) + 3px) 8px 3px;pointer-events:none">סביבת בדיקות · ספרים מזויפים · <span id="stg-who"></span></div>
<script>try{const a=JSON.parse(localStorage.getItem("usual-staging-auth")||"null");document.getElementById("stg-who").textContent=a&&a.user&&a.user.email?a.user.email:"לא מחובר";}catch(e){}</script>
"""
    s = BANNER + s
    STG = r'''
// staging only: never let the real account work here, and offer fake data on an empty account
setTimeout(()=>{ try{ if (ALL.length>150) openSheet(`<div class="sh-head"><div style="flex:1"><h3>זה נראה כמו החשבון האמיתי</h3><div class="meta">בסביבת הבדיקות עובדים רק עם חשבון בדיקה. התנתק והיכנס עם אימייל הבדיקה.</div></div></div><button type="button" class="btn" id="signOut">התנתק</button>`); }catch(e){} }, 6000);
document.addEventListener("click", async e=>{
  if (e.target.id!=="stg-load") return;
  const say = t => { const el = $("rs-status"); if (el) el.textContent = t; };
  try{
    const data = await (await fetch("test-data.json", {cache:"no-store"})).json();
    const cols = ["clients","visits","absences","messages"].filter(c=>Array.isArray(data[c]));
    const total = cols.reduce((a,c)=>a+data[c].length,0); let base = 0;
    for (const c of cols){ await DB.bulk(c, data[c], n=>say(`מכניס נתוני בדיקה… ${base+n} מתוך ${total}`)); base += data[c].length; }
    for (const st of (data.settings||[])){ const {id,...d} = st; await DB.collection("settings").doc(id).set(d); }
    closeSheet(); toast(`נכנסו ${total} רשומות בדיקה`); setTimeout(()=>location.reload(), 900);
  }catch(err){ say("טעינת נתוני הבדיקה נכשלה."); }
});
'''
    s = s.replace('<label class="imp-drop"><input id="rs-file"', '<button type="button" class="btn" id="stg-load" style="margin-bottom:10px">טען נתוני בדיקה (60 לקוחות מזויפים)</button>\n    <label class="imp-drop"><input id="rs-file"', 1)
    j2 = s.rindex('</script>'); s = s[:j2] + STG + s[j2:]
    s = s.replace('<script src="config.js"></script>', '<script src="config.js"></script>')
OUT.write_text(HEAD + s + '\n</body>\n</html>\n', encoding="utf-8")
print("wrote", OUT, len(HEAD + s), "chars")
