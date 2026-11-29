import { EmbedBuilder, type ColorResolvable } from "discord.js";

export function systemEmbed(title: string, description: string, color: ColorResolvable = 0x111111) {
  return new EmbedBuilder()
    .setTitle(title)
    .setDescription(description)
    .setColor(color)
    .setTimestamp();
}

export function usageEmbed(command: string, example: string, detail?: string) {
  return systemEmbed(
    "تنسيق غير صحيح",
    `استخدم **${command}** بهذا الشكل:\n\`${example}\`${detail ? `\n${detail}` : ""}`,
    0x5865f2
  );
}
