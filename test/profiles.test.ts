import { describe, expect, test } from "bun:test";
import {
  listProfiles,
  getProfile,
  profileNames,
  DEFAULT_PROFILE,
} from "../src/profiles";

describe("profiles library", () => {
  test("exposes a non-empty library", () => {
    const all = listProfiles();
    expect(all.length).toBeGreaterThan(3);
  });

  test("getProfile finds by name", () => {
    const lime = getProfile("lime");
    expect(lime).toBeDefined();
    expect(lime?.label).toBe("Lime Green");
    expect(lime?.r).toBe(50);
    expect(lime?.g).toBe(255);
    expect(lime?.b).toBe(50);
  });

  test("getProfile finds the trifecta combo with a palette", () => {
    const t = getProfile("trifecta");
    expect(t).toBeDefined();
    expect(t?.palette?.length).toBe(3);
    // lime, teal, purple
    expect(t?.palette?.[0]?.[0]).toBe(0x32);
    expect(t?.palette?.[1]?.slice(1)).toEqual([0xff, 0xcc]);
    expect(t?.palette?.[2]?.[0]).toBe(0x9b);
  });

  test("getProfile matches by label / partial name", () => {
    expect(getProfile("teal")?.name).toBe("teal");
    expect(getProfile("Deep Ocean")?.name).toBe("ocean");
    expect(getProfile("l")?.name).toBe("lime"); // startsWith partial
  });

  test("getProfile returns undefined for unknown", () => {
    expect(getProfile("no-such-profile")).toBeUndefined();
    expect(getProfile("")).toBeUndefined();
  });

  test("profileNames lists all registry names", () => {
    const names = profileNames();
    expect(names).toContain("lime");
    expect(names).toContain("teal");
    expect(names).toContain("purple");
    expect(names).toContain("trifecta");
    expect(names).toContain("trio");
  });

  test("listProfiles returns copies (immutable)", () => {
    const a = listProfiles();
    const b = listProfiles();
    expect(a).not.toBe(b);
    a[0]!.label = "mutated";
    expect(b[0]!.label).not.toBe("mutated");
  });

  test("default profile is the studio/VR workload profile", () => {
    expect(DEFAULT_PROFILE).toBe("studio");
  });

  test("studio profile has a 5-color layout mapped to this chassis", () => {
    const s = getProfile("studio");
    expect(s).toBeDefined();
    expect(s?.palette?.length).toBe(5);
    expect(s?.speed).toBeGreaterThanOrEqual(70); // raised for VR/DAW thermals
    // front three colors: green, blue, purple
    expect(s?.palette?.[0]?.[0]).toBe(0x32); // green
    expect(s?.palette?.[1]?.[2]).toBe(0xff); // blue
    expect(s?.palette?.[2]?.[0]).toBe(0x9b); // purple
    // top fans: orange, green
    expect(s?.palette?.[3]?.[0]).toBe(0xff); // orange
    expect(s?.palette?.[4]?.[1]).toBe(0xff); // green
  });
});