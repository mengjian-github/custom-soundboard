import type { Metadata } from "next";
import content from "@/content/pricing.json";
import siteConfig from "@/lib/site-config.json";
import { uiStringsFor } from "@/lib/ui-strings";
import { Header, Footer, HeroTool, Section, Points, Faq } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";

export const metadata: Metadata = {
  title: content.title,
  description: content.description,
};

type PlanItem = { title: string; body: string };
type Table = { id: string; title?: string; body?: string; table: { caption?: string; columns: string[]; rows: { cells: string[] }[] } };
type Cta = { label: string; href: string; primary?: boolean; action?: string; product?: string; provider?: string };

const checkoutHref = (product: string) => `/api/pay/checkout?plan=${encodeURIComponent(product)}`;

const checkoutAttrs = (cta: Cta, moment: string) => ({
  href: checkoutHref(cta.product ?? "creator"),
  "data-shipsite-checkout": "",
  "data-product": cta.product ?? "creator",
  "data-shipsite-cta": "",
  "data-shipsite-moment": moment,
  "data-shipsite-offer": "entry-creator-intro",
});

function PlanColumn({ item, cta, recommended }: { item: PlanItem; cta?: Cta; recommended?: boolean }) {
  const [name, price] = item.title.split(" — ");
  const lines = item.body.split(". ");
  const head = lines[0].endsWith(".") ? lines[0] : lines[0] + ".";
  const rest = lines.slice(1).join(" ").trim();
  return (
    <article className={`sb-plan${recommended ? " sb-plan--featured" : ""}`}>
      <h3 className="sb-plan-name">{name}</h3>
      <p className="sb-plan-price">{price}</p>
      <p className="sb-plan-head">{head}</p>
      {rest ? <p className="sb-plan-detail">{rest}</p> : null}
      {cta ? (
        recommended ? (
          <a className="btn sb-plan-cta" {...checkoutAttrs(cta, "pricing")}>
            {cta.label}
          </a>
        ) : (
          <a className="btn sb-plan-cta" {...checkoutAttrs(cta, "pricing")}>
            {cta.label}
          </a>
        )
      ) : null}
    </article>
  );
}

export default function PricingPage() {
  const lang = siteConfig.language;
  const strings = uiStringsFor(lang);
  const plans = (content.sections.find((s) => s.id === "plans")?.items ?? []) as PlanItem[];
  const comparison = content.sections.find((s) => s.id === "comparison") as Table | undefined;
  const ctas = (content.ctas ?? []) as Cta[];
  const byProduct = new Map(ctas.map((c) => [c.product ?? "", c]));
  const first = byProduct.get("creator") ?? ctas[0];

  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main" className="page">
        <HeroTool
          title={content.h1}
          intro={content.heroText}
          lead={
            first ? (
              <a className="btn sb-btn-primary" {...checkoutAttrs(first, "pricing")}>
                {first.label}
              </a>
            ) : undefined
          }
        >
          <div className="sb-plans" data-shipsite-priceview data-shipsite-moment="pricing">
              {plans.map((item, i) => {
                const product =
                  item.title.startsWith("Free") ? "" : item.title.startsWith("Creator")
                    ? i === 2
                      ? "creator-annual"
                      : "creator"
                    : item.title.startsWith("Studio lifetime")
                      ? "studio-lifetime"
                      : i === 3
                        ? "studio-annual"
                        : "studio";
                return (
                  <PlanColumn
                    key={item.title}
                    item={item}
                    recommended={i === 1}
                    cta={product ? byProduct.get(product) : undefined}
                  />
                );
              })}
          </div>
        </HeroTool>

        {comparison ? (
          <Section id={comparison.id} title={comparison.title} lead={comparison.body}>
            <div className="ss-scroll">
              <table className="sb-table">
                <caption className="sb-table-caption">{comparison.table.caption}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="sb-table-rowlabel">
                      {""}
                    </th>
                    {comparison.table.columns.map((c) => (
                      <th key={c} scope="col">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {comparison.table.rows.map((row) => (
                    <tr key={row.cells[0]}>
                      <th scope="row" className="sb-table-rowlabel">
                        {row.cells[0]}
                      </th>
                      {row.cells.slice(1).map((cell, i) => (
                        <td key={i}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        ) : null}

        {content.faq?.length ? (
          <Section id="faq" title={(content.sections.find((s) => s.id === "faq") as { title?: string } | undefined)?.title}>
            <Faq items={content.faq} />
          </Section>
        ) : null}
      </main>
      <SiteFooter />
    </>
  );
}
