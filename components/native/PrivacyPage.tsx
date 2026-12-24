// Privacy: prose page, sections in the approved order, back to the board at the end.
import privacy from "@/content/privacy.json";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import siteConfig from "@/lib/site-config.json";
import { Copy } from "@/components/site/Copy";

type LegalContent = {
  h1?: string;
  heroText?: string;
  ctas?: { label: string; href: string; primary?: boolean }[];
  sections: { id: string; title?: string; body?: string; items?: { title?: string; body?: string }[] | string[] }[];
  faq?: { question: string; answer: string }[];
};
const content = privacy as unknown as LegalContent;

export default function PrivacyPage() {
  const cta = content.ctas?.[0];
  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main">
        <section className="sb-band sb-band-page" aria-labelledby="privacy-h1">
          <div className="ss-container sb-prose">
            <h1 id="privacy-h1" className="sb-title sb-title-xl">{content.h1}</h1>
            <p className="sb-body sb-lede">{content.heroText}</p>
            {content.sections.map((section) => (
              <section className="sb-prose-section" key={section.id} aria-labelledby={`${section.id}-title`}>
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
            {cta ? (
              <p className="sb-prose-cta">
                <a className="sb-btn sb-btn-primary sb-btn-lg" href={cta.href}>{cta.label}</a>
              </p>
            ) : null}
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
