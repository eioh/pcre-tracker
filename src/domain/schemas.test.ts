// 保存データ・同期ペイロードを検査するスキーマの回帰テスト。
// zod の更新や定義の変更で、既存の保存データが読めなくなったり内容が変わったりしないことを固定する。
import { beforeEach, describe, expect, it } from "vitest";
import { connectRankCalcStateSchema } from "./connectRankCalcSchema";
import { storedStateV1Schema } from "./schemas";
import { loadStoredState, STORAGE_KEY } from "./storage";
import { CONNECT_RANK_CALC_STORAGE_KEY } from "./storageKeys";
import { parseSyncPayloadV1 } from "./sync";
import type { MasterCharacter } from "./types";

const UPDATED_AT = "2026-02-01T00:00:00.000Z";

// 全項目を既定値以外で埋めたキャラ進捗を生成する。
function buildFullProgress(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    owned: true,
    limitBreak: true,
    star: 6,
    connectRank: 15,
    ue1Level: 370,
    ue1SpEquipped: true,
    ue2Level: 5,
    adventureMemoryPieceTarget: true,
    ownedMemoryPiece: 120,
    obtainedDate: "2026-01-15",
    gachaPullCount: 200,
    ...overrides,
  };
}

// 全項目を既定値以外で埋めた育成データを生成する。
function buildFullState(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    schemaVersion: 1,
    updatedAt: UPDATED_AT,
    progressByName: { ヒヨリ: buildFullProgress() },
    purePieceByCharacterName: { ヒヨリ: 30 },
    purePieceByBaseName: { ヒヨリ: 40 },
    clanBattle: {
      groups: [
        {
          id: "group-1",
          year: 2026,
          month: 2,
          formations: [
            {
              id: "formation-1",
              name: "1段階目",
              damage: 1234.5,
              timeline: "1:30 UB",
              members: [
                {
                  id: "member-1",
                  characterName: "ヒヨリ",
                  support: true,
                  limitBreak: true,
                  star: 6,
                  connectRank: 15,
                  ue1Level: 370,
                  ue1SpEquipped: true,
                  ue2Level: 5,
                },
              ],
            },
          ],
        },
      ],
    },
    ...overrides,
  };
}

// 育成データを同期ペイロードの形に包む。
function buildPayload(state: unknown): Record<string, unknown> {
  return {
    formatVersion: 1,
    storage: {
      [STORAGE_KEY]: state,
      [CONNECT_RANK_CALC_STORAGE_KEY]: { schemaVersion: 1, entries: [{ characterName: "ヒヨリ", targetRank: 15 }] },
    },
  };
}

describe("storedStateV1Schema", () => {
  it("全項目が埋まったデータは、値もキーの順序も変えずに通す", () => {
    const state = buildFullState();

    expect(JSON.stringify(storedStateV1Schema.parse(state))).toBe(JSON.stringify(state));
  });

  it("後から増えた項目がない旧データは、既定値で補う", () => {
    const parsed = storedStateV1Schema.parse({
      schemaVersion: 1,
      updatedAt: UPDATED_AT,
      progressByName: { ヒヨリ: { owned: true, ue1Level: null, ue1SpEquipped: false, ue2Level: 0 } },
    });

    expect(parsed).toEqual({
      schemaVersion: 1,
      updatedAt: UPDATED_AT,
      progressByName: {
        ヒヨリ: {
          owned: true,
          limitBreak: false,
          star: 1,
          connectRank: 0,
          ue1Level: null,
          ue1SpEquipped: false,
          ue2Level: 0,
          adventureMemoryPieceTarget: false,
          ownedMemoryPiece: 0,
          obtainedDate: null,
          gachaPullCount: 0,
        },
      },
      purePieceByCharacterName: {},
      purePieceByBaseName: {},
      clanBattle: { groups: [] },
    });
  });

  it("補った既定値は読み込みごとに別の実体で、一方の変更がもう一方に影響しない", () => {
    const source = { schemaVersion: 1, updatedAt: UPDATED_AT, progressByName: {} };
    const first = storedStateV1Schema.parse(source);
    const second = storedStateV1Schema.parse(source);

    first.clanBattle.groups.push({ id: "group-1", year: 2026, month: 2, formations: [] });
    first.purePieceByCharacterName["ヒヨリ"] = 1;

    expect(second.clanBattle.groups).toEqual([]);
    expect(second.purePieceByCharacterName).toEqual({});
  });

  it("定義にない項目は取り除く", () => {
    const parsed = storedStateV1Schema.parse(
      buildFullState({ unknownKey: 1, progressByName: { ヒヨリ: buildFullProgress({ unknownKey: 1 }) } }),
    );

    expect(parsed).not.toHaveProperty("unknownKey");
    expect(parsed.progressByName["ヒヨリ"]).not.toHaveProperty("unknownKey");
  });

  it.each([
    ["安全な整数の上限", Number.MAX_SAFE_INTEGER],
    ["安全な整数の上限を超える整数", 1e20],
  ])("上限のない個数は%sでも通す", (_label, value) => {
    const parsed = storedStateV1Schema.parse(
      buildFullState({
        progressByName: { ヒヨリ: buildFullProgress({ ownedMemoryPiece: value }) },
        purePieceByCharacterName: { ヒヨリ: value },
        purePieceByBaseName: { ヒヨリ: value },
      }),
    );

    expect(parsed.progressByName["ヒヨリ"]?.ownedMemoryPiece).toBe(value);
    expect(parsed.purePieceByCharacterName["ヒヨリ"]).toBe(value);
    expect(parsed.purePieceByBaseName["ヒヨリ"]).toBe(value);
  });

  it.each([
    ["所持メモピが負", { progressByName: { ヒヨリ: buildFullProgress({ ownedMemoryPiece: -1 }) } }],
    ["所持メモピが小数", { progressByName: { ヒヨリ: buildFullProgress({ ownedMemoryPiece: 1.5 }) } }],
    ["所持メモピが無限大", { progressByName: { ヒヨリ: buildFullProgress({ ownedMemoryPiece: Infinity }) } }],
    ["所持メモピが文字列", { progressByName: { ヒヨリ: buildFullProgress({ ownedMemoryPiece: "1" }) } }],
    ["ガチャ回数が無限大", { progressByName: { ヒヨリ: buildFullProgress({ gachaPullCount: Infinity }) } }],
    ["☆が範囲外", { progressByName: { ヒヨリ: buildFullProgress({ star: 7 }) } }],
    ["専用1が許容値以外", { progressByName: { ヒヨリ: buildFullProgress({ ue1Level: 1 }) } }],
    ["専用2が許容値以外", { progressByName: { ヒヨリ: buildFullProgress({ ue2Level: 99 }) } }],
    ["必須項目の欠落", { progressByName: { ヒヨリ: buildFullProgress({ owned: undefined }) } }],
    ["ピュアピが負", { purePieceByCharacterName: { ヒヨリ: -1 } }],
    ["進捗が配列", { progressByName: [] }],
    ["進捗が null", { progressByName: null }],
    ["クラバトが null", { clanBattle: null }],
    ["更新日時が日付のみ", { updatedAt: "2026-02-01" }],
    ["schemaVersion が不一致", { schemaVersion: 2 }],
  ])("%sのデータは拒否する", (_label, overrides) => {
    expect(storedStateV1Schema.safeParse(buildFullState(overrides)).success).toBe(false);
  });

  it.each(["2026-02-01T00:00:00Z", "2026-02-01T00:00:00.123Z", "2026-02-01T09:00:00+09:00"])("更新日時 %s を通す", (updatedAt) => {
    expect(storedStateV1Schema.parse(buildFullState({ updatedAt })).updatedAt).toBe(updatedAt);
  });
});

describe("parseSyncPayloadV1", () => {
  it("正しいペイロードは、値もキーの順序も変えずに通す", () => {
    const payload = buildPayload(buildFullState());

    expect(JSON.stringify(parseSyncPayloadV1(payload))).toBe(JSON.stringify(payload));
  });

  it("想定外のキーは拒否せず取り除く", () => {
    const payload = buildPayload(buildFullState());
    const withUnknownKeys = { ...payload, extra: 1, storage: { ...(payload.storage as object), extra: 1 } };

    expect(parseSyncPayloadV1(withUnknownKeys)).toEqual(payload);
  });

  it("育成データや計算タブのキーがない、または null のペイロードは拒否する", () => {
    const { storage } = buildPayload(buildFullState()) as { storage: Record<string, unknown> };

    for (const key of [STORAGE_KEY, CONNECT_RANK_CALC_STORAGE_KEY]) {
      const { [key]: _removed, ...rest } = storage;
      expect(() => parseSyncPayloadV1({ formatVersion: 1, storage: rest })).toThrow();
      expect(() => parseSyncPayloadV1({ formatVersion: 1, storage: { ...storage, [key]: null } })).toThrow();
    }
  });
});

// 不正な要素をすべて記録すると、サイズ上限内のデータでもメモリを大量に使うため、最初の 1 件で打ち切る。
describe("不正な要素が大量にあるデータの検査", () => {
  const COUNT = 150_000;
  const manyInvalid = Array.from({ length: COUNT }, () => 0);
  const manyInvalidRecord = Object.fromEntries(manyInvalid.map((value, index) => [`キャラ${index}`, value - 1]));
  const formation = { id: "formation-1", members: manyInvalid };

  it.each([
    ["キャラ進捗", { progressByName: manyInvalidRecord }, ["progressByName", "キャラ0"]],
    ["キャラ別ピュアピ", { purePieceByCharacterName: manyInvalidRecord }, ["purePieceByCharacterName", "キャラ0"]],
    ["同名キャラ別ピュアピ", { purePieceByBaseName: manyInvalidRecord }, ["purePieceByBaseName", "キャラ0"]],
    ["クラバトの月", { clanBattle: { groups: manyInvalid } }, ["clanBattle", "groups", 0]],
    [
      "クラバトの編成",
      { clanBattle: { groups: [{ id: "group-1", year: 2026, month: 2, formations: manyInvalid }] } },
      ["clanBattle", "groups", 0, "formations", 0],
    ],
    [
      "クラバトのメンバー",
      { clanBattle: { groups: [{ id: "group-1", year: 2026, month: 2, formations: [formation] }] } },
      ["clanBattle", "groups", 0, "formations", 0, "members", 0],
    ],
  ])("%sは最初の不正な要素で打ち切る", (_label, overrides, path) => {
    const result = storedStateV1Schema.safeParse(buildFullState(overrides));

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([path]);
  });

  it("計算タブのエントリは最初の不正な要素で打ち切る", () => {
    const result = connectRankCalcStateSchema.safeParse({ schemaVersion: 1, entries: manyInvalid });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([["entries", 0]]);
  });
});

describe("loadStoredState と極端な所持数", () => {
  const master: MasterCharacter = {
    name: "ヒヨリ",
    baseName: "ヒヨリ",
    limited: false,
    attribute: "火",
    role: "アタッカー",
    implemented: { star6: true, ue1: true, ue1Sp: true, ue2: true },
    memoryPieceSources: ["hard_quest"],
    formationOrder: 0,
  };

  beforeEach(() => {
    window.localStorage.clear();
  });

  // 所持メモピは画面側に上限がない。拒否するとそのキャラの進捗がすべて初期値に戻ってしまう。
  it("安全な整数の範囲を超える所持メモピがあっても、キャラの進捗を失わない", () => {
    const progress = buildFullProgress({ ownedMemoryPiece: 1e20 });
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(buildFullState({ progressByName: { ヒヨリ: progress } })));

    expect(loadStoredState([master]).progressByName["ヒヨリ"]).toEqual(progress);
  });
});
