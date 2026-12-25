import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, relative } from "node:path";
import { createServer, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { fileURLToPath } from "node:url";
import { createTuyaClient } from "./scripts/tuya-client.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const distDir = join(root, "dist");
const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 3300);
const pbUrl = new URL(process.env.PB_URL || "http://127.0.0.1:8390");
const proxyPrefix = "/api/public/pb";
const tuyaBaseUrl = process.env.TUYA_API_BASE_URL || "https://openapi-sg.iotbing.com";
const tuyaClientId = process.env.TUYA_CLIENT_ID || "";
const tuyaClientSecret = process.env.TUYA_CLIENT_SECRET || "";
const tuyaMqInternalSecret = process.env.TUYA_MQ_INTERNAL_SECRET || "";
const tuyaRequest = createTuyaClient({ baseUrl: tuyaBaseUrl, clientId: tuyaClientId, secret: tuyaClientSecret });
const tuyaDeviceIds = Object.entries(process.env)
  .filter(([key, value]) => (key === "TUYA_DEVICE_ID" || /^TUYA_DEVICE_ID_SWITCH_\d+$/.test(key)) && value)
  .sort(([a], [b]) => (a === "TUYA_DEVICE_ID" ? 0 : Number(a.match(/\d+$/)?.[0] || 1)) - (b === "TUYA_DEVICE_ID" ? 0 : Number(b.match(/\d+$/)?.[0] || 1)))
  .map(([, value]) => value);
const tuyaTableMap = Object.fromEntries(tuyaDeviceIds.flatMap((deviceId, deviceIndex) =>
  [1, 2, 3, 4].map((channel) => [deviceIndex * 4 + channel, { deviceId, code: `switch_${channel}` }])
));

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function sendJson(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
  });
  response.end(payload);
}

async function authenticatedUser(request) {
  const authorization = request.headers.authorization;
  if (!authorization) return null;
  const result = await fetch(new URL("/api/collections/users/auth-refresh", pbUrl), { method: "POST", headers: { Authorization: authorization } });
  if (!result.ok) return null;
  return result.json();
}

async function handleTuya(request, response, url) {
  if (request.method === "OPTIONS") { response.writeHead(204); response.end(); return; }
  try {
    if (!await authenticatedUser(request)) return sendJson(response, 401, { message: "Bạn cần đăng nhập để điều khiển đèn" });
  } catch { return sendJson(response, 401, { message: "Phiên đăng nhập không hợp lệ" }); }
  const statusMatch = url.pathname.match(/^\/api\/tuya\/lights\/status$/);
  if (statusMatch) {
    if (request.method !== "GET") return sendJson(response, 405, { message: "Phương thức không được hỗ trợ" });
    try {
      const properties = [];
      for (const deviceId of [...new Set(Object.values(tuyaTableMap).map(({ deviceId }) => deviceId).filter(Boolean))]) {
        const codes = Object.values(tuyaTableMap).filter((item) => item.deviceId === deviceId).map(({ code }) => code).join(",");
        const result = await tuyaRequest(`/v2.0/cloud/thing/${encodeURIComponent(deviceId)}/shadow/properties?codes=${codes}`);
        properties.push(...(result.result?.properties || []).map((property) => {
          const table = Object.entries(tuyaTableMap).find(([, item]) => item.deviceId === deviceId && item.code === property.code)?.[0];
          return { ...property, code: table ? `switch_${table}` : property.code, deviceId };
        }));
      }
      return sendJson(response, 200, { ok: true, properties });
    } catch (error) { return sendJson(response, 502, { message: error instanceof Error ? error.message : "Không đọc được trạng thái đèn" }); }
  }
  const table = Number(url.pathname.match(/^\/api\/tuya\/lights\/table\/(\d+)\/(on|off)$/)?.[1]);
  const action = url.pathname.endsWith("/on") ? "on" : "off";
  const tableConfig = tuyaTableMap[table];
  if (!table || !tableConfig?.deviceId) return sendJson(response, 404, { message: "Bàn điều khiển chưa được cấu hình" });
  if (request.method !== "POST") return sendJson(response, 405, { message: "Phương thức không được hỗ trợ" });
  try {
    await tuyaRequest(`/v1.0/iot-03/devices/${encodeURIComponent(tableConfig.deviceId)}/commands`, "POST", JSON.stringify({ commands: [{ code: tableConfig.code, value: action === "on" }] }));
    const auth = request.headers.authorization;
    try {
      await fetch(new URL("/api/table-billing/light-event", pbUrl), { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify({ tableName: `Bàn ${table}`, action }) });
    } catch (error) { console.warn("Không ghi được nhật ký đèn:", error instanceof Error ? error.message : error); }
    return sendJson(response, 200, { ok: true, table, action });
  } catch (error) { return sendJson(response, 502, { message: error instanceof Error ? error.message : "Không điều khiển được đèn" }); }
}

async function handleTuyaMqEvent(request, response) {
  if (request.method !== "POST" || !tuyaMqInternalSecret || request.headers["x-tuya-mq-secret"] !== tuyaMqInternalSecret) return sendJson(response, 404, { message: "Không tìm thấy tài nguyên" });
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  const deviceIndex = tuyaDeviceIds.indexOf(String(input.deviceId));
  const channel = Number(String(input.code || "").replace("switch_", ""));
  if (deviceIndex < 0 || !Number.isInteger(channel) || channel < 1 || channel > 4) return sendJson(response, 202, { ok: true, ignored: true });
  const body = JSON.stringify({ tableName: `Bàn ${deviceIndex * 4 + channel}`, action: input.value ? "on" : "off" });
  const upstream = await fetch(new URL("/api/table-billing/light-event", pbUrl), { method: "POST", headers: { "Content-Type": "application/json", "X-Tuya-MQ-Secret": tuyaMqInternalSecret }, body });
  return sendJson(response, upstream.status, await upstream.json());
}

function proxyPocketBase(request, response, path) {
  if (request.method === "OPTIONS") {
    response.writeHead(204, {
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS",
    });
    response.end();
    return;
  }

  const target = new URL(path || "/", pbUrl);
  target.search = new URL(request.url, "http://localhost").search;
  const client = target.protocol === "https:" ? httpsRequest : httpRequest;
  const headers = { ...request.headers, host: target.host };
  delete headers.connection;

  const upstream = client(target, { method: request.method, headers }, (upstreamResponse) => {
    response.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
    upstreamResponse.pipe(response);
  });
  upstream.on("error", (error) => {
    if (!response.headersSent) sendJson(response, 502, { message: "PocketBase không kết nối được", error: error.message });
    else response.destroy(error);
  });
  request.pipe(upstream);
}

function safeStaticPath(urlPath) {
  const requested = decodeURIComponent(urlPath.split("?")[0] || "/");
  const candidate = normalize(join(distDir, requested));
  return relative(distDir, candidate).startsWith("..") ? null : candidate;
}

function serveStatic(request, response) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    sendJson(response, 405, { message: "Phương thức không được hỗ trợ" });
    return;
  }
  const requested = safeStaticPath(request.url || "/");
  const filePath = requested && existsSync(requested) && statSync(requested).isFile() ? requested : join(distDir, "index.html");
  if (!existsSync(filePath)) {
    sendJson(response, 503, { message: "Frontend chưa được build" });
    return;
  }
  const relativePath = relative(distDir, filePath).replaceAll("\\", "/");
  const headers = {
    "Content-Type": contentTypes[extname(filePath)] || "application/octet-stream",
    "Cache-Control": relativePath.startsWith("assets/")
      ? "public, max-age=31536000, immutable"
      : relativePath === "index.html" ? "no-cache" : "public, max-age=3600",
  };
  response.writeHead(200, headers);
  if (request.method === "HEAD") response.end();
  else createReadStream(filePath).pipe(response);
}

createServer((request, response) => {
  const requestUrl = new URL(request.url || "/", "http://localhost");
  if (requestUrl.pathname === "/api/internal/tuya/light-event") { void handleTuyaMqEvent(request, response); return; }
  if (requestUrl.pathname.startsWith("/api/tuya/lights/")) { void handleTuya(request, response, requestUrl); return; }
  if (requestUrl.pathname === proxyPrefix || requestUrl.pathname.startsWith(`${proxyPrefix}/`)) {
    proxyPocketBase(request, response, requestUrl.pathname.slice(proxyPrefix.length) || "/");
    return;
  }
  serveStatic(request, response);
}).listen(port, host, () => {
  console.log(`Billiard web server listening on http://${host}:${port}`);
  console.log(`PocketBase proxy target: ${pbUrl.origin}`);
});
