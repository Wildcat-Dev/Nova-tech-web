const ALLOWED_ORIGINS = new Set([
  "https://levianai.qzz.io",
  "https://novatech.qzz.io",
  "http://localhost:8787",
  "http://127.0.0.1:8787"
]);

function getCorsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : "*";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function jsonResponse(data, status, corsHeaders) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8"
    }
  });
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const corsHeaders = getCorsHeaders(request);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // --- SPEECH-TO-TEXT (Cloudflare Workers AI Whisper) ---
    if (url.pathname === "/stt" && request.method === "POST") {
      try {
        if (!env.AI) {
          return jsonResponse({ error: "Workers AI binding (AI) is not configured." }, 500, corsHeaders);
        }

        const formData = await request.formData();
        const audioFile = formData.get("audio");
        if (!audioFile || typeof audioFile.arrayBuffer !== "function") {
          return jsonResponse({ error: "Missing audio file in form field 'audio'." }, 400, corsHeaders);
        }

        const bytes = new Uint8Array(await audioFile.arrayBuffer());
        if (bytes.byteLength === 0) {
          return jsonResponse({ error: "Uploaded audio file is empty." }, 400, corsHeaders);
        }

        const base64Audio = bytesToBase64(bytes);
        const result = await env.AI.run("@cf/openai/whisper-large-v3-turbo", {
          audio: base64Audio,
          task: "transcribe"
        });

        return jsonResponse({ text: result?.text || "" }, 200, corsHeaders);
      } catch (err) {
        return jsonResponse({ error: `STT failed: ${err.message}` }, 500, corsHeaders);
      }
    }

    // --- TEXT-TO-SPEECH (Cloudflare Workers AI MeloTTS) ---
    if (url.pathname === "/tts" && request.method === "POST") {
      try {
        if (!env.AI) {
          return jsonResponse({ error: "Workers AI binding (AI) is not configured." }, 500, corsHeaders);
        }

        const body = await request.json();
        const lang = typeof body?.lang === "string" && body.lang.trim() ? body.lang.trim() : "en";
        const cleanText = String(body?.text || "")
          .replace(/```[\s\S]*?```/g, " Code block omitted. ")
          .replace(/`([^`]+)`/g, "$1")
          .replace(/[*_#>-]+/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 1200);

        if (!cleanText) {
          return jsonResponse({ error: "No speakable text provided." }, 400, corsHeaders);
        }

        const audioResponse = await env.AI.run("@cf/myshell-ai/melotts", {
          prompt: cleanText,
          lang
        });

        if (
          audioResponse instanceof ReadableStream ||
          audioResponse instanceof ArrayBuffer ||
          audioResponse instanceof Uint8Array
        ) {
          return new Response(audioResponse, {
            status: 200,
            headers: {
              ...corsHeaders,
              "Content-Type": "audio/mpeg",
              "Cache-Control": "no-store"
            }
          });
        }

        if (audioResponse && typeof audioResponse === "object" && audioResponse.audio) {
          return jsonResponse({ audio: audioResponse.audio }, 200, corsHeaders);
        }

        return jsonResponse({ error: "Unexpected TTS response format." }, 502, corsHeaders);
      } catch (err) {
        return jsonResponse({ error: `TTS failed: ${err.message}` }, 500, corsHeaders);
      }
    }

    // --- LEVIAN CHAT & CONFIG PROXY ---
    if (url.pathname === "/levian" && request.method === "POST") {
      const mode = url.searchParams.get("model") || "gemini-3.5-flash";

      if (mode === "config") {
        return jsonResponse({ gOAuthKey: env.GOOGLE_OAUTH_CLIENT_ID || "" }, 200, corsHeaders);
      }

      try {
        if (!env.GEMINI_API_KEY) {
          return jsonResponse({ error: { message: "GEMINI_API_KEY secret is missing on Worker." } }, 500, corsHeaders);
        }

        const payload = await request.json();
        const modelMap = {
          "gemini-3.1-flash-lite": "gemini-2.5-flash-lite",
          "gemini-3.5-flash": "gemini-2.5-flash"
        };
        const upstreamModel = modelMap[mode] || mode;
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(upstreamModel)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;

        const upstreamRes = await fetch(geminiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });

        const responseText = await upstreamRes.text();
        return new Response(responseText, {
          status: upstreamRes.status,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json; charset=utf-8"
          }
        });
      } catch (err) {
        return jsonResponse({ error: { message: `Upstream Gemini error: ${err.message}` } }, 502, corsHeaders);
      }
    }

    // --- STATIC ASSETS FALLBACK ---
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404, headers: corsHeaders });
  }
};
