import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { NAV } from "./nav";

// index.html derives the mount prefix from the page URL; run that snippet.
const snippetOf = (page: string) => readFileSync(path.resolve(import.meta.dirname, "../..", page), "utf8")
  .match(/<script>\s*(\/\/ Mount prefix[\s\S]*?)<\/script>/)![1];
const snippet = snippetOf("index.html");

function baseFor(pathname: string, code = snippet): string {
  const head = { appended: "" as string, appendChild(el: { href: string }) { this.appended = el.href; } };
  const doc = { head, createElement: () => ({ href: "" }) };
  new Function("location", "document", code)({ pathname }, doc);
  return head.appended;
}

describe("index.html mount prefix", () => {
  it("reads the proxy prefix from any page URL", () => {
    expect(baseFor("/hakusan/")).toBe("/hakusan/");
    expect(baseFor("/hakusan")).toBe("/hakusan/");
    expect(baseFor("/hakusan/slurm")).toBe("/hakusan/");
  });

  it("is the root at the site root", () => {
    expect(baseFor("/")).toBe("/");
    expect(baseFor("/jobs")).toBe("/");
  });

  it("knows every routed page", () => {
    for (const item of NAV.filter((n) => n.path !== "/")) {
      expect(baseFor(`/hakusan${item.path}`)).toBe("/hakusan/");
    }
  });
});

describe("agy.html mount prefix", () => {
  // the agy frontend's routes, read from its router (src/v2/app.tsx)
  const app = readFileSync(path.resolve(import.meta.dirname, "../v2/app.tsx"), "utf8");
  const routes = [...app.matchAll(/path="(\/[^"*]+)"/g)].map((m) => m[1]);
  const agy = snippetOf("agy.html");
  it("knows every routed page of the agy frontend", () => {
    expect(routes.length).toBeGreaterThan(5);
    for (const route of routes) expect(baseFor(`/agy${route}`, agy), route).toBe("/agy/");
  });
  it("is the mount point itself", () => {
    expect(baseFor("/agy/", agy)).toBe("/agy/");
    expect(baseFor("/hakusan/agy/", agy)).toBe("/hakusan/agy/");
  });
});
