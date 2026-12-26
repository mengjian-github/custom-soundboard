"use client";

import { useEffect, useRef, useState } from "react";

const choices = new Map([
  ["creator", { tier_id: "creator", period: "month" }],
  ["creator-annual", { tier_id: "creator", period: "year" }],
  ["studio", { tier_id: "studio", period: "month" }],
  ["studio-annual", { tier_id: "studio", period: "year" }],
  ["studio-lifetime", { tier_id: "studio-lifetime", period: "none" }],
]);

let loadOffers: Promise<{plan:string;active:boolean;ends_at:string}[]> | null=null;
function useCreatorOffer(plan?:string) {
  const [active,setActive]=useState(false);
  useEffect(()=>{
    if (plan!=="creator" && plan!=="creator-annual") return;
    let disposed=false, timer:number|undefined;
    loadOffers ??= fetch("/api/pay/plan",{cache:"no-store",redirect:"error"})
      .then(r=>r.ok ? r.json():null).then(x=>Array.isArray(x?.offers) ? x.offers:[]).catch(()=>[]);
    void loadOffers.then(offers=>{
      const offer=offers.find(x=>x.plan===plan);
      if (!offer?.active || disposed) return;
      const end=Date.parse(offer.ends_at);
      const tick=()=>{
        if(disposed) return;
        const left=end-Date.now();setActive(left>0);
        if(left>0)timer=window.setTimeout(tick, Math.min(left, 2147483000));
      };
      tick();
    });
    return ()=>{ disposed=true;if(timer!==undefined)window.clearTimeout(timer); };
  },[plan]);
  return active;
}
export function BoardPrice({product,price}:{product?:string;price?:string}){
  const intro=useCreatorOffer(product);
  if(product!=="creator" && product!=="creator-annual")return <>{price}</>;
  return intro ? <>{price}<small style={{display:"block",fontSize:"0.9rem"}}>First purchase through January 31, 2027 (UTC).</small></> :
    <>{product==="creator" ? "$2.99/mo" : "$29/yr"}</>;
}

export default function Checkout({ product, label, className }: { product?: string; label: string; className: string }) {
  const plan = choices.get(product ?? "");
  const intro = useCreatorOffer(product);
  const busy = useRef(false);
  const [status, setStatus] = useState("");
  const resumed = useRef(false);
  // After a sign-in return with ?buy=<product>, resume the buy once the session is live.
  useEffect(() => {
    if (!plan || resumed.current) return;
    const wanted = new URLSearchParams(window.location.search).get("buy");
    if (wanted !== (product ?? "")) return;
    resumed.current = true;
    let tries = 0;
    const poll = window.setInterval(() => {
      tries += 1;
      if (tries > 20) { window.clearInterval(poll); return; }
      void fetch("/api/pay/plan", { cache: "no-store", redirect: "error" })
        .then((r) => (r.ok ? r.json() : null))
        .then((info) => {
          if (info?.signed_in === true) {
            window.clearInterval(poll);
            window.history.replaceState(null, "", window.location.pathname);
            void buy();
          }
        })
        .catch(() => {});
    }, 1000);
    return () => window.clearInterval(poll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product]);
  if (!plan) return <span role="status">One-time checkout unavailable</span>;
  async function buy() {
    if (!plan || busy.current) return;
    busy.current = true;
    setStatus("Checking availability...");
    try {
      const get = await fetch("/api/pay/status", { cache: "no-store", redirect: "error" });
      const info = await get.json();
      if (!get.ok || info.publicSalesAllowed !== true || info.checkout_ready !== true) throw Error();
      const res = await fetch("/api/pay/checkout", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(plan), redirect: "error",
      });
      if (res.status === 401) {
        // The buyer is not signed in: take them to sign-in and come back to
        // this buy with ?buy=<product>, which the resume effect completes.
        const cfg = await fetch("/api/auth/config", { cache: "no-store", redirect: "error" })
          .then((r) => (r.ok ? r.json() : null)).catch(() => null);
        if (cfg?.sign_in_ready === true) {
          const back = window.location.pathname + "?buy=" + encodeURIComponent(product ?? "") + "#pricing";
          location.assign("/api/auth/google/start?returnTo=" + encodeURIComponent(back));
          return;
        }
        throw new Error("sign-in-unavailable");
      }
      const result = await res.json();
      const target = new URL(result.url);
      if (!res.ok || result.checkout_ready !== true || target.origin !== "https://checkout.stripe.com" ||
          target.username || target.password) throw Error();
      location.assign(target.href);
    } catch {
      busy.current = false;
      setStatus("Checkout unavailable. Please try again later.");
    }
  }
  return <>
    <button type="button" className={className} data-shipsite-checkout="" data-product={product}
      data-shipsite-cta="" data-shipsite-moment="pricing" data-shipsite-offer="entry-creator-intro"
      disabled={status === "Checking availability..."} onClick={buy}>{product==="creator" && !intro ? "Get Creator" : label}</button>
    <span role="status">{status}</span>
  </>;
}
