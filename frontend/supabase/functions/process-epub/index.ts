import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

async function markFailed(
  supabaseUrl: string,
  headers: Record<string, string>,
  orderId: string,
  reason: string
): Promise<void> {
  try {
    await fetch(`${supabaseUrl}/rest/v1/epub_orders?id=eq.${orderId}`, {
      method: "PATCH",
      headers: { ...headers, "Content-Type": "application/json", "Prefer": "return=minimal" },
      body: JSON.stringify({ status: "failed", error_message: reason }),
    });
  } catch { /* best-effort */ }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const renderUrl = Deno.env.get("RENDER_BACKEND_URL");

  const authHeaders: Record<string, string> = {
    "apikey": supabaseKey,
    "Authorization": `Bearer ${supabaseKey}`,
  };

  let order_id = "";

  try {
    const body = await req.json();
    order_id = (body.order_id ?? "").toString();

    if (!order_id) {
      return new Response(
        JSON.stringify({ error: "Missing order_id" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!renderUrl) {
      await markFailed(supabaseUrl, authHeaders, order_id, "RENDER_BACKEND_URL secret is not set");
      return new Response(
        JSON.stringify({ error: "Backend URL not configured" }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 1. Fetch the epub_orders row
    const orderResp = await fetch(
      `${supabaseUrl}/rest/v1/epub_orders?id=eq.${order_id}&select=*`,
      { headers: authHeaders }
    );
    const rows = await orderResp.json();

    if (!Array.isArray(rows) || rows.length === 0) {
      return new Response(
        JSON.stringify({ error: "Order not found" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const order = rows[0];
    const fileContent: string = order.file_content ?? "";
    const fileName: string = order.file_name ?? "manuscript.docx";

    if (!fileContent || !fileName.toLowerCase().endsWith(".docx")) {
      await markFailed(supabaseUrl, authHeaders, order_id, "Invalid or missing DOCX file");
      return new Response(
        JSON.stringify({ error: "Invalid file" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2. Decode base64 DOCX and POST to Render backend as multipart form data
    const docxBytes = Uint8Array.from(atob(fileContent), c => c.charCodeAt(0));
    const formData = new FormData();
    formData.append(
      "file",
      new Blob([docxBytes], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }),
      fileName
    );
    formData.append("author_name", order.author_name ?? "Author");
    formData.append("book_title", order.book_title ?? "Untitled");
    formData.append("publisher", order.publisher ?? "Independent");
    formData.append("language", order.language ?? "en");
    formData.append("description", order.description ?? "");
    formData.append("isbn", order.isbn ?? "");
    formData.append("dedication", order.dedication ?? "");
    formData.append("style", order.style ?? "1");

    const backendResp = await fetch(`${renderUrl}/api/v1/convert-epub`, {
      method: "POST",
      body: formData,
    });

    if (!backendResp.ok) {
      const errData = await backendResp.json().catch(() => ({})) as Record<string, string>;
      const detail = errData.error ?? `Backend returned HTTP ${backendResp.status}`;
      await markFailed(supabaseUrl, authHeaders, order_id, detail);
      return new Response(
        JSON.stringify({ error: "EPUB conversion failed", detail }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 3. Encode EPUB as base64 and store in Supabase
    const epubBytes = new Uint8Array(await backendResp.arrayBuffer());
    const epubBase64 = toBase64(epubBytes);

    await fetch(`${supabaseUrl}/rest/v1/epub_orders?id=eq.${order_id}`, {
      method: "PATCH",
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
      },
      body: JSON.stringify({
        status: "completed",
        processed_at: new Date().toISOString(),
        result_epub_base64: epubBase64,
      }),
    });

    return new Response(
      JSON.stringify({ success: true }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("process-epub error:", err);
    if (order_id) {
      await markFailed(supabaseUrl, authHeaders, order_id, String(err));
    }
    return new Response(
      JSON.stringify({ error: "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
