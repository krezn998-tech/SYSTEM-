import { GoogleGenerativeAI } from "@google/generative-ai";

export async function askGemini(prompt: string, imageUrl?: string, mimeType?: string) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("مفتاح Gemini غير مضبوط. أضف GEMINI_API_KEY إلى ملف .env في جذر المشروع ثم أعد تشغيل البوت.");
  }
  const ai = new GoogleGenerativeAI(apiKey);
  const model = ai.getGenerativeModel({ model: process.env.GEMINI_MODEL || "gemini-3.8-flash" });
  if (imageUrl) {
    const response = await fetch(imageUrl);
    if (!response.ok) throw new Error("تعذر تنزيل الصورة المرفقة للتحليل.");
    const detectedType = mimeType || response.headers.get("content-type") || "image/png";
    if (!detectedType.startsWith("image/")) throw new Error("المرفق المرفق ليس صورة صالحة.");
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > 10_000_000) throw new Error("حجم الصورة أكبر من 10 ميغابايت.");
    const result = await model.generateContent([
      { text: prompt },
      { inlineData: { mimeType: detectedType, data: buffer.toString("base64") } }
    ], { timeout: 60_000 });
    return result.response.text();
  }
  const result = await model.generateContent(prompt, { timeout: 60_000 });
  return result.response.text();
}
