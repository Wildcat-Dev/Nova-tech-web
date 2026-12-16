// ==========================================

// 1. HOT-SWAPPABLE ALLOWED FRONTEND URLS

// ==========================================

const allowedOrigins = [

  "https://novatech.qzz.io",

  "https://levianai.qzz.io",

  "https://nova-tech-web.aroush-yt31.workers.dev"

];

 

// ==========================================

// ED25519 VERIFICATION FOR DISCORD (CLOUDFLARE NATIVE)

// ==========================================

async function verifyDiscordRequest(request, publicKeyHex) {

  const signature = request.headers.get("x-signature-ed25519");

  const timestamp = request.headers.get("x-signature-timestamp");

  if (!signature || !timestamp) return { isValid: false, body: "" };

 

  const body = await request.text();

 

  try {

    // Hex to Uint8Array helpers

    const keyData = new Uint8Array(

      publicKeyHex.match(/.{1,2}/g).map((byte) => parseInt(byte, 16))

    );

    const sigData = new Uint8Array(

      signature.match(/.{1,2}/g).map((byte) => parseInt(byte, 16))

    );

    const messageData = new TextEncoder().encode(timestamp + body);

 

    // Import public key into SubtleCrypto

    const publicKey = await crypto.subtle.importKey(

      "raw",

      keyData,

      { name: "Ed25519" },

      false,

      ["verify"]

    );

 

    // Verify signature

    const isValid = await crypto.subtle.verify(

      { name: "Ed25519" },

      publicKey,

      sigData,

      messageData

    );

 

    return { isValid, body };

  } catch (err) {

    return { isValid: false, body: "" };

  }

}

 

export default {

  async fetch(request, env, ctx) {

    const urlObj = new URL(request.url);

 

    // ==========================================

    // ROUTE: DISCORD INTERACTIONS ENDPOINT

    // ==========================================

    if (urlObj.pathname === "/interactions") {

      if (request.method !== "POST") {

        return new Response("Method Not Allowed", { status: 405 });

      }

 

      const publicKey = env.DISCORD_PUBLIC_KEY || "7cbc668c92d91e8447faa366d4326d9581a07334bd9cfc930c05c91f68d46aa1";

      const { isValid, body } = await verifyDiscordRequest(request, publicKey);

 

      if (!isValid) {

        return new Response("Invalid request signature", { status: 401 });

      }

 

      const interaction = JSON.parse(body);

 

      // 1. Respond to Discord PING check (type 1)

      if (interaction.type === 1) {

        return new Response(JSON.stringify({ type: 1 }), {

          headers: { "Content-Type": "application/json" }

        });

      }

 

      // 2. Handle Application Commands / Slash Commands (type 2)

      if (interaction.type === 2) {

        const userPrompt = interaction.data.options?.[0]?.value || "Hello";

 

        const geminiApiKey = env.GEMINI_API_KEY;

        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent?key=${geminiApiKey}`;

 

        let replyText = "Levian AI hit a temporary glitch.";

        try {

          const aiResponse = await fetch(geminiUrl, {

            method: "POST",

            headers: { "Content-Type": "application/json" },

            body: JSON.stringify({

              contents: [{ parts: [{ text: userPrompt }] }]

            })

          });

          const aiData = await aiResponse.json();

          replyText = aiData?.candidates?.[0]?.content?.parts?.[0]?.text || "No response generated.";

        } catch (e) {

          replyText = `Error: ${e.message}`;

        }

 

        return new Response(

          JSON.stringify({

            type: 4,

            data: { content: replyText }

          }),

          { headers: { "Content-Type": "application/json" } }

        );

      }

 

      return new Response("Unknown interaction", { status: 400 });

    }

 

    // ==========================================

    // FRONTEND CORS & STRICT ORIGIN CHECK

    // ==========================================

    const origin = request.headers.get("Origin");

 

    if (!allowedOrigins.includes(origin)) {

      return new Response(

        JSON.stringify({ error: "THIS IS PRIVATE PROPERTY. FUCK OFF." }),

        { status: 403, headers: { "Content-Type": "application/json" } }

      );

    }

 

    const corsHeaders = {

      "Access-Control-Allow-Origin": origin,

      "Access-Control-Allow-Methods": "POST, OPTIONS",

      "Access-Control-Allow-Headers": "Content-Type",

    };

 

    if (request.method === "OPTIONS") {

      return new Response(null, { headers: corsHeaders });

    }

 

    if (request.method !== "POST") {

      return new Response("Method Not Allowed", { status: 405, headers: corsHeaders });

    }

 

    const apiKeys = {

      "gemini": env.GEMINI_API_KEY,

      "discord": env.DISCORD_WEBHOOK,

      "G-OAuth": env.G_OAUTH_KEY,

    };

 

    // ==========================================

    // ROUTE 1: LEVIAN AI (GEMINI & OAUTH CONFIG)

    // ==========================================

    if (urlObj.pathname === "/levian") {

      try {

        const model = urlObj.searchParams.get("model") || "gemini-3.5-flash";

 

        if (model === "config") {

          return new Response(

            JSON.stringify({ gOAuthKey: apiKeys["G-OAuth"] || null }),

            { headers: { ...corsHeaders, "Content-Type": "application/json" } }

          );

        }

 

        const body = await request.json();

        const apiKey = apiKeys["gemini"];

        if (!apiKey) throw new Error("Gemini API key is missing from worker environment.");

 

        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

 

        const googleResponse = await fetch(geminiUrl, {

          method: "POST",

          headers: { "Content-Type": "application/json" },

          body: JSON.stringify({ contents: body.contents })

        });

 

        const data = await googleResponse.json();

        return new Response(JSON.stringify(data), {

          headers: { ...corsHeaders, "Content-Type": "application/json" }

        });

 

      } catch (err) {

        return new Response(JSON.stringify({ error: err.message }), {

          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" }

        });

      }

    }

 

    // ==========================================

    // ROUTE 2: NOVA TECH (DISCORD WEBHOOK)

    // ==========================================

    else if (urlObj.pathname === "/discord") {

      try {

        const body = await request.json();

        const webhookUrl = apiKeys["discord"];

        if (!webhookUrl) throw new Error("Discord webhook key is missing from worker environment.");

 

        const discordResponse = await fetch(webhookUrl, {

          method: "POST",

          headers: { "Content-Type": "application/json" },

          body: JSON.stringify(body)

        });

 

        if (!discordResponse.ok) throw new Error("Discord rejected the request");

 

        return new Response(JSON.stringify({ success: true }), {

          headers: { ...corsHeaders, "Content-Type": "application/json" }

        });

 

      } catch (err) {

        return new Response(JSON.stringify({ error: err.message }), {

          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" }

        });

      }

    }

 

    return new Response("Not Found", { status: 404, headers: corsHeaders });

  }

};
