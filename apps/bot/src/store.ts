import { Collection, MongoClient } from "mongodb";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface GuildSettings {
  guildId: string;
  modules: Record<string, boolean>;
  prefixes: string[];
  commandRoles: Record<string, string[]>;
  aliases: Record<string, string[]>;
  ticketClaimLabel: string;
  ticketCloseLabel: string;
  ticketTemplates: TicketTemplate[];
  ticketStaffRoleIds: string[];
  logChannelId?: string;
  welcomeChannelId?: string;
  levelUpChannelId?: string;
  levelUpMessage: string;
  levelRewards: Record<string, string>;
  levelXp: Record<string, number>;
  levelSettings: {
    cooldownSeconds: number;
    minXp: number;
    maxXp: number;
    messageXpPerMessage: number;
    voiceXpPerMinute: number;
  };
  commandUsagePoints: number;
  commandPoints: Record<string, number>;
  ticketClaimPoints: number;
  ticketClaimKeyword: string;
  ticketClaimRoleIds: string[];
  ticketOwnerRoleIds: string[];
  ticketHelpRoleIds: string[];
  ticketAllowedAfterClaimRoleIds: string[];
  ticketCounter: number;
  embeds: Record<string, { title: string; description: string; color: string }>;
  aiChangelog: Array<{ id: string; source: string; description: string; at: string; snapshot?: string }>;
}

export interface TicketTemplate {
  id: string;
  name: string;
  staffRoleIds: string[];
  welcomeMessage: string;
  panelMessage: string;
  catalog: Array<{
    id: string;
    name: string;
    staffRoleIds?: string[];
    categoryId?: string;
    logChannelId?: string;
    embedTitle?: string;
    embedDescription?: string;
    embedColor?: string;
    imageUrl?: string;
  }>;
  categoryId?: string;
  buttonLabel: string;
  buttonStyle: "Primary" | "Secondary" | "Success" | "Danger";
  buttonEmoji?: string;
  panelChannelId?: string;
  panelMessageId?: string;
}

export interface LevelRecord {
  guildId: string;
  userId: string;
  xp: number;
}

export interface LevelPeriodRecord {
  guildId: string;
  userId: string;
  dayKey: string;
  dayXp: number;
  weekKey: string;
  weekXp: number;
  monthKey: string;
  monthXp: number;
}

export interface WarningRecord {
  id: string;
  guildId: string;
  userId: string;
  moderatorId: string;
  reason: string;
  at: string;
}

export interface PointRecord {
  guildId: string;
  userId: string;
  points: number;
}

export interface PendingEdit {
  id: string;
  guildId: string;
  ownerId: string;
  request: string;
  proposedSettings: GuildSettings;
  createdAt: string;
  status: "pending" | "processing" | "approved" | "rejected";
}

export class Store {
  private client?: MongoClient;
  private collection?: Collection<GuildSettings>;
  private levels?: Collection<LevelRecord>;
  private levelPeriods?: Collection<LevelPeriodRecord>;
  private warnings?: Collection<WarningRecord>;
  private points?: Collection<PointRecord>;
  private pendingEdits?: Collection<PendingEdit>;
  private memory = new Map<string, GuildSettings>();
  private memoryLevels = new Map<string, number>();
  private memoryLevelPeriods = new Map<string, LevelPeriodRecord>();
  private memoryWarnings = new Map<string, WarningRecord[]>();
  private memoryPoints = new Map<string, number>();
  private memoryPendingEdits = new Map<string, PendingEdit>();
  private useFileSettings = false;
  private settingsWriteQueue: Promise<void> = Promise.resolve();
  private fallbackWriteQueue: Promise<void> = Promise.resolve();
  private readonly localLevelsPath: string;
  private readonly localLevelPeriodsPath: string;
  private readonly localWarningsPath: string;
  private readonly localPointsPath: string;
  private readonly localPendingEditsPath: string;

  constructor(
    private readonly localSettingsPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../../.data/guild-settings.json")
  ) {
    const dataDirectory = dirname(localSettingsPath);
    this.localLevelsPath = resolve(dataDirectory, "levels.json");
    this.localLevelPeriodsPath = resolve(dataDirectory, "level-periods.json");
    this.localWarningsPath = resolve(dataDirectory, "warnings.json");
    this.localPointsPath = resolve(dataDirectory, "points.json");
    this.localPendingEditsPath = resolve(dataDirectory, "pending-edits.json");
  }

  async init() {
    if (!process.env.MONGODB_URI) {
      this.useFileSettings = true;
      await this.loadFileSettings();
      await this.loadFallbackData();
      console.log("MongoDB URI is not set; using local JSON fallback storage.");
      return;
    }
    this.client = new MongoClient(process.env.MONGODB_URI);
    await this.client.connect();
    const database = this.client.db(process.env.MONGODB_DB || "systembot");
    this.collection = database.collection<GuildSettings>("guilds");
    this.levels = database.collection<LevelRecord>("levels");
    this.levelPeriods = database.collection<LevelPeriodRecord>("level_periods");
    await this.levelPeriods.createIndex({ guildId: 1, userId: 1 }, { unique: true });
    this.warnings = database.collection<WarningRecord>("warnings");
    this.points = database.collection<PointRecord>("points");
    this.pendingEdits = database.collection<PendingEdit>("pending_edits");
    await database.command({ ping: 1 });
    console.log(`Connected to MongoDB database "${database.databaseName}".`);
  }

  async getGuild(guildId: string): Promise<GuildSettings> {
    if (this.collection) {
      const found = await this.collection.findOne({ guildId });
      if (found) {
        const defaults = defaultSettings(guildId);
        const prefixes = !found.prefixes?.length || (found.prefixes.length === 1 && found.prefixes[0] === "!")
          ? defaults.prefixes
          : found.prefixes;
        return {
          ...defaults,
          ...found,
          prefixes,
          ticketTemplates: found.ticketTemplates ?? [],
          modules: { ...defaults.modules, ...found.modules },
          levelSettings: { ...defaults.levelSettings, ...found.levelSettings },
          commandPoints: { ...defaults.commandPoints, ...found.commandPoints },
          ticketClaimKeyword: found.ticketClaimKeyword ?? defaults.ticketClaimKeyword,
          ticketClaimRoleIds: found.ticketClaimRoleIds ?? defaults.ticketClaimRoleIds,
          ticketOwnerRoleIds: found.ticketOwnerRoleIds ?? defaults.ticketOwnerRoleIds,
          ticketHelpRoleIds: found.ticketHelpRoleIds ?? defaults.ticketHelpRoleIds,
          ticketAllowedAfterClaimRoleIds: found.ticketAllowedAfterClaimRoleIds ?? defaults.ticketAllowedAfterClaimRoleIds,
          ticketCounter: found.ticketCounter ?? defaults.ticketCounter
        };
      }
    }
    const settings = this.memory.get(guildId);
    return settings ? mergeGuildSettings(settings) : defaultSettings(guildId);
  }

  async setGuild(settings: GuildSettings) {
    const previous = this.memory.get(settings.guildId);
    this.memory.set(settings.guildId, structuredClone(settings));
    try {
      if (this.collection) {
        await this.collection.replaceOne({ guildId: settings.guildId }, settings, { upsert: true });
      } else if (this.useFileSettings) {
        await this.persistFileSettings();
      }
    } catch (error) {
      if (previous) this.memory.set(settings.guildId, previous);
      else this.memory.delete(settings.guildId);
      throw error;
    }
  }

  async close() {
    await this.client?.close();
  }

  async addXp(guildId: string, userId: string, amount: number) {
    if (!Number.isInteger(amount) || amount <= 0) throw new Error("XP must be a positive integer.");
    const key = `${guildId}:${userId}`;
    if (this.levels) {
      const result = await this.levels.findOneAndUpdate(
        { guildId, userId },
        { $inc: { xp: amount }, $setOnInsert: { guildId, userId } },
        { upsert: true, returnDocument: "after" }
      );
      if (result) {
        await this.recordLevelPeriod(guildId, userId, amount);
        return result.xp;
      }
    }
    const previous = this.memoryLevels.get(key) ?? 0;
    const total = previous + amount;
    this.memoryLevels.set(key, total);
    try {
      await this.persistFallbackLevels();
      await this.recordLevelPeriod(guildId, userId, amount);
    } catch (error) {
      this.memoryLevels.set(key, previous);
      throw error;
    }
    return total;
  }

  async getLevelLeaderboard(guildId: string, period: "all" | "month" | "week" | "day", limit = 10) {
    if (period === "all") {
      if (this.levels) {
        return this.levels.find({ guildId }).sort({ xp: -1 }).limit(limit).toArray();
      }
      return [...this.memoryLevels.entries()]
        .filter(([key]) => key.startsWith(`${guildId}:`))
        .map(([key, xp]) => ({ guildId, userId: key.slice(guildId.length + 1), xp }))
        .sort((left, right) => right.xp - left.xp)
        .slice(0, limit);
    }
    const dayKey = levelDayKey();
    const weekKey = levelWeekKey();
    const monthKey = levelMonthKey();
    const key = period === "day" ? dayKey : period === "week" ? weekKey : monthKey;
    const xpField = period === "day" ? "dayXp" : period === "week" ? "weekXp" : "monthXp";
    const periodField = period === "day" ? "dayKey" : period === "week" ? "weekKey" : "monthKey";
    if (this.levelPeriods) {
      return this.levelPeriods.find({ guildId, [periodField]: key, [xpField]: { $gt: 0 } })
        .sort({ [xpField]: -1 })
        .limit(limit)
        .toArray();
    }
    return [...this.memoryLevelPeriods.values()]
      .filter((record) => record.guildId === guildId && record[periodField] === key && record[xpField] > 0)
      .sort((left, right) => right[xpField] - left[xpField])
      .slice(0, limit);
  }

  async resetLevelPeriod(guildId: string, period: "day" | "week" | "month") {
    const periodKey = period === "day" ? levelDayKey() : period === "week" ? levelWeekKey() : levelMonthKey();
    const keyField = period === "day" ? "dayKey" : period === "week" ? "weekKey" : "monthKey";
    const xpField = period === "day" ? "dayXp" : period === "week" ? "weekXp" : "monthXp";
    if (this.levelPeriods) {
      await this.levelPeriods.updateMany({ guildId }, { $set: { [keyField]: periodKey, [xpField]: 0 } });
      return;
    }
    for (const [key, record] of this.memoryLevelPeriods) {
      if (record.guildId === guildId) this.memoryLevelPeriods.set(key, { ...record, [keyField]: periodKey, [xpField]: 0 });
    }
    await this.persistFallbackLevelPeriods();
  }

  private async recordLevelPeriod(guildId: string, userId: string, amount: number) {
    const key = `${guildId}:${userId}`;
    const dayKey = levelDayKey();
    const weekKey = levelWeekKey();
    if (this.levelPeriods) {
      await this.levelPeriods.updateOne(
        { guildId, userId },
        [{ $set: {
          guildId,
          userId,
          dayKey,
          dayXp: { $cond: [{ $eq: ["$dayKey", dayKey] }, { $add: [{ $ifNull: ["$dayXp", 0] }, amount] }, amount] },
          weekKey,
          weekXp: { $cond: [{ $eq: ["$weekKey", weekKey] }, { $add: [{ $ifNull: ["$weekXp", 0] }, amount] }, amount] },
          monthKey: levelMonthKey(),
          monthXp: { $cond: [{ $eq: ["$monthKey", levelMonthKey()] }, { $add: [{ $ifNull: ["$monthXp", 0] }, amount] }, amount] }
        } }],
        { upsert: true }
      );
      return;
    }
    const previous = this.memoryLevelPeriods.get(key);
    this.memoryLevelPeriods.set(key, {
      guildId,
      userId,
      dayKey,
      dayXp: (previous?.dayKey === dayKey ? previous.dayXp : 0) + amount,
      weekKey,
      weekXp: (previous?.weekKey === weekKey ? previous.weekXp : 0) + amount,
      monthKey: levelMonthKey(),
      monthXp: (previous?.monthKey === levelMonthKey() ? previous.monthXp : 0) + amount
    });
    await this.persistFallbackLevelPeriods();
  }

  async getXp(guildId: string, userId: string) {
    const key = `${guildId}:${userId}`;
    if (this.levels) {
      const record = await this.levels.findOne({ guildId, userId });
      if (record) return record.xp;
    }
    return this.memoryLevels.get(key) ?? 0;
  }

  async getRank(guildId: string, userId: string) {
    if (this.levels) {
      const record = await this.levels.findOne({ guildId, userId });
      if (!record) return { xp: 0, rank: 0 };
      const rank = await this.levels.countDocuments({ guildId, xp: { $gt: record.xp } });
      return { xp: record.xp, rank: rank + 1 };
    }
    const records = [...this.memoryLevels.entries()]
      .filter(([key]) => key.startsWith(`${guildId}:`))
      .sort((a, b) => b[1] - a[1]);
    const rank = records.findIndex(([key]) => key === `${guildId}:${userId}`);
    return { xp: this.memoryLevels.get(`${guildId}:${userId}`) ?? 0, rank: rank < 0 ? 0 : rank + 1 };
  }

  async addPoints(guildId: string, userId: string, amount: number) {
    if (!Number.isInteger(amount) || amount <= 0) throw new Error("Point awards must be a positive integer.");
    const key = `${guildId}:${userId}`;
    if (this.points) {
      const result = await this.points.findOneAndUpdate(
        { guildId, userId },
        { $inc: { points: amount }, $setOnInsert: { guildId, userId } },
        { upsert: true, returnDocument: "after" }
      );
      if (result) return result.points;
    }
    const previous = this.memoryPoints.get(key) ?? 0;
    const total = previous + amount;
    this.memoryPoints.set(key, total);
    try {
      await this.persistFallbackPoints();
    } catch (error) {
      this.memoryPoints.set(key, previous);
      throw error;
    }
    return total;
  }

  async setPoints(guildId: string, userId: string, points: number) {
    if (!Number.isInteger(points) || points < 0) throw new Error("Points must be a non-negative integer.");
    if (this.points) {
      await this.points.updateOne(
        { guildId, userId },
        { $set: { guildId, userId, points } },
        { upsert: true }
      );
      return points;
    }
    const key = `${guildId}:${userId}`;
    const previous = this.memoryPoints.get(key) ?? 0;
    if (points === 0) this.memoryPoints.delete(key);
    else this.memoryPoints.set(key, points);
    try {
      await this.persistFallbackPoints();
    } catch (error) {
      if (previous === 0) this.memoryPoints.delete(key);
      else this.memoryPoints.set(key, previous);
      throw error;
    }
    return points;
  }

  async getPoints(guildId: string, userId: string) {
    if (this.points) {
      const record = await this.points.findOne({ guildId, userId });
      if (record) return record.points;
    }
    return this.memoryPoints.get(`${guildId}:${userId}`) ?? 0;
  }

  async getPointLeaderboard(guildId: string, limit = 10) {
    if (this.points) {
      return this.points.find({ guildId }).sort({ points: -1 }).limit(limit).toArray();
    }
    return [...this.memoryPoints.entries()]
      .filter(([key]) => key.startsWith(`${guildId}:`))
      .map(([key, points]) => ({ guildId, userId: key.slice(guildId.length + 1), points }))
      .sort((a, b) => b.points - a.points)
      .slice(0, limit);
  }

  async addWarning(guildId: string, userId: string, moderatorId: string, reason: string) {
    const warning: WarningRecord = { id: crypto.randomUUID(), guildId, userId, moderatorId, reason, at: new Date().toISOString() };
    if (this.warnings) {
      await this.warnings.insertOne(warning);
      return warning;
    }
    const key = `${guildId}:${userId}`;
    const previous = this.memoryWarnings.get(key) ?? [];
    this.memoryWarnings.set(key, [...previous, warning]);
    try {
      await this.persistFallbackWarnings();
    } catch (error) {
      this.memoryWarnings.set(key, previous);
      throw error;
    }
    return warning;
  }

  async getWarnings(guildId: string, userId: string) {
    if (this.warnings) {
      return this.warnings.find({ guildId, userId }).sort({ at: -1 }).limit(50).toArray();
    }
    return [...(this.memoryWarnings.get(`${guildId}:${userId}`) ?? [])].reverse().slice(0, 50);
  }

  async getWarningCount(guildId: string, userId: string, sent = false) {
    if (this.warnings) {
      return this.warnings.countDocuments(sent ? { guildId, moderatorId: userId } : { guildId, userId });
    }
    if (sent) {
      return [...this.memoryWarnings.values()].flat().filter((warning) => warning.guildId === guildId && warning.moderatorId === userId).length;
    }
    return (this.memoryWarnings.get(`${guildId}:${userId}`) ?? []).length;
  }

  async createPendingEdit(edit: PendingEdit) {
    if (edit.proposedSettings.guildId !== edit.guildId) {
      throw new Error("إعدادات المسودة لا تطابق السيرفر المحدد.");
    }
    if (this.pendingEdits) await this.pendingEdits.insertOne(edit);
    else {
      this.memoryPendingEdits.set(edit.id, edit);
      try {
        await this.persistFallbackPendingEdits();
      } catch (error) {
        this.memoryPendingEdits.delete(edit.id);
        throw error;
      }
    }
  }

  async getLatestPendingEdit(ownerId: string, guildId?: string) {
    if (this.pendingEdits) {
      return this.pendingEdits.find({
        ownerId,
        status: "pending",
        ...(guildId ? { guildId } : {})
      }).sort({ createdAt: -1 }).limit(1).next();
    }
    return [...this.memoryPendingEdits.values()]
      .filter((edit) => edit.ownerId === ownerId && edit.status === "pending" && (!guildId || edit.guildId === guildId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
  }

  async decidePendingEdit(id: string, ownerId: string, approve: boolean) {
    let edit: PendingEdit | null;
    if (this.pendingEdits) {
      edit = await this.pendingEdits.findOneAndUpdate(
        { id, ownerId, status: "pending" },
        { $set: { status: "processing" } },
        { returnDocument: "after" }
      );
    } else {
      edit = this.memoryPendingEdits.get(id) ?? null;
      if (edit?.ownerId !== ownerId || edit.status !== "pending") edit = null;
      if (edit) edit.status = "processing";
    }
    if (!edit) throw new Error("انتهت صلاحية المقترح أو تمت مراجعته مسبقًا.");

    try {
      if (approve) {
        if (edit.proposedSettings.guildId !== edit.guildId) {
          throw new Error("إعدادات المسودة لا تطابق السيرفر المحدد.");
        }
        await this.setGuild(edit.proposedSettings);
      }
      edit.status = approve ? "approved" : "rejected";
      if (this.pendingEdits) await this.pendingEdits.updateOne({ id, status: "processing" }, { $set: { status: edit.status } });
      else await this.persistFallbackPendingEdits();
      return edit;
    } catch (error) {
      if (this.pendingEdits) await this.pendingEdits.updateOne({ id, status: "processing" }, { $set: { status: "pending" } });
      else {
        edit.status = "pending";
        await this.persistFallbackPendingEdits();
      }
      throw error;
    }
  }

  private async loadFallbackData() {
    await this.loadFallbackMap(this.localLevelsPath, "levels", (value) => {
      if (!isRecord(value) || typeof value.guildId !== "string" || typeof value.userId !== "string" || typeof value.xp !== "number") return;
      this.memoryLevels.set(`${value.guildId}:${value.userId}`, value.xp);
    });
    await this.loadFallbackMap(this.localLevelPeriodsPath, "level periods", (value) => {
      if (!isRecord(value) || typeof value.guildId !== "string" || typeof value.userId !== "string") return;
      if (typeof value.dayKey !== "string" || typeof value.dayXp !== "number" || typeof value.weekKey !== "string" || typeof value.weekXp !== "number" || typeof value.monthKey !== "string" || typeof value.monthXp !== "number") return;
      const record = value as unknown as LevelPeriodRecord;
      this.memoryLevelPeriods.set(`${record.guildId}:${record.userId}`, record);
    });
    await this.loadFallbackMap(this.localPointsPath, "points", (value) => {
      if (!isRecord(value) || typeof value.guildId !== "string" || typeof value.userId !== "string" || typeof value.points !== "number") return;
      this.memoryPoints.set(`${value.guildId}:${value.userId}`, value.points);
    });
    await this.loadFallbackMap(this.localWarningsPath, "warnings", (value) => {
      if (!isRecord(value) || typeof value.id !== "string" || typeof value.guildId !== "string" || typeof value.userId !== "string" || typeof value.moderatorId !== "string" || typeof value.reason !== "string" || typeof value.at !== "string") return;
      const warning = value as unknown as WarningRecord;
      const key = `${warning.guildId}:${warning.userId}`;
      this.memoryWarnings.set(key, [...(this.memoryWarnings.get(key) ?? []), warning]);
    });
    await this.loadFallbackMap(this.localPendingEditsPath, "pending edits", (value) => {
      if (!isRecord(value) || typeof value.id !== "string") return;
      const edit = value as unknown as PendingEdit;
      this.memoryPendingEdits.set(edit.id, edit);
    });
  }

  private async loadFallbackMap(path: string, label: string, apply: (value: unknown) => void) {
    let serialized: string;
    try {
      serialized = await readFile(path, "utf8");
    } catch (error) {
      if (isNodeError(error) && error.code === "ENOENT") return;
      throw error;
    }
    const parsed: unknown = JSON.parse(serialized);
    if (!Array.isArray(parsed)) throw new Error(`Local ${label} file must contain an array.`);
    for (const value of parsed) apply(value);
  }

  private async persistFallbackMap(path: string, values: unknown[]) {
    const write = this.fallbackWriteQueue.catch(() => undefined).then(async () => {
      await mkdir(dirname(path), { recursive: true });
      const temporaryPath = `${path}.${process.pid}.tmp`;
      await writeFile(temporaryPath, JSON.stringify(values, null, 2), { encoding: "utf8", mode: 0o600 });
      await rename(temporaryPath, path);
    });
    this.fallbackWriteQueue = write;
    await write;
  }

  private async persistFallbackLevels() {
    const values = [...this.memoryLevels.entries()].map(([key, xp]) => {
      const separator = key.indexOf(":");
      return { guildId: key.slice(0, separator), userId: key.slice(separator + 1), xp };
    });
    await this.persistFallbackMap(this.localLevelsPath, values);
  }

  private async persistFallbackLevelPeriods() {
    await this.persistFallbackMap(this.localLevelPeriodsPath, [...this.memoryLevelPeriods.values()]);
  }

  private async persistFallbackPoints() {
    const values = [...this.memoryPoints.entries()].map(([key, points]) => {
      const separator = key.indexOf(":");
      return { guildId: key.slice(0, separator), userId: key.slice(separator + 1), points };
    });
    await this.persistFallbackMap(this.localPointsPath, values);
  }

  private async persistFallbackWarnings() {
    await this.persistFallbackMap(this.localWarningsPath, [...this.memoryWarnings.values()].flat());
  }

  private async persistFallbackPendingEdits() {
    await this.persistFallbackMap(this.localPendingEditsPath, [...this.memoryPendingEdits.values()]);
  }

  private async loadFileSettings() {
    let serialized: string;
    try {
      serialized = await readFile(this.localSettingsPath, "utf8");
    } catch (error) {
      if (isNodeError(error) && error.code === "ENOENT") return;
      throw error;
    }
    const parsed: unknown = JSON.parse(serialized);
    if (!Array.isArray(parsed)) throw new Error("Local guild settings file must contain an array.");
    for (const value of parsed) {
      const settings = mergeGuildSettings(parseGuildSettings(value));
      this.memory.set(settings.guildId, settings);
    }
  }

  private async persistFileSettings() {
    const serialized = JSON.stringify([...this.memory.values()], null, 2);
    const write = this.settingsWriteQueue.catch(() => undefined).then(async () => {
      await mkdir(dirname(this.localSettingsPath), { recursive: true });
      const temporaryPath = `${this.localSettingsPath}.${process.pid}.tmp`;
      await writeFile(temporaryPath, serialized, { encoding: "utf8", mode: 0o600 });
      await rename(temporaryPath, this.localSettingsPath);
    });
    this.settingsWriteQueue = write;
    await write;
  }
}

function parseGuildSettings(value: unknown): GuildSettings {
  if (!isRecord(value) || typeof value.guildId !== "string") {
    throw new Error("Local guild settings entry is invalid.");
  }
  const candidate = value as Partial<GuildSettings> & { guildId: string };
  if (candidate.ticketTemplates !== undefined && !Array.isArray(candidate.ticketTemplates)) {
    throw new Error(`Local ticket templates for guild ${candidate.guildId} are invalid.`);
  }
  return {
    ...defaultSettings(candidate.guildId),
    ...candidate,
    ticketTemplates: candidate.ticketTemplates ?? [],
    modules: { ...defaultSettings(candidate.guildId).modules, ...candidate.modules },
    levelSettings: { ...defaultSettings(candidate.guildId).levelSettings, ...candidate.levelSettings }
  };
}

function mergeGuildSettings(settings: GuildSettings): GuildSettings {
  const defaults = defaultSettings(settings.guildId);
  return {
    ...defaults,
    ...structuredClone(settings),
    ticketTemplates: settings.ticketTemplates ?? [],
    modules: { ...defaults.modules, ...settings.modules },
    levelSettings: { ...defaults.levelSettings, ...settings.levelSettings },
    commandPoints: { ...defaults.commandPoints, ...settings.commandPoints },
    ticketClaimKeyword: settings.ticketClaimKeyword ?? defaults.ticketClaimKeyword,
    ticketClaimRoleIds: settings.ticketClaimRoleIds ?? defaults.ticketClaimRoleIds,
    ticketOwnerRoleIds: settings.ticketOwnerRoleIds ?? defaults.ticketOwnerRoleIds,
    ticketHelpRoleIds: settings.ticketHelpRoleIds ?? defaults.ticketHelpRoleIds,
    ticketAllowedAfterClaimRoleIds: settings.ticketAllowedAfterClaimRoleIds ?? defaults.ticketAllowedAfterClaimRoleIds,
    ticketCounter: settings.ticketCounter ?? defaults.ticketCounter
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

function levelDayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function levelMonthKey(date = new Date()) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function levelWeekKey(date = new Date()) {
  const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = monday.getUTCDay() || 7;
  monday.setUTCDate(monday.getUTCDate() - day + 1);
  return monday.toISOString().slice(0, 10);
}

function defaultSettings(guildId: string): GuildSettings {
  return {
    guildId,
    modules: { moderation: true, tickets: true, levels: true, ai: true },
    prefixes: ["+"],
    commandRoles: {},
    aliases: {},
    ticketClaimLabel: "استلام",
    ticketCloseLabel: "إغلاق",
    ticketTemplates: [],
    ticketStaffRoleIds: [],
    levelRewards: {},
    levelXp: {},
    levelSettings: { cooldownSeconds: 60, minXp: 10, maxXp: 20, messageXpPerMessage: 15, voiceXpPerMinute: 5 },
    levelUpMessage: "مبروك {user}، وصلت إلى لفل {level} 🎉",
    commandUsagePoints: 1,
    commandPoints: {},
    ticketClaimPoints: 5,
    ticketClaimKeyword: "استلام",
    ticketClaimRoleIds: [],
    ticketOwnerRoleIds: [],
    ticketHelpRoleIds: [],
    ticketAllowedAfterClaimRoleIds: [],
    ticketCounter: 0,
    embeds: {},
    aiChangelog: []
  };
}
