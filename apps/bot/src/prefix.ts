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
import { leaderboardEmbed, leaderboardPeriodRow, profileEmbed, systemEmbed, usageEmbed } from "./embed.js";
import { logGuildEvent } from "./logging.js";
import type { Store } from "./store.js";
import { closeTicketChannel } from "./tickets.js";
import { changeMemberRole, findRolesByName, normalizeRoleName, toggleMemberRole } from "./roles.js";

export async function handlePrefixMessage(client: Client, store: Store, message: Message) {
  if (!message.guild || message.author.bot) return;
  const settings = await store.getGuild(message.guild.id);
  const prefix = settings.prefixes.find((candidate) => message.content.startsWith(candidate));
  if (!prefix) return;

  const [input, ...args] = message.content.slice(prefix.length).trim().split(/\s+/);
  if (!input) return;
  const normalized = input.toLocaleLowerCase();
  const builtInAliases: Record<string, string> = {
    "اخفاء": "hide",
    "إخفاء": "hide",
    "اظهار": "unhide",
    "إظهار": "unhide",
    "نقاط": "points",
    "بطاقة": "profile",
    "بروفايل": "profile",
    "إحصائيات": "profile",
    "توب": "top",
    "توب-شامل": "top",
    "توب-شهري": "top-month",
    "توب-يومي": "top-day",
    "توب-اسبوعي": "top-week",
    "توب-أسبوعي": "top-week",
    "نقاط-اضافة": "points-add",
    "نقاط-خصم": "points-remove",
    "تصفير-نقاط": "points-reset",
    "اغلاق-تكت": "close-ticket",
    "إغلاق-تكت": "close-ticket",
    "حذف-تكت": "delete-ticket",
    "نقاطي": "my-points",
    "رتبة": "role",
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
    "close-ticket": "tickets",
    "delete-ticket": "tickets",
    unmute: "moderation",
    timeout: "moderation",
    untimeout: "moderation",
    warn: "moderation",
    warnings: "moderation",
    lock: "moderation",
    unlock: "moderation",
    nickname: "moderation",
    role: "moderation",
    profile: "levels",
    "top-day": "levels",
    "top-week": "levels",
    top: "levels",
    "top-month": "levels",
    points: "moderation",
    "points-add": "moderation",
    "points-remove": "moderation",
    "points-reset": "moderation",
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
  if (!["my-points", "points", "points-add", "points-remove", "points-reset"].includes(command) && commandPoints > 0) {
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
          "`/profile` أو `+بطاقة` لعرض إحصائيات العضو",
          "`/setting` ← التكتات لإدارة القوالب",
          "`/points` لعرض نقاط السيرفر",
          "`/hide` و`/unhide` لإخفاء القناة أو إظهارها",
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
    case "profile": {
      const target = mentioned ?? message.member ?? await message.guild.members.fetch(message.author.id);
      const [xp, rankData, points, warningsReceived, warningsSent, warnings] = await Promise.all([
        store.getXp(message.guild.id, target.id),
        store.getRank(message.guild.id, target.id),
        store.getPoints(message.guild.id, target.id),
        store.getWarningCount(message.guild.id, target.id, false),
        store.getWarningCount(message.guild.id, target.id, true),
        store.getWarnings(message.guild.id, target.id)
      ]);
      let openTickets = 0;
      let receivedTickets = 0;
      for (const channel of message.guild.channels.cache.values()) {
        if (!("topic" in channel) || !channel.topic) continue;
        if (channel.topic.includes(`ticket-owner:${target.id}`) && !channel.topic.includes("ticket-closed:true")) openTickets++;
        if (channel.topic.includes(`ticket-claimed:${target.id}`)) receivedTickets++;
      }
      const latest = warnings[0];
      const latestActivity = latest
        ? `تحذير · <@${latest.moderatorId}> · <t:${Math.floor(new Date(latest.at).getTime() / 1000)}:R>${latest.reason ? `\n${latest.reason}` : ""}`
        : undefined;
      await message.reply({
        embeds: [profileEmbed(target, {
          xp,
          level: Math.floor(Math.sqrt(xp / 50)),
          rank: rankData.rank,
          points,
          warningsReceived,
          warningsSent,
          openTickets,
          receivedTickets,
          latestActivity
        })]
      });
      return;
    }
    case "my-points": {
      const points = await store.getPoints(message.guild.id, message.author.id);
      await message.reply({ embeds: [systemEmbed("نقاطك", `لديك **${points}** نقطة في هذا السيرفر.`)] });
      return;
    }
    case "top":
    case "top-month":
    case "top-day":
    case "top-week": {
      const period = command === "top" ? "all" : command === "top-month" ? "month" : command === "top-day" ? "day" : "week";
      const leaders = await store.getLevelLeaderboard(message.guild.id, period, 10);
      const entries = period === "all"
        ? leaders.map((leader) => {
            if (!("xp" in leader)) return null;
            return { userId: leader.userId, xp: leader.xp, level: Math.floor(Math.sqrt(leader.xp / 50)) };
          }).filter((entry): entry is { userId: string; xp: number; level: number } => entry !== null)
        : leaders.map((leader) => {
            if ("xp" in leader) return null;
            const xp = period === "day" ? leader.dayXp : period === "week" ? leader.weekXp : leader.monthXp;
            return { userId: leader.userId, xp, level: Math.floor(Math.sqrt(xp / 50)) };
          }).filter((entry): entry is { userId: string; xp: number; level: number } => entry !== null);
      const labels = { all: "الشامل", month: "شهري", week: "أسبوعي", day: "يومي" } as const;
      await message.reply({ embeds: [leaderboardEmbed("LEADERBOARD", labels[period], entries)], components: [leaderboardPeriodRow()] });
      return;
    }
    case "close-ticket": {
      if (message.channel.type !== ChannelType.GuildText || !message.channel.topic?.includes("ticket-owner:")) {
        await message.reply("استخدم الأمر داخل قناة تكت مفتوح.");
        return;
      }
      await closeTicketChannel(message.guild, message.channel, message.author.id, store, client);
      await message.reply({ embeds: [systemEmbed("تم إغلاق التكت", "حُفظت نسخة المحادثة وأصبحت قناة التكت مغلقة.", 0x57f287)] });
      return;
    }
    case "delete-ticket": {
      if (message.channel.type !== ChannelType.GuildText || !message.channel.topic?.includes("ticket-owner:")) {
        await message.reply("استخدم الأمر داخل قناة تكت.");
        return;
      }
      await message.channel.delete("حذف التكت بأمر الاختصار");
      return;
    }
    case "points-add":
    case "points-remove":
    case "points-reset": {
      const target = mentioned;
      if (!target) {
        await message.reply({ embeds: [usageEmbed(`${prefix}${command}`, `${prefix}${command} @member 10`)] });
        return;
      }
      if (!canActOnTarget(target)) {
        await message.reply("لا يمكنك تعديل نقاط عضو رتبته مساوية أو أعلى من رتبتك.");
        return;
      }
      const current = await store.getPoints(message.guild.id, target.id);
      if (command === "points-reset") {
        await store.setPoints(message.guild.id, target.id, 0);
        await message.reply({ embeds: [systemEmbed("تم تصفير النقاط", `<@${target.id}>`)] });
        return;
      }
      const amount = Number(command === "points-add" ? args[1] : args[1]);
      if (!Number.isInteger(amount) || amount < 1) {
        await message.reply({ embeds: [usageEmbed(`${prefix}${command}`, `${prefix}${command} @member 10`)] });
        return;
      }
      const next = command === "points-add" ? current + amount : Math.max(0, current - amount);
      await store.setPoints(message.guild.id, target.id, next);
      await message.reply({ embeds: [systemEmbed(command === "points-add" ? "تمت إضافة النقاط" : "تم خصم النقاط", `<@${target.id}> · **${next}** نقطة`)] });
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
    case "role": {
      const addActions = new Set(["add", "اضافة", "اضف", "اعطاء", "عطني"]);
      const removeActions = new Set(["remove", "ازالة", "احذف", "حذف", "شيل", "اسحب"]);
      const actionToken = args.find((item) => {
        const normalized = normalizeRoleName(item);
        return addActions.has(normalized) || removeActions.has(normalized);
      });
      let normalizedAction: "add" | "remove" | undefined =
        actionToken && addActions.has(normalizeRoleName(actionToken)) ? "add" :
        actionToken && removeActions.has(normalizeRoleName(actionToken)) ? "remove" : undefined;
      let role = message.mentions.roles.first();
      if (!role) {
        const roleName = args
          .filter((item) => item !== actionToken && !item.startsWith("<@"))
          .join(" ")
          .replace(/^[`"'“”‘’]+|[`"'“”‘’]+$/g, "")
          .trim();
        if (roleName) {
          const fetchedRoles = await message.guild.roles.fetch();
          const roleIdMatch = /^\d{17,20}$/.test(roleName) ? fetchedRoles?.get(roleName) : undefined;
          const matches = roleIdMatch
            ? [roleIdMatch]
            : findRolesByName((fetchedRoles ?? message.guild.roles.cache).values(), roleName);
          if (matches.length > 1) {
            await message.reply({
              embeds: [usageEmbed(
                `${prefix}role`,
                `${prefix}role @عضو add @رتبة`,
                `وجدت أكثر من رتبة باسم **${roleName}**؛ منشن الرتبة لتحديدها بدقة.`
              )]
            });
            return;
          }
          role = matches[0];
        }
      }
      if (!mentioned || !role) {
        await message.reply({
          embeds: [usageEmbed(
            `${prefix}role`,
            `${prefix}role @عضو اسم الرتبة`,
            `يدعم المنشن، الاسم، أو الـ ID. يضيف الرتبة إذا كانت غير موجودة ويزيلها إذا كانت موجودة؛ كلمات add/remove اختيارية.`
          )]
        });
        return;
      }
      if (normalizedAction) {
        await changeMemberRole(member, mentioned, role, normalizedAction);
      } else {
        normalizedAction = await toggleMemberRole(member, mentioned, role);
      }
      await logGuildEvent(message.guild, store, normalizedAction === "add" ? "إضافة رتبة" : "إزالة رتبة", `العضو: <@${mentioned.id}>\nالرتبة: <@&${role.id}>\nالمنفذ: ${message.author}`);
      await message.reply({ embeds: [systemEmbed(normalizedAction === "add" ? "تمت إضافة الرتبة" : "تمت إزالة الرتبة", `<@${mentioned.id}> · <@&${role.id}>`)] });
      return;
    }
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
    default:
      await message.reply({ embeds: [usageEmbed("الأمر غير معروف", `${prefix}help`)] });
  }
}
