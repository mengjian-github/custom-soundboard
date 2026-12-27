import Link from "next/link";
import type { Metadata } from "next";
import content from "@/content/refund.json";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import siteConfig from "@/lib/site-config.json";
import { Closing, Section } from "@/components/Layout";
import { Copy } from "@/components/site/Copy";

export const metadata: Metadata = {
  title: content.title,
  description: content.description,
};

export default function RefundPage() {
  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main" className="sb-container sb-doc">
        <h1 className="sb-doc-title">{content.h1}</h1>
        <Copy className="sb-lede" text={content.heroText} />
        {content.sections.map((s) => (
          <Section key={s.id} id={s.id} title={s.title}>
            <Copy text={s.body} />
          </Section>
        ))}
        <Closing
          className="sb-band-dark"
          title="Back to Custom Soundboard"
          line={content.ctas[0].label}
          action={
            <Link className="sb-btn sb-btn-primary" href={content.ctas[0].href}>
              {content.ctas[0].label}
            </Link>
          }
        />
      </main>
      <SiteFooter />
    </>
  );
}
