import { PermissionFlagsBits, type GuildMember, type Role } from "discord.js";
import { canModerateMember } from "./permissions.js";

export function normalizeRoleName(name: string) {
  return name
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("ar");
}

export function findRolesByName(roles: Iterable<Role>, name: string) {
  const normalizedName = normalizeRoleName(name);
  if (!normalizedName) return [];
  return [...roles].filter((role) => normalizeRoleName(role.name) === normalizedName);
}

export async function toggleMemberRole(
  actor: GuildMember,
  target: GuildMember,
  role: Role
) {
  const action = target.roles.cache.has(role.id) ? "remove" : "add";
  await changeMemberRole(actor, target, role, action);
  return action;
}

export async function changeMemberRole(
  actor: GuildMember,
  target: GuildMember,
  role: Role,
  action: "add" | "remove"
) {
  const guild = actor.guild;
  const bot = guild.members.me ?? await guild.members.fetchMe();
  if (!bot.permissions.has(PermissionFlagsBits.ManageRoles)) {
    throw new Error("البوت لا يملك صلاحية إدارة الرتب.");
  }
  if (!actor.permissions.has(PermissionFlagsBits.ManageRoles) && actor.id !== guild.ownerId) {
    throw new Error("تحتاج صلاحية إدارة الرتب.");
  }
  if (!canModerateMember(actor, target, bot)) {
    throw new Error("لا يمكنك تعديل رتب عضو أعلى منك أو أعلى من البوت أو رتبة مالك السيرفر.");
  }
  if (role.guild.id !== guild.id || role.id === guild.id || role.managed) {
    throw new Error("هذه الرتبة لا يمكن إدارتها يدويًا.");
  }
  if (
    (actor.id !== guild.ownerId && actor.roles.highest.comparePositionTo(role) <= 0) ||
    bot.roles.highest.comparePositionTo(role) <= 0
  ) {
    throw new Error("رتبة العضو أو البوت يجب أن تكون أعلى من الرتبة المطلوب تعديلها.");
  }
  if (action === "add") {
    if (target.roles.cache.has(role.id)) throw new Error("العضو يملك هذه الرتبة بالفعل.");
    await target.roles.add(role);
  } else {
    if (!target.roles.cache.has(role.id)) throw new Error("العضو لا يملك هذه الرتبة.");
    await target.roles.remove(role);
  }
}
