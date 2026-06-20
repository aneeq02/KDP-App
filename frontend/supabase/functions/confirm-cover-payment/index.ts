import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const { session_id, project_id } = await req.json();

    if (!session_id || !project_id) {
      return new Response(
        JSON.stringify({ error: "Missing session_id or project_id" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) {
      return new Response(
        JSON.stringify({ error: "Payment system not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const stripeRes = await fetch(
      `https://api.stripe.com/v1/checkout/sessions/${session_id}`,
      { headers: { "Authorization": `Bearer ${stripeKey}` } }
    );

    const session = await stripeRes.json();

    if (!stripeRes.ok || session.payment_status !== "paid") {
      return new Response(
        JSON.stringify({ error: "Payment not confirmed" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    await fetch(`${supabaseUrl}/rest/v1/cover_projects?id=eq.${project_id}`, {
      method: "PATCH",
      headers: {
        "apikey": supabaseKey,
        "Authorization": `Bearer ${supabaseKey}`,
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
      },
      body: JSON.stringify({
        status: "paid",
        paid_at: new Date().toISOString(),
      }),
    });

    // Fetch project for email
    const projRes = await fetch(
      `${supabaseUrl}/rest/v1/cover_projects?id=eq.${project_id}&select=*`,
      { headers: { "apikey": supabaseKey, "Authorization": `Bearer ${supabaseKey}` } }
    );
    const projects = await projRes.json();
    if (projects?.length) {
      EdgeRuntime.waitUntil(sendCoverConfirmationEmail(projects[0], project_id));
    }

    return new Response(
      JSON.stringify({ success: true }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("confirm-cover-payment error:", err);
    return new Response(
      JSON.stringify({ error: "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

async function sendCoverConfirmationEmail(project: Record<string, string>, projectId: string) {
  const resendKey = Deno.env.get("RESEND_API_KEY");
  if (!resendKey || !project.owner_email) return;

  const siteUrl = Deno.env.get("SITE_URL") ?? "https://kdpnow.app";
  const designerUrl = `${siteUrl}/cover-designer/${projectId}`;

  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f5f4f0;font-family:'Georgia',serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f4f0;padding:40px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
        <tr><td style="background:#1a1a1a;padding:28px 40px;">
          <p style="margin:0;color:#c9a84c;font-size:13px;letter-spacing:0.12em;text-transform:uppercase;">KDP Now by Grandma Mac</p>
        </td></tr>
        <tr><td style="padding:40px;">
          <h1 style="margin:0 0 8px;font-size:26px;color:#1a1a1a;font-weight:normal;">Your cover is unlocked!</h1>
          <p style="margin:0 0 24px;font-size:15px;color:#666;line-height:1.6;">
            Hi ${project.author_name}, payment confirmed for your KDP book cover — <strong style="color:#1a1a1a;">${project.book_title}</strong>. Your cover is ready to download.
          </p>
          <table cellpadding="0" cellspacing="0" style="margin:0 0 32px;">
            <tr><td style="background:#c9a84c;border-radius:6px;">
              <a href="${designerUrl}" style="display:inline-block;padding:14px 32px;color:#1a1a1a;font-size:15px;font-weight:bold;text-decoration:none;letter-spacing:0.02em;">Download Your Cover</a>
            </td></tr>
          </table>
          <p style="margin:0 0 8px;font-size:13px;color:#888;line-height:1.6;">
            Or copy this link into your browser:
          </p>
          <p style="margin:0 0 32px;font-size:13px;color:#555;word-break:break-all;">
            <a href="${designerUrl}" style="color:#555;">${designerUrl}</a>
          </p>
          <hr style="border:none;border-top:1px solid #eee;margin:0 0 24px;">
          <p style="margin:0;font-size:13px;color:#aaa;line-height:1.6;">
            Your download link is permanent — bookmark it so you can return any time.<br>
            Questions? Reply to this email.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "KDP Now <onboarding@resend.dev>",
        to: [project.owner_email],
        subject: `Your book cover is ready — ${project.book_title}`,
        html,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.error("Resend error:", body);
    }
  } catch (err) {
    console.error("sendCoverConfirmationEmail failed:", err);
  }
}
