// lib/pro.js — Pro（有料）判定とアップグレード導線（ExtensionPay）。
//
// ExtPay は静的 import で読み込む。MV3 のサービスワーカーは動的 import() を
// サポートしないため、動的 import にすると background 側の Pro 判定が
// 常に失敗する（popup では動くので気づきにくい）。
//
// テストは  chrome.storage.local.set({devPro:true})  で一時的にPro扱いにできる。
import ExtPay from "./ExtPay.esm.js";

const EXT_ID = "chuushutsu-lens";

let _extpay = null;

function getExtPay() {
  if (_extpay) return _extpay;
  if (EXT_ID === "REPLACE_WITH_EXTENSIONPAY_ID") return null;
  try { _extpay = ExtPay(EXT_ID); } catch (e) { _extpay = null; }
  return _extpay;
}

export function isBillingConfigured() {
  return EXT_ID !== "REPLACE_WITH_EXTENSIONPAY_ID";
}

export function startBackgroundBilling() {
  const ep = getExtPay();
  try { if (ep && ep.startBackground) ep.startBackground(); } catch (e) { /* noop */ }
}

export async function isPro() {
  try {
    const ov = await chrome.storage.local.get("devPro");
    if (ov.devPro === true) return true;
  } catch (e) { /* noop */ }
  const ep = getExtPay();
  if (!ep) return false;
  try {
    const user = await ep.getUser();
    return !!user.paid;
  } catch (e) {
    return false;
  }
}

export async function openUpgrade() {
  const ep = getExtPay();
  if (ep && ep.openPaymentPage) {
    try { ep.openPaymentPage(); return { ok: true }; }
    catch (e) { return { ok: false, reason: "ERROR" }; }
  }
  return { ok: false, reason: "NOT_CONFIGURED" };
}
