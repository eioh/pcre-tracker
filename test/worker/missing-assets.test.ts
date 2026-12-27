import { describe, expect, it, vi } from "vitest";
import worker from "../../worker/index";
import { testEnv, TEST_ORIGIN } from "./helpers";

// 静的アセットに一致しなかったリクエストの振り分け（ファイルは 404、画面の URL はアプリ本体）のテスト。

const APP_HTML = '<!doctype html><div id="root"></div>';

// アプリ本体の HTML を返す ASSETS バインディングの代役を作る（呼び出し内容も確認できる）。
function createAssetsStub() {
  const fetch = vi.fn(async (_input: RequestInfo | URL) => {
    return new Response(APP_HTML, {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=0, must-revalidate" },
    });
  });
  return { fetch };
}

// 指定したパスのリクエストを Worker に処理させ、応答・ASSETS の代役・ASSETS へ渡されたリクエストを返す。
async function fetchPath(path: string, init?: RequestInit) {
  const assets = createAssetsStub();
  const response = await worker.fetch(new Request(`${TEST_ORIGIN}${path}`, init), { ...testEnv, ASSETS: assets });
  const forwarded = assets.fetch.mock.calls.map(([input]) => new Request(input));
  return { response, assets, forwarded };
}

describe("静的アセットに一致しないリクエスト", () => {
  // HTML を 200 で返すと、Service Worker が JS の代わりに保存し、再読み込みしても直らなくなる。
  it.each([
    "/assets/InputTab-00000000.js",
    "/assets/index-00000000.css",
    "/assets/no-extension",
    "/workbox-00000000.js",
    "/sw.js",
    "/icons/missing.png",
    "/assets/InputTab-00000000.js?v=1",
  ])("存在しないファイル %s は HTML ではなく 404 を返す", async (path) => {
    const { response, assets } = await fetchPath(path);
    expect(response.status).toBe(404);
    expect(response.headers.get("Content-Type")).not.toContain("html");
    // 配信が復旧したあとも 404 が使い回されないようにする。
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(assets.fetch).not.toHaveBeenCalled();
  });

  // ブラウザ側で表示を切り替える URL を直接開いたときは、今までどおりアプリを表示する。
  it.each(["/privacy", "/privacy?from=footer", "/unknown/page", "/v1.2/page"])(
    "画面の URL %s はアプリ本体を返す",
    async (path) => {
      const { response, forwarded } = await fetchPath(path);
      expect(response.status).toBe(200);
      expect(await response.text()).toBe(APP_HTML);
      expect(response.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
      expect(forwarded.map((request) => new URL(request.url).pathname)).toEqual(["/"]);
    },
  );

  // 再検証用のヘッダとメソッドを引き継ぎ、304 や HEAD の応答を ASSETS に任せる。
  it("条件付きリクエストのヘッダとメソッドを引き継ぐ", async () => {
    const { forwarded } = await fetchPath("/privacy", { method: "HEAD", headers: { "If-None-Match": '"etag"' } });
    expect(forwarded.map((request) => [request.method, request.headers.get("If-None-Match")])).toEqual([
      ["HEAD", '"etag"'],
    ]);
  });

  // 未定義の API は、拡張子の有無によらず JSON の 404 のままにする。
  it.each(["/api/unknown", "/api/unknown.js"])("未定義の API %s は JSON の 404 を返す", async (path) => {
    const { response, assets } = await fetchPath(path);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: "not_found", path });
    expect(assets.fetch).not.toHaveBeenCalled();
  });
});
