import {
  ActionRowBuilder,
  ChannelType,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  type Client,
  type GuildMember,
  type Message
} from "discord.js";
import { allowed, canModerateMember } from "./permissions.js";
import { systemEmbed, usageEmbed } from "./embed.js";
import { logGuildEvent } from "./logging.js";
import type { Store } from "./store.js";
import { startSelectedGame, stopActiveGame } from "./games.js";

export async function handlePrefixMessage(client: Client, store: Store, message: Message) {
  if (!message.guild || message.author.bot) return;
  const settings = await store.getGuild(message.guild.id);
  const prefix = settings.prefixes.find((candidate) => message.content.startsWith(candidate));
  if (!prefix) return;

  const [input, ...args] = message.content.slice(prefix.length).trim().split(/\s+/);
  if (!input) return;
  const normalized = input.toLocaleLowerCase();
  const builtInAliases: Record<string, string> = {
    "مافيا": "mafia",
    "روليت": "roulette",
    "لعب": "play",
    "خمن": "guess",
    "تخمين": "guess",
    "معلومات": "trivia",
    "اكس": "tictactoe",
    "xo": "tictactoe",
    "ttt": "tictactoe",
    "حجر": "rps",
    "rps": "rps",
    "ايقاف": "stop-game",
    "إيقاف": "stop-game",
    "stopgame": "stop-game",
    "اخفاء": "hide",
    "إخفاء": "hide",
    "اظهار": "unhide",
    "إظهار": "unhide",
    "نقاط": "points",
    "نقاطي": "my-points",
    "تايم-اوت": "timeout",
    "تايم_اوت": "timeout",
    "فك-التايم-اوت": "untimeout",
    "فك_التايم_اوت": "untimeout",
    "فك-التايم": "unmute",
    "فك_التايم": "unmute"
  };
  const command = Object.entries(settings.aliases).find(([name, aliases]) =>
    name.toLocaleLowerCase() === normalized || aliases.some((alias) => alias.toLocaleLowerCase() === normalized)
  )?.[0] ?? builtInAliases[normalized] ?? normalized;
  const moduleForCommand: Record<string, string> = {
    ban: "moderation",
    kick: "moderation",
    mute: "moderation",
    unmute: "moderation",
    timeout: "moderation",
    untimeout: "moderation",
    warn: "moderation",
    warnings: "moderation",
    lock: "moderation",
    unlock: "moderation",
    nickname: "moderation",
    role: "moderation",
    play: "games",
    لعب: "games",
    mafia: "games",
    roulette: "games",
    guess: "games",
    trivia: "games",
    tictactoe: "games",
    rps: "games",
    "stop-game": "games",
    clear: "moderation",
    hide: "moderation",
    unhide: "moderation",
    مسح: "moderation"
  };
  const module = moduleForCommand[command];
  if (module && !settings.modules[module]) {
    await message.reply("هذا النظام معطّل من لوحة التحكم.");
    return;
  }
  const member = message.member ?? await message.guild.members.fetch(message.author.id);
  if (!["help", "مساعدة"].includes(command) && !allowed(member, settings, command)) {
    await message.reply({ embeds: [systemEmbed("صلاحيات غير كافية", "لا تملك صلاحية استخدام هذا الأمر.", 0xed4245)] });
    return;
  }
  const commandPoints = settings.commandPoints[command] ?? settings.commandUsagePoints;
  if (command !== "my-points" && commandPoints > 0) {
    await store.addPoints(message.guild.id, message.author.id, commandPoints);
  }
  const canActOnTarget = (target: GuildMember) =>
    canModerateMember(member, target, message.guild?.members.me ?? null);

  const [mentioned] = message.mentions.members?.values() ?? [];
  switch (command) {
    case "help":
    case "مساعدة":
      await message.reply({
        embeds: [systemEmbed("الأوامر المتاحة", [
          "`/ban` و`/kick` و`/timeout` لإدارة الأعضاء",
          "`/untimeout` أو `+untimeout @member` لفك التايم، و`/my-points` أو `+نقاطي` لعرض نقاطك في القناة",
          "`/setting` ← التكتات لإدارة القوالب",
          "`/points` لعرض نقاط السيرفر",
          "`/hide` و`/unhide` لإخفاء القناة أو إظهارها",
          "`/play` للألعاب، أو `+مافيا` و`+روليت` و`+خمن` و`+معلومات` و`+اكس` و`+حجر`",
          `الاختصارات: ${Object.entries(settings.aliases).flatMap(([name, aliases]) => aliases.map((alias) => `\`${prefix}${alias}\` → \`${name}\``)).join("، ") || "لا توجد"}`
        ].join("\n"))]
      });
      return;
    case "ping":
      await message.reply({ embeds: [systemEmbed("SYSTEM", `Latency: **${client.ws.ping}ms**`)] });
      return;
    case "points": {
      const leaderboard = await store.getPointLeaderboard(message.guild.id, 10);
      const lines = leaderboard.map((record, index) => `**${index + 1}.** <@${record.userId}> — **${record.points}** نقطة`);
      await message.reply({ embeds: [systemEmbed("لوحة نقاط السيرفر", lines.join("\n") || "لا توجد نقاط مسجلة بعد.")] });
      return;
    }
    case "my-points": {
      const points = await store.getPoints(message.guild.id, message.author.id);
      await message.reply({ embeds: [systemEmbed("نقاطك", `لديك **${points}** نقطة في هذا السيرفر.`)] });
      return;
    }
    case "clear":
    case "مسح": {
      const count = Number(args[0]);
      if (!Number.isInteger(count) || count < 2 || count > 100) {
        await message.reply({ embeds: [usageEmbed(`${prefix}clear`, `${prefix}clear 25`)] });
        return;
      }
      if (message.channel.type !== ChannelType.GuildText) {
        await message.reply("أمر المسح متاح في القنوات النصية فقط.");
        return;
      }
      const deleted = await message.channel.bulkDelete(count, true);
      await message.channel.send({ embeds: [systemEmbed("تم المسح", `حُذفت **${deleted.size}** رسالة.`)] }).then((sent) => {
        setTimeout(() => void sent.delete().catch((error: unknown) => console.error("Could not remove clear confirmation:", error)), 5000);
      });
      return;
    }
    case "mute":
    case "timeout":
    case "ميوت": {
      const minutes = Number(args[1]);
      if (!mentioned || !Number.isInteger(minutes) || minutes < 1 || minutes > 40320) {
        await message.reply({ embeds: [usageEmbed(`${prefix}${command}`, `${prefix}${command} @member 10`)] });
        return;
      }
      if (!canActOnTarget(mentioned)) {
        await message.reply("لا يمكنك استهداف عضو رتبته مساوية أو أعلى من رتبتك أو رتبة البوت.");
        return;
      }
      await mentioned.timeout(minutes * 60_000, args.slice(2).join(" ") || undefined);
      await logGuildEvent(message.guild, store, "إيقاف مؤقت", `العضو: <@${mentioned.id}>\nالمنفذ: ${message.author}\nالمدة: ${minutes} دقيقة`);
      await message.reply({ embeds: [systemEmbed("تم إيقاف العضو مؤقتًا", `<@${mentioned.id}> لمدة ${minutes} دقيقة`)] });
      return;
    }
    case "unmute":
    case "untimeout":
    case "فك-التايم":
    case "فك_التايم": {
      if (!mentioned) {
        await message.reply({ embeds: [usageEmbed(`${prefix}unmute`, `${prefix}unmute @member`)] });
        return;
      }
      if (!canActOnTarget(mentioned)) {
        await message.reply("لا يمكنك استهداف عضو رتبته مساوية أو أعلى من رتبتك أو رتبة البوت.");
        return;
      }
      await mentioned.timeout(null, args.slice(1).join(" ") || undefined);
      await logGuildEvent(message.guild, store, "فك الإيقاف المؤقت", `العضو: <@${mentioned.id}>\nالمنفذ: ${message.author}`);
      await message.reply({ embeds: [systemEmbed("تم فك الإيقاف المؤقت", `<@${mentioned.id}>`)] });
      return;
    }
    case "warn": {
      if (!mentioned) {
        await message.reply({ embeds: [usageEmbed(`${prefix}warn`, `${prefix}warn @member [reason]`)] });
        return;
      }
      if (!canActOnTarget(mentioned)) {
        await message.reply("لا يمكنك استهداف عضو رتبته مساوية أو أعلى من رتبتك أو رتبة البوت.");
        return;
      }
      const reason = args.slice(1).join(" ") || "بدون سبب";
      const warning = await store.addWarning(message.guild.id, mentioned.id, message.author.id, reason);
      await logGuildEvent(message.guild, store, "تحذير عضو", `العضو: <@${mentioned.id}>\nالمنفذ: ${message.author}\nالسبب: ${reason}`);
      await message.reply({ embeds: [systemEmbed("تم تسجيل التحذير", `<@${mentioned.id}> · #${warning.id.slice(0, 8)}\n${reason}`)] });
      return;
    }
    case "warnings":
      if (!mentioned) {
        await message.reply({ embeds: [usageEmbed(`${prefix}warnings`, `${prefix}warnings @member`)] });
        return;
      } else {
        const warnings = await store.getWarnings(message.guild.id, mentioned.id);
        await message.reply({
          embeds: [systemEmbed("تحذيرات العضو", warnings.length
            ? warnings.map((warning, index) => `**${index + 1}.** ${warning.reason} · <@${warning.moderatorId}>`).join("\n")
            : "لا توجد تحذيرات مسجلة.")]
        });
        return;
      }
    case "lock":
    case "unlock":
    case "hide":
    case "unhide":
      if (message.channel.type !== ChannelType.GuildText && message.channel.type !== ChannelType.GuildAnnouncement) {
        await message.reply("هذا الأمر متاح في القنوات النصية فقط.");
        return;
      }
      if (command === "hide" || command === "unhide") {
        const hidden = command === "hide";
        await message.channel.permissionOverwrites.edit(message.guild.id, { ViewChannel: hidden ? false : null });
        await logGuildEvent(message.guild, store, hidden ? "إخفاء قناة" : "إظهار قناة", `القناة: ${message.channel}\nالمنفذ: ${message.author}`);
        await message.reply({ embeds: [systemEmbed(hidden ? "تم إخفاء القناة" : "تم إظهار القناة", `${message.channel}`)] });
        return;
      }
      await message.channel.permissionOverwrites.edit(message.guild.id, { SendMessages: command === "unlock" ? null : false });
      await logGuildEvent(message.guild, store, command === "lock" ? "قفل قناة" : "فتح قناة", `القناة: ${message.channel}\nالمنفذ: ${message.author}`);
      await message.reply({ embeds: [systemEmbed(command === "lock" ? "تم قفل القناة" : "تم فتح القناة", `${message.channel}`)] });
      return;
    case "nickname":
      if (!mentioned) {
        await message.reply({ embeds: [usageEmbed(`${prefix}nickname`, `${prefix}nickname @member New name`)] });
        return;
      }
      if (!canActOnTarget(mentioned)) {
        await message.reply("لا يمكنك استهداف عضو رتبته مساوية أو أعلى من رتبتك أو رتبة البوت.");
        return;
      }
      await mentioned.setNickname(args.slice(1).join(" ") || null);
      await logGuildEvent(message.guild, store, "تغيير لقب", `العضو: <@${mentioned.id}>\nالمنفذ: ${message.author}\nاللقب الجديد: ${args.slice(1).join(" ") || "تمت إزالة اللقب"}`);
      await message.reply({ embeds: [systemEmbed("تم تحديث اللقب", `<@${mentioned.id}>`)] });
      return;
    case "kick":
    case "طرد":
      if (!mentioned) {
        await message.reply({ embeds: [usageEmbed(`${prefix}kick`, `${prefix}kick @member [reason]`)] });
        return;
      }
      if (!canActOnTarget(mentioned)) {
        await message.reply("لا يمكنك استهداف عضو رتبته مساوية أو أعلى من رتبتك أو رتبة البوت.");
        return;
      }
      await mentioned.kick(args.slice(1).join(" ") || undefined);
      await logGuildEvent(message.guild, store, "طرد عضو", `العضو: <@${mentioned.id}>\nالمنفذ: ${message.author}\nالسبب: ${args.slice(1).join(" ") || "بدون سبب"}`, 0xed4245);
      await message.reply({ embeds: [systemEmbed("تم طرد العضو", `<@${mentioned.id}>`)] });
      return;
    case "ban":
    case "باند":
      if (!mentioned) {
        await message.reply({ embeds: [usageEmbed(`${prefix}ban`, `${prefix}ban @member [reason]`)] });
        return;
      }
      if (!canActOnTarget(mentioned)) {
        await message.reply("لا يمكنك استهداف عضو رتبته مساوية أو أعلى من رتبتك أو رتبة البوت.");
        return;
      }
      await mentioned.ban({ reason: args.slice(1).join(" ") || undefined });
      await logGuildEvent(message.guild, store, "حظر عضو", `العضو: <@${mentioned.id}>\nالمنفذ: ${message.author}\nالسبب: ${args.slice(1).join(" ") || "بدون سبب"}`, 0xed4245);
      await message.reply({ embeds: [systemEmbed("تم حظر العضو", `<@${mentioned.id}>`)] });
      return;
    case "play":
    case "لعب":
      await message.reply({
        embeds: [systemEmbed("الألعاب التفاعلية", "اختر لعبة للبدء.")],
        components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder().setCustomId("play:select").setPlaceholder("اختر لعبة").addOptions(
            { label: "المافيا", value: "mafia", description: "لعبة أدوار وتصويت جماعي" },
            { label: "الروليت", value: "roulette", description: "جولات إقصاء تفاعلية" },
            { label: "خمن الرقم", value: "guess", description: "تحدي تخمين رقم من 1 إلى 10" },
            { label: "معلومات عامة", value: "trivia", description: "أسئلة معرفية سريعة" },
            { label: "إكس-أو", value: "tictactoe", description: "تحدي لاعب ضد لاعب" },
            { label: "حجر ورقة مقص", value: "rps", description: "العب ضد البوت" }
          )
        )]
      });
      return;
    case "mafia":
    case "roulette":
    case "guess":
    case "trivia":
    case "tictactoe":
    case "rps":
      if (message.channel.type !== ChannelType.GuildText) {
        await message.reply("ابدأ اللعبة داخل قناة نصية.");
        return;
      }
      await startSelectedGame(message.channel, message.author, command);
      return;
    case "stop-game": {
      if (message.channel.type !== ChannelType.GuildText) {
        await message.reply("استخدم الأمر داخل قناة نصية.");
        return;
      }
      const canManage = member.permissions.has(PermissionFlagsBits.ManageMessages)
        || member.permissions.has(PermissionFlagsBits.ManageGuild)
        || member.permissions.has(PermissionFlagsBits.Administrator);
      await stopActiveGame(message.channel, message.author.id, canManage);
      return;
    }
    default:
      await message.reply({ embeds: [usageEmbed("الأمر غير معروف", `${prefix}help`)] });
  }
}
