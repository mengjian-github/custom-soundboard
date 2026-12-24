// Cookies: prose page, sections in the approved order, back to the board at the end.
import cookies from "@/content/cookies.json";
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
const content = cookies as unknown as LegalContent;

export default function CookiesPage() {
  const cta = content.ctas?.[0];
  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main">
        <section className="sb-band sb-band-page" aria-labelledby="cookies-h1">
          <div className="ss-container sb-prose">
            <h1 id="cookies-h1" className="sb-title sb-title-xl">{content.h1}</h1>
            <p className="sb-body sb-lede">{renderCopy(content.heroText)}</p>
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


function renderCopy(value: string | undefined) {
  const text = String(value ?? "");
  const chunks = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g);
  return chunks.map((chunk, index) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(chunk);
    if (bold) return <strong key={index}>{bold[1]}</strong>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(chunk);
    if (!link) return chunk;
    const label = link[1];
    const href = link[2];
    if (href.startsWith("https://")) {
      return <a key={index} href={href} data-prose-link="" rel="nofollow noopener" target="_blank">{label}</a>;
    }
    return <a key={index} href={href} data-prose-link="">{label}</a>;
  });
}
