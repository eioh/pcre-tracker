// 静的アセットに一致しなかったリクエストの処理。
// 存在しないファイルには 404 を、画面の URL にはアプリ本体（index.html）を返す。

// 静的アセットを取得するためのバインディング（wrangler.jsonc の assets.binding）。
export type AssetsEnv = {
  ASSETS: Pick<Fetcher, "fetch">;
};

/**
 * ファイルを指すパスかを判定する。
 * ビルド成果物の置き場所（/assets/）の配下と、末尾の要素に拡張子が付くパスをファイルとみなす。
 *
 * @param pathname リクエスト URL の pathname
 * @returns ファイルを指すパスなら true
 */
function isFilePath(pathname: string): boolean {
  return pathname.startsWith("/assets/") || pathname.slice(pathname.lastIndexOf("/") + 1).includes(".");
}

/**
 * 静的アセットに一致しなかったリクエストに応答する。
 * デプロイ直後は、新しい JS がまだ配信されていないことがある。ここで index.html を 200 で返すと、
 * Service Worker が JS の代わりに保存し、再読み込みしても画面が真っ白のままになるため、必ず 404 を返す。
 *
 * @param request 受信した HTTP リクエスト
 * @param assets 静的アセットのバインディング
 * @returns ファイルなら 404、画面の URL ならアプリ本体の応答
 */
export async function handleMissingAsset(request: Request, assets: AssetsEnv["ASSETS"]): Promise<Response> {
  const url = new URL(request.url);
  if (isFilePath(url.pathname)) {
    return new Response("Not Found", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  // メソッドと再検証用のヘッダを引き継ぎ、304 や HEAD の応答は静的アセット側に任せる。
  return assets.fetch(new Request(new URL("/", url), request));
}
