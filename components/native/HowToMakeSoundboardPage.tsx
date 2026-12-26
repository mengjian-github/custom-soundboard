import type { Metadata } from "next";
import content from "@/content/how-to-make-a-soundboard.json";
import siteConfig from "@/lib/site-config.json";
import { uiStringsFor } from "@/lib/ui-strings";
import { Section, Points, Cards, Faq, Closing } from "@/components/Layout";
import { renderCopy } from "@/components/site/Copy";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";

export const metadata: Metadata = {
  title: content.title,
  description: content.description,
};

type SectionEntry = {
  id: string;
  title?: string;
  lead?: string;
  body?: string;
  points?: { title?: string; body?: string }[];
  items?: { title?: string; body?: string }[];
  table?: { caption?: string; columns: string[]; rows: { cells: string[] }[] };
};

type FaqEntry = { question: string; answer: string };

const sections = content.sections as unknown as SectionEntry[];
const copy = content as typeof content & {
  nextSteps?: { title: string; text: string }[];
  nextStepsTitle?: string;
  examples?: { title: string; text: string }[];
  examplesTitle?: string;
  sectionIndexLabel?: string;
  faqTitle?: string;
  closing?: { title: string; line: string; cta: { label: string; href: string } };
  relatedPages?: { title: string; items: { title: string; text: string; href: string }[] };
};

/** The words are the copy agent's: every section keeps its text as written. */
const bodyOf = (entry: SectionEntry) => (entry.body ? <p>{renderCopy(entry.body)}</p> : null);

/** One checklist or worked-example item: its bold title, then its own words. */
const pointOf = (item: { title?: string; body?: string }) => ({
  title: item.title,
  text: item.body ? <>{item.body}</> : undefined,
});

export default function HowToMakeSoundboardPage() {
  const lang = siteConfig.language;
  const strings = uiStringsFor(lang);
  const first = sections.find((section) => section.id === "first-board");
  const example = sections.find((section) => section.id === "example-board");
  const mistakes = sections.find((section) => section.id === "common-mistakes");
  const faq = content.faq as unknown as FaqEntry[];

  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main" className="page">
        <Section id="guide" title={content.h1} lead={content.heroText}>
          <div className="ss-guide-actions">
            <a className="sb-btn sb-btn-primary" href={content.ctas[0]?.href ?? "/"} data-primary-cta="">
              {content.ctas[0]?.label ?? "Open the soundboard builder"}
            </a>
          </div>
          <nav aria-label={copy.sectionIndexLabel ?? content.title} className="ss-scroll">
            <ul className="ss-guide-index">
              {sections.map((section) => (
                <li key={section.id}>
                  <a href={`#${section.id}`}>{section.title}</a>
                </li>
              ))}
            </ul>
          </nav>
        </Section>

        {first ? (
          <Section id={first.id} title={first.title}>
            {first.items?.length ? <Points items={first.items.map(pointOf)} /> : null}
            {first.body ? <p>{renderCopy(first.body)}</p> : null}
          </Section>
        ) : null}

        {sections
          .filter((section) => section.id !== "first-board" && section.id !== "common-mistakes" && section.id !== "faq")
          .map((section) => (
            <Section key={section.id} id={section.id} title={section.title} lead={section.lead}>
              {section.items?.length ? <Points items={section.items.map(pointOf)} /> : null}
              {section.points?.length ? <Points items={section.points.map(pointOf)} /> : null}
              {bodyOf(section)}
              {section.table ? (
                <table>
                  {section.table.caption ? <caption>{section.table.caption}</caption> : null}
                  <thead>
                    <tr>
                      <th scope="col">&nbsp;</th>
                      {section.table.columns.map((column) => (
                        <th key={column} scope="col">{column}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {section.table.rows.map((row) => (
                      <tr key={row.cells.join("|")}>
                        <th scope="row">{row.cells[0]}</th>
                        {row.cells.slice(1).map((cell, index) => (
                          <td key={index}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
            </Section>
          ))}

        {mistakes?.items?.length ? (
          <Section id={mistakes.id} title={mistakes.title}>
            <Cards>
              {mistakes.items.map((item) => (
                <article className="ss-card" key={item.title ?? item.body}>
                  <h3 className="ss-card-title">{item.title}</h3>
                  {item.body ? <p className="ss-card-text">{renderCopy(item.body)}</p> : null}
                </article>
              ))}
            </Cards>
            {bodyOf(mistakes)}
          </Section>
        ) : null}

        {copy.nextSteps?.length ? (
          <Section id="next-steps" title={copy.nextStepsTitle}>
            <Points items={copy.nextSteps.map((step) => ({ title: step.title, text: step.text }))} />
          </Section>
        ) : null}

        {copy.examples?.length ? (
          <Section id="examples" title={copy.examplesTitle}>
            <Cards>
              {copy.examples.map((example) => (
                <article className="ss-card" key={example.title}>
                  <h3 className="ss-card-title">{example.title}</h3>
                  <p className="ss-card-text">{example.text}</p>
                </article>
              ))}
            </Cards>
          </Section>
        ) : null}

        {faq.length ? (
          <Section id="faq" title={copy.faqTitle ?? "Frequently asked questions"}>
            <Faq items={faq} />
          </Section>
        ) : null}

        {copy.relatedPages?.items?.length ? (
          <Section id="related" title={copy.relatedPages.title}>
            <Cards>
              {copy.relatedPages.items.map((item) => (
                <article className="sb-card" key={item.href}>
                  <h3 className="sb-point-title">{item.title}</h3>
                  <p className="sb-body">{renderCopy(item.text)}</p>
                  <p className="sb-body">
                    <a href={item.href}>{item.title}</a>
                  </p>
                </article>
              ))}
            </Cards>
          </Section>
        ) : null}

        {copy.closing ? (
          <Closing
            id="closing"
            title={copy.closing.title}
            line={copy.closing.line}
            action={
              <a className="sb-btn sb-btn-primary" href={copy.closing.cta.href}>
                {copy.closing.cta.label}
              </a>
            }
          />
        ) : null}
      </main>
      <SiteFooter />
    </>
  );
}
