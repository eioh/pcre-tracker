import { lazy } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LazyTab } from "./LazyTab";

describe("LazyTab", () => {
  beforeEach(() => {
    // React は受け止めたエラーもコンソールへ出すため、テストの出力を汚さないように止める。
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("読み込みが終わるまで読み込み中と表示し、終わったら中身を表示する", async () => {
    const Content = lazy(async () => ({ default: () => <p>タブの中身</p> }));
    render(
      <LazyTab>
        <Content />
      </LazyTab>,
    );
    expect(screen.getByText("読み込み中...")).toBeInTheDocument();
    expect(await screen.findByText("タブの中身")).toBeInTheDocument();
  });

  it("タブの読み込みに失敗したら案内を出し、タブの外の表示は残す", async () => {
    const Broken = lazy(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module")));
    render(
      <>
        <header>ヘッダー</header>
        <LazyTab>
          <Broken />
        </LazyTab>
      </>,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("この画面を表示できませんでした");
    expect(screen.getByText("ヘッダー")).toBeInTheDocument();
  });

  it("案内の「再読み込み」でページを再読み込みする", async () => {
    const reload = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...originalLocation, reload } });
    const Broken = lazy(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module")));
    render(
      <LazyTab>
        <Broken />
      </LazyTab>,
    );
    try {
      fireEvent.click(await screen.findByRole("button", { name: "再読み込み" }));
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
    }
  });
});
