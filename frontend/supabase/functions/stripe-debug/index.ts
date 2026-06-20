import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) {
      return new Response(
        JSON.stringify({ error: "STRIPE_SECRET_KEY not set" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const keyPrefix = stripeKey.substring(0, 20) + "..." + " (total length: " + stripeKey.length + ")";

    // Test 1: fetch account info
    const accountRes = await fetch("https://api.stripe.com/v1/account", {
      headers: { "Authorization": `Bearer ${stripeKey}` },
    });
    const accountData = await accountRes.json();

    // Test 2: list products
    const productsRes = await fetch("https://api.stripe.com/v1/products?limit=3", {
      headers: { "Authorization": `Bearer ${stripeKey}` },
    });
    const productsData = await productsRes.json();

    return new Response(
      JSON.stringify({
        key_prefix: keyPrefix,
        account_status: accountRes.status,
        account: accountRes.ok ? { id: accountData.id, charges_enabled: accountData.charges_enabled, payouts_enabled: accountData.payouts_enabled, details_submitted: accountData.details_submitted } : accountData,
        products_status: productsRes.status,
        products: productsData,
      }, null, 2),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
