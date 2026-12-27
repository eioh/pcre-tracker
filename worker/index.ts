/**
 * Cloudflare Workers エントリポイント。
 *
 * 静的アセット（SPA 本体）は `@cloudflare/vite-plugin` と `wrangler.jsonc` の
 * `assets` 設定によって配信される。この Worker に到達するのは、`run_worker_first: ["/api/*"]` に一致する
 * `/api/*` と、`not_found_handling: "none"` により静的アセットに一致しなかったリクエストだけ。
 *
 * Phase 2 で以下を提供する:
 * - `/api/auth/*`: better-auth のハンドラ（ソーシャルログイン・セッション・アカウント削除）。許可リストの経路だけを通し、本文は 16KB まで
 * - `/api/data`: 同期データの取得・保存（`worker/data.ts`）
 * - `/api/*` 以外: 存在しないファイルへの 404 と、画面の URL へのアプリ本体の応答（`worker/missingAssets.ts`）
 * - `scheduled`: 期限切れ rate_limit 行の日次掃除（Cron Trigger）
 *
 * `/api/*` のすべての応答には `withApiSecurityHeaders`（`worker/securityHeaders.ts`）でセキュリティ関連ヘッダを付ける。
 */
import { createAuth, isAllowedAuthPath, type AuthEnv } from "./auth";
import { limitAuthRequestBody } from "./authBody";
import { cleanupExpiredRateLimitRows, handleDataRequest } from "./data";
import { handleMissingAsset, type AssetsEnv } from "./missingAssets";
import { withApiSecurityHeaders } from "./securityHeaders";

// この Worker が参照する env の型。
// シークレット（wrangler secret / .dev.vars）は wrangler types の生成型に安定して現れないため、
// 生成型に依存せず必要なバインディング・変数を明示した型を用いる。
type WorkerEnv = AuthEnv & AssetsEnv;

/**
 * /api/* のリクエストを各ハンドラへ振り分ける。
 *
 * @param request 受信した HTTP リクエスト
 * @param env バインディング（D1）とシークレット・環境変数
 * @returns 各 API ハンドラの応答、未定義パスは 404 の JSON レスポンス
 */
async function routeApiRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);

  // better-auth が管理する認証エンドポイントのうち、アプリが使うものだけを渡す。それ以外は末尾の 404 になる。
  // env はリクエスト時にしか得られないため、インスタンスはリクエストごとにファクトリで生成する。
  if (isAllowedAuthPath(url.pathname)) {
    const limited = await limitAuthRequestBody(request);
    if (limited instanceof Response) {
      return limited;
    }
    const auth = createAuth(env);
    return auth.handler(limited);
  }

  // 同期データ API（/api/data）。CSRF 検証・認証・レート制限は handleDataRequest 内で行う。
  if (url.pathname === "/api/data") {
    const auth = createAuth(env);
    return handleDataRequest(request, env, auth);
  }

  // 上記以外の /api/* は未定義エンドポイントとして 404 JSON を返す。
  return Response.json(
    {
      error: "not_found",
      message: "Unknown API endpoint.",
      path: url.pathname,
    },
    { status: 404 },
  );
}

export default {
  /**
   * すべての受信リクエストを処理するハンドラ。
   * `/api/*` は各 API ハンドラへ、それ以外（静的アセットに一致しなかったリクエスト）は handleMissingAsset へ渡す。
   *
   * @param request 受信した HTTP リクエスト
   * @param env バインディング（D1・静的アセット）とシークレット・環境変数
   * @returns セキュリティ関連ヘッダを付けた API の応答、または静的アセットに一致しなかったときの応答
   */
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    if (!new URL(request.url).pathname.startsWith("/api/")) {
      return handleMissingAsset(request, env.ASSETS);
    }
    return withApiSecurityHeaders(await routeApiRequest(request, env));
  },

  /**
   * Cron Trigger（wrangler.jsonc の triggers.crons、日次）で呼び出されるハンドラ。
   * 期限切れとなった rate_limit のウィンドウ行をまとめて削除する（設計書「乱用対策」節）。
   *
   * @param controller スケジュール実行の情報（発火時刻等）
   * @param env バインディング（D1）
   */
  async scheduled(controller: ScheduledController, env: WorkerEnv): Promise<void> {
    await cleanupExpiredRateLimitRows(env.DB, controller.scheduledTime);
  },
} satisfies ExportedHandler<WorkerEnv>;
