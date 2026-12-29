// The site's Worker API: sign-in session state, payments, contact, events and
// conversion proof. Routes are declared in backend/contract.json; worker.mjs
// mounts this router before the static ASSETS fetch. Read-only platform modules
// (lib/shipsite-auth.mjs, lib/shipsite-relay.mjs) are mounted by worker.mjs.

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
  });

const text = (body, status = 200) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

const bad = (status, error) => json({ error }, status);

function host(request, env) {
  const explicit = env && env.NEXT_PUBLIC_SITE_URL ? String(env.NEXT_PUBLIC_SITE_URL) : "";
  if (explicit) return explicit.replace(/\/$/, "");
  return new URL(request.url).origin.replace(/\/$/, "");
}

function hasPaymentKey(env) {
  if (!env) return false;
  return Boolean(env.STRIPE_SECRET_KEY || env.PAYMENT_SECRET_KEY || env.PAYMENT_API_KEY);
}

/** The tier a price id belongs to, or null when the price is not this project's. */
function tierForPrice(priceId, env) {
  if (!priceId) return null;
  const priceMap = parseJson(env.PAYMENT_PRICE_IDS);
  const tiers = parseJson(env.PAYMENT_TIERS);
  if (priceMap) {
    const entry = Object.entries(priceMap).find(([, id]) => id === priceId);
    if (entry) return entry[0];
  }
  if (Array.isArray(tiers)) {
    const match = tiers.find((t) => t && (t.monthPriceId === priceId || t.yearPriceId === priceId || t.priceId === priceId));
    if (match) return match.id;
  }
  return null;
}

const stripeKey = (env) => env.STRIPE_SECRET_KEY || env.PAYMENT_SECRET_KEY || "";

function parseJson(raw) {
  if (!raw) return null;
  try {
    return JSON.parse(String(raw));
  } catch {
    return null;
  }
}

async function stripeRequest(env, path, options = {}) {
  const key = stripeKey(env);
  const base = env.STRIPE_API_BASE || "https://api.stripe.com";
  const params = options.params;
  const init = {
    method: options.method || "GET",
    headers: {
      authorization: `Bearer ${key}`,
      ...(options.body || params ? { "content-type": "application/x-www-form-urlencoded" } : {}),
    },
  };
  if (params) init.body = new URLSearchParams(params).toString();
  const response = await fetch(base + path, init);
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, body };
}

// A session id is never written into a page or a URL: it lives in an HttpOnly
// cookie on this site's own origin (owner-accounts.md, Sign-in).
function readCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

async function currentSession(request, env) {
  const token = readCookie(request, "shipsite_session");
  if (token && env.DB) {
    if (!/^[a-zA-Z0-9_-]{16,128}$/.test(token)) return null;
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),v=>v.toString(16).padStart(2,"0")).join("");
    const row=await env.DB.prepare("SELECT * FROM shipsite_sessions WHERE token_hash=?").bind(hash).first().catch(()=>null);
    if (!row?.user_sub || !row.expires_at || !(Date.parse(row.expires_at)>Date.now())) return null;
    return {...row,user_id:row.user_sub,email:row.user_email};
  }
  const sid = readCookie(request, "ss_session");
  if (!sid || !env.DB) return null;
  try {
    const row = await env.DB.prepare("SELECT * FROM shipsite_sessions WHERE id = ?").bind(sid).first();
    if (!row || row.token_hash || !row.expires_at || !(Date.parse(row.expires_at)>Date.now())) return null;
    return row;
  } catch {
    return null;
  }
}

function sessionCookie(sid, expiresAt) {
  const maxAge = Math.max(0, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000));
  return `ss_session=${encodeURIComponent(sid)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

// ---------------------------------------------------------------- auth ----

async function handleAuthMe(request, env) {
  const session = await currentSession(request, env);
  if (!session) return json({ user: null });
  let plan = { tier: "free" };
  try {
    const order = await env.DB.prepare(
      "SELECT tier_id, period FROM shipsite_orders WHERE session_id = ? AND status = 'paid' ORDER BY created_at DESC LIMIT 1",
    ).bind(session.id).first();
    if (order && order.tier_id) plan = { tier: order.tier_id, period: order.period || "month" };
  } catch {
    /* no database yet: the session alone still identifies the visitor */
  }
  return json({ user: { id: session.user_id || null, email: session.email || null }, plan });
}

// Fallback for when the unified bridge is unbound (the kit serves /api/auth/config
// itself once SHIPSITE_SIGN_IN_BROKER / _KEY are bound on the Worker).
async function handleAuthConfig(_request, env) {
  const ready = typeof env?.SHIPSITE_SIGN_IN_BROKER === "string" && env.SHIPSITE_SIGN_IN_BROKER.trim() !== "" &&
    typeof env?.SHIPSITE_SIGN_IN_BROKER_KEY === "string" && env.SHIPSITE_SIGN_IN_BROKER_KEY.trim() !== "";
  return json({ sign_in_ready: ready });
}

async function handleAuthLogout(request, env) {
  const sid = readCookie(request, "ss_session");
  if (sid && env.DB) {
    try {
      await env.DB.prepare("DELETE FROM shipsite_sessions WHERE id = ?").bind(sid).run();
    } catch {
      /* the cookie is cleared either way */
    }
  }
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
      "set-cookie": "ss_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
    },
  });
}

// ----------------------------------------------------------------- pay ----

async function handlePayStatus(request, env) {
  const key = stripeKey(env);
  const mode = key.startsWith("sk_live_") || key.startsWith("rk_live_")
    ? "live"
    : key
      ? "test"
      : "setup";
  const products = parseJson(env.PAYMENT_PRICE_IDS) || {};
  return json({
    keysBound: hasPaymentKey(env),
    mode,
    project: env.SHIPSITE_PROJECT_ID || "",
    products,
    requiresBilling: false,
    publicSalesAllowed: hasPaymentKey(env),
    checkout_ready: hasPaymentKey(env),
  });
}

// The offer clock is server-owned and independent of sales readiness.
const creatorCutoff = "2027-01-31T23:59:59.000Z";
const boardRates = {creator: {month:299, year:2900}, studio:{month:999, year:9900}};
const firstRates = {month:199, year:1999};
function boardOffers(now=Date.now()) {
  const active = now < Date.parse(creatorCutoff);
  return ["creator", "creator-annual"].map(plan=>({plan,ends_at:creatorCutoff,active}));
}

async function boardTerms(env,session,tier,period,priceId) {
  if (env.SHIPSITE_PROJECT_ID !== "prj_7d8c04cc-7a9" || !/^price_[a-zA-Z0-9]+$/.test(priceId)) return null;
  const live = env.SHIPSITE_ENVIRONMENT==="production";
  if (!live && env.SHIPSITE_ENVIRONMENT!=="preview") return null;
  if (live ? !/^(sk|rk)_live_/.test(stripeKey(env)) : !/^(sk|rk)_test_/.test(stripeKey(env))) return null;
  const rate=boardRates[tier]?.[period];
  const result=await stripeRequest(env,"/v1/prices/"+encodeURIComponent(priceId));
  const p=result.body;
  if (!result.ok || !rate || p.id!==priceId || p.active!==true || p.livemode!==live || p.unit_amount!==rate ||
      p.currency!=="usd" || p.recurring?.interval!==period || p.recurring?.interval_count!==1 ||
      (p.metadata?.shipsite_project_id || p.metadata?.project_id)!==env.SHIPSITE_PROJECT_ID ||
      (p.metadata?.project_id && p.metadata.project_id!==env.SHIPSITE_PROJECT_ID)) return null;
  if (tier!=="creator" || !boardOffers()[0].active) return {cents:rate,coupon:null};
  if (session) {
    const prior=await env.DB.prepare("SELECT 1 FROM shipsite_orders WHERE project_id=? AND (user_id=? OR (user_id IS NULL AND session_id=?)) AND status IN ('paid','refunded') LIMIT 1")
      .bind(env.SHIPSITE_PROJECT_ID,session.user_id ?? null,session.id ?? null).first();
    if (prior) return {cents:rate,coupon:null};
  }
  const coupon=p.metadata?.intro_coupon;
  if (!coupon) return null;
  const check=await stripeRequest(env,"/v1/coupons/"+encodeURIComponent(coupon));
  const promo=check.body;
  if (!check.ok || promo?.id!==coupon || !promo.valid || promo.duration!=="once" || promo.currency!=="usd" ||
      promo.livemode!==live || promo.amount_off!==rate-firstRates[period] ||
      (promo.applies_to?.products && !promo.applies_to.products.includes(p.product)) ||
      (promo.metadata?.shipsite_project_id && promo.metadata.shipsite_project_id!==env.SHIPSITE_PROJECT_ID) ||
      !boardOffers()[0].active) return null;
  return {cents:firstRates[period],coupon};
}

async function handlePayPlan(request, env) {
  const session = await currentSession(request, env);
  const base = {
    signed_in: Boolean(session),
    offers: boardOffers(),
    tier: "free",
    period: null,
    checkout_ready: hasPaymentKey(env),
    publicSalesAllowed: hasPaymentKey(env),
    limits: { boards: 1, board_versions: 3, clip_length_seconds: 120, export_mb: 50, upload_mb: 50, pads: 64 },
    plan_tier: null,
    plan_period: null,
    plan_expires_at: null,
    plan_state: session ? "free" : "signed_out",
  };
  if (!session || !env.DB) return json(base);
  try {
    const order = await env.DB.prepare(
      "SELECT tier_id, period, created_at, provider_order_id FROM shipsite_orders WHERE session_id = ? AND status = 'paid' ORDER BY created_at DESC LIMIT 1",
    ).bind(session.id).first();
    if (order && order.tier_id) {
      const paid = { ...base, tier: order.tier_id, plan_tier: order.tier_id, plan_period: order.period || "month", plan_state: "active" };
      const tier = (parseJson(env.PAYMENT_TIERS) || []).find((t) => t && t.id === order.tier_id);
      if (tier && tier.limits) paid.limits = tier.limits;
      return json(paid);
    }
  } catch {
    /* no paid order on this session */
  }
  return json(base);
}

// Plan names a plain checkout link may carry in the query (?plan=creator).
const CHECKOUT_PLANS = {
  creator: { tier: "creator", period: "month" },
  "creator-annual": { tier: "creator", period: "year" },
  studio: { tier: "studio", period: "month" },
  "studio-annual": { tier: "studio", period: "year" },
  "studio-lifetime": { tier: "studio-lifetime", period: null },
};

async function handlePayCheckout(request, env) {
  const url = new URL(request.url);
  let tierId, period;
  if (request.method === "GET") {
    // A browser navigation (a plain checkout link): the tier comes from the
    // query and the buyer lands on the provider's hosted page (303 below).
    const plan = url.searchParams.get("plan");
    const fromQuery = plan ? CHECKOUT_PLANS[plan]
      : url.searchParams.get("tier")
        ? { tier: url.searchParams.get("tier"), period: url.searchParams.get("period") }
        : null;
    if (!fromQuery) return bad(400, "invalid_plan");
    tierId = fromQuery.tier;
    period = fromQuery.period;
  } else {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some(k => !["tier_id", "tier", "period"].includes(k)) ||
        ("tier_id" in body && "tier" in body && body.tier_id !== body.tier)) return bad(400, "invalid_plan");
    tierId = "tier_id" in body ? body.tier_id : body.tier;
    period = body.period;
  }
  const lifetime = tierId === "studio-lifetime";
  if (!lifetime && (typeof period !== "string" || !["creator", "studio"].includes(tierId) || !["month", "year"].includes(period)) ||
      (lifetime && period != null)) return bad(400, "invalid_plan");
  const status = await (await handlePayStatus(request, env)).json();
  if (!status.publicSalesAllowed || !status.checkout_ready || !stripeKey(env) ||
      !env.DB || !env.SHIPSITE_PROJECT_ID) return bad(503, "checkout_unavailable");
  const priceMap = status.products;
  const priceId = lifetime ? (priceMap["studio-lifetime"] ?? priceMap["studio-lifetime_once"])
    : priceMap[tierId + "_" + period] ?? (period === "month" ? priceMap[tierId] : undefined);
  const expectedKeys = lifetime ? ["studio-lifetime", "studio-lifetime_once"] : [tierId + "_" + period];
  if (!lifetime && period === "month") expectedKeys.push(tierId);
  const session = await currentSession(request, env);
  if (typeof priceId !== "string" || !priceId.trim() ||
      Object.entries(priceMap).some(([key, id]) => id === priceId && !expectedKeys.includes(key))) {
    return bad(404, "unknown_tier");
  }
  let terms = null;
  if (lifetime) {
    // One-time purchase: the bound price must be this project's active USD one-time price.
    const live = env.SHIPSITE_ENVIRONMENT === "production";
    const result = await stripeRequest(env, "/v1/prices/" + encodeURIComponent(priceId)).catch(() => ({ ok: false, body: null }));
    const p = result.body;
    if (result.ok && p && p.id === priceId && p.active === true && p.livemode === live &&
        p.type === "one_time" && typeof p.unit_amount === "number" && p.unit_amount > 0 &&
        p.currency === "usd" &&
        (p.metadata?.shipsite_project_id || p.metadata?.project_id) === env.SHIPSITE_PROJECT_ID) {
      terms = { cents: p.unit_amount, coupon: null };
    }
  } else {
    terms = await boardTerms(env, session, tierId, period, priceId).catch(() => null);
  }
  if (!terms) return bad(503,"offer_unavailable");
  const origin = host(request, env);
  const merchantReference = `sb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  if (env.DB) {
    try {
      await env.DB.prepare(
        "INSERT INTO shipsite_orders (id, session_id, user_id, project_id, tier_id, period, amount_usd, currency, status, merchant_reference, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
      )
        .bind(
          `ord_${merchantReference}`,
          session ? session.id : null,
          session && session.user_id ? session.user_id : null,
          env.SHIPSITE_PROJECT_ID || "",
          tierId,
          period,
          terms.cents / 100,
          "USD",
          merchantReference,
          new Date().toISOString(),
        )
        .run();
    } catch {
      return bad(503, "checkout_unavailable");
    }
  }
  if (terms.coupon && !boardOffers()[0].active) return bad(409,"offer_expired");
  const created = await stripeRequest(env, "/v1/checkout/sessions", {
    method: "POST",
    params: {
      mode: lifetime ? "payment" : "subscription",
      success_url: `${origin}/pricing/?checkout=success`,
      cancel_url: `${origin}/pricing/?checkout=cancelled`,
      "line_items[0][price]": priceId,
      ...(terms.coupon ? {"discounts[0][coupon]":terms.coupon} : {}),
      "metadata[period]": lifetime ? "once" : period,
      "line_items[0][quantity]": "1",
      "metadata[shipsite_project_id]": env.SHIPSITE_PROJECT_ID || "",
      "metadata[shipsite_tier_id]": tierId,
      "metadata[shipsite_merchant_reference]": merchantReference,
    },
  });
  if (!created.ok || !created.body.url || created.body.amount_total!==terms.cents || created.body.currency!=="usd" ||
      created.body.livemode!==(env.SHIPSITE_ENVIRONMENT==="production")) return bad(503,"checkout_unavailable");
  // The redirect must be the provider's own hosted page: an https URL it returned.
  try { if (new URL(created.body.url).protocol !== "https:") return bad(503,"checkout_unavailable"); } catch { return bad(503,"checkout_unavailable"); }
  if (request.method === "GET") {
    // A plain browser navigation follows the provider's hosted page directly.
    return new Response(null, { status: 303, headers: { Location: created.body.url, "Cache-Control": "no-store" } });
  }
  return json({ url: created.body.url, redirect: created.body.url, checkout_ready: true });
}

/**
 * The one verified grant, shared by the checkout return, the signed webhook and
 * the relay: nothing is marked paid on a merchant_reference alone. The checkout
 * session is retrieved from Stripe again here, and the paid status, project,
 * environment (livemode), order, amount, currency and price are all matched
 * against this project's pending order before the receipt is committed.
 */
async function grantVerifiedOrder(env, merchantReference, providerOrder) {
  if (!env.DB || !env.SHIPSITE_PROJECT_ID || !stripeKey(env)) return false;
  const reference = String(merchantReference || "");
  const order = String(providerOrder || "");
  if (!reference || !order) return false;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const row = await env.DB.prepare(
        "SELECT id, project_id, tier_id, period, amount_usd, currency, status, merchant_reference FROM shipsite_orders WHERE merchant_reference = ? LIMIT 1",
      ).bind(reference).first();
      if (!row || row.project_id !== env.SHIPSITE_PROJECT_ID) return false;
      if (row.status === "paid") return true; // idempotent: already granted
      if (row.status !== "pending") return false;

      const found = await stripeRequest(env, `/v1/checkout/sessions/${encodeURIComponent(order)}`, { params: { "expand[]": "line_items" } });
      if (!found.ok || !found.body || found.body.id !== order) return false;
      const s = found.body;
      const live = env.SHIPSITE_ENVIRONMENT === "production";
      const paid = s.payment_status === "paid" ||
        (s.payment_status === "no_payment_required" && s.status === "complete");
      if (!paid) return false;
      if (s.livemode !== live) return false;
      const meta = s.metadata || {};
      if ((meta.shipsite_project_id || meta.project_id) !== env.SHIPSITE_PROJECT_ID) return false;
      if (meta.shipsite_merchant_reference !== reference) return false;
      if (Number(s.amount_total) !== Math.round(Number(row.amount_usd) * 100)) return false;
      if (String(s.currency || "").toLowerCase() !== String(row.currency || "").toLowerCase() ||
          String(s.currency || "").toLowerCase() !== "usd") return false;
      // The price charged must be this project's bound price for that tier and period.
      const linePrice = s.line_items && Array.isArray(s.line_items.data) && s.line_items.data[0] &&
        s.line_items.data[0].price && s.line_items.data[0].price.id;
      const priceId = meta.shipsite_price_id || linePrice || null;
      if (!priceId || !tierForPrice(priceId, env)) return false;
      if (row.tier_id && meta.shipsite_tier_id && meta.shipsite_tier_id !== row.tier_id) return false;

      const receipt = JSON.stringify({
        provider: "stripe",
        order_id: order,
        price_id: priceId,
        amount_total: s.amount_total,
        currency: s.currency,
        livemode: s.livemode,
        paid_at: s.status_transitions && s.status_transitions.completed_at
          ? new Date(s.status_transitions.completed_at * 1000).toISOString()
          : new Date().toISOString(),
      }).slice(0, 4000);
      const result = await env.DB.prepare(
        "UPDATE shipsite_orders SET status = 'paid', provider_order_id = ?, receipt = ?, updated_at = ? WHERE merchant_reference = ? AND status = 'pending'",
      ).bind(order, receipt, new Date().toISOString(), reference).run();
      if (result && result.meta && result.meta.changes === 0) return row.status === "paid";
      return true;
    } catch {
      // Retry once; a failure leaves the order pending so the webhook can still
      // perform the same grant later.
    }
  }
  return false;
}

/** Fulfillment passed to the relay: the same verified grant as the webhook. */
export async function fulfillStripeEvent(event, env) {
  if (!event || !event.type) return { received: true, granted: false };
  const type = String(event.type);
  const data = (event.data && event.data.object) || {};
  const grantable = type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded";
  if (!grantable) return { received: true, granted: false };
  const reference = data.metadata && data.metadata.shipsite_merchant_reference;
  const granted = await grantVerifiedOrder(env, reference, String(data.id || ""));
  return { received: true, granted };
}

async function handlePayReturn(request, env) {
  // The browser lands here from the provider; the session is looked up again on
  // the server and the grant comes from the signed webhook, never from this URL.
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("session_id");
  if (sessionId && hasPaymentKey(env)) {
    const found = await stripeRequest(env, `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`);
    if (found.ok && found.body.payment_status === "paid") {
      const tier = tierForPrice(found.body.metadata && found.body.metadata.shipsite_tier_id, env);
      if (tier && env.DB) {
        const merchantReference = (found.body.metadata && found.body.metadata.shipsite_merchant_reference) || null;
        try {
          await grantVerifiedOrder(env, merchantReference, sessionId);
        } catch {
          /* the webhook performs the same grant */
        }
      }
    }
  }
  return Response.redirect(`${host(request, env)}/pricing/?checkout=return`, 303);
}

async function handlePayPortal(request, env) {
  if (!hasPaymentKey(env)) return json({ error: "checkout_unavailable" }, 503);
  const session = await currentSession(request, env);
  if (!session) return bad(401, "sign_in_required");
  const origin = host(request, env);
  const created = await stripeRequest(env, "/v1/billing_portal/sessions", {
    method: "POST",
    params: { customer: session.stripe_customer_id || "", return_url: `${origin}/pricing/` },
  });
  if (!created.ok || !created.body.url) return json({ error: "portal_unavailable" }, 503);
  return json({ url: created.body.url });
}

async function handlePayRestore(request, env) {
  const session = await currentSession(request, env);
  if (!session) return json({ signed_in: false, plan_tier: null, plan_period: null, plan_expires_at: null });
  if (env.DB) {
    try {
      const order = await env.DB.prepare(
        "SELECT tier_id, period, created_at FROM shipsite_orders WHERE session_id = ? AND status = 'paid' ORDER BY created_at DESC LIMIT 1",
      ).bind(session.id).first();
      if (order) return json({ signed_in: true, plan_tier: order.tier_id, plan_period: order.period || "month", plan_expires_at: null });
    } catch {
      /* no paid order */
    }
  }
  return json({ signed_in: true, plan_tier: null, plan_period: null, plan_expires_at: null });
}

function stripeEventId(event) {
  const id = event && event.id ? String(event.id) : "";
  return id.slice(0, 120);
}

async function handlePayWebhook(request, env) {
  if (request.method !== "POST") return bad(405, "method_not_allowed");
  const raw = await request.text();
  const signature = request.headers.get("stripe-signature") || "";
  const secret = env.STRIPE_WEBHOOK_SECRET || "";
  let event = null;
  if (secret) {
    // Verify with the platform's own scheme: timestamp, HMAC-SHA256 over
    // `${t}.${payload}`, compared in constant time.
    const parts = Object.fromEntries(signature.split(",").map((p) => p.split("=")));
    const timestamp = Number(parts.t);
    const tolerance = 300;
    if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > tolerance) return bad(400, "bad_signature");
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${raw}`));
    const expected = Array.from(new Uint8Array(mac))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const given = String(parts.v1 || "");
    if (expected.length !== given.length) return bad(400, "bad_signature");
    let diff = 0;
    for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
    if (diff !== 0) return bad(400, "bad_signature");
    event = JSON.parse(raw);
  } else {
    // Unsigned or unverifiable requests are rejected: without the signing
    // secret there is no way to prove the event came from the provider.
    return bad(400, "bad_signature");
  }
  if (!event || !event.type) return bad(400, "bad_event");
  const type = String(event.type);
  const data = (event.data && event.data.object) || {};
  const providerOrder = String(data.id || data.subscription || "");
  const tier = (data.metadata && data.metadata.shipsite_tier_id) || tierForPrice(data.metadata && data.metadata.shipsite_price_id, env) || null;
  const amountUsd = data.amount_total != null ? data.amount_total / 100 : data.amount != null ? data.amount / 100 : null;

  if (env.DB && providerOrder && secret) {
    const dedupeKey = `${providerOrder}:${type}`;
    try {
      const seen = await env.DB.prepare("SELECT id FROM shipsite_seen_events WHERE dedupe_key = ?").bind(dedupeKey).first();
      if (seen) return json({ ok: true, deduped: true });
      await env.DB.prepare("INSERT INTO shipsite_seen_events (dedupe_key, event_id, created_at) VALUES (?, ?, ?)")
        .bind(dedupeKey, stripeEventId(event), new Date().toISOString())
        .run();
      const merchantReference = data.metadata && data.metadata.shipsite_merchant_reference;
      if (merchantReference) {
        const grantable = type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded";
        if (grantable) await grantVerifiedOrder(env, merchantReference, providerOrder);
      }
      await env.DB.prepare(
        "INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?, ?, ?, ?, ?, ?)",
      )
        .bind(
          `evs_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`,
          type,
          null,
          JSON.stringify({ provider: "stripe", order_id: providerOrder, tier_id: tier, amount_usd: amountUsd, payload: raw.slice(0, 6000) }).slice(0, 8000),
          new Date().toISOString(),
          null,
        )
        .run();
    } catch {
      /* the acknowledgement below is still honest: the event was received */
    }
  }
  return json({ ok: true });
}

// --------------------------------------------------------------- site ----

async function handleContact(request, env) {
  if (request.method !== "POST") return bad(405, "method_not_allowed");
  const body = await request.json().catch(() => ({}));
  const email = String(body.email || "").trim();
  const message = String(body.message || "").trim();
  const topic = String(body.topic || "other").trim();
  if (!email || !message) return bad(400, "missing_fields");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(400, "invalid_email");
  if (message.length > 5000) return bad(400, "message_too_long");
  if (env.DB) {
    try {
      await env.DB.prepare(
        "INSERT INTO shipsite_contact_messages (id, email, topic, message, status, created_at) VALUES (?, ?, ?, ?, 'new', ?)",
      ).bind(`cm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`, email, topic.slice(0, 40), message, new Date().toISOString()).run();
    } catch {
      return json({ ok: true, stored: false });
    }
  }
  return json({ ok: true, stored: Boolean(env.DB) });
}

async function handleEvents(request, env) {
  if (request.method !== "POST") return bad(405, "method_not_allowed");
  const body = await request.json().catch(() => ({}));
  const name = String(body.name || body.event || body.kind || "").slice(0, 80);
  if (!name) return bad(400, "missing_name");
  // Payment and grant events are the webhook's alone (owner-accounts.md,
  // Analytics): a page can never write them through this route.
  if (["purchase", "refund", "paid_task", "trial_task", "checkout_started", "checkout_completed"].includes(name) ||
      name.startsWith("trial_task")) {
    return bad(400, "reserved_name");
  }
  if (env.DB) {
    try {
      await env.DB.prepare(
        "INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?, ?, ?, ?, ?, ?)",
      ).bind(
        `ev_${crypto.randomUUID().replaceAll("-", "")}`,
        name,
        String(body.path || new URL(request.url).pathname).slice(0, 300),
        JSON.stringify(body.props ?? body).slice(0, 4000),
        new Date().toISOString(),
        String(body.sid || "").slice(0, 64) || null,
      ).run();
    } catch {
      /* analytics are not the site's source of truth */
    }
  }
  return json({ ok: true });
}

async function handleReviews(request, env) {
  if (request.method !== "POST") return bad(405, "method_not_allowed");
  const body = await request.json().catch(() => ({}));
  const textBody = String(body.text || body.comment || "").trim();
  const consent = body.consent === true;
  if (!textBody || !consent) return bad(400, "consent_required");
  if (env.DB) {
    try {
      await env.DB.prepare(
        "INSERT INTO shipsite_reviews (id, text, status, created_at) VALUES (?, ?, 'pending', ?)",
      ).bind(`rv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`, textBody.slice(0, 2000), new Date().toISOString()).run();
    } catch {
      /* without a database a consented comment is still not published */
    }
  }
  return json({ ok: true });
}

async function handleConversionProof(request, env) {
  const proof = parseJson(env.SHIPSITE_PROOF) || { usage: "off", testimonials: "off", showcase: "off", hidden_outputs: [] };
  const out = { usage: proof.usage === "live" ? "live" : "off", testimonials: proof.testimonials === "live" ? "live" : "off", showcase: proof.showcase === "live" ? "live" : "off", hidden_outputs: Array.isArray(proof.hidden_outputs) ? proof.hidden_outputs : [] };
  if (out.usage === "live" && env.DB) {
    try {
      const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM shipsite_events WHERE name LIKE 'output_%'").first();
      out.usage_count = row ? Number(row.n) || 0 : 0;
    } catch {
      out.usage_count = 0;
    }
  }
  return json(out);
}

// -------------------------------------------------------------- router ----

const routes = [
  ["GET", /^\/api\/auth\/config\/?$/, handleAuthConfig],
  ["GET", /^\/api\/auth\/me\/?$/, handleAuthMe],
  ["POST", /^\/api\/auth\/logout\/?$/, handleAuthLogout],
  ["GET", /^\/api\/pay\/status\/?$/, handlePayStatus],
  ["GET", /^\/api\/pay\/plan\/?$/, handlePayPlan],
  ["POST", /^\/api\/pay\/checkout\/?$/, handlePayCheckout],
  ["GET", /^\/api\/pay\/checkout\/?$/, handlePayCheckout],
  ["GET", /^\/api\/pay\/return\/?$/, handlePayReturn],
  ["POST", /^\/api\/pay\/portal\/?$/, handlePayPortal],
  ["GET", /^\/api\/pay\/restore\/?$/, handlePayRestore],
  ["POST", /^\/api\/pay\/webhook\/?$/, handlePayWebhook],
  ["POST", /^\/api\/_site\/contact\/?$/, handleContact],
  ["POST", /^\/api\/_site\/events\/?$/, handleEvents],
  ["POST", /^\/api\/_site\/reviews\/?$/, handleReviews],
  ["GET", /^\/api\/conversion-proof\/?$/, handleConversionProof],
];

export function createApiRouter() {
  return async function handleApi(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return null;
    for (const [method, pattern, handler] of routes) {
      if (pattern.test(url.pathname) && request.method === method) {
        try {
          return await handler(request, env, ctx);
        } catch (error) {
          return json({ error: "server_error", detail: String((error && error.message) || error).slice(0, 200) }, 500);
        }
      }
    }
    // A known /api path with the wrong method, or an unknown one: never 404 a
    // route the contract declares.
    const known = routes.some(([, pattern]) => pattern.test(url.pathname));
    if (known) return bad(405, "method_not_allowed");
    return json({ error: "not_found" }, 404);
  };
}
