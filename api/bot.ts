import crypto from "crypto";
import fs from "fs";
import path from "path";
import { GoogleGenAI } from "@google/genai";

// Self-contained auth helper (no relative imports -> immune to Vercel CJS/ESM resolution issues)
const standaloneHits = new Map<string, number[]>();
const STANDALONE_WINDOW_MS = 60_000;
const STANDALONE_MAX_PER_MIN = 60;

function checkStandaloneRateLimit(req: any): boolean {
  const forwarded = String(req?.headers?.["x-forwarded-for"] || "").split(",")[0].trim();
  const ip = forwarded || String(req?.socket?.remoteAddress || req?.ip || "local");
  const now = Date.now();
  const recent = (standaloneHits.get(ip) || []).filter((t) => now - t < STANDALONE_WINDOW_MS);
  if (recent.length >= STANDALONE_MAX_PER_MIN) {
    standaloneHits.set(ip, recent);
    return false;
  }
  recent.push(now);
  standaloneHits.set(ip, recent);
  return true;
}

function getFirebaseProjectId(): string | null {
  try {
    const configPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (!fs.existsSync(configPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(configPath, "utf8"));
    const id = typeof parsed?.projectId === "string" ? parsed.projectId.trim() : "";
    return id && id !== "remixed-project-id" ? id : null;
  } catch {
    return null;
  }
}

async function verifyRequestUser(req: any, res: any): Promise<{ uid: string; mode: "saas" | "standalone" } | null> {
  if (process.env.APP_MODE !== "saas") {
    if (!checkStandaloneRateLimit(req)) {
      res.status(429).json({ error: "Quá nhiều yêu cầu trong 1 phút. Vui lòng chờ ít giây rồi thử lại." });
      return null;
    }
    return { uid: "standalone-local", mode: "standalone" };
  }
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    res.status(500).json({ error: "Cấu hình xác thực máy chủ chưa sẵn sàng." });
    return null;
  }
  const header = String(req?.headers?.authorization || "");
  if (!header.startsWith("Bearer ")) {
    res.status(401).json({ error: "Vui lòng đăng nhập để sử dụng tính năng này." });
    return null;
  }
  const token = header.slice("Bearer ".length).trim();
  if (!token) {
    res.status(401).json({ error: "Phiên đăng nhập không hợp lệ." });
    return null;
  }
  try {
    const { getApp, getApps, initializeApp } = await import("firebase-admin/app");
    const { getAuth } = await import("firebase-admin/auth");
    const app = getApps().length ? getApp() : initializeApp({ projectId });
    const decoded = await getAuth(app).verifyIdToken(token);
    if (!decoded?.uid) {
      res.status(401).json({ error: "Phiên đăng nhập không hợp lệ." });
      return null;
    }
    if (!decoded.email_verified) {
      res.status(403).json({ error: "Vui lòng xác minh địa chỉ email trước khi sử dụng." });
      return null;
    }
    return { uid: decoded.uid, mode: "saas" };
  } catch {
    res.status(401).json({ error: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." });
    return null;
  }
}

export interface BotCommandInfo {
  name: string;
  usage: string;
  description: string;
  scope: "server" | "ai";
  example: string;
}

const SERVER_COMMANDS: BotCommandInfo[] = [
  {
    name: "/help",
    usage: "/help",
    description: "Hiển thị danh sách lệnh robot khả dụng",
    scope: "server",
    example: "/help",
  },
  {
    name: "/ping",
    usage: "/ping",
    description: "Kiểm tra kết nối và tốc độ phản hồi máy chủ",
    scope: "server",
    example: "/ping",
  },
  {
    name: "/status",
    usage: "/status",
    description: "Xem trạng thái vận hành bot trên Vercel/Node",
    scope: "server",
    example: "/status",
  },
  {
    name: "/calc",
    usage: "/calc <biểu thức>",
    description: "Tính nhanh khối lượng, diện tích, sai số (+ - * / ^)",
    scope: "server",
    example: "/calc (12.5 * 4.2) * 0.15",
  },
  {
    name: "/checklist",
    usage: "/checklist <vật liệu / công tác>",
    description: "Sinh bảng thông số & checklist QA/QC chuẩn 5 cột",
    scope: "ai",
    example: "/checklist Bê tông dầm sàn mác 300",
  },
  {
    name: "/tcvn",
    usage: "/tcvn <mã hoặc từ khóa>",
    description: "Tra cứu hiệu lực TCVN / QCVN hiện hành",
    scope: "ai",
    example: "/tcvn TCVN 4453:1995",
  },
  {
    name: "/audit",
    usage: "/audit [nội dung]",
    description: "Rà soát tiêu chuẩn cũ / hết hiệu lực trong hồ sơ",
    scope: "ai",
    example: "/audit",
  },
];

// Lightweight per-IP sliding window limit for webhook calls
const webhookHits = new Map<string, number[]>();
const WEBHOOK_WINDOW_MS = 60_000;
const WEBHOOK_MAX_PER_MIN = 30;

function checkWebhookRateLimit(req: any): boolean {
  const forwarded = String(req?.headers?.["x-forwarded-for"] || "")
    .split(",")[0]
    .trim();
  const ip = forwarded || String(req?.socket?.remoteAddress || req?.ip || "webhook");
  const now = Date.now();
  const recent = (webhookHits.get(ip) || []).filter((t) => now - t < WEBHOOK_WINDOW_MS);
  if (recent.length >= WEBHOOK_MAX_PER_MIN) {
    webhookHits.set(ip, recent);
    return false;
  }
  recent.push(now);
  webhookHits.set(ip, recent);
  return true;
}

function timingSafeSecretEquals(provided: string, expected: string): boolean {
  const a = crypto.createHash("sha256").update(provided, "utf8").digest();
  const b = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}

async function authenticateBotRequest(
  req: any,
  res: any
): Promise<{ mode: "saas" | "standalone" | "webhook"; uid: string } | null> {
  const configuredSecret = (process.env.BOT_WEBHOOK_SECRET || "").trim();
  const providedSecret = String(req?.headers?.["x-bot-secret"] || "").trim();

  if (providedSecret) {
    if (!configuredSecret) {
      res.status(403).json({
        error: "Webhook bot chưa được kích hoạt (thiếu biến BOT_WEBHOOK_SECRET trên máy chủ).",
      });
      return null;
    }
    if (!timingSafeSecretEquals(providedSecret, configuredSecret)) {
      res.status(401).json({ error: "X-Bot-Secret không hợp lệ." });
      return null;
    }
    if (!checkWebhookRateLimit(req)) {
      res.status(429).json({
        error: "Webhook vượt quá giới hạn 30 yêu cầu/phút. Vui lòng thử lại sau.",
      });
      return null;
    }
    return { mode: "webhook", uid: "bot-webhook" };
  }

  const verified = await verifyRequestUser(req, res);
  if (!verified) return null;
  return { mode: verified.mode, uid: verified.uid };
}

/**
 * Pure recursive-descent arithmetic evaluator — zero eval / Function usage.
 * Supports: numbers, decimals, +, -, *, /, %, ^, parentheses, unary +/-, pi.
 */
function safeCalculate(rawExpr: string): { ok: true; value: number } | { ok: false; error: string } {
  const cleaned = rawExpr.replace(/\s+/g, "").replace(/×/g, "*").replace(/÷/g, "/");
  if (!cleaned || cleaned.length > 120) {
    return { ok: false, error: "Biểu thức trống hoặc vượt quá 120 ký tự." };
  }
  if (!/^[0-9+\-*/%^().a-zA-Z]+$/.test(cleaned)) {
    return { ok: false, error: "Biểu thức chỉ hỗ trợ số, toán tử (+ - * / % ^), ngoặc đơn và hằng pi." };
  }

  // Replace standalone `pi` identifier (case-insensitive)
  const expr = cleaned.replace(/pi/gi, String(Math.PI));
  if (/[a-zA-Z]/.test(expr)) {
    return { ok: false, error: "Ký tự không hợp lệ trong biểu thức toán học." };
  }

  let pos = 0;
  let depth = 0;

  const parseExpression = (): number => {
    let left = parseTerm();
    while (pos < expr.length && (expr[pos] === "+" || expr[pos] === "-")) {
      const op = expr[pos++];
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parsePower();
    while (pos < expr.length && (expr[pos] === "*" || expr[pos] === "/" || expr[pos] === "%")) {
      const op = expr[pos++];
      const right = parsePower();
      if ((op === "/" || op === "%") && right === 0) {
        throw new Error("Không thể chia cho 0.");
      }
      if (op === "*") left *= right;
      else if (op === "/") left /= right;
      else left %= right;
    }
    return left;
  };

  const parsePower = (): number => {
    let base = parseUnary();
    if (pos < expr.length && expr[pos] === "^") {
      pos++;
      const exp = parsePower();
      if (Math.abs(exp) > 100) throw new Error("Số mũ quá lớn.");
      base = Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number => {
    if (pos < expr.length && expr[pos] === "+") {
      pos++;
      return parseUnary();
    }
    if (pos < expr.length && expr[pos] === "-") {
      pos++;
      return -parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    if (pos < expr.length && expr[pos] === "(") {
      depth++;
      if (depth > 20) throw new Error("Biểu thức lồng quá nhiều ngoặc.");
      pos++;
      const val = parseExpression();
      if (expr[pos] !== ")") throw new Error("Thiếu dấu đóng ngoặc ')'.");
      pos++;
      depth--;
      return val;
    }
    const start = pos;
    let seenDot = false;
    while (pos < expr.length) {
      const ch = expr[pos];
      if (ch >= "0" && ch <= "9") pos++;
      else if (ch === "." && !seenDot) {
        seenDot = true;
        pos++;
      } else break;
    }
    if (pos === start || expr.slice(start, pos) === ".") {
      throw new Error("Cú pháp biểu thức không hợp lệ.");
    }
    return Number(expr.slice(start, pos));
  };

  try {
    const value = parseExpression();
    if (pos !== expr.length || !Number.isFinite(value)) {
      return { ok: false, error: "Kết quả không hợp lệ hoặc dư ký tự." };
    }
    const rounded = Math.round(value * 1_000_000) / 1_000_000;
    return { ok: true, value: rounded };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Không thể tính biểu thức." };
  }
}

async function callGeminiWithFallback(
  ai: GoogleGenAI,
  contents: any,
  systemInstruction: string,
  useSearch: boolean
) {
  const models = ["gemini-3.8-flash", "gemini-3.1-flash-lite", "gemini-flash-latest"];
  let lastError: any = null;

  for (const model of models) {
    try {
      const config: any = { systemInstruction };
      if (useSearch) config.tools = [{ googleSearch: {} }];
      return await ai.models.generateContent({ model, contents, config });
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || "");
      const status = err?.status;
      if (
        useSearch &&
        (status === 400 ||
          status === 429 ||
          msg.includes("tool") ||
          msg.includes("Search") ||
          msg.includes("429") ||
          msg.includes("RESOURCE_EXHAUSTED"))
      ) {
        try {
          return await ai.models.generateContent({
            model,
            contents,
            config: { systemInstruction },
          });
        } catch (innerErr: any) {
          lastError = innerErr;
        }
      }
      const innerStatus = lastError?.status;
      const innerMsg = String(lastError?.message || "");
      if (
        innerStatus === 503 ||
        innerStatus === 429 ||
        innerStatus === 404 ||
        innerMsg.includes("503") ||
        innerMsg.includes("429") ||
        innerMsg.includes("RESOURCE_EXHAUSTED")
      ) {
        continue;
      }
      throw lastError;
    }
  }
  throw lastError;
}

function extractSources(response: any) {
  const chunks = response?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const seen = new Set<string>();
  return chunks
    .filter((c: any) => c.web?.uri && !seen.has(c.web.uri) && seen.add(c.web.uri))
    .map((c: any) => ({
      title: String(c.web.title || c.web.uri).slice(0, 200),
      uri: String(c.web.uri).slice(0, 500),
    }));
}

function extractJson(raw: string) {
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw.trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

export default async function handler(req: any, res: any) {
  if (req.method === "GET") {
    return res.status(200).json({
      ok: true,
      name: "AI - SPEC Robot",
      version: "1.0.0",
      mode: process.env.APP_MODE === "saas" ? "saas" : "standalone",
      webhookEnabled: Boolean((process.env.BOT_WEBHOOK_SECRET || "").trim()),
      commands: SERVER_COMMANDS,
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  const authInfo = await authenticateBotRequest(req, res);
  if (!authInfo) return;

  const startedAt = Date.now();

  try {
    const body =
      typeof req.body === "string"
        ? (() => {
            try {
              return JSON.parse(req.body);
            } catch {
              return {};
            }
          })()
        : req.body || {};
    const rawCommand = typeof body.command === "string" ? body.command.trim() : "";
    const context = typeof body.context === "string" ? body.context.slice(0, 20_000) : "";
    const title = typeof body.title === "string" ? body.title.slice(0, 200) : "";
    const customStandards = Array.isArray(body.customStandards)
      ? body.customStandards.slice(0, 30)
      : [];

    if (!rawCommand) {
      return res.status(400).json({ error: "Thiếu nội dung lệnh (command)." });
    }
    if (rawCommand.length > 4000) {
      return res.status(400).json({ error: "Lệnh vượt quá 4000 ký tự." });
    }

    // Parse `/command args...`
    let cmd = "";
    let args = "";
    if (rawCommand.startsWith("/")) {
      const spaceIdx = rawCommand.search(/\s/);
      if (spaceIdx === -1) {
        cmd = rawCommand.toLowerCase();
      } else {
        cmd = rawCommand.slice(0, spaceIdx).toLowerCase();
        args = rawCommand.slice(spaceIdx + 1).trim();
      }
    } else {
      // Natural language prompt defaults to QA/QC checklist execution
      cmd = "/checklist";
      args = rawCommand;
    }

    if (cmd === "/help") {
      const lines = SERVER_COMMANDS.map(
        (c) => `• ${c.usage} — ${c.description} (vd: ${c.example})`
      ).join("\n");
      return res.status(200).json({
        ok: true,
        command: cmd,
        kind: "help",
        reply: `Danh sách lệnh Robot:\n${lines}`,
        commands: SERVER_COMMANDS,
        latencyMs: Date.now() - startedAt,
      });
    }

    if (cmd === "/ping") {
      return res.status(200).json({
        ok: true,
        command: cmd,
        kind: "text",
        reply: `Pong! Robot đang hoạt động bình thường (${new Date().toISOString()}).`,
        latencyMs: Date.now() - startedAt,
      });
    }

    if (cmd === "/status") {
      const appMode = process.env.APP_MODE === "saas" ? "saas" : "standalone";
      const hasGeminiKey = Boolean((process.env.GEMINI_API_KEY || "").trim());
      const hasWebhook = Boolean((process.env.BOT_WEBHOOK_SECRET || "").trim());
      return res.status(200).json({
        ok: true,
        command: cmd,
        kind: "status",
        reply: [
          `Trạng thái Robot: Sẵn sàng`,
          `• Chế độ triển khai: ${appMode}`,
          `• Xác thực phiên: ${authInfo.mode}`,
          `• Gemini AI Key: ${hasGeminiKey ? "Đã cấu hình" : "Chưa cấu hình"}`,
          `• Webhook (X-Bot-Secret): ${hasWebhook ? "Đã bật" : "Chưa bật"}`,
          `• Số lệnh máy chủ: ${SERVER_COMMANDS.length}`,
        ].join("\n"),
        latencyMs: Date.now() - startedAt,
      });
    }

    if (cmd === "/calc") {
      if (!args) {
        return res.status(200).json({
          ok: false,
          command: cmd,
          kind: "text",
          reply: "Vui lòng nhập biểu thức. Ví dụ: /calc (12.5 * 4.2) * 0.15",
          latencyMs: Date.now() - startedAt,
        });
      }
      const calc = safeCalculate(args);
      if ("error" in calc) {
        return res.status(200).json({
          ok: false,
          command: cmd,
          kind: "text",
          reply: calc.error,
          latencyMs: Date.now() - startedAt,
        });
      }
      return res.status(200).json({
        ok: true,
        command: cmd,
        kind: "calc",
        reply: `${args} = ${calc.value.toLocaleString("vi-VN")}`,
        value: calc.value,
        latencyMs: Date.now() - startedAt,
      });
    }

    if (cmd === "/checklist" || cmd === "/tcvn" || cmd === "/audit") {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({
          error: "Máy chủ chưa cấu hình GEMINI_API_KEY để thực thi lệnh AI.",
        });
      }

      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      if (cmd === "/tcvn") {
        if (!args) {
          return res.status(200).json({
            ok: false,
            command: cmd,
            kind: "text",
            reply: "Vui lòng nhập mã hoặc từ khóa tiêu chuẩn. Ví dụ: /tcvn TCVN 4453:1995",
            latencyMs: Date.now() - startedAt,
          });
        }

        const systemInstruction =
          `Bạn là chuyên gia pháp quy và tiêu chuẩn kỹ thuật xây dựng Việt Nam (TCVN, QCVN). Hãy kiểm tra hiệu lực mới nhất và chỉ trả về DUY NHẤT JSON object hợp lệ:
{
  "standards": [
    {
      "code": "Mã hiệu chuẩn xác",
      "name": "Tên đầy đủ tiếng Việt",
      "status": "VALID" | "REPLACED" | "AMENDED" | "UNKNOWN",
      "statusLabel": "Còn hiệu lực" | "Đã bị thay thế" | "Có sửa đổi/bổ sung" | "Cần xác minh thêm",
      "replacedBy": "Mã mới nếu có (để rỗng nếu không)",
      "summary": "Tóm tắt ngắn gọn 1-2 câu"
    }
  ],
  "note": "Kết luận ngắn gọn về hiệu lực hiện hành."
}`;

        const response = await callGeminiWithFallback(
          ai,
          `Kiểm tra hiệu lực hiện hành của tiêu chuẩn/quy chuẩn: "${args}"`,
          systemInstruction,
          true
        );
        const rawText = response?.text || "";
        const parsed = extractJson(rawText);
        const sources = extractSources(response);
        const standards = Array.isArray(parsed?.standards) ? parsed.standards : [];
        const summaryLines =
          standards.length > 0
            ? standards.map(
                (s: any) =>
                  `• ${s.code} [${s.statusLabel || s.status}]: ${s.name}${
                    s.replacedBy ? ` → Thay thế: ${s.replacedBy}` : ""
                  }`
              )
            : [parsed?.note || rawText || "Không tìm thấy kết quả phù hợp."];

        return res.status(200).json({
          ok: true,
          command: cmd,
          kind: "standards",
          reply: [summaryLines.join("\n"), parsed?.note && standards.length ? `\n${parsed.note}` : ""]
            .join("")
            .trim(),
          standards,
          sources,
          latencyMs: Date.now() - startedAt,
        });
      }

      if (cmd === "/audit") {
        const auditBody = (args || context).trim();
        if (!auditBody) {
          return res.status(200).json({
            ok: false,
            command: cmd,
            kind: "text",
            reply:
              "Chưa có nội dung hồ sơ để rà soát. Hãy mở một hồ sơ A4 hoặc nhập: /audit <nội dung hoặc mã TCVN>.",
            latencyMs: Date.now() - startedAt,
          });
        }

        const systemInstruction =
          `Bạn là chuyên gia rà soát pháp quy QA/QC xây dựng Việt Nam. Đọc nội dung và trả về DUY NHẤT JSON hợp lệ:
{
  "overallStatus": "UP_TO_DATE" | "NEEDS_UPDATE",
  "summary": "Nhận xét tổng quan ngắn gọn",
  "items": [
    {
      "code": "Mã tiêu chuẩn",
      "name": "Tên tiêu chuẩn",
      "status": "VALID" | "REPLACED" | "AMENDED" | "MISSING",
      "statusLabel": "Còn hiệu lực" | "Đã bị thay thế" | "Có bản mới/sửa đổi" | "Nên bổ sung",
      "latestCode": "Mã hiệu hiện hành",
      "reason": "Lý do ngắn gọn"
    }
  ]
}`;

        const response = await callGeminiWithFallback(
          ai,
          `Rà soát TCVN/QCVN hiện hành cho "${title || "Hồ sơ kỹ thuật"}":\n\n${auditBody}`,
          systemInstruction,
          true
        );
        const rawText = response?.text || "";
        const parsed = extractJson(rawText);
        const sources = extractSources(response);
        const items = Array.isArray(parsed?.items) ? parsed.items : [];
        const lines = [
          `Kết luận: ${
            parsed?.overallStatus === "NEEDS_UPDATE"
              ? "Cần cập nhật tiêu chuẩn"
              : "Tiêu chuẩn đang hiện hành"
          }`,
          parsed?.summary || "",
          ...items.map(
            (it: any) =>
              `• ${it.code} [${it.statusLabel || it.status}]${
                it.latestCode && it.latestCode !== it.code ? ` → ${it.latestCode}` : ""
              }: ${it.reason || ""}`
          ),
        ]
          .filter(Boolean)
          .join("\n");

        return res.status(200).json({
          ok: true,
          command: cmd,
          kind: "audit",
          reply: lines,
          audit: {
            overallStatus: parsed?.overallStatus || "UP_TO_DATE",
            summary: parsed?.summary || "Đã hoàn tất rà soát.",
            items,
            checkedAt: Date.now(),
            sources,
          },
          sources,
          latencyMs: Date.now() - startedAt,
        });
      }

      // /checklist
      if (!args) {
        return res.status(200).json({
          ok: false,
          command: cmd,
          kind: "text",
          reply: "Vui lòng nhập hạng mục hoặc vật liệu. Ví dụ: /checklist Bê tông cột vách",
          latencyMs: Date.now() - startedAt,
        });
      }

      const standardsNote =
        customStandards.length > 0
          ? `\n\nDANH MỤC TIÊU CHUẨN DỰ ÁN:\n${customStandards
              .map(
                (s: any) =>
                  `- ${String(s?.code || "").slice(0, 80)}: ${String(s?.name || "").slice(0, 200)}`
              )
              .join("\n")}`
          : "";

      const systemInstruction =
        `Bạn là kỹ sư QA/QC chuyên nghiệp tại Việt Nam. Lập hồ sơ kỹ thuật dưới dạng Bảng Thông số kỹ thuật (Spec) chi tiết, sử dụng đúng TCVN/QCVN hiện hành mới nhất. Bắt buộc xuất bảng Markdown gồm 5 cột: STT | Chỉ tiêu kiểm tra | Yêu cầu kỹ thuật (Spec/Dung sai) | Tiêu chuẩn áp dụng | Phương pháp kiểm tra. Các mục lớn (I., II., III.) viết ngoài bảng dạng "## I. TÊN MỤC". KHÔNG dùng LaTeX ($...$, \\le, \\ge), dùng Unicode (≤, ≥, ±, ×, °C, %, mm, Ø). Không dùng thẻ HTML, không chào hỏi.${standardsNote}`;

      const response = await callGeminiWithFallback(ai, args, systemInstruction, true);
      const sources = extractSources(response);
      return res.status(200).json({
        ok: true,
        command: cmd,
        kind: "document",
        title: `KIỂM TRA ${args.toUpperCase().slice(0, 120)}`,
        reply: response?.text || "Không tạo được nội dung hồ sơ.",
        sources,
        latencyMs: Date.now() - startedAt,
      });
    }

    // Unknown slash command
    const suggestions = SERVER_COMMANDS.filter((c) => c.name.startsWith(cmd.slice(0, 2)))
      .map((c) => c.name)
      .join(", ");
    return res.status(200).json({
      ok: false,
      command: cmd,
      kind: "text",
      reply: `Lệnh "${cmd}" chưa được hỗ trợ.${
        suggestions ? ` Gợi ý: ${suggestions}.` : ""
      } Gõ /help để xem toàn bộ lệnh.`,
      latencyMs: Date.now() - startedAt,
    });
  } catch (error: any) {
    const rawMsg = String(error?.message || "");
    const isRateLimit =
      error?.status === 429 || rawMsg.includes("429") || rawMsg.includes("RESOURCE_EXHAUSTED");
    const isUnavailable =
      error?.status === 503 || rawMsg.includes("503") || rawMsg.includes("UNAVAILABLE");
    const statusCode = isRateLimit ? 429 : isUnavailable ? 503 : 500;
    console.warn(`Bot API (${statusCode}):`, rawMsg.slice(0, 200));

    return res.status(statusCode).json({
      error: isRateLimit
        ? "Đã vượt giới hạn Gemini API (429). Vui lòng đợi khoảng 1 phút rồi thử lại."
        : isUnavailable
        ? "Máy chủ AI đang quá tải tạm thời (503). Vui lòng thử lại sau."
        : "Đã xảy ra lỗi khi thực thi lệnh robot.",
    });
  }
}
