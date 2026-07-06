// lib/pro.js — Pro（有料）判定とアップグレード導線（ExtensionPay）。
//
// ExtPay ライブラリ（lib/ExtPay.js / lib/ExtPay.esm.js）と manifest 設定は配置済み。
// 【本番接続】extensionpay.com で拡張を登録（Extension ID を "chuushutsu-lens" 等に、
//   月額プランを作成）→ 下の EXT_ID をその Extension ID に置換するだけ。
//
// EXT_ID 未設定のあいだは無料機能で動作し、Pro機能はロック表示になる。
// テストは  chrome.storage.local.set({devPro:true})  で一時的にPro扱いにできる。

const EXT_ID = "REPLACE_WITH_EXTENSIONPAY_ID";

let _extpay = null;
let _tried = false;

async function getExtPay() {
  if (_tried) return _extpay;
  _tried = true;
  if (EXT_ID === "REPLACE_WITH_EXTENSIONPAY_ID") return null;
  try {
    const mod = await import(chrome.runtime.getURL("lib/ExtPay.esm.js"));
    const ExtPay = mod.default || mod.ExtPay || (typeof self !== "undefined" && self.ExtPay);
    _extpay = ExtPay ? ExtPay(EXT_ID) : null;
  } catch (e) {
    _extpay = null;
  }
  return _extpay;
}

export function isBillingConfigured() {
  return EXT_ID !== "REPLACE_WITH_EXTENSIONPAY_ID";
}

export async function startBackgroundBilling() {
  const ep = await getExtPay();
  try { if (ep && ep.startBackground) ep.startBackground(); } catch (e) { /* noop */ }
}

export async function isPro() {
  try {
    const ov = await chrome.storage.local.get("devPro");
    if (ov.devPro === true) return true;
  } catch (e) { /* noop */ }
  const ep = await getExtPay();
  if (!ep) return false;
  try {
    const user = await ep.getUser();
    return !!user.paid;
  } catch (e) {
    return false;
  }
}

export async function openUpgrade() {
  const ep = await getExtPay();
  if (ep && ep.openPaymentPage) {
    try { ep.openPaymentPage(); return { ok: true }; }
    catch (e) { return { ok: false, reason: "ERROR" }; }
  }
  return { ok: false, reason: "NOT_CONFIGURED" };
}
