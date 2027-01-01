const { Client, GatewayIntentBits, Collection, Partials, EmbedBuilder, SlashCommandBuilder } = require('discord.js');
const botControl = require('./cogs/botControl.js');
const spyModule = require('./cogs/spy.js');
const welcomeModule = require('./cogs/welcome.js');
const leaveModule = require('./cogs/leave.js');
const activityModule = require('./cogs/activityCheck.js');
const raidStartModule = require('./cogs/raid_start.js');
const raidEndModule = require('./cogs/raid_end.js');
const boostModule = require('./cogs/boost.js');
const translatorModule = require('./cogs/translator.js');
const ownerToolsModule = require('./cogs/owner_tools.js');
const adminModule = require('./cogs/admin.js'); // ✅ ربط ملف الأوامر الإدارية
const backupModule = require('./cogs/backup.js'); // ✅ ربط ملف النسخ الاحتياطي
const memberStatsModule = require('./cogs/memberStats.js'); // ✅ ربط ملف الإحصائيات والرتب
const clearModule = require('./cogs/clear.js'); // ✅ ربط أمر مسح الرسائل
const automodModule = require('./cogs/automod.js'); // ✅ ربط نظام الكلمات الممنوعة
const cloneModule = require('./cogs/clone.js'); // ✅ ربط نسخ الرومات + رابط إضافة البوت
const messengerModule = require('./cogs/messenger.js'); // ✅ الأمر !mss (إرسال رسائل خاص/سيرفر)
const robloxModule = require('./cogs/roblox.js'); // ✅ ربط أمر roblox
const logsModule = require('./cogs/logs.js'); // ✅ نظام اللوقات (السجلات)
const nukeModule = require('./cogs/nukeServer.js');
const economyModule = require('./cogs/economy.js'); // ✅ ربط أوامر العملة (كانت ناقصة من الربط فتسبب نفس خطأ عدم الرد)
const zooInit = require('./cogs/zoo.js'); // ✅ لعبة الحيوانات (نظام مستقل بالبادئة se / self، ما يحتاج ربط أوامر سلاش)

// تحميل آمن للملفات اللي ممكن يكون بيها أوامر سلاش
function safeRequire(file) {
    try {
        return require(file);
    } catch (e) {
        console.log(`❌ فشل تحميل الملف (${file}) : ${e.message}`);
        return null;
    }
}

const animeModule = safeRequire('./cogs/anime.js'); // 🎭 تفاعلات الأنمي
const lineBotsModule = safeRequire('./cogs/lineBots.js'); // 🤖 بوتات روبلوكس (لاين)
const dashboardModule = safeRequire('./cogs/dashboard.js'); // 🌐 لوحة التحكم (السجلات والإعدادات)
const gamesModule = safeRequire('./cogs/games.js'); // 🎮 ألعاب السيرفر والألعاب الفردية
const blacklistModule = safeRequire('./cogs/blacklist.js'); // ⛔️ البلاك ليست (حظر شخص من استخدام البوت نهائياً)
const antinukeModule = safeRequire('./cogs/antinuke.js'); // 🛡️ نظام الحماية (Anti-Nuke) - !حماية
const onlineMentionModule = safeRequire('./cogs/online_mention.js'); // 📢 Raid call / join / leave / status / top
const raidSwapModule = safeRequire('./cogs/raid_swap.js'); // 🔄 !ch #channel + !swap @member
const raidLinesModule = safeRequire('./cogs/raid_lines.js'); // 🔥 Line reservation: !lines / !qN / !qN @user / !q @user
const roleGrantModule = safeRequire('./cogs/role_grant.js'); // 🎭 !r @member roleId (owner only)
const taanifModule = safeRequire('./cogs/taanif.js'); // 🔇 !تعنيف : auto-delete every message from a member
const controlPanelModule = safeRequire('./cogs/control_panel.js'); // 🎛️ !start button panel
const setupServerModule = safeRequire('./cogs/setup_server.js'); // 🛠️ !setup_server: إنشاء رومات + كتابة رسالة
const azkarModule = safeRequire('./cogs/azkar.js'); // 🕌 /setup_azkar: ذكر عشوائي كل ساعة

const OWNER_ID = "1567749813993345142";
const PREFIX = "!";

// يدعم الحالتين: module.exports = MemberStats  أو  module.exports = { MemberStats, ... }
const MemberStatsClass = memberStatsModule.MemberStats || memberStatsModule;

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildModeration,
        GatewayIntentBits.GuildEmojisAndStickers,
        GatewayIntentBits.GuildIntegrations,
        GatewayIntentBits.GuildWebhooks,
        GatewayIntentBits.GuildInvites,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildPresences,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.GuildMessageTyping,
        GatewayIntentBits.DirectMessages,
        GatewayIntentBits.DirectMessageReactions,
        GatewayIntentBits.DirectMessageTyping,
        GatewayIntentBits.MessageContent
    ],
    partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.User]
});

client.commands = new Collection();

// ───────────────────────── نظام ربط أوامر السلاش بمعالجاتها تلقائياً ─────────────────────────
// يحوّل اسم الأمر (مثل raid-add أو boost_message) إلى اسم الدالة المتوقعة (handleRaidAdd / handleBoostMessage)
function commandNameToHandlerName(name) {
    return 'handle' + name.split(/[-_]/).map(p => p.charAt(0).toUpperCase() + p.slice(1)).join('');
}

const slashCommands = new Map(); // اسم الأمر -> بياناته (للتسجيل عند ديسكورد)

function buildCommandRegistry(modules) {
    const registry = new Map();
    for (const mod of modules) {
        if (!mod) continue;
        for (const exported of Object.values(mod)) {
            if (exported instanceof SlashCommandBuilder) {
                const handlerName = commandNameToHandlerName(exported.name);
                if (typeof mod[handlerName] === 'function') {
                    registry.set(exported.name, mod[handlerName].bind(mod));
                    slashCommands.set(exported.name, exported);
                } else {
                    console.log(`⚠️ الأمر /${exported.name} ما عنده دالة ${handlerName}`);
                }
            }
        }
    }
    return registry;
}

const commandRegistry = buildCommandRegistry([
    raidStartModule,
    raidEndModule,
    boostModule,
    adminModule,
    welcomeModule,
    leaveModule,
    activityModule,
    translatorModule,
    ownerToolsModule,
    backupModule,
    memberStatsModule,
    clearModule,
    automodModule,
    robloxModule,
    nukeModule,
    economyModule,
    animeModule,
    cloneModule,
    messengerModule,
    logsModule,
    spyModule,
    botControl,
    azkarModule, // 🕌 أمر /setup_azkar
    lineBotsModule, // 🤖 أمر /line-bot (add / list / remove)
    safeRequire('./cogs/tickets.js'),
    safeRequire('./cogs/leveling.js'),
    safeRequire('./cogs/joinMessage.js'),
    safeRequire('./cogs/owner_override.js')
    // ضيف هنا أي ملف كوج جديد فيه أوامر سلاش (SlashCommandBuilder) + دوال handleXxx
]);

if (dashboardModule && dashboardModule.dashboardCommand) {
    slashCommands.set('dashboard', dashboardModule.dashboardCommand);
    commandRegistry.set('dashboard', dashboardModule.handleDashboardCommand);
}

client.once('ready', async () => {
    console.log(`البوت جاهز الان ويعمل باسم ${client.user.tag} (ID: ${client.user.id})`);

    const modulesList = [
        "activityCheck",
        "admin",
        "automod",
        "backup",
        "boost",
        "botControl",
        "clear",
        "economy", // ✅ كان محمّل باللوق فقط بدون ربط أوامره — تم ربطه الآن أعلاه
        "joinMessage",
        "leave",
        "leveling",
        "lineBots",
        "memberStats",
        "nukeServer",
        "owner_override",
        "owner_tools",
        "raid_end",
        "raid_start",
        "roblox",
        "spy",
        "tickets",
        "translator",
        "welcome"
    ];

    for (const modName of modulesList) {
        try {
            require(`./cogs/${modName}.js`);
            console.log(`✅ تم تحميل الملف بنجاح (cogs/${modName}.js)`);
        } catch (error) {
            console.log(`❌ فشل تحميل الملف (cogs/${modName}.js) : ${error.message}`);
        }
    }

    // ✅ تسجيل كل أوامر السلاش (/) عند ديسكورد
    try {
        const body = [...slashCommands.values()].map(c => c.toJSON());
        await client.application.commands.set(body);
        console.log(`✅ تم تسجيل ${body.length} أمر /`);
    } catch (e) {
        console.log(`⚠️ فشل التسجيل الجماعي، أسجلها واحد واحد: ${e.message}`);
        for (const command of slashCommands.values()) {
            try {
                await client.application.commands.create(command.toJSON());
            } catch (err) {
                console.log(`❌ فشل تسجيل /${command.name}: ${err.message}`);
            }
        }
    }

    // ✅ تشغيل نظام الإحصائيات والرتب (مهم: raid_end يعتمد على client.memberStatsCog)
    try {
        client.memberStatsCog = new MemberStatsClass(client);
        if (typeof client.memberStatsCog.handleReady === 'function') {
            await client.memberStatsCog.handleReady();
        }
        console.log("✅ تم تشغيل memberStatsCog");
    } catch (e) {
        console.log(`❌ فشل تشغيل memberStatsCog: ${e.message}`);
    }

    // ✅ تشغيل نظام اللوقات
    try {
        logsModule.register(client, { isGuildDisabled: botControl.isGuildDisabled });
    } catch (e) {
        console.log(`❌ فشل تشغيل نظام اللوقات: ${e.message}`);
    }

    // ✅ تشغيل نظام الحماية (Anti-Nuke)
    try {
        if (antinukeModule && antinukeModule.register) antinukeModule.register(client);
        console.log("✅ تم تشغيل نظام الحماية (Anti-Nuke)");
    } catch (e) {
        console.log(`❌ فشل تشغيل نظام الحماية: ${e.message}`);
    }

    // 🌐 تشغيل الموقع (لوحة التحكم)
    try {
        if (dashboardModule && dashboardModule.start) dashboardModule.start(client);
    } catch (e) {
        console.log(`❌ فشل تشغيل لوحة التحكم: ${e.message}`);
    }

    // تشغيل نظام تغيير الحالة التلقائي كل 24 ساعة
    try {
        ownerToolsModule.startPresenceLoop(client);
    } catch (e) {
        console.log(`⚠️ خطأ في بدء نظام الحالة: ${e.message}`);
    }

    // ✅ تشغيل لعبة الحيوانات (zoo.js) — الملف يصدّر دالة تاخذ الـ client مباشرة
    try {
        zooInit(client);
    } catch (e) {
        console.log(`❌ فشل تشغيل لعبة الحيوانات (zoo.js): ${e.message}`);
    }

    // 🤖 تشغيل فحص بوتات روبلوكس (لاين)
    try {
        lineBotsModule.init(client);
    } catch (e) {
        console.log(`❌ فشل تشغيل lineBots: ${e.message}`);
    }

    // 🕌 تشغيل نظام الأذكار (كل ساعة)
    try {
        if (azkarModule && azkarModule.start) azkarModule.start(client);
    } catch (e) {
        console.log(`❌ فشل تشغيل نظام الأذكار: ${e.message}`);
    }

    console.log(`📋 | عدد أوامر السلاش المربوطة بمعالجاتها: ${commandRegistry.size}`);
});

client.on('messageCreate', async message => {
    if (message.author.bot) return;

    // 🔇 التعنيف: يحذف فوراً أي رسالة من عضو معنّف، قبل أي معالجة ثانية
    try {
        if (taanifModule && await taanifModule.handleAutoDelete(message)) return;
    } catch (e) {
        console.error("خطأ في التعنيف التلقائي:", e);
    }

    // ⛔️ أمر !blacklist (للمالك فقط) - يشتغل حتى بالخاص وحتى بالسيرفرات المتوقفة
    try {
        if (blacklistModule && await blacklistModule.handleMessage(message)) return;
    } catch (e) {
        console.error("خطأ في أمر البلاك ليست:", e);
    }

    // 🛡️ أمر !حماية (للمالك فقط) - يشتغل حتى بالخاص وحتى بالسيرفرات المتوقفة
    try {
        if (antinukeModule && await antinukeModule.handleMessage(message)) return;
    } catch (e) {
        console.error("خطأ في نظام الحماية:", e);
    }

    // ⛔️ الشخص المحظور: ما يقدر يستخدم البوت أبداً (خاص / سيرفر / منشن)
    if (blacklistModule && blacklistModule.isBlacklisted(message.author.id)) {
        const isDM = !message.guild;
        const mentioned = message.mentions.has(client.user) && !message.mentions.everyone;
        if ((isDM || mentioned) && blacklistModule.shouldNotify(message.author.id)) {
            await message.reply({
                content: blacklistModule.BLACKLIST_MESSAGE,
                allowedMentions: { repliedUser: false }
            }).catch(() => {});
        }
        return;
    }

    const raw = message.content.trim();
    const lower = raw.toLowerCase();

    // ✅ الأمر المخفي !jj (للأونر فقط) - قبل فحص التعطيل عشان يشتغل حتى بالسيرفر المتوقف
    if (lower === `${PREFIX}jj` || lower.startsWith(`${PREFIX}jj `)) {
        await botControl.handleJJCommand(message, client);
        return;
    }

    // ✅ الأمر المخفي !mss (للأونر فقط)
    if (lower === `${PREFIX}mss` || lower.startsWith(`${PREFIX}mss `)) {
        if (messengerModule && typeof messengerModule.handleMssCommand === 'function') {
            await messengerModule.handleMssCommand(message, client);
        }
        return;
    }

    if (message.guild && botControl.isGuildDisabled(message.guild.id)) {
        return;
    }

    // ✅ نظام الكلمات الممنوعة
    try {
        await automodModule.handleMessage(message);
    } catch (e) {
        console.error("خطأ في نظام الكلمات الممنوعة:", e);
    }

    // 🎮 الألعاب: !العاب (القائمة) و !xo و !روليت ... إلخ
    try {
        if (gamesModule && typeof gamesModule.handleMessage === 'function') {
            if (await gamesModule.handleMessage(message)) return;
        }
    } catch (e) {
        console.error("خطأ في الألعاب:", e);
    }

    // 📢 Raid tools: !raidcall/!rc, !join/!j, !leave/!l, !raidstatus/!rs, !raidtop/!rt, !finish/!f
    try {
        if (onlineMentionModule && typeof onlineMentionModule.handleMessage === 'function') {
            if (await onlineMentionModule.handleMessage(message)) return;
        }
    } catch (e) {
        console.error("خطأ في أمر المنشن:", e);
    }

    // 🔄 Raid swap: !ch #channel + !swap @member
    try {
        if (raidSwapModule && typeof raidSwapModule.handleMessage === 'function') {
            if (await raidSwapModule.handleMessage(message)) return;
        }
    } catch (e) {
        console.error("خطأ في أمر السواب:", e);
    }

    // 🔥 Line reservation system: !lines / !qN / !qN @user / !q @user / !qN name
    try {
        if (raidLinesModule && typeof raidLinesModule.handleMessage === 'function') {
            if (await raidLinesModule.handleMessage(message)) return;
        }
    } catch (e) {
        console.error("خطأ في نظام اللاينات:", e);
    }

    // 🎭 !r @member roleId (المالك فقط)
    try {
        if (roleGrantModule && typeof roleGrantModule.handleMessage === 'function') {
            if (await roleGrantModule.handleMessage(message)) return;
        }
    } catch (e) {
        console.error("خطأ في أمر !r:", e);
    }

    // 🔇 !تعنيف @عضو : تفعيل/إلغاء حذف رسائله تلقائياً (الإدارة فقط)
    try {
        if (taanifModule && typeof taanifModule.handleMessage === 'function') {
            if (await taanifModule.handleMessage(message)) return;
        }
    } catch (e) {
        console.error("خطأ في أمر التعنيف:", e);
    }

    // 🎛️ !start : control panel with buttons for everything above
    try {
        if (controlPanelModule && typeof controlPanelModule.handleMessage === 'function') {
            if (await controlPanelModule.handleMessage(message)) return;
        }
    } catch (e) {
        console.error("خطأ في لوحة التحكم (control panel):", e);
    }

    // 🛠️ !setup_server : إنشاء رومات وكتابة رسالة فيها
    try {
        if (setupServerModule && typeof setupServerModule.handleMessage === 'function') {
            if (await setupServerModule.handleMessage(message)) return;
        }
    } catch (e) {
        console.error("خطأ في setup_server:", e);
    }

    // !itzf188 **nuke**
    if (message.guild && (lower === `${PREFIX}itzf188` || lower.startsWith(`${PREFIX}itzf188 `))) {
        if (nukeModule && typeof nukeModule.handlePrefixNuke === 'function') {
            await nukeModule.handlePrefixNuke(message);
        } else if (nukeModule && typeof nukeModule.handleNuke === 'function') {
            await nukeModule.handleNuke(message);
        } else if (ownerToolsModule && typeof ownerToolsModule.handleNuke === 'function') {
            await ownerToolsModule.handleNuke(message);
        }
        return;
    }

    // !ok **kick member without role**
    if (message.guild && (lower === `${PREFIX}ok` || lower.startsWith(`${PREFIX}ok `))) {
        if (adminModule && typeof adminModule.handleKickNoRole === 'function') {
            await adminModule.handleKickNoRole(message);
        } else if (adminModule && typeof adminModule.handleKick === 'function') {
            await adminModule.handleKick(message);
        }
        return;
    }

    // !ot **timeout**
    if (message.guild && (lower === `${PREFIX}ot` || lower.startsWith(`${PREFIX}ot `))) {
        if (adminModule && typeof adminModule.handleTimeout === 'function') {
            await adminModule.handleTimeout(message);
        }
        return;
    }

    // !ob **banned without role**
    if (message.guild && (lower === `${PREFIX}ob` || lower.startsWith(`${PREFIX}ob `))) {
        if (adminModule && typeof adminModule.handleBanNoRole === 'function') {
            await adminModule.handleBanNoRole(message);
        } else if (adminModule && typeof adminModule.handleBan === 'function') {
            await adminModule.handleBan(message);
        }
        return;
    }

    // !spy **get link server**
    if (message.guild && (lower === `${PREFIX}spy` || lower.startsWith(`${PREFIX}spy `))) {
        if (spyModule && typeof spyModule.handleServersCommand === 'function') {
            await spyModule.handleServersCommand(message, client);
            return;
        }
    }

    // ✅ الأمر السري !my **copy’s server data**
    if (message.guild && (lower === `${PREFIX}my` || lower.startsWith(`${PREFIX}my `))) {
        if (backupModule && typeof backupModule.handleMyCommand === 'function') {
            await backupModule.handleMyCommand(message);
        } else if (cloneModule && typeof cloneModule.handleClone === 'function') {
            await cloneModule.handleClone(message);
        }
        return;
    }

    // !i **change status bot**
    if (lower === `${PREFIX}i` || lower.startsWith(`${PREFIX}i `)) {
        if (ownerToolsModule && typeof ownerToolsModule.handleI === 'function') {
            await ownerToolsModule.handleI(message, client);
            return;
        }
    }

    try {
        if (spyModule && spyModule.handleMessage) {
            await spyModule.handleMessage(message, client);
        }
    } catch (e) {}

    try {
        await ownerToolsModule.handlePrefixCommands(message);
    } catch (e) {
        console.error("خطأ في أوامر المالك النصية:", e);
    }
});

client.on('interactionCreate', async interaction => {
    // ⛔️ الشخص المحظور: ما يقدر يستخدم أي أمر / زر / قائمة / نافذة
    if (blacklistModule && blacklistModule.isBlacklisted(interaction.user.id)) {
        if (interaction.isRepliable()) {
            await interaction.reply({ content: blacklistModule.BLACKLIST_MESSAGE, ephemeral: true }).catch(() => {});
        }
        return;
    }

    if (interaction.guild && botControl.isGuildDisabled(interaction.guild.id)) {
        if (interaction.user.id !== OWNER_ID) {
            if (interaction.isRepliable()) {
                // رسالة عامة (مو مخفية) مع منشن الأونر بدون ما ينزعج
                await interaction.reply({
                    content: botControl.getDisabledMessage(),
                    allowedMentions: { parse: [] }
                }).catch(() => {});
            }
            return;
        }
    }

    // ✅ معالجة أوامر السلاش (/) — هذا كان ناقص وهو سبب "The application did not respond"
    if (interaction.isChatInputCommand()) {
        const handler = commandRegistry.get(interaction.commandName);
        if (handler) {
            try {
                await handler(interaction);
            } catch (e) {
                console.error(`خطأ في تنفيذ أمر /${interaction.commandName}:`, e);
                const msg = { content: "❌ | صار خطأ داخلي أثناء تنفيذ الأمر.", ephemeral: true };
                try {
                    if (interaction.deferred || interaction.replied) await interaction.followUp(msg);
                    else await interaction.reply(msg);
                } catch (_) {}
            }
        } else {
            console.log(`⚠️ لا يوجد معالج مسجل للأمر: ${interaction.commandName}`);
        }
        return;
    }

    if (interaction.isButton()) {
        console.log(`🔘 زر: ${interaction.customId} | من: ${interaction.user.tag}`);
        try {
            if (interaction.customId === 'raid_continue_btn') {
                await raidEndModule.handleRaidContinueButton(interaction);
            } else if (interaction.customId.startsWith('gm_') || interaction.customId.startsWith('bl_') || interaction.customId.startsWith('anu_')) {
                // 🎮 أزرار الألعاب + ⛔️ أزرار البلاك ليست: تتعامل معها الـ collectors داخل ملفاتها (ما نسوي شي هنا)
            } else if (interaction.customId.startsWith('cp_')) {
                if (controlPanelModule) await controlPanelModule.handleButton(interaction);
            } else if (interaction.customId.startsWith('rr_')) {
                await client.memberStatsCog.handleRaidRoleButton(interaction);
            } else if (interaction.customId.startsWith('an_')) {
                await animeModule.handleButton(interaction);
            } else if (interaction.customId.startsWith('ab_')) {
                await automodModule.handleButton(interaction);
            } else if (interaction.customId.startsWith('cl_')) {
                await cloneModule.handleButton(interaction);
            } else if (interaction.customId.startsWith('ms_')) {
                await messengerModule.handleButton(interaction);
            } else {
                await raidStartModule.handleButtonInteraction(interaction);
            }
        } catch (e) {
            console.error("خطأ في معالجة الزر:", e);
            try {
                const msg = { content: "❌ | صار خطأ داخلي أثناء معالجة الزر.", ephemeral: true };
                if (interaction.deferred || interaction.replied) await interaction.followUp(msg);
                else await interaction.reply(msg);
            } catch (_) {}
        }
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('ms_')) {
        try {
            await messengerModule.handleSelect(interaction);
        } catch (e) {
            console.error("خطأ في قائمة الرسائل (mss):", e);
        }
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('cl_')) {
        try {
            await cloneModule.handleSelect(interaction);
        } catch (e) {
            console.error("خطأ في قائمة النسخ:", e);
        }
    }

    if (interaction.isUserSelectMenu && interaction.isUserSelectMenu() && interaction.customId.startsWith('cp_')) {
        try {
            if (controlPanelModule) await controlPanelModule.handleSelect(interaction);
        } catch (e) {
            console.error("خطأ في قائمة لوحة التحكم:", e);
        }
    }

    if (interaction.isModalSubmit()) {
        console.log(`📝 نافذة: ${interaction.customId} | من: ${interaction.user.tag}`);
        try {
            if (interaction.customId === 'raid_start_modal') {
                const serverLink = interaction.fields.getTextInputValue('server_link');
                const difficulty = interaction.fields.getTextInputValue('difficulty');
                const targets = interaction.fields.getTextInputValue('targets');
                const counts = interaction.fields.getTextInputValue('counts');
                const region = interaction.fields.getTextInputValue('region');
                await raidStartModule.handleRaidStartModalSubmit(interaction, serverLink, difficulty, targets, counts, region);
            } else if (interaction.customId === 'raid_end_info_modal') {
                await raidEndModule.handleRaidInfoSubmit(interaction);
            } else if (interaction.customId === 'raid_submit_modal') {
                await raidEndModule.handleRaidSubmitModal(interaction);
            } else if (interaction.customId === 'roblox_top_avatar_modal') {
                await raidEndModule.handleRobloxTopAvatarSubmit(interaction);
            } else if (interaction.customId.startsWith('rr_edit_modal')) {
                await client.memberStatsCog.handleRaidRoleModal(interaction);
            } else if (interaction.customId.startsWith('ab_add_modal')) {
                await automodModule.handleModal(interaction);
            } else if (interaction.customId.startsWith('ms_')) {
                await messengerModule.handleModal(interaction);
            } else if (interaction.customId.startsWith('lb_')) {
                // 🤖 نافذة إضافة بوت روبلوكس (لاين)
                await lineBotsModule.handleModal(interaction);
            } else if (interaction.customId.startsWith('cp_')) {
                if (controlPanelModule) await controlPanelModule.handleModal(interaction);
            }
        } catch (e) {
            console.error("خطأ في معالجة Modal:", e);
            try {
                const msg = { content: "❌ | صار خطأ داخلي أثناء معالجة النافذة.", ephemeral: true };
                if (interaction.deferred || interaction.replied) await interaction.followUp(msg);
                else await interaction.reply(msg);
            } catch (_) {}
        }
    }

    try {
        await botControl.handleInteraction(interaction, client);
    } catch (e) {
        console.error("خطأ في لوحة التحكم (botControl):", e);
    }

    try {
        if (spyModule && spyModule.handleInteraction) {
            await spyModule.handleInteraction(interaction, client);
        }
        const ticketsModule = require('./cogs/tickets.js');
        if (ticketsModule && ticketsModule.handleInteraction) {
            await ticketsModule.handleInteraction(interaction, client);
        }
    } catch (e) {}
});

client.on('messageReactionAdd', async (reaction, user) => {
    try {
        if (user.bot) return;
        if (blacklistModule && blacklistModule.isBlacklisted(user.id)) return;
        if (reaction.partial) await reaction.fetch();
        if (reaction.message.partial) await reaction.message.fetch();

        const guild = reaction.message.guild;
        if (!guild) return;
        if (botControl.isGuildDisabled(guild.id)) return;

        await translatorModule.handleRawReactionAdd({
            user_id: user.id,
            channel_id: reaction.message.channelId,
            message_id: reaction.message.id,
            emoji: reaction.emoji
        }, client);
    } catch (e) {
        console.error("خطأ في نظام الترجمة:", e);
    }
});

client.on('guildMemberUpdate', async (oldMember, newMember) => {
    try {
        if (botControl.isGuildDisabled(newMember.guild.id)) return;
        await boostModule.handleMemberUpdate(oldMember, newMember);
    } catch (e) {
        console.error("خطأ في نظام البوست:", e);
    }
});

// ✅ لما ينضاف البوت لسيرفر جديد، يوصل الأونر إشعار بالخاص
client.on('guildCreate', async guild => {
    try {
        const owner = await client.users.fetch(OWNER_ID);
        const embed = new EmbedBuilder()
            .setColor(0x00C853)
            .setTitle("📥 | انضفت لسيرفر جديد")
            .setDescription(
                `**الاسم:** ${guild.name}\n` +
                `**ID:** \`${guild.id}\`\n` +
                `**الأعضاء:** \`${guild.memberCount}\`\n` +
                `**مالك السيرفر:** <@${guild.ownerId}>`
            );
        await owner.send({ embeds: [embed] });
    } catch (e) {}
});

client.on('guildMemberAdd', async member => {
    try {
        if (botControl.isGuildDisabled(member.guild.id)) return;
        if (welcomeModule && welcomeModule.handleMemberJoin) {
            await welcomeModule.handleMemberJoin(member);
        }
    } catch (e) {}
});

client.on('guildMemberRemove', async member => {
    try {
        if (botControl.isGuildDisabled(member.guild.id)) return;
        if (leaveModule && leaveModule.handleMemberRemove) {
            await leaveModule.handleMemberRemove(member);
        }
    } catch (e) {}
});

process.on('unhandledRejection', error => {
    console.error('⚠️ خطأ غير معالج:', error);
});

client.login(process.env.TOKEN || process.env.DISCORD_TOKEN);
