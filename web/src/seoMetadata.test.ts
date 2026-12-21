// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import indexHtml from "../index.html?raw";
import appSource from "./App.tsx?raw";

describe("SEO metadata and entity attribution", () => {
  it("sets a concise title ending with | Zuhal Karadavut without em-dashes", () => {
    const titleMatch = indexHtml.match(/<title>([^<]+)<\/title>/);
    expect(titleMatch).not.toBeNull();
    const title = titleMatch![1].trim();
    expect(title.endsWith(" | Zuhal Karadavut")).toBe(true);
    expect(title.length).toBeLessThanOrEqual(65);
    expect(indexHtml.includes("\u2014")).toBe(false);
  });

  it("includes canonical URL, author meta, description, OpenGraph, and Twitter tags", () => {
    expect(indexHtml).toContain('<meta name="author" content="Zuhal Karadavut" />');
    expect(indexHtml).toContain(
      'href="https://zuhalsicimkaradavut.com/dynamics-release-gate/"'
    );
    expect(indexHtml).toContain('rel="canonical"');
    expect(indexHtml).toContain('<meta property="og:site_name" content="Zuhal Karadavut" />');
    expect(indexHtml).toContain('<meta property="og:type" content="website" />');
    expect(indexHtml).toContain('property="og:title"');
    expect(indexHtml).toContain('property="og:description"');
    expect(indexHtml).toContain('property="og:url"');
    expect(indexHtml).toContain('<meta name="twitter:card" content="summary" />');
  });

  it("embeds valid JSON-LD linking #person and #website entities", () => {
    const ldMatch = indexHtml.match(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/
    );
    expect(ldMatch).not.toBeNull();
    const ld = JSON.parse(ldMatch![1]) as {
      "@type": string;
      url: string;
      author: { "@type": string; "@id": string; name: string; url: string };
      isPartOf: { "@id": string };
    };
    expect(["SoftwareApplication", "WebApplication"]).toContain(ld["@type"]);
    expect(ld.url).toBe("https://zuhalsicimkaradavut.com/dynamics-release-gate/");
    expect(ld.author).toEqual({
      "@type": "Person",
      "@id": "https://zuhalsicimkaradavut.com/#person",
      name: "Zuhal Karadavut",
      url: "https://zuhalsicimkaradavut.com/",
    });
    expect(ld.isPartOf["@id"]).toBe("https://zuhalsicimkaradavut.com/#website");
  });

  it("provides crawlable author links in both noscript HTML and rendered App UI", () => {
    const noscriptMatch = indexHtml.match(/<noscript>([\s\S]*?)<\/noscript>/);
    expect(noscriptMatch).not.toBeNull();
    expect(noscriptMatch![1]).toContain(
      '<a href="https://zuhalsicimkaradavut.com/">Zuhal Karadavut</a>'
    );
    expect(appSource).toContain(
      '<a href="https://zuhalsicimkaradavut.com/">Zuhal Karadavut</a>'
    );
    expect(appSource.includes("\u2014")).toBe(false);
  });
});
