import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Message
} from "discord.js";
import type { GuildSettings, PendingEdit, Store } from "./store.js";
import { refreshTicketTemplatePanels } from "./tickets.js";
import { randomUUID } from "node:crypto";
import { makeSettingsEdit } from "./ai-config-edit.js";

export function proposalButtons(id: string) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`ai-edit:approve:${id}`).setLabel("موافق").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`ai-edit:edit:${id}`).setLabel("تعديل التجربة").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`ai-edit:reject:${id}`).setLabel("إلغاء").setStyle(ButtonStyle.Danger)
  );
}

export function proposalMessage(request: string, before: GuildSettings, after: GuildSettings) {
  const fields: Array<keyof GuildSettings> = [
    "modules", "prefixes", "aliases", "commandRoles", "commandPoints", "logChannelId", "welcomeChannelId", "levelUpChannelId", "levelUpMessage", "ticketTemplates",
    "ticketClaimKeyword", "ticketClaimRoleIds", "ticketOwnerRoleIds", "ticketHelpRoleIds", "ticketAllowedAfterClaimRoleIds", "ticketCounter",
    "levelSettings", "levelRewards", "embeds"
  ];
  const changed = fields.filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]));
  const labels: Record<keyof GuildSettings, string> = {
    guildId: "معرّف السيرفر",
    modules: "حالة الأنظمة",
    prefixes: "بادئات الأوامر",
    commandRoles: "الرتب المسموح لها بالأوامر",
    aliases: "اختصارات الأوامر",
    ticketClaimLabel: "اسم زر استلام التكت",
    ticketCloseLabel: "اسم زر إغلاق التكت",
    ticketTemplates: "قوالب التكت",
    ticketStaffRoleIds: "رتب فريق التكت",
    logChannelId: "قناة السجلات",
    welcomeChannelId: "قناة الترحيب",
    levelUpChannelId: "قناة الترقية",
    levelUpMessage: "رسالة الترقية",
    levelRewards: "مكافآت المستويات",
    levelXp: "خبرة الأعضاء",
    levelSettings: "إعدادات الخبرة",
    commandUsagePoints: "نقاط استخدام الأوامر",
    commandPoints: "نقاط كل أمر",
    ticketClaimPoints: "نقاط استلام التكت",
    ticketClaimKeyword: "كلمة استلام التكت",
    ticketClaimRoleIds: "رتب استلام التكت",
    ticketOwnerRoleIds: "رتب مساعدة الأونر",
    ticketHelpRoleIds: "رتب مساعدة الإدارة",
    ticketAllowedAfterClaimRoleIds: "رتب الكتابة بعد الاستلام",
    ticketCounter: "عداد التكتات",
    embeds: "قوالب الرسائل",
    aiChangelog: "سجل التعديلات"
  };
  const diff = summarizeChangedFields(before, after);
  return [
    "**مسودة تعديل — لم تُطبّق بعد**",
    `الطلب: ${request.replaceAll("@", "＠").slice(0, 400)}`,
    `ملخص التعديل بالعربي:\n${diff || "لا توجد تغييرات"}`,
    "للتطبيق اكتب `+ موافق` أو اضغط الزر. للرفض اكتب `+ غير موافق`."
  ].join("\n");
}

export function summarizeChangedFields(before: GuildSettings, after: GuildSettings) {
  const fields: Array<keyof GuildSettings> = [
    "modules", "prefixes", "aliases", "commandRoles", "commandPoints", "logChannelId", "welcomeChannelId", "levelUpChannelId", "levelUpMessage", "ticketTemplates",
    "ticketClaimKeyword", "ticketClaimRoleIds", "ticketOwnerRoleIds", "ticketHelpRoleIds", "ticketAllowedAfterClaimRoleIds", "ticketCounter",
    "levelSettings", "levelRewards", "embeds"
  ];
  const labels: Record<keyof GuildSettings, string> = {
    guildId: "معرّف السيرفر",
    modules: "حالة الأنظمة",
    prefixes: "بادئات الأوامر",
    commandRoles: "الرتب المسموح لها بالأوامر",
    aliases: "اختصارات الأوامر",
    ticketClaimLabel: "اسم زر استلام التكت",
    ticketCloseLabel: "اسم زر إغلاق التكت",
    ticketTemplates: "قوالب التكت",
    ticketStaffRoleIds: "رتب فريق التكت",
    logChannelId: "قناة السجلات",
    welcomeChannelId: "قناة الترحيب",
    levelUpChannelId: "قناة الترقية",
    levelUpMessage: "رسالة الترقية",
    levelRewards: "مكافآت المستويات",
    levelXp: "خبرة الأعضاء",
    levelSettings: "إعدادات الخبرة",
    commandUsagePoints: "نقاط استخدام الأوامر",
    commandPoints: "نقاط كل أمر",
    ticketClaimPoints: "نقاط استلام التكت",
    ticketClaimKeyword: "كلمة استلام التكت",
    ticketClaimRoleIds: "رتب استلام التكت",
    ticketOwnerRoleIds: "رتب مساعدة الأونر",
    ticketHelpRoleIds: "رتب مساعدة الإدارة",
    ticketAllowedAfterClaimRoleIds: "رتب الكتابة بعد الاستلام",
    ticketCounter: "عداد التكتات",
    embeds: "قوالب الرسائل",
    aiChangelog: "سجل التعديلات"
  };
  const changed = fields.filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]));
  return changed.map((field) =>
    `• ${labels[field]}: ${describeValue(field, before[field])} ← ${describeValue(field, after[field])}`
  ).join("\n") || "لا توجد تغييرات";
}

function describeValue(field: keyof GuildSettings, value: GuildSettings[keyof GuildSettings]) {
  const modules: Record<string, string> = {
    moderation: "الإدارة",
    tickets: "التكتات",
    levels: "المستويات",
    ai: "الذكاء الاصطناعي"
  };
  if (field === "modules") {
    const values = value as GuildSettings["modules"];
    return Object.entries(values).map(([key, enabled]) => `${modules[key] ?? key}: ${enabled ? "مفعّل" : "متوقف"}`).join("، ");
  }
  if (field === "prefixes") return (value as string[]).join("، ");
  if (field === "ticketStaffRoleIds" || field === "commandRoles") {
    const roles = field === "ticketStaffRoleIds"
      ? (value as string[]).map((id) => `رتبة ${id}`)
      : Object.entries(value as GuildSettings["commandRoles"]).map(([command, ids]) => `${command}: ${ids.map((id) => `رتبة ${id}`).join("، ") || "افتراضي"}`);
    return roles.join("؛ ") || "لا توجد رتب محددة";
  }
  if (field === "levelSettings") {
    const settings = value as GuildSettings["levelSettings"];
    return `انتظار ${settings.cooldownSeconds} ثانية، خبرة ${settings.minXp}–${settings.maxXp}`;
  }
  if (field === "ticketTemplates") {
    const templates = value as GuildSettings["ticketTemplates"];
    return templates.map((template) => template.name).join("، ") || "لا توجد قوالب";
  }
  if (field === "aliases") return `${Object.keys(value as GuildSettings["aliases"]).length} أمر/أوامر لها اختصارات`;
  if (field === "levelRewards") return `${Object.keys(value as GuildSettings["levelRewards"]).length} مكافأة مستوى`;
  if (field === "embeds") return `${Object.keys(value as GuildSettings["embeds"]).length} قالب رسالة`;
  if (typeof value === "string" && /^\d{17,20}$/.test(value)) return `تم ضبط المعرّف \`${value}\``;
  if (typeof value === "string") return value.replaceAll("@", "＠").slice(0, 500);
  if (typeof value === "number") return String(value);
  return "تم تحديث الإعداد";
}

export function appliedEditReport(request: string, before: GuildSettings, after: GuildSettings, refreshFailures: string[] = []) {
  return [
    "**تمت الموافقة وتطبيق التغييرات**",
    `الطلب: ${request.replaceAll("@", "＠").slice(0, 400)}`,
    `التفاصيل:\n${summarizeChangedFields(before, after)}`,
    refreshFailures.length
      ? `تعذر تحديث لوحات التكت التالية: ${refreshFailures.join("، ")}.`
      : "تم تحديث كل إعدادات المسودة بنجاح."
  ].join("\n");
}

export async function processEditDecision(store: Store, ownerIds: ReadonlySet<string>, message: Message) {
  const decision = message.content.trim();
  const ownerId = message.author.id;
  if (!ownerIds.has(ownerId)) return false;
  const approved = decision === "+ موافق";
  const cancelled = ["+ كنسل", "+ إلغاء", "+ غير موافق", "+ غبر موافق"].includes(decision);
  const editMatch = decision.match(/^\+(?: تعديل|عدل)(?:\s*[:：]?)(?:\s*)(.+)$/u);
  if (!approved && !cancelled && !editMatch) return false;
  const edit = await store.getLatestPendingEdit(ownerId, message.guild?.id);
  if (!edit) {
    await message.reply("لا توجد مسودة بانتظار المراجعة.");
    return true;
  }
  const guildId = message.guild?.id ?? edit.guildId;
  const before = await store.getGuild(guildId);

  if (editMatch) {
    await store.decidePendingEdit(edit.id, ownerId, false);
    const revisedRequest = `${edit.request}\nتعديل إضافي: ${editMatch[1].trim()}`;
    const revised = await makeSettingsEdit(before, revisedRequest);
    const revisedEdit = createPendingEdit(randomUUID(), guildId, ownerId, revisedRequest, revised);
    await store.createPendingEdit(revisedEdit);
    await message.reply({ content: proposalMessage(revisedRequest, before, revised), components: [proposalButtons(revisedEdit.id)] });
    return true;
  }

  const decided = await store.decidePendingEdit(edit.id, ownerId, approved);
  const refreshFailures = approved
    ? await refreshTicketTemplatePanels(message.client, decided.proposedSettings.ticketTemplates)
    : [];
  await message.reply(approved
    ? appliedEditReport(decided.request, before, decided.proposedSettings, refreshFailures)
    : "تم رفض المسودة ولم تتغير الإعدادات.");
  return true;
}

export function createPendingEdit(
  id: string,
  guildId: string,
  ownerId: string,
  request: string,
  proposedSettings: GuildSettings
): PendingEdit {
  if (proposedSettings.guildId !== guildId) {
    throw new Error("إعدادات المسودة لا تطابق السيرفر المحدد.");
  }
  return {
    id,
    guildId,
    ownerId,
    request,
    proposedSettings,
    createdAt: new Date().toISOString(),
    status: "pending"
  };
}
