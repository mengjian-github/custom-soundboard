# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
- 2026-12-26 · 保留 1 块板、64 个音垫、120 秒及 50 MB 的原有限制。 — owner's words: "保留 1 块板、64 个音垫、120 秒及 50 MB 原限制。" — examples, not rules: 1 块板; 64 个音垫; 120 秒; 50 MB — why: 运营者明确要求维持原计划公布的限制不变。 (from owner)
- 2026-12-26 · 保持预览与正式环境隔离。 — owner's words: "复验手机和桌面，保持预览与正式隔离。" — why: 运营者要求复验时验证两种环境不互相影响。 (from owner)

## Never do
_(none yet)_

## Product decisions
- 2026-12-24 · Maker chose build: The build check's token-cascade gate passes on /: all four flagged ink/ground pairs measure >=4.5:1 as rendered, with design-direction.md section 4.1 ink roles — why: Layer = build, not draw: design-direction.md section 4.1 already specifies the exact resolution for every one of these pairs (text #191b20 is defined as "body text on light surfaces" with text-on-dark #f4f1ea for the dark field at ~15:1; mu (from run_cdc8dba5-07d)

## Open issues
- 2026-12-29 · trial_task settlement for prj_7d8c04cc-7a9: backend/trial-task.mjs + reserved-name rejection in /api/_site/events are in place, but no server-side caller exists — the soundboard job runs entirely in-browser, so no trustw — why: Product is client-only (site-config execution=client, media never leaves device); any server-side trial_task row would have no reliable server evidence of a usable delivery. settleTrialTask is ready and unit-tested for when a server-side job (e.g. paid task) e (from run_3a16070d-a74)
- 2026-12-27 · QA keeps finding: commerce:site-payment-redirect: the buyer stayed on the pricing page instead of reaching Stripe's hosted checkout (HTTP no answer) — Trace the selected buy control, its sign-in return and the response t — why: it blocked 5 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 5×] (from run_7b8697d9-182-infra-qa)
- 2026-12-27 · QA keeps finding: route-1:jtbd-e2e-failed:play:pad-grid-builder:sample:basic:tool_input_missing:mode — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_31121500-000-infra-qa)
- 2026-12-27 · QA keeps finding: real-use-run:pad-grid-builder: missing sample input [data-tool-input="mode"], in Chromium — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_31121500-000-infra-qa)
- 2026-12-26 · QA keeps finding: semantic:backend:visitor-link:/api/pay/checkout?plan=creator:the link "Get Creator — $1.99 first month" to /api/pay/checkout?plan=creator on /pricing/ answers HTTP 405 application/json {"error":"method_ — why: it blocked 3 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 3×] (from run_be1f2a1c-a67-infra-qa)
- 2026-12-26 · QA keeps finding: honest-selling:urgency-end-not-served: /api/pay/plan: the pricing contract sells creator with an offer until 2027-01-31T23:59:59.000Z, and the Worker's answer does not name it: GET /api/pay/plan answers — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_8aaefa35-2f8-infra-qa)

## Lessons
- 2027-01-01 · The upload control must be the visible bordered label (.sb-dropzone) itself wrapping the sr-only file input and a real "Choose files" button; a label.sb-label linked via htmlFor reads to QA as a borderless upload area wi — why: Post-launch findings A2/A3 flagged label.sb-label as the upload area with no edge and no Choose file control. (from run_8e268511-978)
- 2026-12-24 · Ink tokens are per-ground in this site: #191b20/#6b6a64 only on light #f4f1ea, #f4f1ea/#a8a49b only on dark #16181c, and white label text on signal orange must sit on the #d8401f deep fill (hover #b8341a) per design-dire — why: ver_cdc8dba5-07d failed the token-cascade gate on exactly these four pairs (text on background 1.03:1, muted on surface 2.20:1, accent-ink on background 1.00:1, white on accent 3.53:1) because inks set for one ground were left on another. (from run_cdc8dba5-07d)
