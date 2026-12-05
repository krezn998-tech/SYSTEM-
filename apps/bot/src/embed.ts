import { EmbedBuilder, type ColorResolvable } from "discord.js";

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

export function usageEmbed(command: string, example: string, detail?: string) {
  return warningEmbed(
    "تنسيق غير صحيح",
    `**الاستخدام:** \`${example}\`${detail ? `\n${detail}` : ""}`
  );
}
