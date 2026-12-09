import { randomUUID } from "node:crypto";
import { askGemini } from "./ai.js";
import type { GuildSettings, TicketTemplate } from "./store.js";

type SettingsPatch = Partial<Omit<GuildSettings, "guildId" | "aiChangelog">>;

const editableKeys = new Set([
  "modules",
  "prefixes",
  "aliases",
  "commandRoles",
  "commandPoints",
  "logChannelId",
  "welcomeChannelId",
  "levelUpChannelId",
  "levelUpMessage",
  "ticketTemplates",
  "levelRewards",
  "levelSettings",
  "embeds"
]);

export async function makeSettingsEdit(current: GuildSettings, request: string, imageUrl?: string, mimeType?: string) {
  const { aiChangelog: priorHistory, ...currentSettings } = current;
  const prompt = [
    `Convert the request into a JSON patch for this Discord server's settings only (guild ID: ${current.guildId}).`,
    "Apply changes only to this server. Never modify bot source code or settings for any other server.",
    "Never return source code, shell commands, extra keys, or markdown.",
    "Allowed keys: modules, prefixes, aliases, commandRoles, logChannelId, welcomeChannelId, levelUpChannelId, levelUpMessage, ticketTemplates, levelRewards, levelSettings, embeds.",
    "For ticketTemplates, return only existing templates identified by id, and only change name, welcomeMessage, panelMessage, buttonLabel, buttonStyle, or existing catalog item names. Never change ids, roles, channels, or add/remove templates/catalog items.",
    "levelSettings may change cooldownSeconds, minXp, maxXp, messageXpPerMessage, and voiceXpPerMinute only.",
    "Return an object containing only settings that need to change.",
    `Current settings: ${JSON.stringify(currentSettings)}`,
    `Owner request: ${request}`
  ].join("\n");
  const response = await askGemini(prompt, imageUrl, mimeType);
  const parsed = JSON.parse(response.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim()) as unknown;
  const patch = validateSettingsPatch(parsed, current);
  if (Object.keys(patch).length === 0) throw new Error("لم ينتج الذكاء الاصطناعي أي إعدادات للتغيير.");
  const { aiChangelog: snapshotHistory, ...snapshot } = current;
  const next = structuredClone(current);
  Object.assign(next, patch);
  if (next.guildId !== current.guildId) throw new Error("لا يمكن نقل إعدادات التعديل إلى سيرفر آخر.");
  if (patch.modules) next.modules = { ...current.modules, ...patch.modules };
  if (patch.aliases) next.aliases = { ...current.aliases, ...patch.aliases };
  if (patch.commandRoles) next.commandRoles = { ...current.commandRoles, ...patch.commandRoles };
  if (patch.commandPoints) next.commandPoints = { ...current.commandPoints, ...patch.commandPoints };
  if (patch.levelRewards) next.levelRewards = { ...current.levelRewards, ...patch.levelRewards };
  next.aiChangelog.push({
    id: randomUUID(),
    source: "owner",
    description: request,
    at: new Date().toISOString(),
    snapshot: JSON.stringify(snapshot)
  });
  return next;
}

export function rollbackSettings(current: GuildSettings) {
  const history = current.aiChangelog.map((entry) => ({ ...entry }));
  let previousIndex = -1;
  for (let index = history.length - 1; index >= 0; index--) {
    if (history[index].snapshot) {
      previousIndex = index;
      break;
    }
  }
  const previous = history[previousIndex];
  if (!previous?.snapshot) throw new Error("لا توجد نسخة إعدادات سابقة للاسترجاع.");
  const restored = JSON.parse(previous.snapshot) as Omit<GuildSettings, "aiChangelog">;
  history[previousIndex] = { ...previous, snapshot: undefined };
  return {
    ...restored,
    aiChangelog: [
      ...history,
      {
        id: randomUUID(),
        source: "rollback",
        description: `استرجاع نسخة ${previous.id}`,
        at: new Date().toISOString()
      }
    ]
  } satisfies GuildSettings;
}

export function validateSettingsPatch(value: unknown, current?: GuildSettings): SettingsPatch {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("ناتج الذكاء الاصطناعي ليس كائن إعدادات صالحًا.");
  const patch = value as Record<string, unknown>;
  if (Object.keys(patch).some((key) => !editableKeys.has(key))) throw new Error("طلب الذكاء الاصطناعي يتضمن إعدادًا غير مسموح.");

  if (patch.modules !== undefined) {
    const validKeys = ["moderation", "tickets", "levels", "ai"];
    if (!isRecord(patch.modules) || !Object.entries(patch.modules).every(([key, enabled]) => validKeys.includes(key) && typeof enabled === "boolean")) {
      throw new Error("إعدادات الأنظمة الناتجة غير صالحة.");
    }
  }
  if (patch.prefixes !== undefined && (!Array.isArray(patch.prefixes) || !patch.prefixes.every((item) => typeof item === "string" && item.length > 0 && item.length <= 5))) {
    throw new Error("البادئات الناتجة غير صالحة.");
  }
  for (const key of ["aliases", "commandRoles"] as const) {
    if (patch[key] !== undefined && (!isRecord(patch[key]) || !Object.values(patch[key]).every((items) => Array.isArray(items) && items.every((item) => typeof item === "string")))) {
      throw new Error(`إعداد ${key} الناتج غير صالح.`);
    }
  }
  if (patch.ticketStaffRoleIds !== undefined && (!Array.isArray(patch.ticketStaffRoleIds) || !patch.ticketStaffRoleIds.every((item) => typeof item === "string"))) {
    throw new Error("رتب فريق التكتات الناتجة غير صالحة.");
  }
  for (const key of ["logChannelId", "welcomeChannelId"] as const) {
    if (patch[key] !== undefined && patch[key] !== null && typeof patch[key] !== "string") throw new Error(`قيمة ${key} الناتجة غير صالحة.`);
  }
  if (patch.levelUpChannelId !== undefined && patch.levelUpChannelId !== null && typeof patch.levelUpChannelId !== "string") {
    throw new Error("قناة الترقية الناتجة غير صالحة.");
  }
  if (patch.levelUpMessage !== undefined && (typeof patch.levelUpMessage !== "string" || patch.levelUpMessage.length < 1 || patch.levelUpMessage.length > 1800)) {
    throw new Error("رسالة الترقية الناتجة غير صالحة.");
  }
  if (patch.ticketTemplates !== undefined) {
    if (!current) throw new Error("تعذر التحقق من قوالب التكت دون الإعدادات الحالية.");
    patch.ticketTemplates = mergeTicketTemplateChanges(patch.ticketTemplates, current.ticketTemplates);
  }
  if (patch.levelRewards !== undefined && (!isRecord(patch.levelRewards) || !Object.values(patch.levelRewards).every((item) => typeof item === "string"))) {
    throw new Error("مكافآت المستويات الناتجة غير صالحة.");
  }
  if (patch.levelSettings !== undefined) {
    const levelSettings = patch.levelSettings;
    if (!isRecord(levelSettings)) throw new Error("إعدادات XP الناتجة غير صالحة.");
    const { cooldownSeconds, minXp, maxXp, messageXpPerMessage, voiceXpPerMinute } = levelSettings;
    if (![cooldownSeconds, minXp, maxXp].every((item) => typeof item === "number" && Number.isInteger(item) && item >= 1 && item <= 3600) || Number(minXp) > Number(maxXp)) {
      throw new Error("مدى إعدادات XP الناتجة غير صالح.");
    }
    for (const [name, value] of [["messageXpPerMessage", messageXpPerMessage], ["voiceXpPerMinute", voiceXpPerMinute]] as const) {
      if (value !== undefined && (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 10000)) {
        throw new Error(`قيمة ${name} الناتجة غير صالحة.`);
      }
    }
  }
  if (patch.embeds !== undefined) {
    if (!isRecord(patch.embeds) || !Object.values(patch.embeds).every((item) =>
      isRecord(item) &&
      typeof item.title === "string" && item.title.length <= 256 &&
      typeof item.description === "string" && item.description.length <= 4000 &&
      typeof item.color === "string" && /^#[\da-f]{6}$/i.test(item.color)
    )) throw new Error("قالب الإيمبد الناتج غير صالح.");
  }
  return patch as SettingsPatch;
}

function mergeTicketTemplateChanges(value: unknown, current: TicketTemplate[]) {
  if (!Array.isArray(value) || value.length === 0 || value.length > current.length) {
    throw new Error("تعديلات قوالب التكت الناتجة غير صالحة.");
  }
  const templates = structuredClone(current);
  const updatedIds = new Set<string>();
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== "string" || updatedIds.has(item.id)) {
      throw new Error("كل تعديل تكت يجب أن يشير إلى قالب موجود بمعرّف فريد.");
    }
    const index = templates.findIndex((template) => template.id === item.id);
    if (index < 0) throw new Error("لا يمكن للذكاء الاصطناعي إنشاء قالب تكت جديد.");
    updatedIds.add(item.id);
    const template = templates[index];
    const editableFields = new Set(["id", "name", "welcomeMessage", "panelMessage", "buttonLabel", "buttonStyle", "catalog"]);
    if (Object.keys(item).some((key) => !editableFields.has(key))) {
      throw new Error("تعديل التكت يتضمن حقولًا غير مسموحة.");
    }
    for (const [field, maximum] of [["name", 80], ["welcomeMessage", 1800], ["panelMessage", 1000], ["buttonLabel", 80]] as const) {
      const fieldValue = item[field];
      if (fieldValue !== undefined) {
        if (typeof fieldValue !== "string" || !fieldValue.trim() || fieldValue.length > maximum) {
          throw new Error(`قيمة ${field} في قالب التكت غير صالحة.`);
        }
        template[field] = fieldValue.trim();
      }
    }
    if (item.buttonStyle !== undefined) {
      if (!isTicketButtonStyle(item.buttonStyle)) {
        throw new Error("لون زر التكت الناتج غير صالح.");
      }
      template.buttonStyle = item.buttonStyle;
    }
    if (item.catalog !== undefined) {
      const proposedCatalog = item.catalog;
      if (!Array.isArray(proposedCatalog) || proposedCatalog.length !== template.catalog.length) {
        throw new Error("لا يمكن إضافة أقسام للكتالوج أو حذفها عبر التعديل الذكي.");
      }
      template.catalog = template.catalog.map((catalogItem, catalogIndex) => {
        const proposed = proposedCatalog[catalogIndex];
        if (!isRecord(proposed) || proposed.id !== catalogItem.id || typeof proposed.name !== "string" || !proposed.name.trim() || proposed.name.length > 80) {
          throw new Error("تعديل اسم قسم الكتالوج أو معرّفه غير صالح.");
        }
        return { ...catalogItem, name: proposed.name.trim() };
      });
    }
    templates[index] = template;
  }
  return templates;
}

function isTicketButtonStyle(value: unknown): value is TicketTemplate["buttonStyle"] {
  return value === "Primary" || value === "Secondary" || value === "Success" || value === "Danger";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
