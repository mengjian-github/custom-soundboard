"use client";
// The site's shared chrome: the header and the footer every page renders.
// SiteHeader is a client component (it calls usePathname so aria-current is
// always right), receives the site config as a prop and paints the config's
// brand logo when one is set; the account control is the kit's own client
// component, so sign-in state never depends on this file.
import { usePathname } from "next/navigation";
import { Header, Footer } from "@/components/Layout";
import { AccountArea } from "@/components/AccountArea";
import siteConfig from "@/lib/site-config.json";
import type { SiteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";

const t = uiStringsFor((siteConfig as { language?: string }).language ?? "en");

type ChromeConfig = Pick<SiteConfig, "brandName" | "brandLogo" | "nav" | "footerGroups" | "footerNote"> & {
  brand?: { name?: string; logo?: string };
  language?: string;
};

const fallbackConfig = siteConfig as unknown as ChromeConfig;

export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg
      className="sb-brand-mark"
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 26 26"
      fill="none"
    >
      <rect x="1" y="1" width="24" height="24" rx="6" fill="var(--accent)" />
      <rect x="5.5" y="5.5" width="7" height="7" rx="2" fill="var(--background)" />
      <rect x="13.5" y="5.5" width="7" height="7" rx="2" fill="var(--background)" opacity="0.75" />
      <rect x="5.5" y="13.5" width="7" height="7" rx="2" fill="var(--background)" opacity="0.75" />
      <circle cx="17" cy="17" r="3" fill="var(--background)" />
    </svg>
  );
}

function samePage(href: string, path: string | null): boolean {
  if (!path) return false;
  const normalize = (value: string) => (value.length > 1 && value.endsWith("/") ? value.slice(0, -1) : value);
  return normalize(href) === normalize(path);
}

export function SiteHeader({ config, currentPath }: { config?: ChromeConfig; currentPath?: string }) {
  const resolved = config ?? fallbackConfig;
  const pathname = usePathname();
  const path = currentPath ?? pathname;
  const brandName = resolved.brand?.name ?? resolved.brandName ?? "Custom Soundboard";
  const nav = config && config.nav ? config.nav : fallbackConfig.nav ?? [];
  const links = nav.map((link) => (
    <a
      key={link.href}
      className="ss-header-link"
      href={link.href}
      aria-current={samePage(link.href, path) ? "page" : undefined}
    >
      {link.label}
    </a>
  ));
  return (
    <Header
      menuLabel={t.menuLabel}
      className="sb-header"
      brand={
        <a className="sb-brand" href="/" aria-label={brandName + " — home"}>
          {config?.brandLogo ? (
            <img className="brand-logo" src={config.brandLogo} alt="" width={26} height={26} />
          ) : fallbackConfig.brandLogo ? (
            <img className="brand-logo" src={fallbackConfig.brandLogo} alt="" width={26} height={26} />
          ) : (
            <BrandMark />
          )}
          <span className="sb-brand-name">{brandName}</span>
        </a>
      }
      links={links}
      actions={<AccountArea />}
    />
  );
}

export function SiteFooter({ config }: { config?: ChromeConfig }) {
  const resolved = config ?? fallbackConfig;
  const year = new Date().getFullYear();
  const footerGroups = config && config.footerGroups ? config.footerGroups : fallbackConfig.footerGroups ?? [];
  return (
    <Footer className="sb-footer" smallprint={
      <>
        <p>© {year} {resolved.brandName}. {resolved.footerNote}</p>
      </>
    }>
      {footerGroups.map((group) => (
        <div className="sb-footer-group" key={group.title}>
          <p className="sb-footer-title">{group.title}</p>
          <ul>
            {group.links.map((link) => (
              <li key={link.href}>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </Footer>
  );
}
