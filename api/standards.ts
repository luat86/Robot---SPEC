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

async function callWithFallback(ai: GoogleGenAI, contents: any, systemInstruction: string, useSearch: boolean) {
  const models = ["gemini-3.8-flash", "gemini-3.1-flash-lite", "gemini-flash-latest"];
  let lastError: any = null;

  for (const model of models) {
    try {
      const config: any = { systemInstruction };
      if (useSearch) {
        config.tools = [{ googleSearch: {} }];
      }
      return await ai.models.generateContent({ model, contents, config });
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || "");
      const status = err?.status;
      const isQuotaOrToolError =
        status === 400 ||
        status === 429 ||
        msg.includes("tool") ||
        msg.includes("Search") ||
        msg.includes("429") ||
        msg.includes("RESOURCE_EXHAUSTED");

      if (useSearch && isQuotaOrToolError) {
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
      title: c.web.title || c.web.uri,
      uri: c.web.uri
    }));
}

function extractJson(raw: string) {
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw.trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const verifiedUser = await verifyRequestUser(req, res);
  if (!verifiedUser) return;

  try {
    const parsedBody =
      typeof req.body === 'string'
        ? (() => {
            try {
              return JSON.parse(req.body);
            } catch {
              return {};
            }
          })()
        : req.body || {};
    const { action, query, content, title, auditResult, customStandards = [] } = parsedBody;

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      return res.status(503).json({
        error: 'Máy chủ chưa cấu hình biến môi trường GEMINI_API_KEY (chọn Production trên Vercel rồi Redeploy).',
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });

    if (action === 'lookup') {
      if (!query || typeof query !== 'string') {
        return res.status(400).json({ error: 'Thiếu từ khóa tra cứu tiêu chuẩn.' });
      }

      const systemInstruction =
        `Bạn là chuyên gia pháp quy và tiêu chuẩn kỹ thuật xây dựng Việt Nam (TCVN, QCVN, Bộ Xây dựng, Bộ KH&CN). Hãy kiểm tra tình trạng hiệu lực hiện hành mới nhất của Tiêu chuẩn/Quy chuẩn được hỏi. Chỉ trả về DUY NHẤT một JSON object hợp lệ (không giải thích ngoài JSON) theo cấu trúc:
{
  "standards": [
    {
      "code": "Mã hiệu chuẩn xác (vd: TCVN 4453:1995 hoặc QCVN 06:2022/BXD)",
      "name": "Tên đầy đủ tiếng Việt của tiêu chuẩn/quy chuẩn",
      "status": "VALID" | "REPLACED" | "AMENDED" | "UNKNOWN",
      "statusLabel": "Còn hiệu lực" | "Đã bị thay thế" | "Có sửa đổi/bổ sung" | "Cần xác minh thêm",
      "effectiveDate": "Năm/ngày ban hành hoặc hiệu lực",
      "replacedBy": "Mã tiêu chuẩn/quy chuẩn mới thay thế hoặc sửa đổi mới nhất (để chuỗi rỗng nếu chưa bị thay thế)",
      "summary": "Tóm tắt ngắn gọn phạm vi áp dụng và điểm cần lưu ý cho kỹ sư QA/QC."
    }
  ],
  "note": "Nhận xét tổng hợp ngắn gọn về hiệu lực hiện hành."
}`;

      const response = await callWithFallback(
        ai,
        `Kiểm tra hiệu lực hiện hành và phiên bản mới nhất của tiêu chuẩn/quy chuẩn hoặc lĩnh vực: "${query}"`,
        systemInstruction,
        true
      );

      const rawText = response?.text || '';
      const parsed = extractJson(rawText);
      const sources = extractSources(response);

      return res.status(200).json({
        result: parsed || {
          standards: [],
          note: rawText || 'Không thể phân tích kết quả tra cứu.'
        },
        sources
      });
    }

    if (action === 'audit_document') {
      if (!content || typeof content !== 'string') {
        return res.status(400).json({ error: 'Không có nội dung hồ sơ để kiểm tra.' });
      }

      const systemInstruction =
        `Bạn là chuyên gia rà soát pháp quy QA/QC xây dựng Việt Nam. Hãy đọc tài liệu kỹ thuật bên dưới, trích xuất toàn bộ các Tiêu chuẩn (TCVN, ASTM, BS, ISO...) và Quy chuẩn (QCVN) được đề cập hoặc liên quan trực tiếp đến công tác "${title || ''}", và kiểm tra xem chúng còn hiệu lực hay đã bị thay thế/sửa đổi mới nhất hiện nay.
Trả về DUY NHẤT một JSON object hợp lệ:
{
  "overallStatus": "UP_TO_DATE" | "NEEDS_UPDATE",
  "summary": "Nhận xét tổng quan ngắn gọn về tình trạng tiêu chuẩn của hồ sơ này",
  "items": [
    {
      "code": "Mã tiêu chuẩn hiện có trong hồ sơ (hoặc nên bổ sung)",
      "name": "Tên tiêu chuẩn",
      "status": "VALID" | "REPLACED" | "AMENDED" | "MISSING",
      "statusLabel": "Còn hiệu lực" | "Đã bị thay thế" | "Có bản mới/sửa đổi" | "Nên bổ sung",
      "latestCode": "Mã hiệu hiện hành mới nhất",
      "reason": "Giải thích ngắn gọn tình trạng hiệu lực / nội dung thay đổi"
    }
  ]
}`;

      const response = await callWithFallback(
        ai,
        `Rà soát TCVN/QCVN hiện hành cho hồ sơ "${title || ''}":\n\n${content}`,
        systemInstruction,
        true
      );

      const rawText = response?.text || '';
      const parsed = extractJson(rawText);
      const sources = extractSources(response);

      return res.status(200).json({
        audit: {
          overallStatus: parsed?.overallStatus || 'UP_TO_DATE',
          summary: parsed?.summary || rawText || 'Đã hoàn tất rà soát tiêu chuẩn.',
          items: Array.isArray(parsed?.items) ? parsed.items : [],
          checkedAt: Date.now(),
          sources
        }
      });
    }

    if (action === 'update_document') {
      if (!content || typeof content !== 'string') {
        return res.status(400).json({ error: 'Không có nội dung hồ sơ để cập nhật.' });
      }

      const auditContext = auditResult?.items?.length
        ? `\n\nKẾT QUẢ RÀ SOÁT CẦN CẬP NHẬT:\n${auditResult.items
            .map((it: any) => `- ${it.code} -> ${it.latestCode || it.code} (${it.statusLabel}: ${it.reason})`)
            .join('\n')}`
        : '';

      const customContext = Array.isArray(customStandards) && customStandards.length > 0
        ? `\n\nTIÊU CHUẨN DỰ ÁN ĐANG ÁP DỤNG:\n${customStandards
            .map((s: any) => `- ${s.code}: ${s.name}`)
            .join('\n')}`
        : '';

      const systemInstruction =
        `Bạn là kỹ sư QA/QC chuyên nghiệp tại Việt Nam. Hãy cập nhật lại toàn bộ hồ sơ kỹ thuật (Spec & Checklist) bên dưới sang các Tiêu chuẩn (TCVN) và Quy chuẩn (QCVN) CÒN HIỆU LỰC mới nhất hiện nay. Giữ nguyên cấu trúc chuyên nghiệp, bắt buộc xuất bảng Markdown gồm 5 cột: STT | Chỉ tiêu kiểm tra | Yêu cầu kỹ thuật (Spec/Dung sai) | Tiêu chuẩn áp dụng | Phương pháp kiểm tra. Các mục lớn (I., II., III....) viết thành tiêu đề riêng bên ngoài bảng (dạng ## I. TÊN MỤC), KHÔNG chèn dòng mục vào bên trong bảng. TUYỆT ĐỐI KHÔNG dùng cú pháp LaTeX ($...$, \\le, \\ge, \\pm, \\text{}, \\%), hãy dùng trực tiếp ký tự Unicode (≤, ≥, ±, ×, °C, %, mm, Ø). Không dùng thẻ HTML (<br>, <b>) hay ký tự thừa. Cập nhật chính xác mã tiêu chuẩn và các thông số dung sai mới nếu tiêu chuẩn thay thế có thay đổi. KHÔNG chào hỏi, không giải thích thừa.${auditContext}${customContext}`;

      const response = await callWithFallback(
        ai,
        `Cập nhật tiêu chuẩn, quy chuẩn hiện hành mới nhất cho hồ sơ "${title || ''}":\n\n${content}`,
        systemInstruction,
        true
      );

      const sources = extractSources(response);

      return res.status(200).json({
        text: response?.text || content,
        sources
      });
    }

    return res.status(400).json({ error: 'Hành động không hợp lệ.' });
  } catch (error: any) {
    const rawMsg = String(error?.message || "");
    const isRateLimit = error?.status === 429 || rawMsg.includes("429") || rawMsg.includes("RESOURCE_EXHAUSTED");
    const isUnavailable = error?.status === 503 || rawMsg.includes("503") || rawMsg.includes("UNAVAILABLE");
    const statusCode = isRateLimit ? 429 : isUnavailable ? 503 : 500;

    console.warn(`Standards API (${statusCode}):`, rawMsg.slice(0, 200));

    return res.status(statusCode).json({
      error: isRateLimit
        ? "Đã vượt quá giới hạn lượt sử dụng Gemini API (429). Vui lòng đợi khoảng 1 phút rồi thử lại, hoặc chọn API Key trả phí trong Settings > Secrets."
        : isUnavailable
        ? "Máy chủ AI đang quá tải tạm thời (503). Vui lòng thử lại sau vài giây."
        : "Đã xảy ra lỗi khi kiểm tra tiêu chuẩn. Vui lòng thử lại sau.",
      status: statusCode
    });
  }
}
