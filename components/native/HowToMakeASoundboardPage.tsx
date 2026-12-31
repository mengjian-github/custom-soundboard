// How to make a soundboard: the guide's approved copy, in the site's prose
// family (same band, type and section rhythm as the legal and pricing pages).
import guide from "@/content/how-to-make-a-soundboard.json";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import siteConfig from "@/lib/site-config.json";
import { Copy } from "@/components/site/Copy";
import { Faq } from "@/components/Layout";

type GuideContent = {
  h1?: string;
  heroText?: string;
  ctas?: { label: string; href: string; primary?: boolean }[];
  sections: { id: string; title?: string; body?: string; items?: { title?: string; body?: string }[] | string[] }[];
  faq?: { question: string; answer: string }[];
};
const content = guide as unknown as GuideContent;

export default function HowToMakeASoundboardPage() {
  const ctas = content.ctas ?? [];
  const primaryCta = ctas.find((cta) => cta.primary) ?? ctas[0];
  const secondaryCtas = ctas.filter((cta) => cta !== primaryCta);
  const hasPricingLink =
    ctas.some((cta) => cta.href.startsWith("/pricing")) ||
    content.sections.some((section) => (section.body ?? "").includes("/pricing"));
  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main">
        <section className="sb-band sb-band-page" aria-labelledby="how-to-make-a-soundboard-h1">
          <div className="ss-container sb-prose">
            <h1 id="how-to-make-a-soundboard-h1" className="sb-title sb-title-xl">{content.h1}</h1>
            {content.heroText ? <Copy className="sb-body sb-lede" text={content.heroText} /> : null}
            {content.sections.map((section) => (
              <section className="sb-prose-section" key={section.id} id={section.id} aria-labelledby={`${section.id}-title`}>
                <h2 className="sb-title" id={`${section.id}-title`}>{section.title}</h2>
                {section.body ? <Copy className="sb-body" text={section.body} /> : null}
                {section.items?.length ? (
                  <ul className="sb-points">
                    {section.items.map((item, index) => {
                      const card = typeof item === "string" ? { title: item } : item;
                      return (
                        <li className="sb-point" key={card.title ?? index}>
                          {card.title ? <p className="sb-point-title">{card.title}</p> : null}
                          {card.body ? <Copy className="sb-body" text={card.body} /> : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </section>
            ))}
            {content.faq?.length ? (
              <section className="sb-prose-section" id="faq" aria-label="Frequently asked questions">
                <Faq items={content.faq.map((entry, index) => ({ question: entry.question, answer: entry.answer, key: `faq-${index}` }))} />
              </section>
            ) : null}
            {primaryCta || secondaryCtas.length || !hasPricingLink ? (
              <p className="sb-prose-cta">
                {primaryCta ? (
                  <a className="sb-btn sb-btn-primary sb-btn-lg" href={primaryCta.href}>{primaryCta.label}</a>
                ) : null}{" "}
                {secondaryCtas.map((cta) => (
                  <a className="sb-btn sb-btn-ghost sb-btn-lg" key={cta.href} href={cta.href}>{cta.label}</a>
                ))}
                {!hasPricingLink ? (
                  <a className="sb-btn sb-btn-ghost sb-btn-lg" href="/pricing/">See pricing</a>
                ) : null}
              </p>
            ) : null}
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
