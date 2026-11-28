import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GachaPullChart } from "./gacha-pull-chart";
import type { GachaPullChartItem } from "../../utils/dashboard";

// テスト用のガチャ回数チャートデータを生成する。
function buildItems(): GachaPullChartItem[] {
  return [
    { name: "キャラA", gachaPullCount: 30, obtainedDate: "2026-01-10" },
    { name: "キャラB", gachaPullCount: 100, obtainedDate: "2026-02-20" },
  ];
}

// コンパクト幅判定（max-width: 1023px）へ常にマッチする matchMedia のスタブを生成する。
function stubMobileMatchMedia(): void {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: query === "(max-width: 1023px)",
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })),
  );
}

describe("GachaPullChart", () => {
  it("デスクトップ幅でも固定幅 min-w-[720px] を使わず ResponsiveContainer で描画する", () => {
    // setup.ts の matchMedia スタブは常に非マッチ（= デスクトップ扱い）を返す。
    const { container } = render(<GachaPullChart items={buildItems()} averagePullCount={65} />);

    const chartContainer = container.querySelector('[data-slot="chart"]');
    expect(chartContainer).not.toBeNull();
    expect((chartContainer as HTMLElement).className).not.toContain("min-w-[720px]");
    expect(container.querySelector(".recharts-responsive-container")).not.toBeNull();
  });

  it("コンパクト幅でも固定幅を使わず ResponsiveContainer で描画する", () => {
    stubMobileMatchMedia();
    try {
      const { container } = render(<GachaPullChart items={buildItems()} averagePullCount={65} />);

      const chartContainer = container.querySelector('[data-slot="chart"]');
      expect(chartContainer).not.toBeNull();
      expect((chartContainer as HTMLElement).className).not.toContain("min-w-[720px]");
      expect(container.querySelector(".recharts-responsive-container")).not.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
