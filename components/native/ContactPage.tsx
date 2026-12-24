"use client";

// Contact: the working form first — what a visitor needs before anything else —
// then what to write, what helps, and what support cannot do.
import { useState } from "react";
import contact from "@/content/contact.json";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import siteConfig from "@/lib/site-config.json";
import { Copy } from "@/components/site/Copy";

type ContactContent = {
  h1?: string;
  heroText?: string;
  ctas?: { label: string; href: string; primary?: boolean }[];
  sections: { id: string; title?: string; body?: string; items?: { title?: string; body?: string }[] | string[] }[];
  faq?: { question: string; answer: string }[];
};
const content = contact as unknown as ContactContent;

export default function ContactPage() {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setStatus("Sending…");
    try {
      const response = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: String(data.get("email") ?? ""),
          message: String(data.get("message") ?? ""),
          topic: String(data.get("topic") ?? ""),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (response.ok && body.ok) {
        setStatus("Your message is stored. We reply to the address you gave, usually within two business days.");
        form.reset();
      } else {
        setStatus(`Not stored: ${body.error ?? `the site returned ${response.status}`}. Try again, or write to hello@customsoundboard.net.`);
      }
    } catch {
      setStatus("Not stored: the network request failed. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const cta = content.ctas?.[0];

  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main">
        <section className="sb-band sb-band-page" aria-labelledby="contact-h1">
          <div className="ss-container sb-section sb-contact-grid">
            <div>
              <h1 id="contact-h1" className="sb-title sb-title-xl">{content.h1}</h1>
              <p className="sb-body sb-lede">{renderCopy(content.heroText)}</p>
              <form className="sb-form" data-shipsite-contact onSubmit={submit}>
                <div className="sb-field">
                  <label htmlFor="contact-topic">What is it about</label>
                  <select id="contact-topic" name="topic" defaultValue="boards">
                    <option value="boards">Building or using a board</option>
                    <option value="billing">Billing or a charge</option>
                    <option value="account">Account, sign-in or cloud boards</option>
                    <option value="other">Something else</option>
                  </select>
                </div>
                <div className="sb-field">
                  <label htmlFor="contact-email">Your email, for the reply</label>
                  <input id="contact-email" name="email" type="email" required autoComplete="email" />
                </div>
                <div className="sb-field">
                  <label htmlFor="contact-message">Your message</label>
                  <textarea id="contact-message" name="message" rows={6} required />
                </div>
                <button className="sb-btn sb-btn-primary sb-btn-lg" type="submit" disabled={busy} aria-busy={busy}>
                  {busy ? "Sending…" : "Send the message"}
                </button>
                <p className="sb-body sb-form-status" data-shipsite-status role="status" aria-live="polite">{status}</p>
              </form>
            </div>
            <aside className="sb-contact-aside">
              <p className="sb-point-title">Write directly</p>
              <p className="sb-body">
                Prefer email? Write to <a href="mailto:hello@customsoundboard.net">hello@customsoundboard.net</a> — it reaches the same inbox as this form.
              </p>
              {cta ? (
                <p className="sb-contact-cta">
                  <a className="sb-btn sb-btn-secondary" href={cta.href}>{cta.label}</a>
                </p>
              ) : null}
            </aside>
          </div>
        </section>

        {content.sections.map((section) => (
          <section className="sb-band" key={section.id} aria-labelledby={`${section.id}-title`}>
            <div className="ss-container sb-section">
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
            </div>
          </section>
        ))}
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
