import { GoogleGenAI } from "@google/genai";
import { verifyRequestUser } from "./_auth";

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

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const verifiedUser = await verifyRequestUser(req, res);
  if (!verifiedUser) return;

  try {
    const { messages, verifyLatestStandards = true, customStandards = [] } = req.body || {};

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'Nội dung yêu cầu không hợp lệ.' });
    }

    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });

    const standardsNote = Array.isArray(customStandards) && customStandards.length > 0
      ? `\n\nDANH MỤC TIÊU CHUẨN / QUY CHUẨN DỰ ÁN ĐÃ XÁC MINH (ưu tiên áp dụng đúng mã hiệu sau nếu phù hợp):\n${customStandards
          .map((s: any) => `- ${s.code}: ${s.name} (${s.statusLabel || 'Còn hiệu lực'})`)
          .join('\n')}`
      : '';

    const searchDirective = verifyLatestStandards
      ? " Bắt buộc tra cứu và sử dụng chính xác các Tiêu chuẩn Quốc gia (TCVN) và Quy chuẩn Kỹ thuật Quốc gia (QCVN) của Việt Nam CÒN HIỆU LỰC mới nhất hiện nay; tuyệt đối tránh trích dẫn các tiêu chuẩn đã hết hiệu lực hoặc đã bị thay thế."
      : "";

    const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
    const MAX_IMAGES_PER_MSG = 4;
    const MAX_TOTAL_IMAGES = 6;
    const MAX_BASE64_CHARS = 2_000_000;

    // Extract images only from the newest messages up to MAX_TOTAL_IMAGES
    let remainingImageBudget = MAX_TOTAL_IMAGES;
    const messageImagesMap = new Map<number, Array<{ mimeType: string; data: string }>>();
    let hasAnyImage = false;

    for (let i = messages.length - 1; i >= 0 && remainingImageBudget > 0; i--) {
      const rawImages = messages[i]?.images;
      if (!Array.isArray(rawImages) || rawImages.length === 0) continue;
      const valid: Array<{ mimeType: string; data: string }> = [];
      for (const img of rawImages.slice(0, MAX_IMAGES_PER_MSG)) {
        if (remainingImageBudget <= 0) break;
        let mimeType = typeof img?.mimeType === "string" ? img.mimeType : "";
        let data = typeof img?.data === "string" ? img.data : "";
        if (!data && typeof img?.dataUrl === "string") {
          const match = img.dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
          if (match) {
            mimeType = match[1];
            data = match[2];
          }
        }
        if (ALLOWED_IMAGE_MIMES.has(mimeType) && data.length > 0 && data.length <= MAX_BASE64_CHARS) {
          valid.push({ mimeType, data });
          remainingImageBudget -= 1;
          hasAnyImage = true;
        }
      }
      if (valid.length > 0) {
        messageImagesMap.set(i, valid);
      }
    }

    const imageDirective = hasAnyImage
      ? " Người dùng có đính kèm hình ảnh hiện trường, vật liệu, bản vẽ hoặc hồ sơ/chứng chỉ. Hãy quan sát kỹ thông tin trên ảnh (nhãn mác, quy cách, mác thép/bê tông, khuyết tật, kích thước, mã tiêu chuẩn...) để đưa ra các chỉ tiêu kiểm tra, yêu cầu kỹ thuật và phương pháp kiểm tra sát thực tế trong bảng."
      : "";

    const systemInstruction =
      `Bạn là kỹ sư QA/QC chuyên nghiệp tại Việt Nam. Lập hồ sơ kỹ thuật dưới dạng Bảng Thông số kỹ thuật (Spec) chi tiết.${searchDirective}${imageDirective} Bắt buộc xuất bảng (Markdown) gồm các cột: STT | Chỉ tiêu kiểm tra | Yêu cầu kỹ thuật (Spec/Dung sai) | Tiêu chuẩn áp dụng | Phương pháp kiểm tra. Các mục lớn (I., II., III....) viết thành tiêu đề riêng bên ngoài bảng (dạng ## I. TÊN MỤC), KHÔNG chèn dòng tiêu đề mục vào bên trong bảng. TUYỆT ĐỐI KHÔNG dùng cú pháp LaTeX ($...$, \\le, \\ge, \\pm, \\text{}, \\%), hãy dùng trực tiếp ký tự Unicode (≤, ≥, ±, ×, °C, %, mm, Ø). Không dùng thẻ HTML (<br>, <b>), không dùng ký tự trang trí hay emoji. KHÔNG chào hỏi, không diễn giải.${standardsNote}`;

    const contents = messages.map((m: any, idx: number) => {
      const parts: any[] = [];
      const text = typeof m?.content === "string" ? m.content : "";
      if (text) {
        parts.push({ text });
      }
      const imgs = messageImagesMap.get(idx);
      if (imgs && imgs.length > 0) {
        for (const img of imgs) {
          parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
        }
      }
      if (parts.length === 0) {
        parts.push({ text: "Lập phiếu kiểm tra kỹ thuật." });
      }
      return {
        role: m.role === 'model' ? 'model' : 'user',
        parts
      };
    });

    const response = await callWithFallback(ai, contents, systemInstruction, Boolean(verifyLatestStandards));

    const chunks = response?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const seen = new Set<string>();
    const sources = chunks
      .filter((c: any) => c.web?.uri && !seen.has(c.web.uri) && seen.add(c.web.uri))
      .map((c: any) => ({
        title: c.web.title || c.web.uri,
        uri: c.web.uri
      }));

    res.status(200).json({ text: response?.text || "", sources });
  } catch (error: any) {
    const rawMsg = String(error?.message || "");
    const isRateLimit = error?.status === 429 || rawMsg.includes("429") || rawMsg.includes("RESOURCE_EXHAUSTED");
    const isUnavailable = error?.status === 503 || rawMsg.includes("503") || rawMsg.includes("UNAVAILABLE");
    const statusCode = isRateLimit ? 429 : isUnavailable ? 503 : 500;

    console.warn(`Generate API (${statusCode}):`, rawMsg.slice(0, 200));

    res.status(statusCode).json({
      error: isRateLimit
        ? "Đã vượt quá giới hạn lượt sử dụng Gemini API (429). Vui lòng đợi khoảng 1 phút rồi thử lại, hoặc chọn API Key trả phí trong Settings > Secrets."
        : isUnavailable
        ? "Máy chủ AI đang quá tải tạm thời (503). Vui lòng thử lại sau vài giây."
        : "Đã xảy ra lỗi khi tạo hồ sơ. Vui lòng thử lại sau.",
      status: statusCode
    });
  }
}
