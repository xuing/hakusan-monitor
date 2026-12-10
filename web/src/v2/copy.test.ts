import { describe, expect, it } from "vitest";
import { FILLER } from "@/i18n/filler";
import { V2_COPIES } from "./copy";

/** [dotted key, text] for every string in a nested copy object */
const leaves = (o: object, at = ""): [string, string][] => Object.entries(o).flatMap(([k, v]) =>
  typeof v === "string" ? [[at + k, v] as [string, string]] : typeof v === "object" && v ? leaves(v, `${at}${k}.`) : []);

describe("agy frontend copy", () => {
  it("has no filler phrases in any language", () => {
    const all = Object.entries(V2_COPIES).flatMap(([lang, copy]) => leaves(copy).map(([k, v]) => [`${lang} ${k}`, v]));
    expect(all.length).toBeGreaterThan(Object.keys(V2_COPIES).length * 100);
    expect(all.filter(([, v]) => FILLER.test(v)).map(([k, v]) => `${k}: ${v}`)).toEqual([]);
  });
});
