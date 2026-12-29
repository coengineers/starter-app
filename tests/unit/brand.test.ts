import { describe, expect, it } from "vitest";
import { brandIdentity } from "../../apps/web/src/ui/brandIdentity";

const wordmark = {
  name: "Second Wind",
  logoUrl: "/brand/logo.svg",
  logoIncludesName: true,
};

describe("brand identity", () => {
  it("shows the name as text when there is no logo", () => {
    const input = { ...wordmark, logoUrl: null };
    for (const showName of [false, true]) {
      expect(brandIdentity(input, showName)).toEqual({
        showLogo: false,
        showText: true,
        logoAlt: "",
      });
    }
  });
  it("shows the logo once, with no name text, when the logo already spells the name", () => {
    for (const showName of [false, true]) {
      expect(brandIdentity(wordmark, showName)).toEqual({
        showLogo: true,
        showText: false,
        logoAlt: "Second Wind",
      });
    }
  });
  it("keeps the name beside a logo that does not include it, where the name is asked for", () => {
    const icon = { ...wordmark, logoIncludesName: false };
    expect(brandIdentity(icon, false)).toEqual({
      showLogo: true,
      showText: false,
      logoAlt: "Second Wind",
    });
    expect(brandIdentity(icon, true)).toEqual({
      showLogo: true,
      showText: true,
      logoAlt: "",
    });
  });
});
