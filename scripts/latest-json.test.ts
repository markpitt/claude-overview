import { describe, expect, it } from "vitest";
// @ts-expect-error: a plain .mjs script with no type declarations
import { fixLatest } from "./latest-json.mjs";

const assets = [
  { id: 802206298, name: "Claude.Overview_0.1.3_amd64.AppImage" },
  { id: 802206299, name: "Claude.Overview_0.1.3_x64-setup.exe" },
];

describe("fixLatest", () => {
  it("swaps API asset URLs for public download links and fills in the notes", () => {
    const latest = {
      version: "0.1.3",
      notes: "",
      platforms: {
        "linux-x86_64": {
          signature: "sig",
          url: "https://api.github.com/repos/markpitt/claude-overview/releases/assets/802206298",
        },
        "windows-x86_64": {
          signature: "sig",
          url: "https://api.github.com/repos/markpitt/claude-overview/releases/assets/802206299",
        },
      },
    };
    const out = fixLatest(latest, assets, "markpitt/claude-overview", "v0.1.3");
    expect(out.platforms["linux-x86_64"]).toEqual({
      signature: "sig",
      url: "https://github.com/markpitt/claude-overview/releases/download/v0.1.3/Claude.Overview_0.1.3_amd64.AppImage",
    });
    expect(out.notes).toBe("What changed in v0.1.3: https://github.com/markpitt/claude-overview/releases/tag/v0.1.3");
    expect(out.version).toBe("0.1.3");
  });

  it("keeps notes and public URLs that are already there", () => {
    const url = "https://github.com/markpitt/claude-overview/releases/download/v0.1.3/x.AppImage";
    const out = fixLatest({ notes: "Fixes.", platforms: { a: { url } } }, assets, "markpitt/claude-overview", "v0.1.3");
    expect(out.notes).toBe("Fixes.");
    expect(out.platforms.a.url).toBe(url);
  });

  it("fails on an asset the release doesn't have", () => {
    const latest = { platforms: { a: { url: "https://api.github.com/repos/o/r/releases/assets/1" } } };
    expect(() => fixLatest(latest, assets, "o/r", "v1")).toThrow(/No asset/);
  });
});
