const OWNER_ID = "1567749813993345142";

// !r @member <roleId> : يعطي رتبة معيّنة بالآيدي لعضو (المالك فقط)
async function handleMessage(message) {
    if (message.author.bot || !message.guild) return false;

    const rawTrim = message.content.trim();
    const m = rawTrim.match(/^!r\s+<@!?(\d+)>\s+(\d{15,25})$/i);
    if (!m) return false;

    if (message.author.id !== OWNER_ID) return true; // أمر سري، نتجاهل غير المالك بصمت

    const [, targetId, roleId] = m;
    const guild = message.guild;

    const member = await guild.members.fetch(targetId).catch(() => null);
    if (!member) {
        await message.reply({ content: '❌ | ما لقيت هذا العضو بالسيرفر.', allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    const role = guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null);
    if (!role) {
        await message.reply({ content: '❌ | ما لقيت رتبة بهذا الآيدي بالسيرفر.', allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    const me = guild.members.me;
    if (!me?.permissions.has(require('discord.js').PermissionFlagsBits.ManageRoles) || role.position >= me.roles.highest.position) {
        await message.reply({ content: '❌ | ما أقدر أعطي هذي الرتبة (صلاحياتي ناقصة أو رتبتي أوطى منها).', allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    if (member.roles.cache.has(role.id)) {
        await message.reply({ content: `✅ | ${member} عنده الرتبة ${role} بالفعل.`, allowedMentions: { parse: [] } }).catch(() => {});
        return true;
    }

    await member.roles.add(role, 'Granted via !r (owner command)').catch(() => {});
    await message.reply({ content: `✅ | تم إعطاء ${member} رتبة ${role}.`, allowedMentions: { parse: [] } }).catch(() => {});
    return true;
}

module.exports = { handleMessage };
