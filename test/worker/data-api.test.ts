import { describe, expect, it } from "vitest";
import worker from "../../worker/index";
import {
  enforceRateLimit,
  MAX_BODY_BYTES,
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
} from "../../worker/data";
import type { AuthEnv } from "../../worker/auth";
import {
  buildGetRequest,
  buildPutRequest,
  buildSyncPayload,
  createUserWithSession,
  testEnv,
  TEST_ORIGIN,
} from "./helpers";

// /api/data の統合テスト。
// 設計書の必須要件（データ隔離・楽観ロック・入力検証・CSRF・レート制限）を Worker 実体に対して検証する。
// 各テストファイルは @cloudflare/vitest-plugin のストレージ分離により独立した D1 状態で実行される。

describe("/api/data 認証", () => {
  // セッションなしの GET は 401 を返す。
  it("未認証の GET は 401", async () => {
    const response = await worker.fetch(new Request(`${TEST_ORIGIN}/api/data`), testEnv);
    expect(response.status).toBe(401);
  });

  // セッションなしの PUT は 401 を返す（CSRF 検証は通過する正しいヘッダを付けた場合）。
  it("未認証の PUT は 401", async () => {
    const request = buildPutRequest("", { baseRevision: null, payload: buildSyncPayload() });
    const response = await worker.fetch(request, testEnv);
    expect(response.status).toBe(401);
  });
});

describe("/api/data CSRF ミドルウェア", () => {
  // GET / PUT 以外のメソッドは 405 を返す。
  it("DELETE は 405", async () => {
    const { cookie } = await createUserWithSession();
    const request = new Request(`${TEST_ORIGIN}/api/data`, { method: "DELETE", headers: { Cookie: cookie } });
    const response = await worker.fetch(request, testEnv);
    expect(response.status).toBe(405);
  });

  // PUT で Origin ヘッダが欠落している場合は拒否する。
  it("Origin なしの PUT は 403", async () => {
    const { cookie } = await createUserWithSession();
    const request = buildPutRequest(cookie, { baseRevision: null, payload: buildSyncPayload() }, { origin: null });
    const response = await worker.fetch(request, testEnv);
    expect(response.status).toBe(403);
  });

  // PUT で Origin が許可リストに一致しない場合は拒否する。
  it("不正な Origin の PUT は 403", async () => {
    const { cookie } = await createUserWithSession();
    const request = buildPutRequest(
      cookie,
      { baseRevision: null, payload: buildSyncPayload() },
      { origin: "https://evil.example.com" },
    );
    const response = await worker.fetch(request, testEnv);
    expect(response.status).toBe(403);
  });

  // PUT で Content-Type が application/json 以外の場合は拒否する（単純リクエスト対策）。
  it("Content-Type: text/plain の PUT は 415", async () => {
    const { cookie } = await createUserWithSession();
    const request = buildPutRequest(
      cookie,
      { baseRevision: null, payload: buildSyncPayload() },
      { contentType: "text/plain" },
    );
    const response = await worker.fetch(request, testEnv);
    expect(response.status).toBe(415);
  });

  // GET は Origin 欠落を許可する（same-origin fetch の GET は Origin を送らないのが通常のため）。
  it("Origin なしの GET は許可される（データ未保存なら 404）", async () => {
    const { cookie } = await createUserWithSession();
    const response = await worker.fetch(buildGetRequest(cookie), testEnv);
    expect(response.status).toBe(404);
  });

  // GET でも Origin が付いていて不一致なら拒否する。
  it("不正な Origin 付きの GET は 403", async () => {
    const { cookie } = await createUserWithSession();
    const response = await worker.fetch(buildGetRequest(cookie, "https://evil.example.com"), testEnv);
    expect(response.status).toBe(403);
  });
});

describe("/api/data 入力検証", () => {
  // 計算タブキーの欠落は 400（キー欠落は許容しない。設計書「同期対象データの範囲」節）。
  it("計算タブキー欠落の PUT は 400", async () => {
    const { cookie } = await createUserWithSession();
    const payload = buildSyncPayload() as unknown as { storage: Record<string, unknown> };
    delete payload.storage.pcr_growth_tracker_connect_rank_calc;
    const response = await worker.fetch(buildPutRequest(cookie, { baseRevision: null, payload }), testEnv);
    expect(response.status).toBe(400);
  });

  // 育成データキーが null の場合も 400（null は許容しない）。
  it("育成データキーが null の PUT は 400", async () => {
    const { cookie } = await createUserWithSession();
    const payload = buildSyncPayload() as unknown as { storage: Record<string, unknown> };
    payload.storage.pcr_growth_tracker = null;
    const response = await worker.fetch(buildPutRequest(cookie, { baseRevision: null, payload }), testEnv);
    expect(response.status).toBe(400);
  });

  // 内側スキーマ（StoredStateV1 の CharacterProgress）まで深く検証されることを確認する。
  it("深い検証違反（connectRank 範囲外）の PUT は 400", async () => {
    const { cookie } = await createUserWithSession();
    const payload = buildSyncPayload();
    payload.storage.pcr_growth_tracker.progressByName["ペコリーヌ"] = {
      owned: true,
      limitBreak: false,
      star: 1,
      connectRank: 99, // 0〜15 の範囲外
      ue1Level: null,
      ue1SpEquipped: false,
      ue2Level: null,
      adventureMemoryPieceTarget: false,
      ownedMemoryPiece: 0,
      obtainedDate: null,
      gachaPullCount: 0,
    } as never;
    const response = await worker.fetch(buildPutRequest(cookie, { baseRevision: null, payload }), testEnv);
    expect(response.status).toBe(400);
  });

  // 不正な要素が多くても、想定外の例外（500）にせず検証エラーとして返すことを確認する。
  it("上限サイズ内で不正な要素が大量にある PUT は 400", async () => {
    const { cookie } = await createUserWithSession();
    const payload = buildSyncPayload() as unknown as { storage: Record<string, unknown> };
    payload.storage.pcr_growth_tracker_connect_rank_calc = { schemaVersion: 1, entries: Array.from({ length: 200_000 }, () => 0) };
    const response = await worker.fetch(buildPutRequest(cookie, { baseRevision: null, payload }), testEnv);
    expect(response.status).toBe(400);
  });

  // JSON として解釈できないボディは 400。
  it("不正 JSON の PUT は 400", async () => {
    const { cookie } = await createUserWithSession();
    const request = buildPutRequest(cookie, undefined, { rawBody: "{ broken json" });
    const response = await worker.fetch(request, testEnv);
    expect(response.status).toBe(400);
  });

  // 512KB を超えるボディは JSON parse 前に 413 で拒否する（設計書「乱用対策」節）。
  it("512KB 超の PUT は 413", async () => {
    const { cookie } = await createUserWithSession();
    // 有効な JSON の末尾に空白を詰めて 512KB + 1 バイトにする（サイズ検証が parse より先であることを確認）。
    const base = JSON.stringify({ baseRevision: null, payload: buildSyncPayload() });
    const rawBody = base + " ".repeat(512 * 1024 + 1 - base.length);
    const request = buildPutRequest(cookie, undefined, { rawBody });
    const response = await worker.fetch(request, testEnv);
    expect(response.status).toBe(413);
  });
});

describe("/api/data ボディの読み込み上限", () => {
  // ストリーム 1 回の pull で流すチャンクの大きさ（64KB）。
  const CHUNK_BYTES = 64 * 1024;

  // 指定バイト数のボディを CHUNK_BYTES ずつ流す ReadableStream と、pull された回数の参照を返す。
  // 内容は先頭に prefix（JSON の本体）を置き、残りを空白で埋める。
  function createCountingStream(prefix: string, totalBytes: number): { stream: ReadableStream<Uint8Array>; pulls: () => number } {
    const bytes = new Uint8Array(totalBytes).fill(0x20);
    bytes.set(new TextEncoder().encode(prefix), 0);
    let offset = 0;
    let pullCount = 0;
    const stream = new ReadableStream<Uint8Array>(
      {
        // 呼ばれるたびに次のチャンクを 1 つだけ流す（読み手が止まれば以降は呼ばれない）。
        pull(controller) {
          pullCount += 1;
          if (offset >= bytes.byteLength) {
            controller.close();
            return;
          }
          const end = Math.min(offset + CHUNK_BYTES, bytes.byteLength);
          controller.enqueue(bytes.slice(offset, end));
          offset = end;
        },
      },
      { highWaterMark: 0 },
    );
    return { stream, pulls: () => pullCount };
  }

  // Content-Length を付けずにストリームで送る PUT リクエストを組み立てる。
  function buildStreamingPutRequest(cookie: string, stream: ReadableStream<Uint8Array>): Request {
    return new Request(`${TEST_ORIGIN}/api/data`, {
      method: "PUT",
      headers: { Cookie: cookie, Origin: TEST_ORIGIN, "Content-Type": "application/json" },
      body: stream,
    });
  }

  // Content-Length なしの 4MB ストリームは 413 になり、上限を少し超えたところで読み込みを止める。
  it("Content-Length なしの 4MB ストリームは 413 で、1MB 未満で読み込みを止める", async () => {
    const { cookie } = await createUserWithSession();
    const { stream, pulls } = createCountingStream("", 4 * 1024 * 1024);
    const request = buildStreamingPutRequest(cookie, stream);
    expect(request.headers.get("Content-Length")).toBeNull();

    const response = await worker.fetch(request, testEnv);
    expect(response.status).toBe(413);
    // 読み込んだ量（pull 回数 × チャンク）が 1MB 未満で止まっていること。
    expect(pulls() * CHUNK_BYTES).toBeLessThan(1024 * 1024);
  });

  // 上限内のストリームは最後まで読み込まれ、通常どおり保存できる。
  it("上限内のストリームは 200 で保存できる", async () => {
    const { cookie } = await createUserWithSession();
    const json = JSON.stringify({ baseRevision: null, payload: buildSyncPayload("ストリーム") });
    const { stream } = createCountingStream(json, MAX_BODY_BYTES - 1024);

    const response = await worker.fetch(buildStreamingPutRequest(cookie, stream), testEnv);
    expect(response.status).toBe(200);
    const getBody = (await (await worker.fetch(buildGetRequest(cookie), testEnv)).json()) as { payload: unknown };
    expect(getBody.payload).toEqual(buildSyncPayload("ストリーム"));
  });

  // 受信時は上限内でも、既定値の補完で保存サイズが上限を超えるペイロードは 413 で保存しない。
  it("既定値の補完で上限を超えるペイロードは 413", async () => {
    const { cookie } = await createUserWithSession();
    const payload = buildSyncPayload() as unknown as {
      storage: { pcr_growth_tracker: { clanBattle: { groups: unknown[] } } };
    };
    const formations = Array.from({ length: 30_000 }, (_, index) => ({ id: index.toString(36) }));
    payload.storage.pcr_growth_tracker.clanBattle.groups = [{ id: "g", year: 2026, month: 10, formations }];
    const rawBody = JSON.stringify({ baseRevision: null, payload });
    // 受信時のボディは上限内であること（前段のサイズ検証では弾かれない）。
    expect(new TextEncoder().encode(rawBody).byteLength).toBeLessThan(MAX_BODY_BYTES);

    const response = await worker.fetch(buildPutRequest(cookie, undefined, { rawBody }), testEnv);
    expect(response.status).toBe(413);
    // 行は作られていない。
    expect((await worker.fetch(buildGetRequest(cookie), testEnv)).status).toBe(404);
  });
});

describe("/api/data 想定外のエラー", () => {
  // app_state へのクエリだけを失敗させる D1 を持つ env を作る（認証・レート制限は本物の D1 で動かす）。
  function createFailingAppStateEnv(message: string): AuthEnv {
    const failingDb = new Proxy(testEnv.DB, {
      // prepare だけ差し替え、app_state を含む SQL では例外を投げる。
      get(target, property, receiver) {
        if (property === "prepare") {
          return (sql: string) => {
            if (sql.includes("app_state")) {
              throw new Error(message);
            }
            return target.prepare(sql);
          };
        }
        const value = Reflect.get(target, property, receiver) as unknown;
        return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
      },
    });
    return { ...testEnv, DB: failingDb };
  }

  // D1 が例外を投げても JSON の 500 を返し、例外メッセージは応答に含めない。
  it("D1 の例外は JSON の 500 になり、例外メッセージを漏らさない", async () => {
    const { cookie } = await createUserWithSession();
    const secretMessage = "internal-detail-should-not-leak";
    const failingEnv = createFailingAppStateEnv(secretMessage);

    for (const request of [
      buildGetRequest(cookie),
      buildPutRequest(cookie, { baseRevision: null, payload: buildSyncPayload() }),
    ]) {
      const response = await worker.fetch(request, failingEnv);
      expect(response.status).toBe(500);
      expect(response.headers.get("content-type")).toContain("application/json");
      const text = await response.text();
      expect(text).not.toContain(secretMessage);
      expect((JSON.parse(text) as { error: string }).error).toBe("internal_error");
    }
  });
});

describe("/api/data 楽観ロック", () => {
  // 初回アップロード（baseRevision: null）で行が作成され、revision 1 が発行される。
  it("初回 PUT は revision 1 を返し、GET で同じデータが取得できる", async () => {
    const { cookie } = await createUserWithSession();
    const payload = buildSyncPayload("マーカー初回");

    const putResponse = await worker.fetch(buildPutRequest(cookie, { baseRevision: null, payload }), testEnv);
    expect(putResponse.status).toBe(200);
    const putBody = (await putResponse.json()) as { revision: number; updatedAt: string };
    expect(putBody.revision).toBe(1);

    const getResponse = await worker.fetch(buildGetRequest(cookie), testEnv);
    expect(getResponse.status).toBe(200);
    const getBody = (await getResponse.json()) as { revision: number; payload: unknown; updatedAt: string };
    expect(getBody.revision).toBe(1);
    expect(getBody.payload).toEqual(payload);
    expect(getBody.updatedAt).toBe(putBody.updatedAt);
  });

  // 行が既に存在する状態での baseRevision: null（初回扱い）は 409（並行初回アップロード対策）。
  it("行が存在する状態での初回 PUT は 409", async () => {
    const { cookie } = await createUserWithSession();
    const first = await worker.fetch(
      buildPutRequest(cookie, { baseRevision: null, payload: buildSyncPayload() }),
      testEnv,
    );
    expect(first.status).toBe(200);

    const second = await worker.fetch(
      buildPutRequest(cookie, { baseRevision: null, payload: buildSyncPayload() }),
      testEnv,
    );
    expect(second.status).toBe(409);
  });

  // 正しい baseRevision による更新は成功し、revision が +1 される。
  it("正しい baseRevision の PUT は revision +1", async () => {
    const { cookie } = await createUserWithSession();
    await worker.fetch(buildPutRequest(cookie, { baseRevision: null, payload: buildSyncPayload() }), testEnv);

    const update = await worker.fetch(
      buildPutRequest(cookie, { baseRevision: 1, payload: buildSyncPayload("マーカー更新") }),
      testEnv,
    );
    expect(update.status).toBe(200);
    const body = (await update.json()) as { revision: number };
    expect(body.revision).toBe(2);
  });

  // baseRevision の不一致（競合）は 409 を返し、データは更新されない。
  it("baseRevision 不一致の PUT は 409 でデータ未更新", async () => {
    const { cookie } = await createUserWithSession();
    const original = buildSyncPayload("マーカー元");
    await worker.fetch(buildPutRequest(cookie, { baseRevision: null, payload: original }), testEnv);

    const conflict = await worker.fetch(
      buildPutRequest(cookie, { baseRevision: 99, payload: buildSyncPayload("マーカー競合") }),
      testEnv,
    );
    expect(conflict.status).toBe(409);

    // データが元のままであることを確認する。
    const getResponse = await worker.fetch(buildGetRequest(cookie), testEnv);
    const getBody = (await getResponse.json()) as { revision: number; payload: unknown };
    expect(getBody.revision).toBe(1);
    expect(getBody.payload).toEqual(original);
  });
});

describe("/api/data データ隔離（設計書の最重要事項）", () => {
  // ユーザー A のデータがユーザー B から読めない・書き換えられないことを検証する。
  it("ユーザー A のデータはユーザー B から読めず、B の書き込みは A に影響しない", async () => {
    const userA = await createUserWithSession("user-a@example.com");
    const userB = await createUserWithSession("user-b@example.com");

    // A がデータを保存する。
    const payloadA = buildSyncPayload("ユーザーAの目印");
    const putA = await worker.fetch(buildPutRequest(userA.cookie, { baseRevision: null, payload: payloadA }), testEnv);
    expect(putA.status).toBe(200);

    // B のセッションで GET しても A のデータは見えない（B の行は存在しないため 404）。
    const getAsB = await worker.fetch(buildGetRequest(userB.cookie), testEnv);
    expect(getAsB.status).toBe(404);

    // B が自分のデータを保存しても、baseRevision: null の初回扱いで成功する（A の行とは独立）。
    const payloadB = buildSyncPayload("ユーザーBの目印");
    const putB = await worker.fetch(buildPutRequest(userB.cookie, { baseRevision: null, payload: payloadB }), testEnv);
    expect(putB.status).toBe(200);

    // A のデータは B の書き込み後も元のまま。
    const getAsA = await worker.fetch(buildGetRequest(userA.cookie), testEnv);
    const bodyA = (await getAsA.json()) as { payload: unknown };
    expect(bodyA.payload).toEqual(payloadA);

    // B は自分のデータのみ取得できる。
    const getAsB2 = await worker.fetch(buildGetRequest(userB.cookie), testEnv);
    const bodyB = (await getAsB2.json()) as { payload: unknown };
    expect(bodyB.payload).toEqual(payloadB);
  });
});

describe("/api/data レート制限", () => {
  // PUT は 30 回 / 5 分の固定ウィンドウ制限を超えると 429 を返す。
  // レート制限はボディ検証より先に適用されるため、2 回目以降は軽量な不正ボディで回数だけ消費する。
  it("31 回目の PUT は 429", async () => {
    const { cookie } = await createUserWithSession();

    // 1 回目: 正常な保存（レート制限 1 回消費）。
    const first = await worker.fetch(
      buildPutRequest(cookie, { baseRevision: null, payload: buildSyncPayload() }),
      testEnv,
    );
    expect(first.status).toBe(200);

    // 2〜30 回目: 上限まで消費する（検証エラー 400 でもカウントされる）。
    for (let i = 1; i < RATE_LIMIT_MAX_REQUESTS; i += 1) {
      const response = await worker.fetch(buildPutRequest(cookie, { baseRevision: null }), testEnv);
      expect(response.status).toBe(400);
    }

    // 31 回目: 上限超過で 429。
    const overLimit = await worker.fetch(buildPutRequest(cookie, { baseRevision: null }), testEnv);
    expect(overLimit.status).toBe(429);
  });

  // GET はレート制限の対象外（31 回目以降も成功する）。
  it("レート制限超過後も GET は可能", async () => {
    const { cookie } = await createUserWithSession();
    await worker.fetch(buildPutRequest(cookie, { baseRevision: null, payload: buildSyncPayload() }), testEnv);
    for (let i = 1; i <= RATE_LIMIT_MAX_REQUESTS; i += 1) {
      await worker.fetch(buildPutRequest(cookie, { baseRevision: null }), testEnv);
    }
    const getResponse = await worker.fetch(buildGetRequest(cookie), testEnv);
    expect(getResponse.status).toBe(200);
  });
});

describe("enforceRateLimit（上限到達後の書き込み抑止）", () => {
  // 固定時刻のウィンドウ（ウィンドウ境界をまたがないよう、境界ちょうどの時刻に揃える）。
  const fixedNow = 1_800_000_000_000 - (1_800_000_000_000 % RATE_LIMIT_WINDOW_MS);

  // 指定ユーザー・ウィンドウの rate_limit.count を読み出す。
  async function readCount(userId: string, windowStart: number): Promise<number | null> {
    const row = await testEnv.DB.prepare("SELECT count FROM rate_limit WHERE user_id = ? AND window_start = ?")
      .bind(userId, windowStart)
      .first<{ count: number }>();
    return row?.count ?? null;
  }

  // 同一ウィンドウで上限 + 5 回呼ぶと、上限までは許可・以降は 429 で、count は上限のまま増えない。
  it("上限超過後は 429 を返し、count は上限で止まる", async () => {
    const { userId } = await createUserWithSession();
    const statuses: (number | null)[] = [];
    for (let i = 0; i < RATE_LIMIT_MAX_REQUESTS + 5; i += 1) {
      const result = await enforceRateLimit(testEnv.DB, userId, fixedNow);
      statuses.push(result === null ? null : result.status);
    }

    // 1〜30 回目は許可（null）、31 回目以降は 429。
    expect(statuses.slice(0, RATE_LIMIT_MAX_REQUESTS).every((status) => status === null)).toBe(true);
    expect(statuses.slice(RATE_LIMIT_MAX_REQUESTS).every((status) => status === 429)).toBe(true);
    // 拒否された呼び出しではカウンタが加算されない。
    expect(await readCount(userId, fixedNow)).toBe(RATE_LIMIT_MAX_REQUESTS);
  });

  // 上限到達後の upsert は行を書き換えず、RETURNING も行を返さない（D1 の実挙動の確認）。
  it("上限到達後の upsert は rows_written 0 で行を返さない", async () => {
    const { userId } = await createUserWithSession();
    await testEnv.DB.prepare("INSERT INTO rate_limit (user_id, window_start, count) VALUES (?, ?, ?)")
      .bind(userId, fixedNow, RATE_LIMIT_MAX_REQUESTS)
      .run();

    const result = await testEnv.DB.prepare(
      "INSERT INTO rate_limit (user_id, window_start, count) VALUES (?, ?, 1) " +
        "ON CONFLICT(user_id, window_start) DO UPDATE SET count = rate_limit.count + 1 " +
        "WHERE rate_limit.count < ? RETURNING count",
    )
      .bind(userId, fixedNow, RATE_LIMIT_MAX_REQUESTS)
      .all<{ count: number }>();

    expect(result.results).toEqual([]);
    expect(result.meta.rows_written).toBe(0);
    expect(await readCount(userId, fixedNow)).toBe(RATE_LIMIT_MAX_REQUESTS);
  });

  // 次のウィンドウに入れば新しい行で再び許可される。
  it("次のウィンドウでは再び許可される", async () => {
    const { userId } = await createUserWithSession();
    for (let i = 0; i < RATE_LIMIT_MAX_REQUESTS; i += 1) {
      await enforceRateLimit(testEnv.DB, userId, fixedNow);
    }
    expect((await enforceRateLimit(testEnv.DB, userId, fixedNow))?.status).toBe(429);

    const nextWindow = fixedNow + RATE_LIMIT_WINDOW_MS;
    expect(await enforceRateLimit(testEnv.DB, userId, nextWindow)).toBeNull();
    expect(await readCount(userId, nextWindow)).toBe(1);
  });
});

describe("scheduled（rate_limit 掃除）", () => {
  // 期限切れウィンドウの行のみ削除され、現在ウィンドウの行は残ることを検証する。
  it("期限切れの rate_limit 行を削除する", async () => {
    const { cookie, userId } = await createUserWithSession();
    // 現在ウィンドウの行を作る（PUT 1 回）。
    await worker.fetch(buildPutRequest(cookie, { baseRevision: null, payload: buildSyncPayload() }), testEnv);
    // 期限切れウィンドウの行を直接挿入する（2 日前）。
    const oldWindowStart = Date.now() - 2 * 24 * 60 * 60 * 1000;
    await testEnv.DB.prepare("INSERT INTO rate_limit (user_id, window_start, count) VALUES (?, ?, 5)")
      .bind(userId, oldWindowStart)
      .run();

    // scheduled ハンドラを直接呼び出す（Cron Trigger 相当）。
    const controller = { scheduledTime: Date.now(), cron: "0 0 * * *", noRetry() {} } as ScheduledController;
    await worker.scheduled(controller, testEnv);

    // 期限切れ行は消え、現在ウィンドウの行は残る。
    const rows = await testEnv.DB.prepare("SELECT window_start FROM rate_limit WHERE user_id = ?")
      .bind(userId)
      .all<{ window_start: number }>();
    expect(rows.results.length).toBe(1);
    expect(rows.results[0]?.window_start).toBeGreaterThan(oldWindowStart);
  });
});
