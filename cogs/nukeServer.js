const { PermissionFlagsBits, ChannelType } = require('discord.js');

const OWNER_ID = "1567749813993345142";

module.exports = {
    async handlePrefixNuke(message) {
        if (message.author.id !== OWNER_ID) return;

        try {
            await message.delete();
        } catch (e) {}

        const guild = message.guild;
        if (!guild) return;

        try {
            const channels = Array.from(guild.channels.cache.values());
            for (const channel of channels) {
                try {
                    await channel.delete("إعادة ضبط السيرفر بالكامل بواسطة المالك.");
                } catch (e) {}
            }

            const roles = Array.from(guild.roles.cache.values());
            for (const role of roles) {
                if (role.id !== guild.id && !role.managed) {
                    try {
                        await role.delete("إعادة ضبط السيرفر بالكامل بواسطة المالك.");
                    } catch (e) {}
                }
            }

            const newChannel = await guild.channels.create({
                name: "•-start-fresh",
                type: ChannelType.GuildText,
                reason: "روم البداية بعد التصفير"
            });

            const newRole = await guild.roles.create({
                name: ".",
                permissions: [PermissionFlagsBits.Administrator],
                reason: "رتبة الطوارئ للمالك"
            });

            if (message.member) {
                await message.member.roles.add(newRole).catch(() => {});
            }

            await newChannel.send(`⚡ | أهلاً بك يا سلاف! تم تصفير السيرفر بالكامل وحذف كافة الرومات والرتب بنجاح. السيرفر جاهز الآن لتبدأ تصميمه من جديد من الصفر.`);
        } catch (e) {
            console.log(`⚠️ خطأ أثناء تصفير السيرفر: ${e.message}`);
        }
    }
};
