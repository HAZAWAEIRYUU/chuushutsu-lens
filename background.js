// background.js — Service Worker（MV3, ES module）
// Pro判定の提供 / 決済ページ起動 / ExtPay決済受信。抽出処理は extractor.js 側。
import { MSG, ok, fail } from "./lib/shared.js";
import { isPro, openUpgrade, startBackgroundBilling } from "./lib/pro.js";

startBackgroundBilling(); // 未接続なら何もしない

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message).then(sendResponse).catch((e) => {
    sendResponse(fail("UNEXPECTED", String(e?.message || e)));
  });
  return true;
});

async function handleMessage(message) {
  switch (message?.type) {
    case MSG.IS_PRO:
      return ok({ pro: await isPro() });
    case MSG.OPEN_UPGRADE: {
      const res = await openUpgrade();
      return res.ok ? ok({}) : fail(res.reason || "ERROR", "決済ページを開けませんでした。");
    }
    default:
      return fail("UNKNOWN_TYPE", `未知のメッセージ種別: ${message?.type}`);
  }
}
