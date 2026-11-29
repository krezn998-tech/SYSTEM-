import { GoogleGenerativeAI } from "@google/generative-ai";

export async function askGemini(prompt: string) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("مفتاح Gemini غير مضبوط. أضف GEMINI_API_KEY إلى ملف .env في جذر المشروع ثم أعد تشغيل البوت.");
  }
  const ai = new GoogleGenerativeAI(apiKey);
  const model = ai.getGenerativeModel({ model: process.env.GEMINI_MODEL || "gemini-3.8-flash" });
  const result = await model.generateContent(prompt, { timeout: 60_000 });
  return result.response.text();
}
