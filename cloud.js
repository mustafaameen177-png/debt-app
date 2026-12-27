// ربط البرنامج بسوبابيس. يُحمَّل بعد السكربت الرئيسي.
(() => {
  const sb = window.supabase.createClient(
    "https://gdatcrkcngnbnlzshsak.supabase.co",
    "sb_publishable_xdbrzNSxoN6jQBNt42XFjw_v0brunYL"
  );
  const IMG_KEYS = ["cUniImg", "cResImg", "gUniImg", "gResImg"];
  const BUCKET = "docs";
  const urlToPath = new Map();   // رابط مؤقت -> مسار الصورة
  const saved = new Map();       // id -> آخر نسخة محفوظة
  let uid = null;
  let queue = Promise.resolve(); // حتى ما يتداخل حفظ مع حفظ

  // شاشة دخول الحساب (فوق شاشة الرمز)
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;inset:0;z-index:99999;background:#111;color:#fff;display:flex;align-items:center;justify-content:center";
  box.innerHTML = `<form style="display:flex;flex-direction:column;gap:10px;width:260px">
    <b>دخول المحل</b>
    <input type="email" placeholder="الإيميل" required style="padding:10px">
    <input type="password" placeholder="كلمة المرور" required style="padding:10px">
    <button style="padding:10px">دخول</button>
    <div style="color:#f88"></div></form>`;
  document.body.appendChild(box);
  const form = box.querySelector("form");
  const msg = form.querySelector("div");
  const [email, pass] = form.querySelectorAll("input");

  form.onsubmit = async (e) => {
    e.preventDefault();
    msg.textContent = "لحظة...";
    const { data, error } = await sb.auth.signInWithPassword({ email: email.value, password: pass.value });
    if (error) { msg.textContent = "فشل الدخول: " + error.message; return; }
    await start(data.user);
  };

  const check = ({ data, error }) => { if (error) throw error; return data; };

  async function signedUrl(path) {
    const data = check(await sb.storage.from(BUCKET).createSignedUrl(path, 60 * 60 * 24 * 7));
    urlToPath.set(data.signedUrl, path);
    return data.signedUrl;
  }

  async function start(user) {
    try {
      uid = user.id;

      const settings = check(await sb.from("settings").select("*").maybeSingle());
      authData = settings ? { user: settings.username, pin: settings.pin } : { user: "admin", pin: "0000" };

      const rows = check(await sb.from("debts").select("id,data"));
      saved.clear();
      if (rows.length) {
        debts = [];
        for (const row of rows) {
          const d = row.data;
          saved.set(row.id, JSON.stringify(d));
          for (const k of IMG_KEYS) if (d[k]) d[k] = await signedUrl(d[k]);
          debts.push(d);
        }
        debts.sort((a, b) => Number(b.id) - Number(a.id));
      } else {
        // أول مرة: ننقل البيانات القديمة من هذا المتصفح (بدون المثال التجريبي)
        const old = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
        debts = old.filter(d => d.id !== "demo-1");
        if (debts.length) await save();
      }
      box.style.display = "none";
      render();
    } catch (err) {
      msg.textContent = "خطأ بتحميل البيانات: " + err.message;
    }
  }

  async function pushChanges() {
    const ids = new Set(debts.map(d => d.id));

    for (const d of debts) {
      const copy = { ...d };
      for (const k of IMG_KEYS) {
        const v = d[k];
        if (!v) continue;
        if (v.startsWith("data:")) {
          const blob = await (await fetch(v)).blob();
          const path = `${uid}/${d.id}/${k}-${Date.now()}`;
          check(await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type }));
          d[k] = await signedUrl(path);
          copy[k] = path;
        } else {
          copy[k] = urlToPath.get(v) || v;
        }
      }
      const json = JSON.stringify(copy);
      if (saved.get(d.id) === json) continue;
      check(await sb.from("debts").upsert({ user_id: uid, id: d.id, data: copy }, { onConflict: "user_id,id" }));
      saved.set(d.id, json);
    }

    for (const id of [...saved.keys()]) {
      if (ids.has(id)) continue;
      const old = JSON.parse(saved.get(id));
      check(await sb.from("debts").delete().eq("id", id));
      const paths = IMG_KEYS.map(k => old[k]).filter(Boolean);
      if (paths.length) check(await sb.storage.from(BUCKET).remove(paths));
      saved.delete(id);
    }
  }

  // نستبدل دالة الحفظ القديمة
  save = function () {
    queue = queue.then(pushChanges).catch(err => alert("ما انحفظ: " + err.message));
    return queue;
  };

  // الرمز ينقرا من الذاكرة اللي تعبّت من القاعدة
  getAuth = () => authData;

  document.getElementById("btnUpdateAuth").onclick = async () => {
    const nu = document.getElementById("inpNewUser").value.trim();
    const np = document.getElementById("inpNewPin").value.trim();
    if (!nu || !/^\d{4,8}$/.test(np)) return alert("اكتب اسم المستخدم ورمز من 4 إلى 8 أرقام.");
    const { error } = await sb.from("settings").upsert({ user_id: uid, username: nu, pin: np });
    if (error) return alert("ما انحفظ الرمز: " + error.message);
    authData = { user: nu, pin: np };
    alert("انحفظ الرمز الجديد.");
    document.getElementById("settingsBg").classList.remove("open");
  };

  // إذا الجلسة موجودة ندخل مباشرة
  sb.auth.getSession().then(({ data }) => { if (data.session) start(data.session.user); });
})();
