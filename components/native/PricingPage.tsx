import Checkout, { BoardPrice } from "./SoundboardCheckout";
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

const products = new Map([
  ["creator", "creator"], ["creator yearly", "creator-annual"],
  ["studio", "studio"], ["studio yearly", "studio-annual"],
  ["studio lifetime", "studio-lifetime"],
]);

function PlanColumn({ item, cta, recommended }: { item: PlanItem; cta?: Cta; recommended?: boolean }) {
  const [name, price] = item.title.split(" — ");
  const lines = item.body.split(". ");
  const head = lines[0].endsWith(".") ? lines[0] : lines[0] + ".";
  const rest = lines.slice(1).join(" ").trim();
  return (
    <article className={`sb-plan sb-tier${recommended ? " sb-plan--featured sb-tier-featured" : ""}`}>
      <h3 className="sb-plan-name sb-tier-name">{name}</h3>
      <p className="sb-plan-price sb-tier-price"><BoardPrice price={price} product={cta?.product} /></p>
      <p className="sb-plan-head">{head}</p>
      {rest ? <p className="sb-plan-detail sb-tier-alt">{rest}</p> : null}
      {cta ? <Checkout product={cta.product} label={cta.label} className="btn sb-plan-cta sb-btn sb-btn-primary" /> : null}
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
  const first = byProduct.get("creator");

  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main" className="page">
        <HeroTool
          title={content.h1}
          intro={content.heroText}
          lead={
            first ? (
              <Checkout product={first.product} label={first.label} className="btn sb-btn-primary sb-btn sb-btn-primary" />
            ) : undefined
          }
        >
          <div className="sb-plans sb-tiers" data-shipsite-priceview data-shipsite-moment="pricing">
              {plans.map((item, i) => {
                const product = products.get(item.title.split(" — ")[0].trim().toLowerCase());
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
            <p className="sb-comparison-note">
              Not sure you need a paid tier yet? Build and test a free{" "}
              <a href="/">custom soundboard</a> in your browser first.
            </p>
            <p className="sb-comparison-note">
              New to this? The step-by-step guide shows{" "}
              <a href="/how-to-make-a-soundboard/">how to make a soundboard with your own audio</a>{" "}
              before you pick a plan.
            </p>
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
