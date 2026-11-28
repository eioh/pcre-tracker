import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CoinShopTab } from "./CoinShopTab";
import coinShopData from "../data/coinShopMemoryPiece.json";

describe("CoinShopTab", () => {
  it("初期表示でダンジョンコインのキャラ一覧を表示する", () => {
    render(<CoinShopTab />);

    const activePanel = screen.getByRole("tabpanel");
    const items = within(activePanel).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual(coinShopData.dungeon_coin);
  });

  it("全コインタブのトリガーを表示する", () => {
    render(<CoinShopTab />);

    expect(screen.getByRole("tab", { name: "ダンジョン" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "アリーナ" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "プリーナ" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "クラン" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "マスター" })).toBeInTheDocument();
  });

  it("ダンジョンタブが初期選択されている", () => {
    render(<CoinShopTab />);

    const dungeonTab = screen.getByRole("tab", { name: "ダンジョン" });
    expect(dungeonTab).toHaveAttribute("data-state", "active");
  });

  it("キャラ一覧がモバイル2列・タブレット/デスクトップ4列のグリッドで配置される", () => {
    render(<CoinShopTab />);

    const list = screen.getByRole("list");
    expect(list.className).toContain("grid-cols-2");
    expect(list.className).toContain("md:grid-cols-4");
  });

  it("表示中のタブパネル内にキャラ名カードが正しい数だけ存在する", () => {
    render(<CoinShopTab />);

    const activePanel = screen.getByRole("tabpanel");
    const items = within(activePanel).getAllByRole("listitem");
    expect(items).toHaveLength(coinShopData.dungeon_coin.length);
  });
});
