// popup.js（ES module）— 抽出モード起動と Pro バー。
import { isPro, openUpgrade } from "./lib/pro.js";

const $ = (id) => document.getElementById(id);
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function showMsg(text, isError = false) {
  const m = $("msg");
  m.hidden = false; m.textContent = text; m.classList.toggle("error", isError);
}

async function doUpgrade() {
  const res = await openUpgrade();
  if (!res.ok) {
    const bar = $("pro-bar");
    const old = bar.querySelector(".upg-note");
    if (old) old.remove();
    bar.appendChild(el("p", "upg-note", "決済は準備中です（extensionpay.com 登録 → lib/pro.js の EXT_ID 設定で有効化）"));
  }
}

function renderProBar(pro) {
  const bar = $("pro-bar");
  bar.textContent = ""; bar.hidden = false; bar.classList.toggle("ok", pro);
  if (pro) {
    bar.appendChild(el("span", null, "✓ Pro 有効"));
  } else {
    bar.appendChild(el("span", null, "無料版"));
    const btn = el("button", "btn primary small", "⭐ Proにアップグレード");
    btn.addEventListener("click", doUpgrade);
    bar.appendChild(btn);
  }
}

$("start").addEventListener("click", async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) { showMsg("アクティブなタブが見つかりません。", true); return; }
    if (/^(chrome|edge|about|chrome-extension):/.test(tab.url || "") ||
        (tab.url || "").startsWith("https://chromewebstore.google.com")) {
      showMsg("このページでは動作できません（ブラウザ内部ページ等）。通常のWebサイトで開いてください。", true);
      return;
    }
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["extractor.js"] });
    await chrome.tabs.sendMessage(tab.id, { type: "CL_ACTIVATE" });
    window.close();
  } catch (e) {
    showMsg("起動に失敗しました: " + (e?.message || e), true);
  }
});

(async () => {
  let pro = false;
  try { pro = await isPro(); } catch (e) { /* noop */ }
  renderProBar(pro);
})();
