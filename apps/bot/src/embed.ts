import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type ColorResolvable, type GuildMember } from "discord.js";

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
  const remainingXp = Math.max(0, levelNeed - levelXp);
  const progress = Math.min(10, Math.max(0, Math.floor((levelXp / levelNeed) * 10)));
  const progressBar = `${"▰".repeat(progress)}${"▱".repeat(10 - progress)}`;
  const timeoutUntil = member.communicationDisabledUntilTimestamp;
  const timeoutLabel = timeoutUntil && timeoutUntil > Date.now()
    ? `حتى <t:${Math.floor(timeoutUntil / 1000)}:R>`
    : "لا يوجد";

  return new EmbedBuilder()
    .setTitle("إحصائيات العضو")
    .setDescription(`${member}\n🧭 المستوى: **${data.level}**\n📊 التقدم: ${progressBar}\nباقي **${remainingXp} XP** لللفل التالي`)
    .setThumbnail(member.displayAvatarURL({ size: 128 }))
    .setColor(uiColors.info)
    .addFields(
      { name: "🏆 الترتيب", value: data.rank > 0 ? `#${data.rank}` : "0", inline: true },
      { name: "⭐ النقاط", value: String(data.points), inline: true },
      { name: "⏱️ التايم", value: timeoutLabel, inline: true },
      { name: "🎟️ التذاكر المفتوحة", value: String(data.openTickets), inline: true },
      { name: "✅ التذاكر المستلمة", value: String(data.receivedTickets), inline: true },
      { name: "⚠️ التحذيرات المستلمة", value: String(data.warningsReceived), inline: true },
      { name: "⚠️ التحذيرات المرسلة", value: String(data.warningsSent), inline: true }
    )
    .addFields({ name: "آخر النشاطات", value: data.latestActivity ?? "لا يوجد نشاط بعد" })
    .setFooter({ text: "نظام البوت" })
    .setTimestamp();
}

export interface LeaderboardEntry {
  userId: string;
  xp: number;
  level: number;
}

export function leaderboardEmbed(title: string, periodLabel: string, leaders: LeaderboardEntry[]) {
  const embed = new EmbedBuilder()
    .setTitle(title)
    .setDescription(`**${periodLabel}**\n`)
    .setColor(uiColors.info)
    .setTimestamp();

  const top = leaders.slice(0, 3);
  const medals = ["🥇", "🥈", "🥉"];
  top.forEach((leader, index) => {
    embed.addFields({
      name: `${medals[index]} · المرتبة ${index + 1}`,
      value: `<@${leader.userId}>\nلفل **${leader.level}** · **${leader.xp.toLocaleString("en-US")} XP**`,
      inline: true
    });
  });

  const rest = leaders.slice(3);
  if (rest.length) {
    embed.addFields({
      name: "القائمة",
      value: rest.map((leader, index) => `**${index + 4}.** <@${leader.userId}> · لفل ${leader.level} · **${leader.xp.toLocaleString("en-US")} XP**`).join("\n")
    });
  }
  if (!leaders.length) embed.setDescription(`**${periodLabel}**\nلا توجد نقاط XP مسجلة في هذه الفترة.`);
  embed.setFooter({ text: "نظام اللفل · Leaderboard" });
  return embed;
}

export function leaderboardPeriodRow() {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("level-top:all").setLabel("الشامل").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("level-top:month").setLabel("شهري").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("level-top:week").setLabel("أسبوعي").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("level-top:day").setLabel("يومي").setStyle(ButtonStyle.Secondary)
  );
}

export function usageEmbed(command: string, example: string, detail?: string) {
  return warningEmbed(
    "تنسيق غير صحيح",
    `**الاستخدام:** \`${example}\`${detail ? `\n${detail}` : ""}`
  );
}
