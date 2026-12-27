// Backup & export guide: prose in the same family as /privacy/, with the
// export walk-through rendered as ordered steps like the home page's how-to.
import backup from "@/content/backup-and-export.json";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import siteConfig from "@/lib/site-config.json";
import { Copy } from "@/components/site/Copy";

type GuideSection = {
  id: string;
  title?: string;
  body?: string;
  items?: { title?: string; body?: string }[] | string[];
};
type GuideContent = {
  h1?: string;
  heroText?: string;
  ctas?: { label: string; href: string; primary?: boolean }[];
  sections: GuideSection[];
};

const content = backup as unknown as GuideContent;
// Sections whose items are sequential actions render as ordered steps.
const stepSections = new Set(["export-in-three-steps", "worked-example"]);

export default function BackupExportPage() {
  const primary = content.ctas?.find((cta) => cta.primary) ?? content.ctas?.[0];
  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main">
        <section className="sb-band sb-band-page" aria-labelledby="backup-h1">
          <div className="ss-container sb-prose">
            <h1 id="backup-h1" className="sb-title sb-title-xl">{content.h1}</h1>
            <p className="sb-body sb-lede"><Copy text={content.heroText ?? ""} /></p>
            {content.sections.map((section) => (
              <section className="sb-prose-section" key={section.id} aria-labelledby={`${section.id}-title`}>
                <h2 className="sb-title" id={`${section.id}-title`}>{section.title}</h2>
                {section.body ? <Copy className="sb-body" text={section.body} /> : null}
                {section.items?.length ? (
                  stepSections.has(section.id) ? (
                    <ol className="sb-steps">
                      {section.items.map((item, index) => {
                        const card = typeof item === "string" ? { title: item } : item;
                        return (
                          <li className="sb-step" key={card.title ?? index}>
                            <span className="sb-step-num" aria-hidden="true">{index + 1}</span>
                            <div>
                              {card.title ? <p className="sb-step-title">{card.title}</p> : null}
                              {card.body ? <Copy className="sb-body" text={card.body} /> : null}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  ) : (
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
                  )
                ) : null}
              </section>
            ))}
            {primary ? (
              <p className="sb-prose-cta">
                <a className="sb-btn sb-btn-primary sb-btn-lg" href={primary.href}>{primary.label}</a>
              </p>
            ) : null}
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
