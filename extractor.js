// extractor.js — 在ページのデータ抽出（standalone / 都度注入）。
// Shadow DOM でパネルを描画。パターン抽出 / テーブル抽出 / クリック抽出。
// 無料は件数上限・単一列・コピーのみ。Pro は無制限・複数列・CSV/JSON書き出し。

(function () {
  "use strict";
  if (window.__chuushutsuLens) return;

  const FREE_ROWS = 50;
  const state = {
    active: false, pro: false, host: null, shadow: null, panel: null,
    results: null, hi: null, pickMode: false, columns: [],
    recordMode: "off", records: [], recSig: "", fields: [], srcUrl: false
  };
  window.__chuushutsuLens = state;

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "CL_ACTIVATE") activate();
    else if (msg?.type === "CL_DEACTIVATE") deactivate();
  });

  // ---- ユーティリティ -----------------------------------------------------
  const uniq = (arr) => [...new Set(arr)];
  const matchAll = (text, re) => (text.match(re) || []);
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  // 表示上省略されたテキスト（…）は title 属性の全文があればそちらを使う
  function textOf(elm) {
    const t = clean(elm.innerText);
    if (/(…|\.\.\.)$/.test(t)) {
      const withTitle = elm.closest("[title]") || elm.querySelector("[title]");
      const full = withTitle && clean(withTitle.getAttribute("title"));
      if (full && full.length > t.length) return full;
    }
    return t;
  }

  // キーワード抽出用: 日本語分かち書き（ブラウザ標準 Intl.Segmenter）とストップワード
  const HAS_SEG = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function";
  const _wordSeg = HAS_SEG ? new Intl.Segmenter("ja", { granularity: "word" }) : null;
  const STOPWORDS = new Set([
    "これ", "それ", "あれ", "この", "その", "あの", "こと", "もの", "ため", "よう", "など",
    "です", "ます", "でし", "まし", "した", "して", "する", "ある", "いる", "なる", "れる",
    "ない", "から", "まで", "より", "ので", "けど", "また", "および",
    "the", "and", "for", "you", "your", "with", "that", "this", "are", "was", "have", "from",
    "http", "https", "www", "com", "not", "但し", "当", "際", "等"
  ]);
  function tokenize(text) {
    if (_wordSeg) {
      return Array.from(_wordSeg.segment(text)).filter((s) => s.isWordLike).map((s) => s.segment);
    }
    return text.split(/[^A-Za-z0-9぀-ヿ一-鿿]+/);
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        const okc = document.execCommand("copy"); ta.remove(); return okc;
      } catch (e2) { return false; }
    }
  }

  function csvEscape(v) {
    const s = String(v == null ? "" : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(rows) {
    return rows.map((r) => r.map(csvEscape).join(",")).join("\r\n");
  }
  function downloadFile(name, content, mime) {
    const blob = new Blob(["﻿" + content], { type: mime + ";charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  async function checkPro() {
    try {
      const res = await chrome.runtime.sendMessage({ type: "IS_PRO" });
      state.pro = !!(res && res.ok && res.data.pro);
    } catch (e) { state.pro = false; }
    if (state._proTag) state._proTag.textContent = state.pro ? "Pro" : "無料";
    return state.pro;
  }
  function requestUpgrade() {
    chrome.runtime.sendMessage({ type: "OPEN_UPGRADE" });
    toast("決済ページを開きます（未接続なら準備中）");
  }

  // ---- UI -----------------------------------------------------------------
  const STYLES = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: system-ui, sans-serif; }
    .wrap { position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; }
    .hi { position: fixed; pointer-events: none; border: 2px solid #16a34a; background: rgba(22,163,74,.12); border-radius: 3px; display: none; }
    .panel { position: fixed; top: 12px; right: 12px; width: 300px; max-height: 82vh; overflow: auto;
      pointer-events: auto; background: #1b1b1e; color: #ececf1; border: 1px solid #3a3a42;
      border-radius: 10px; box-shadow: 0 8px 28px rgba(0,0,0,.45); font-size: 12px; }
    .phead { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-bottom: 1px solid #3a3a42; position: sticky; top: 0; background: #1b1b1e; }
    .phead b { flex: 1; font-size: 13px; }
    .ptag { font-size: 9px; font-weight: 700; padding: 1px 6px; border-radius: 4px; background: #16a34a; color: #05210f; }
    .pbody { padding: 8px 10px; }
    .btns { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; }
    button.b { padding: 6px 8px; border: 1px solid #3a3a42; background: #26262b; color: #ececf1; border-radius: 7px; cursor: pointer; font-size: 12px; }
    button.b:hover { border-color: #16a34a; }
    button.b.primary { background: #16a34a; color: #fff; border-color: #16a34a; }
    button.b.on { background: #16a34a; color: #fff; border-color: #16a34a; }
    button.b.close { margin-left: auto; }
    .hint { color: #9aa0aa; font-size: 11px; margin: 0 0 6px; }
    .row { display: flex; align-items: center; gap: 6px; padding: 4px 0; border-bottom: 1px dashed #3a3a42; }
    .row .lbl { flex: 1; }
    .cnt { color: #9aa0aa; }
    .list { max-height: 120px; overflow: auto; background: #26262b; border-radius: 6px; padding: 6px; margin: 4px 0; white-space: pre-wrap; word-break: break-all; }
    table.prev { width: 100%; border-collapse: collapse; margin: 6px 0; }
    table.prev td { border: 1px solid #3a3a42; padding: 2px 4px; max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .exp { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
    .note { color: #9aa0aa; margin-top: 6px; }
    .toast { position: fixed; bottom: 16px; left: 50%; transform: translateX(-50%); background: #16a34a; color: #fff;
      padding: 8px 14px; border-radius: 8px; font-size: 13px; pointer-events: none; opacity: 0; transition: opacity .15s; z-index: 2147483647; }
    .toast.show { opacity: 1; }
  `;

  function mkBtn(label, cls, onClick) {
    const b = document.createElement("button");
    b.className = "b" + (cls ? " " + cls : "");
    b.textContent = label;
    b.addEventListener("click", onClick);
    return b;
  }
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function ensureUI() {
    if (state.host) return;
    const host = el("div");
    host.setAttribute("data-chuushutsu-lens", "");
    const shadow = host.attachShadow({ mode: "open" });
    const style = el("style"); style.textContent = STYLES; shadow.appendChild(style);

    const wrap = el("div", "wrap");
    const hi = el("div", "hi"); wrap.appendChild(hi);
    const panel = el("div", "panel");
    buildPanel(panel);
    wrap.appendChild(panel);
    const toastEl = el("div", "toast"); wrap.appendChild(toastEl);
    shadow.appendChild(wrap);
    document.documentElement.appendChild(host);

    Object.assign(state, { host, shadow, panel, hi, _toast: toastEl });
  }

  function buildPanel(panel) {
    const head = el("div", "phead");
    head.appendChild(el("b", null, "🧲 抽出レンズ"));
    const tag = el("span", "ptag", "無料"); state._proTag = tag; head.appendChild(tag);
    panel.appendChild(head);

    const body = el("div", "pbody");
    body.appendChild(el("p", "hint", "抽出方法を選んでください。終了は Esc。"));
    const btns = el("div", "btns");
    btns.appendChild(mkBtn("レコード抽出", "primary", startRecordMode));
    btns.appendChild(mkBtn("パターン抽出", "", runPatterns));
    btns.appendChild(mkBtn("キーワード抽出", "", extractKeywords));
    btns.appendChild(mkBtn("テーブル抽出", "", listTables));
    state._pickBtn = mkBtn("クリック抽出", "", togglePick);
    btns.appendChild(state._pickBtn);
    btns.appendChild(mkBtn("終了", "close", deactivate));
    body.appendChild(btns);

    const results = el("div", "results"); state.results = results;
    body.appendChild(results);
    panel.appendChild(body);
  }

  function toast(msg) {
    const t = state._toast; if (!t) return;
    t.textContent = msg; t.classList.add("show");
    clearTimeout(state._tt); state._tt = setTimeout(() => t.classList.remove("show"), 1500);
  }

  // 無料の件数制限を適用（配列を FREE_ROWS 件に切り詰め、超過を通知）
  function capRows(arr) {
    if (state.pro || arr.length <= FREE_ROWS) return { rows: arr, capped: false };
    return { rows: arr.slice(0, FREE_ROWS), capped: true };
  }

  // 行データ用のエクスポートUI（CSVコピー=無料 / DL・JSON=Pro）
  function exportUI(getRows) {
    const box = el("div", "exp");
    box.appendChild(mkBtn("CSVコピー", "primary", async () => {
      const { rows, capped } = capRows(getRows());
      const okc = await copyText(toCSV(rows));
      toast(okc ? (capped ? `先頭${FREE_ROWS}件をコピー（全件はPro）` : "CSVをコピーしました") : "コピー失敗");
    }));
    box.appendChild(mkBtn("CSVダウンロード", "", () => {
      if (!state.pro) { requestUpgrade(); return; }
      downloadFile("extract.csv", toCSV(getRows()), "text/csv");
      toast("CSVをダウンロードしました");
    }));
    box.appendChild(mkBtn("JSONコピー", "", async () => {
      if (!state.pro) { requestUpgrade(); return; }
      const okc = await copyText(JSON.stringify(getRows()));
      toast(okc ? "JSONをコピーしました" : "コピー失敗");
    }));
    if (!state.pro) box.appendChild(el("div", "note", "ダウンロード/JSON/全件はProで。"));
    return box;
  }

  // ---- パターン抽出 -------------------------------------------------------
  async function runPatterns() {
    resetModes();
    await checkPro();
    const text = document.body.innerText || "";
    const hrefs = [...document.querySelectorAll("a[href]")].map((a) => a.href);
    const groups = {
      "メール": uniq(matchAll(text, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)),
      // 日付等の誤検出を避け、ハイフン/括弧区切り or 連続10〜11桁のみ（前後の数字境界付き）
      "電話": uniq(matchAll(text, /(?<!\d)0\d{1,3}-\d{1,4}-\d{3,4}(?!\d)|(?<!\d)[（(]0\d{1,3}[）)]\d{1,4}-?\d{3,4}(?!\d)|(?<!\d)0\d{1,3}[（(]\d{1,4}[）)]\d{3,4}(?!\d)|(?<!\d)0[5-9]0\d{8}(?!\d)|(?<!\d)0\d{9,10}(?!\d)/g).map(clean)),
      "URL": uniq([...hrefs, ...matchAll(text, /https?:\/\/[^\s"'<>）]+/g)]),
      "価格": uniq(matchAll(text, /[¥￥$£€]\s?[\d,]+(?:\.\d+)?|\d{1,3}(?:,\d{3})+\s?円|\d+\s?円/g).map(clean)),
      "日付": uniq(matchAll(text, /\d{4}\s?[-/年]\s?\d{1,2}\s?[-/月]\s?\d{1,2}\s?日?/g).map(clean))
    };

    const res = state.results; res.textContent = "";
    let any = false;
    for (const [name, vals] of Object.entries(groups)) {
      if (vals.length === 0) continue;
      any = true;
      const row = el("div", "row");
      row.appendChild(el("span", "lbl", `${name} `));
      row.appendChild(el("span", "cnt", `${vals.length}件`));
      row.appendChild(mkBtn("コピー", "primary", async () => {
        const { rows, capped } = capRows(vals);
        const okc = await copyText(rows.join("\n"));
        toast(okc ? (capped ? `先頭${FREE_ROWS}件をコピー（全件はPro）` : `${name}をコピー`) : "コピー失敗");
      }));
      res.appendChild(row);
      const list = el("div", "list", vals.slice(0, 200).join("\n"));
      res.appendChild(list);
    }
    if (!any) res.appendChild(el("p", "hint", "該当するデータが見つかりませんでした。"));
    else if (!state.pro) res.appendChild(el("div", "note", `無料はコピー${FREE_ROWS}件まで。全件・CSV/JSONはProで。`));
  }

  // ---- キーワード抽出 -----------------------------------------------------
  async function extractKeywords() {
    resetModes();
    await checkPro();
    const text = document.body.innerText || "";
    const freq = new Map();
    for (const raw of tokenize(text)) {
      const w = raw.trim();
      if (w.length < 2) continue;
      if (/^\d+$/.test(w)) continue;              // 数値のみ除外
      if (STOPWORDS.has(w) || STOPWORDS.has(w.toLowerCase())) continue;
      freq.set(w, (freq.get(w) || 0) + 1);
    }
    const sorted = [...freq.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]);

    const res = state.results; res.textContent = "";
    if (sorted.length === 0) { res.appendChild(el("p", "hint", "キーワードを抽出できませんでした。")); return; }
    res.appendChild(el("p", "hint", `頻出キーワード ${sorted.length}語（出現2回以上）`));
    res.appendChild(el("div", "list", sorted.slice(0, 200).map(([w, c]) => `${w}  (${c})`).join("\n")));

    const rows = [["キーワード", "出現数"], ...sorted.map(([w, c]) => [w, c])];
    res.appendChild(exportUI(() => rows));
    if (!state.pro) res.appendChild(el("div", "note", `無料はコピー${FREE_ROWS}件まで。全件・CSV/JSONはProで。`));
  }

  // ---- テーブル抽出 -------------------------------------------------------
  function parseTable(table) {
    const rows = [];
    for (const tr of table.rows) {
      rows.push([...tr.cells].map((c) => clean(c.innerText)));
    }
    return rows;
  }
  async function listTables() {
    resetModes();
    await checkPro();
    const tables = [...document.querySelectorAll("table")].filter((t) => t.rows && t.rows.length >= 2);
    const res = state.results; res.textContent = "";
    if (tables.length === 0) { res.appendChild(el("p", "hint", "表(table要素)が見つかりませんでした。")); return; }
    res.appendChild(el("p", "hint", `${tables.length}個の表を検出`));
    tables.forEach((t, i) => {
      const rows = t.rows.length, cols = t.rows[0] ? t.rows[0].cells.length : 0;
      const row = el("div", "row");
      row.appendChild(el("span", "lbl", `表 ${i + 1}: ${rows}行 × ${cols}列`));
      row.appendChild(mkBtn("選択", "primary", () => showTable(t)));
      res.appendChild(row);
    });
  }
  function showTable(table) {
    const data = parseTable(table);
    const res = state.results; res.textContent = "";
    res.appendChild(el("p", "hint", `${data.length}行 × ${data[0] ? data[0].length : 0}列`));
    res.appendChild(previewTable(data));
    res.appendChild(exportUI(() => data));
    res.appendChild(mkBtn("← 表一覧に戻る", "", listTables)).style.marginTop = "6px";
  }
  function previewTable(rows) {
    const t = el("table", "prev");
    rows.slice(0, 8).forEach((r) => {
      const tr = el("tr");
      r.slice(0, 6).forEach((c) => tr.appendChild(el("td", null, c)));
      t.appendChild(tr);
    });
    return t;
  }

  // ---- クリック抽出 -------------------------------------------------------
  const cssEsc = (c) => (typeof CSS !== "undefined" && CSS.escape) ? CSS.escape(c) : c;
  // Chrome自動翻訳はテキストを <font> で包むため、クリック要素が font なら実要素まで遡る
  function unwrapTranslated(elm) {
    let e = elm;
    while (e && e.tagName === "FONT" && e.parentElement) e = e.parentElement;
    return e || elm;
  }
  function signatureOf(elm) {
    const tag = elm.tagName.toLowerCase();
    const sels = Array.from(elm.classList).map((c) => {
      if (!c) return null;
      if (!/\d/.test(c)) return "." + cssEsc(c);
      // CSSモジュールの "name--hash" 形式は数字入りでも前方一致で使う
      const m = c.match(/^([A-Za-z_][A-Za-z_-]*?)--/);
      return m ? '[class*="' + m[1] + '--"]' : null;
    }).filter(Boolean).slice(0, 3);
    return tag + sels.join("");
  }
  // 裸タグだけのセレクタ（例: "a"）は無関係な要素も拾うため、クラス/属性の
  // 識別情報を持つ祖先が現れるまで親を前置して絞り込む（例: "h3 > a" →
  // "article.product_pod > h3 > a"）。verifyEl 指定時は「root からの最初の
  // 一致がその要素になる」ことも確認する（レコード内の項目選択用）。
  function buildSelector(elm, root, verifyEl) {
    let sel = signatureOf(elm), node = elm;
    for (let i = 0; i < 5; i++) {
      const headHasInfo = /[.\[]/.test(sel.split(" > ")[0]);
      let firstHit = null;
      try { firstHit = root.querySelector(sel); } catch (e) { /* noop */ }
      if (headHasInfo && (!verifyEl || firstHit === verifyEl)) break;
      node = node.parentElement;
      if (!node || node === root || node === document.body || node === document.documentElement) break;
      sel = signatureOf(node) + " > " + sel;
    }
    return sel;
  }

  function collectColumn(elm) {
    const sig = buildSelector(elm, document, null);
    let nodes = [];
    try { nodes = [...document.querySelectorAll(sig)]; } catch (e) { nodes = []; }
    if (nodes.length < 2) nodes = [elm]; // 同種が見つからなければ単体
    const values = nodes.map((n) => textOf(n)).filter(Boolean);
    return { name: sig, values: uniq(values) };
  }

  function togglePick() {
    if (state.pickMode) exitPick();
    else enterPick();
  }
  function enterPick() {
    state.recordMode = "off";
    state.pickMode = true;
    state._pickBtn.classList.add("on");
    state._pickBtn.textContent = "クリック抽出中…";
    state.results.textContent = "";
    state.results.appendChild(el("p", "hint", "抽出したい要素をクリック。同種の要素をまとめて1列にします。"));
    toast("クリック抽出: 要素を選んでください");
  }
  function exitPick() {
    if (!state.pickMode) return;
    state.pickMode = false;
    if (state._pickBtn) { state._pickBtn.classList.remove("on"); state._pickBtn.textContent = "クリック抽出"; }
    if (state.hi) state.hi.style.display = "none";
  }
  // すべての選択モードを解除（別機能ボタンを押したとき）
  function resetModes() {
    exitPick();
    state.recordMode = "off";
    if (state.hi) state.hi.style.display = "none";
  }

  function renderColumns() {
    const res = state.results; res.textContent = "";
    const cols = state.columns;
    res.appendChild(el("p", "hint", `列: ${cols.length}（クリックで列を追加）`));
    // 列名の行 + zip した行を作る
    const header = cols.map((c) => c.name);
    const maxLen = Math.max(0, ...cols.map((c) => c.values.length));
    const rows = [header];
    for (let i = 0; i < maxLen; i++) rows.push(cols.map((c) => c.values[i] || ""));
    res.appendChild(previewTable(rows));
    res.appendChild(exportUI(() => rows));
    const tools = el("div", "exp");
    tools.appendChild(mkBtn("列をクリア", "", () => { state.columns = []; renderColumns(); }));
    tools.appendChild(mkBtn(state.pickMode ? "追加中…" : "＋列を追加", state.pickMode ? "on" : "", () => { if (!state.pickMode) enterPick(); }));
    res.appendChild(tools);
  }

  // ---- レコード抽出（1件=1行で整列） -------------------------------------
  function startRecordMode() {
    exitPick();
    state.recordMode = "container";
    state.records = [];
    state.fields = [];
    const res = state.results; res.textContent = "";
    res.appendChild(el("p", "hint", "STEP1: 繰り返しの「1件」（商品カード / 会社の行など）をクリックしてください。"));
    toast("レコード抽出: 1件をクリック");
  }

  // クリック要素の祖先を body まで走査し、同種の兄弟が3つ以上ある階層のうち
  // スコア最大の階層＝1レコードとして検出。
  // ・最初に見つかった階層で止めると、カード内部のセクション群を誤検出する
  // ・素の div/span シグネチャはレイアウト用の無関係な要素も拾うため重みを下げる
  function detectRecords(startEl) {
    let node = startEl, best = null, bestScore = 0;
    while (node && node.parentElement && node !== document.body) {
      const parent = node.parentElement;
      const sig = signatureOf(node);
      let sibs = [];
      try {
        sibs = Array.from(parent.children).filter((c) => { try { return c.matches(sig); } catch (e) { return false; } });
      } catch (e) { sibs = []; }
      if (sibs.length >= 3) {
        const score = sibs.length * ((sig === "div" || sig === "span") ? 0.2 : 1);
        if (score > bestScore) { best = { records: sibs, sig }; bestScore = score; }
      }
      node = parent;
    }
    return best;
  }

  function onRecordContainerClick(elm) {
    const det = detectRecords(elm);
    if (!det) { toast("繰り返し要素を検出できませんでした。別の箇所を試してください"); return; }
    state.records = det.records;
    state.recSig = det.sig;
    state.recordMode = "fields";
    renderRecordFields();
    toast(`${det.records.length}件を検出。項目をクリック`);
  }

  function onRecordFieldClick(f) {
    const rec = state.records.find((r) => r === f || r.contains(f));
    if (!rec) { toast("検出したレコードの中の項目をクリックしてください"); return; }
    const sel = buildSelector(f, rec, f);
    if (state.fields.some((x) => x.sel === sel)) { toast("この項目は追加済みです"); return; }
    state.fields.push({ sel });
    renderRecordFields();
    toast(`項目を追加（${state.fields.length}）`);
  }

  function shortLabel(sel, i) { return sel.length > 20 ? "列" + (i + 1) : sel; }

  // レコード×項目を1件=1行のテーブル（先頭は見出し行）に組み立てる
  function buildRecordRows() {
    const fields = state.fields;
    const header = fields.map((f, i) => shortLabel(f.sel, i));
    if (state.srcUrl) header.push("URL");
    const rows = [header];
    for (const rec of state.records) {
      const row = fields.map((f) => {
        try { const e = rec.querySelector(f.sel); return e ? textOf(e) : ""; }
        catch (err) { return ""; }
      });
      if (state.srcUrl) {
        const a = rec.querySelector("a[href]");
        row.push(a ? a.href : location.href);
      }
      rows.push(row);
    }
    return rows;
  }

  function renderRecordFields() {
    const res = state.results; res.textContent = "";
    res.appendChild(el("p", "hint",
      `レコード ${state.records.length}件 / 項目 ${state.fields.length}。STEP2: 各レコード内で取り出す項目をクリック（複数可）。`));

    if (state.fields.length) {
      const rows = buildRecordRows();
      res.appendChild(previewTable(rows.slice(0, state.pro ? 9 : 6)));
    }

    const tools = el("div", "exp");
    tools.appendChild(mkBtn((state.srcUrl ? "☑" : "☐") + " ソースURL列", state.srcUrl ? "on" : "",
      () => { state.srcUrl = !state.srcUrl; renderRecordFields(); }));
    tools.appendChild(mkBtn("レコードを選び直す", "", startRecordMode));
    tools.appendChild(mkBtn("項目クリア", "", () => { state.fields = []; renderRecordFields(); }));
    res.appendChild(tools);

    if (!state.fields.length) return;
    if (state.pro) {
      res.appendChild(exportUI(() => buildRecordRows()));
    } else {
      res.appendChild(el("div", "note",
        `先頭${Math.min(5, state.records.length)}件のプレビューのみ。全${state.records.length}件のCSV/JSON書き出しはProです。`));
      const up = mkBtn("Proにアップグレード", "primary", requestUpgrade);
      up.style.marginTop = "6px";
      res.appendChild(up);
    }
  }

  // ---- ホバー / クリック --------------------------------------------------
  function elementUnder(x, y) {
    const e = document.elementFromPoint(x, y);
    if (!e || e === state.host) return null;
    return unwrapTranslated(e);
  }
  function onMove(e) {
    if (!state.active || (!state.pickMode && state.recordMode === "off")) { if (state.hi) state.hi.style.display = "none"; return; }
    const elm = elementUnder(e.clientX, e.clientY);
    if (!elm) { state.hi.style.display = "none"; return; }
    const r = elm.getBoundingClientRect();
    const hi = state.hi;
    hi.style.display = "block";
    hi.style.left = r.left + "px"; hi.style.top = r.top + "px";
    hi.style.width = r.width + "px"; hi.style.height = r.height + "px";
  }
  async function onClick(e) {
    if (!state.active) return;

    // レコード抽出モード
    if (state.recordMode !== "off") {
      const elm = elementUnder(e.clientX, e.clientY);
      if (!elm) return; // パネル操作はスルー
      e.preventDefault(); e.stopPropagation();
      await checkPro();
      if (state.recordMode === "container") onRecordContainerClick(elm);
      else onRecordFieldClick(elm);
      return;
    }

    // 単一列クリック抽出モード
    if (!state.pickMode) return;
    const elm = elementUnder(e.clientX, e.clientY);
    if (!elm) return;
    e.preventDefault(); e.stopPropagation();
    await checkPro();
    if (!state.pro && state.columns.length >= 1) {
      exitPick();
      renderColumns();
      toast("複数列の抽出はProです");
      requestUpgrade();
      return;
    }
    const col = collectColumn(elm);
    if (col.values.length === 0) { toast("この要素からテキストを取得できませんでした"); return; }
    state.columns.push(col);
    exitPick();
    renderColumns();
    toast(`列を追加: ${col.values.length}件`);
  }
  function onKey(e) { if (e.key === "Escape") deactivate(); }

  // ---- 開始 / 終了 --------------------------------------------------------
  function activate() {
    ensureUI();
    if (state.active) return;
    state.active = true;
    state.columns = [];
    state.recordMode = "off"; state.records = []; state.fields = []; state.srcUrl = false;
    checkPro();
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
    toast("抽出レンズ 起動");
  }
  function deactivate() {
    state.active = false; state.pickMode = false; state.recordMode = "off";
    document.removeEventListener("mousemove", onMove, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("keydown", onKey, true);
    if (state.host) { state.host.remove(); state.host = null; state.results = null; state._proTag = null; state.hi = null; }
  }
})();
