"use client";

import { useEffect, useRef, useState } from "react";

const choices = new Map([
  ["creator", { tier_id: "creator", period: "month" }],
  ["creator-annual", { tier_id: "creator", period: "year" }],
  ["studio", { tier_id: "studio", period: "month" }],
  ["studio-annual", { tier_id: "studio", period: "year" }],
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
  if(product==="creator"){
    return intro ? (
      <>
        <span>
          $1.99{" "}
          <del style={{color:"var(--ss-ink-mu)"}}>$2.99</del>
        </span>
        <small style={{display:"block",fontSize:"0.9rem"}}>then $2.99/mo · first purchase through January 31, 2027 (UTC).</small>
      </>
    ) : <>$2.99/mo</>;
  }
  return (
    <>
      <span>
        $2.41/mo{" "}
        <small>save 19%</small>
      </span>
      <small style={{display:"block",fontSize:"0.9rem"}}>billed $29 yearly</small>
    </>
  );
}

export default function Checkout({ product, label, className }: { product?: string; label: string; className: string }) {
  const plan = choices.get(product ?? "");
  const intro = useCreatorOffer(product);
  const busy = useRef(false);
  const [status, setStatus] = useState("");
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
