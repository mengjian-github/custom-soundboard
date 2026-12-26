// The home page: the pad-grid soundboard first, on its dark signal field,
// then the page's approved sections in the order content/home.json gives.
import siteConfig from "@/lib/site-config.json";
import home from "@/content/home.json";
import { soundboardStrings } from "@/lib/soundboard";
import type { PaywallOffer } from "@/components/Paywall";
import PadGridBuilder from "@/components/native/PadGridBuilder";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { Copy } from "@/components/site/Copy";

type HomeSection = {
  id: string;
  title?: string;
  body?: string;
  items?: { title?: string; body?: string }[] | string[];
  steps?: { title?: string; body?: string }[];
};
type HomeContent = {
  title?: string;
  description?: string;
  h1?: string;
  heroText?: string;
  ctas?: { label: string; href: string; primary?: boolean }[];
  sections: HomeSection[];
  faq?: { question: string; answer: string }[];
};
const content = home as unknown as HomeContent;

export default function HomePage() {
  const config = siteConfig as {
    projectId?: string;
    language?: string;
    payments?: {
      entryOffer?: PaywallOffer;
      tiers?: { id?: string; name?: string; price?: number; limits?: Record<string, number> }[];
    };
  };
  const pay = config.payments ?? {};
  const tiers = pay.tiers ?? [];
  const free = tiers.find((tier) => !tier.price) ?? {};
  const entryTierId = pay.entryOffer?.tierId ?? "creator";
  const entry = tiers.find((tier) => tier.id === entryTierId) ?? {};
  const ctaPrimary = content.ctas?.find((cta) => cta.primary) ?? content.ctas?.[0];

  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main">
        <section className="sb-hero" aria-labelledby="home-h1">
          <h1 id="home-h1" className="sb-hero-title">{content.h1}</h1>
          <p className="sb-hero-lede">{renderCopy(content.heroText)}</p>
          <PadGridBuilder
            strings={{...soundboardStrings,
              dropzoneHint:"MP3, WAV, OGG, FLAC, AAC, WebM or M4A · 50 MB and 120 seconds per clip",
              boardsNote:"{n} of {max} local boards used",
              limitWorkaround:"Export your current board before replacing it.",
              errors:{...soundboardStrings.errors,fileTooLarge:"This file is over 50 MB. Choose a smaller clip."}
            }}
            projectId={config.projectId ?? ""}
            entryOffer={pay.entryOffer as PaywallOffer}
            freePlanLabel={(free.name as string) ?? "Free"}
            entryPlanLabel={(entry.name as string) ?? "Creator"}
            freeMaxBoards={free.limits?.boards ?? 1}
            entryMaxBoards={entry.limits?.boards ?? 5}
          />
        </section>

        {content.sections.map((section) => (
          <section
            key={section.id}
            id={section.id === "tool" ? "board-guide" : section.id}
            className={section.id === "tool" ? "sb-band sb-band-dark" : "sb-band"}
            aria-labelledby={`${section.id}-title`}
          >
            <div className="ss-container sb-section">
              {section.id === "start" ? (
                <div className="sb-start">
                  <h2 className="sb-title" id={`${section.id}-title`}>{section.title}</h2>
                  <p className="sb-body">{renderCopy(section.body)}</p>
                  {ctaPrimary ? (
                    <p className="sb-start-row">
                      <a className="sb-btn sb-btn-primary sb-btn-lg" href={ctaPrimary.href}>{ctaPrimary.label}</a>
                    </p>
                  ) : null}
                </div>
              ) : (
                <>
                  {section.title ? <h2 className="sb-title" id={`${section.id}-title`}>{section.title}</h2> : null}
                  {section.body ? <Copy className="sb-body" text={section.body} /> : null}
                  {section.steps?.length ? (
                    <ol className="sb-steps">
                      {section.steps.map((step, index) => (
                        <li key={step.title ?? index} className="sb-step">
                          <span className="sb-step-num" aria-hidden="true">{index + 1}</span>
                          <div>
                            {step.title ? <p className="sb-step-title">{step.title}</p> : null}
                            {step.body ? <p className="sb-body">{renderCopy(step.body)}</p> : null}
                          </div>
                        </li>
                      ))}
                    </ol>
                  ) : null}
                  {section.items?.length ? (
                    <ul className={section.id === "who" ? "sb-cards" : "sb-points"}>
                      {section.items.map((item, index) => {
                        const card = typeof item === "string" ? { title: item } : item;
                        return (
                          <li key={card.title ?? index} className={section.id === "who" ? "sb-card" : "sb-point"}>
                            {card.title ? <p className="sb-point-title">{card.title}</p> : null}
                            {card.body ? <Copy className="sb-body" text={card.body} /> : null}
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </>
              )}
            </div>
          </section>
        ))}

        {content.faq?.length ? (
          <section className="sb-band" aria-labelledby="faq-title">
            <div className="ss-container sb-section">
              <h2 className="sb-title" id="faq-title">Questions about the board</h2>
              <div className="sb-faq">
                {content.faq.map((entry) => (
                  <details className="sb-faq-item" key={entry.question}>
                    <summary>{entry.question}</summary>
                    <p className="sb-body">{renderCopy(entry.answer)}</p>
                  </details>
                ))}
              </div>
            </div>
          </section>
        ) : null}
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
