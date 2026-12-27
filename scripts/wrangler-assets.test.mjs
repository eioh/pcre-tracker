// 静的アセットの振り分け設定（wrangler.jsonc の assets）のテスト。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { stripJsonc } from "./verify-deploy-config.mjs";

describe("wrangler.jsonc の assets", () => {
  // single-page-application にすると、存在しない JS にも index.html が 200 で返り、worker/missingAssets.ts に届かなくなる。
  it("存在しないパスを Worker に渡し、/api/* だけを Worker 優先にする", () => {
    const { assets } = JSON.parse(stripJsonc(readFileSync("wrangler.jsonc", "utf8")));
    expect(assets.not_found_handling).toBe("none");
    expect(assets.run_worker_first).toEqual(["/api/*"]);
  });
});
