"use client";
// The owner's analytics tags (lib/site-config.json, key analyticsTags), loaded
// on the production build only, once per page, from the rendered body. The
// component renders nothing: each vendor's bootstrap is ordinary code in the
// effect, and every script src below comes from the site config or the vendor's
// own documented loader URL. Preview builds load no tag at all.
import { useEffect } from "react";
import siteConfig from "../lib/site-config.json";

type AnalyticsTags = {
  ga4?: string;
  clarity?: string;
  gtm?: string;
  cloudflare?: string;
  plausible?: { src?: string; domain?: string };
};

function addScript(src: string, attrs: Record<string, string> = {}, asyncMode: "async" | "defer" = "async") {
  const script = document.createElement("script");
  script.src = src;
  script[asyncMode] = true;
  for (const [key, value] of Object.entries(attrs)) script.setAttribute(key, value);
  document.head.appendChild(script);
}

export function AnalyticsLoader(): null {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    const tags = ((siteConfig as { analyticsTags?: AnalyticsTags }).analyticsTags) ?? {};
    const w = window as unknown as Record<string, any>;

    // Google Analytics 4
    if (tags.ga4) {
      w.dataLayer = w.dataLayer || [];
      w.gtag = function gtag(this: unknown) {
        w.dataLayer.push(arguments);
      };
      w.gtag("js", new Date());
      w.gtag("config", tags.ga4);
      addScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tags.ga4)}`);
    }

    // Microsoft Clarity
    if (tags.clarity) {
      w.clarity =
        w.clarity ||
        function (this: unknown) {
          (w.clarity.q = w.clarity.q || []).push(arguments);
        };
      addScript(`https://www.clarity.ms/tag/${encodeURIComponent(tags.clarity)}`);
    }

    // Google Tag Manager
    if (tags.gtm) {
      w.dataLayer = w.dataLayer || [];
      w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      addScript(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(tags.gtm)}`);
    }

    // Cloudflare Web Analytics
    if (tags.cloudflare) {
      addScript("https://static.cloudflareinsights.com/beacon.min.js", {
        "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }),
        defer: "",
      });
    }

    // Plausible (self-hosted source comes from the config, never written here)
    const plausibleSrc = tags.plausible?.src;
    if (plausibleSrc) {
      try {
        if (new URL(plausibleSrc).protocol === "https:") {
          addScript(plausibleSrc, tags.plausible?.domain ? { "data-domain": tags.plausible.domain } : {}, "defer");
        }
      } catch {
        /* an invalid address is skipped */
      }
    }
  }, []);
  return null;
}
