import { describe, expect, it } from "vitest";
import { isWebUrl } from "./links";

describe("isWebUrl", () => {
  it("allows web links only", () => {
    expect(isWebUrl("https://github.com/markpitt/claude-overview/pull/4")).toBe(true);
    expect(isWebUrl(" HTTP://stspg.io/abc ")).toBe(true);
    expect(isWebUrl("file:///etc/passwd")).toBe(false);
    expect(isWebUrl("javascript:alert(1)")).toBe(false);
    expect(isWebUrl("ms-settings:privacy")).toBe(false);
    expect(isWebUrl("https://")).toBe(false);
    expect(isWebUrl("")).toBe(false);
  });
});
