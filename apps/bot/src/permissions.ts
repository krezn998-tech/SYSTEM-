import { GuildMember, PermissionFlagsBits } from "discord.js";
import type { GuildSettings } from "./store.js";

export function allowed(member: GuildMember, settings: GuildSettings, command: string) {
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  if (member.id === member.guild.ownerId) return true;
  const roleIds = settings.commandRoles[command] ?? [];
  if (roleIds.length > 0) return member.roles.cache.some((role) => roleIds.includes(role.id));

  const defaultPermissions: Record<string, bigint> = {
    ban: PermissionFlagsBits.BanMembers,
    kick: PermissionFlagsBits.KickMembers,
    mute: PermissionFlagsBits.ModerateMembers,
    "close-ticket": PermissionFlagsBits.ManageChannels,
    "delete-ticket": PermissionFlagsBits.ManageChannels,
    unmute: PermissionFlagsBits.ModerateMembers,
    timeout: PermissionFlagsBits.ModerateMembers,
    untimeout: PermissionFlagsBits.ModerateMembers,
    clear: PermissionFlagsBits.ManageMessages,
    warn: PermissionFlagsBits.ModerateMembers,
    warnings: PermissionFlagsBits.ModerateMembers,
    panel: PermissionFlagsBits.ManageGuild,
    setting: PermissionFlagsBits.ManageGuild,
    lock: PermissionFlagsBits.ManageChannels,
    unlock: PermissionFlagsBits.ManageChannels,
    hide: PermissionFlagsBits.ManageChannels,
    unhide: PermissionFlagsBits.ManageChannels,
    points: PermissionFlagsBits.ManageGuild,
    "points-add": PermissionFlagsBits.ManageGuild,
    "points-remove": PermissionFlagsBits.ManageGuild,
    "points-reset": PermissionFlagsBits.ManageGuild,
    nickname: PermissionFlagsBits.ManageNicknames,
    role: PermissionFlagsBits.ManageRoles,
    settings: PermissionFlagsBits.ManageGuild
  };
  const requiredPermission = defaultPermissions[command];
  return requiredPermission === undefined || member.permissions.has(requiredPermission);
}

export function canModerateMember(actor: GuildMember, target: GuildMember, bot: GuildMember | null) {
  const guild = actor.guild;
  if (target.guild.id !== guild.id || target.id === actor.id || target.id === guild.ownerId || !bot) return false;
  const isAboveTarget = (member: GuildMember) =>
    member.id === guild.ownerId || member.roles.highest.comparePositionTo(target.roles.highest) > 0;
  return isAboveTarget(actor) && isAboveTarget(bot);
}
