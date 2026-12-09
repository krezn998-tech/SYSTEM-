import { EmbedBuilder, type ColorResolvable, type GuildMember } from "discord.js";

export const uiColors = {
  neutral: 0x2f3136,
  success: 0x57f287,
  warning: 0xfaa61a,
  danger: 0xed4245,
  info: 0x5865f2
} as const;

export function systemEmbed(title: string, description: string, color: ColorResolvable = uiColors.neutral) {
  return new EmbedBuilder()
    .setTitle(title)
    .setDescription(description.slice(0, 4096))
    .setColor(color)
    .setTimestamp();
}

export function successEmbed(title: string, detail: string) {
  return systemEmbed(title, detail, uiColors.success);
}

export function warningEmbed(title: string, detail: string) {
  return systemEmbed(title, detail, uiColors.warning);
}

export function errorEmbed(title: string, detail: string) {
  return systemEmbed(title, detail, uiColors.danger);
}

export function infoEmbed(title: string, detail: string) {
  return systemEmbed(title, detail, uiColors.info);
}

export interface MemberProfileData {
  xp: number;
  level: number;
  rank: number;
  points: number;
  warningsReceived: number;
  warningsSent: number;
  openTickets: number;
  receivedTickets: number;
  latestActivity?: string;
}

export function profileEmbed(member: GuildMember, data: MemberProfileData) {
  const levelStart = 50 * data.level * data.level;
  const levelEnd = 50 * (data.level + 1) * (data.level + 1);
  const levelXp = Math.max(0, data.xp - levelStart);
  const levelNeed = Math.max(1, levelEnd - levelStart);
  const progress = Math.min(10, Math.max(0, Math.floor((levelXp / levelNeed) * 10)));
  const progressBar = `${"▰".repeat(progress)}${"▱".repeat(10 - progress)}`;
  const timeoutUntil = member.communicationDisabledUntilTimestamp;
  const timeoutLabel = timeoutUntil && timeoutUntil > Date.now()
    ? `حتى <t:${Math.floor(timeoutUntil / 1000)}:R>`
    : "لا يوجد";

  return new EmbedBuilder()
    .setTitle("إحصائيات العضو")
    .setDescription(`${member}\n🧭 المستوى: **${data.level}**\n📊 التقدم: ${progressBar} · **${levelXp}/${levelNeed} XP**`)
    .setThumbnail(member.displayAvatarURL({ size: 128 }))
    .setColor(uiColors.info)
    .addFields(
      { name: "🏆 الترتيب", value: data.rank > 0 ? `#${data.rank}` : "0", inline: true },
      { name: "⭐ النقاط", value: String(data.points), inline: true },
      { name: "⏱️ التايم", value: timeoutLabel, inline: true },
      { name: "🎟️ التذاكر المفتوحة", value: String(data.openTickets), inline: true },
      { name: "✅ التذاكر المستلمة", value: String(data.receivedTickets), inline: true },
      { name: "⚠️ التحذيرات", value: `${data.warningsReceived} مستلمة · ${data.warningsSent} مرسلة`, inline: true }
    )
    .addFields({ name: "آخر النشاطات", value: data.latestActivity ?? "لا يوجد نشاط بعد" })
    .setFooter({ text: "نظام البوت" })
    .setTimestamp();
}

export function usageEmbed(command: string, example: string, detail?: string) {
  return warningEmbed(
    "تنسيق غير صحيح",
    `**الاستخدام:** \`${example}\`${detail ? `\n${detail}` : ""}`
  );
}
