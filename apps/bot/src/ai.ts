import { GoogleGenerativeAI } from "@google/generative-ai";

export async function askGemini(prompt: string, imageUrl?: string, mimeType?: string) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("مفتاح Gemini غير مضبوط. أضف GEMINI_API_KEY إلى ملف .env وأعد تشغيل البوت.");
  }

  const ai = new GoogleGenerativeAI(apiKey);
  const configuredModel = process.env.GEMINI_MODEL?.trim();
  const modelNames = [...new Set([configuredModel || "gemini-2.0-flash", "gemini-2.0-flash", "gemini-1.5-flash"])].filter(Boolean);
  let input: string | Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = prompt;

  if (imageUrl) {
    const response = await fetch(imageUrl);
    if (!response.ok) throw new Error("تعذر تنزيل الصورة المرفقة للتحليل.");
    const detectedType = mimeType || response.headers.get("content-type") || "image/png";
    if (!detectedType.startsWith("image/")) throw new Error("المرفق ليس صورة صالحة.");
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > 10_000_000) throw new Error("حجم الصورة أكبر من 10 ميغابايت.");
    input = [
      { text: prompt },
      { inlineData: { mimeType: detectedType, data: buffer.toString("base64") } }
    ];
  }

  let lastError: unknown;
  for (const modelName of modelNames) {
    try {
      const model = ai.getGenerativeModel({ model: modelName });
      const result = await model.generateContent(input, { timeout: 60_000 });
      const text = result.response.text().trim();
      if (text) return text;
      throw new Error("رد الذكاء الاصطناعي فارغ.");
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("تعذر الاتصال بخدمة الذكاء الاصطناعي الآن.");
}
