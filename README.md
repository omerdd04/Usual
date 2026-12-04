# Usual — אפליקציה לטלפון

יומן לקוחות חוזרים, כאפליקציית ווב שמותקנת במסך הבית של האייפון.

## ממה זה בנוי

- `index.html` — האפליקציה. נבנית מהקוד של Usual ב-Claude עם `build.py`, כדי ששתי הגרסאות יישארו זהות.
- `db.js` — שכבת הנתונים: כניסה לחשבון ושמירה ב-Supabase. כל משתמש רואה רק את הנתונים שלו.
- `supabase/schema.sql` — הטבלה וחוקי האבטחה. מריצים פעם אחת.
- `config.js` — הכתובת והמפתח הציבורי של Supabase.
- `manifest.webmanifest`, `sw.js`, `icons/` — מה שהופך את הדף לאפליקציה: אייקון, מסך מלא, פתיחה מהירה.
- `vendor/supabase.js` — הספרייה של Supabase (רישיון MIT, בקובץ `vendor/SUPABASE_LICENSE`).

## הקמה (פעם אחת)

1. **Supabase:** נכנסים ל-supabase.com עם GitHub, ויוצרים פרויקט חדש. אזור: Frankfurt.
2. **SQL Editor:** מדביקים את כל `supabase/schema.sql` ולוחצים Run.
3. **Authentication → Sign In / Providers → Email:** מכבים את "Confirm email", כדי שאפשר יהיה להיכנס מיד.
4. **Project Settings → API:** מעתיקים את `Project URL` ואת המפתח `anon public` אל `config.js`.
5. **GitHub Pages:** ב-repo נכנסים ל-Settings → Pages, בוחרים Deploy from a branch, את הענף `main` ואת התיקייה `/ (root)`.

## התקנה באייפון

1. פותחים את כתובת האתר ב-Safari.
2. לוחצים על כפתור השיתוף ואז "הוסף למסך הבית".
3. נכנסים עם אימייל וסיסמה. בפעם הראשונה בוחרים את קובץ הגיבוי מ-Usual (הגדרות → שמור גיבוי של כל הנתונים).

## עדכון גרסה

```
python3 build.py ../usual/usual_app.html
```

ואחר כך מעלים את המספר `VERSION` ב-`sw.js`, כדי שהטלפון יקבל את הגרסה החדשה.
