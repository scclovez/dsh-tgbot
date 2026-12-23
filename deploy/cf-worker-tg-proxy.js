// Minimal Cloudflare Worker to relay ONLY Telegram Bot API requests.
// Deploy on Cloudflare Workers, then set apiBase in DSHU's "Telegram 机器人" panel.

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/bot") && !url.pathname.startsWith("/file/bot")) {
      return new Response("Telegram Bot API relay only", { status: 403 });
    }
    const target = `https://api.telegram.org${url.pathname}${url.search}`;
    const headers = new Headers(request.headers);
    headers.delete("host");
    return fetch(target, {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
    });
  },
};
