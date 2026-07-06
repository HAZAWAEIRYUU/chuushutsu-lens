// lib/shared.js — background / popup 共有の定数・ヘルパ。
export const MSG = {
  IS_PRO: "IS_PRO",           // popup/extractor → background: Pro状態を要求
  OPEN_UPGRADE: "OPEN_UPGRADE" // extractor/popup → background: 決済ページを開く
};

export function ok(data) { return { ok: true, data }; }
export function fail(code, message) { return { ok: false, error: { code, message } }; }
