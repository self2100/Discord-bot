// 🎭 نظام تفاعلات الأنمي: /interact و /react
const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, '../anime_data.json');

// مصادر الصور: يختار واحد عشوائي، وإذا فشل يجرب الثاني
const PURR = ['angry', 'bite', 'blush', 'cry', 'cuddle', 'dance', 'hug', 'pat', 'poke', 'pout', 'slap', 'smile', 'tickle'];
const SOURCES = [
    {
        supports: () => true,
        url: a => `https://nekos.best/api/v2/${a}`,
        parse: j => j.results?.[0]
    },
    {
        supports: a => PURR.includes(a),
        url: a => `https://api.purrbot.site/v2/img/sfw/${a}/gif`,
        parse: j => (j.link ? { url: j.link } : null)
    }
    // تضيف موقع جديد هنا بنفس الشكل
];

// تفاعلات مع عضو
const INTERACT = {
    hug:      { emoji: '🤗', color: 0xE91EAD, desc: 'احضن عضو', text: 'يحضن', noun: 'حضن' },
    cuddle:   { emoji: '🫂', color: 0xFF8FB1, desc: 'ضم عضو', text: 'يضم', noun: 'ضمة' },
    pat:      { emoji: '🫳', color: 0xF1C40F, desc: 'طبطب على عضو', text: 'يطبطب على', noun: 'طبطبة' },
    punch:    { emoji: '👊', color: 0xFFB4A2, desc: 'اضرب عضو بوكس', text: 'يضرب بوكس', noun: 'بوكس' },
    slap:     { emoji: '🖐️', color: 0xE74C3C, desc: 'اعطِ عضو كف', text: 'يعطي كف لـ', noun: 'كف' },
    kick:     { emoji: '🦵', color: 0xE67E22, desc: 'اركل عضو', text: 'يركل', noun: 'ركلة' },
    bite:     { emoji: '😬', color: 0x9B59B6, desc: 'عض عضو', text: 'يعض', noun: 'عضة' },
    poke:     { emoji: '👉', color: 0x3498DB, desc: 'نغز عضو', text: 'ينغز', noun: 'نغزة' },
    tickle:   { emoji: '🤭', color: 0x1ABC9C, desc: 'دغدغ عضو', text: 'يدغدغ', noun: 'دغدغة' },
    feed:     { emoji: '🍙', color: 0x2ECC71, desc: 'أكّل عضو', text: 'يأكّل', noun: 'لقمة' },
    highfive: { emoji: '🙏', color: 0x00B0F4, desc: 'كفك مع عضو', text: 'يضرب كفه بكف', noun: 'هاي فايف' },
    handshake:{ emoji: '🤝', color: 0x95A5A6, desc: 'صافح عضو', text: 'يصافح', noun: 'مصافحة' }
};

// تعابير شخصية
const REACT = {
    cry:   { emoji: '😭', color: 0x3498DB, desc: 'ابچي', text: 'يبچي' },
    laugh: { emoji: '😂', color: 0xF1C40F, desc: 'اضحك', text: 'يضحك' },
    smile: { emoji: '😊', color: 0x2ECC71, desc: 'ابتسم', text: 'يبتسم' },
    dance: { emoji: '💃', color: 0xE91E63, desc: 'ارقص', text: 'يرقص' },
    sleep: { emoji: '😴', color: 0x34495E, desc: 'نام', text: 'نايم' },
    blush: { emoji: '😳', color: 0xFF7979, desc: 'استحي', text: 'مستحي' },
    angry: { emoji: '😠', color: 0xC0392B, desc: 'اعصب', text: 'معصب' },
    think: { emoji: '🤔', color: 0x7F8C8D, desc: 'فكر', text: 'يفكر' },
    pout:  { emoji: '😤', color: 0xE67E22, desc: 'ازعل', text: 'زعلان' },
    wave:  { emoji: '👋', color: 0x00B0F4, desc: 'لوّح بيدك', text: 'يلوّح' },
    wink:  { emoji: '😉', color: 0x9B59B6, desc: 'اغمز', text: 'يغمز' }
};

function addCount(guildId, userId, action) {
    let data = {};
    try { data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) {}
    const key = `${guildId}-${userId}-${action}`;
    data[key] = (data[key] || 0) + 1;
    try { fs.writeFileSync(DATA_FILE, JSON.stringify(data)); } catch (e) { console.error('خطأ حفظ anime_data:', e.message); }
    return data[key];
}

async function fetchGif(action) {
    const list = SOURCES.filter(x => x.supports(action)).sort(() => Math.random() - 0.5);
    let lastError;
    for (const source of list) {
        try {
            const res = await fetch(source.url(action), {
                headers: { 'User-Agent': 'DiscordBot (anime-interactions, 1.0)' },
                signal: AbortSignal.timeout(6000)
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const item = source.parse(await res.json());
            if (item?.url) return item;
            throw new Error('لا توجد نتيجة');
        } catch (e) {
            lastError = e;
        }
    }
    throw lastError;
}

function buildEmbed(info, text, gif) {
    const embed = new EmbedBuilder().setColor(info.color).setDescription(text).setImage(gif.url);
    if (gif.anime_name) embed.setFooter({ text: `Anime: ${gif.anime_name}` });
    return embed;
}

async function sendInteraction(interaction, action, targetId, withButton) {
    await interaction.deferReply();
    try {
        const info = INTERACT[action];
        const gif = await fetchGif(action);
        const count = addCount(interaction.guildId, targetId, action);
        const text = `<@${interaction.user.id}> ${info.text} <@${targetId}>\n*<@${targetId}> استلم ${info.noun} — العدد: ${count}*`;
        const components = withButton ? [new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`an_back:${action}:${interaction.user.id}:${targetId}`)
                .setLabel('ردها له')
                .setEmoji(info.emoji)
                .setStyle(ButtonStyle.Secondary)
        )] : [];
        await interaction.editReply({ embeds: [buildEmbed(info, text, gif)], components });
    } catch (e) {
        console.error('خطأ في تفاعل الأنمي:', e.message);
        await interaction.editReply({ content: '⚠️ | ما قدرت أجيب الصورة، جرّب بعد شوي.' });
    }
}

const interactCommand = new SlashCommandBuilder().setName('interact').setDescription('تفاعل أنمي مع عضو');
for (const [name, info] of Object.entries(INTERACT)) {
    interactCommand.addSubcommand(s => s.setName(name).setDescription(info.desc)
        .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true)));
}

const reactCommand = new SlashCommandBuilder().setName('react').setDescription('تعبير أنمي');
for (const [name, info] of Object.entries(REACT)) {
    reactCommand.addSubcommand(s => s.setName(name).setDescription(info.desc));
}

module.exports = {
    interactCommand,
    reactCommand,

    async handleInteract(interaction) {
        const target = interaction.options.getUser('member');
        if (target.id === interaction.user.id) {
            await interaction.reply({ content: '❌ | اختار عضو غيرك.', ephemeral: true });
            return;
        }
        await sendInteraction(interaction, interaction.options.getSubcommand(), target.id, !target.bot);
    },

    async handleReact(interaction) {
        const action = interaction.options.getSubcommand();
        await interaction.deferReply();
        try {
            const info = REACT[action];
            const gif = await fetchGif(action);
            await interaction.editReply({ embeds: [buildEmbed(info, `<@${interaction.user.id}> ${info.text} ${info.emoji}`, gif)] });
        } catch (e) {
            console.error('خطأ في تعبير الأنمي:', e.message);
            await interaction.editReply({ content: '⚠️ | ما قدرت أجيب الصورة، جرّب بعد شوي.' });
        }
    },

    async handleButton(interaction) {
        const [, action, authorId, targetId] = interaction.customId.split(':');
        if (interaction.user.id !== targetId) {
            await interaction.reply({ content: '❌ | هذا الزر مو إلك.', ephemeral: true });
            return;
        }
        await sendInteraction(interaction, action, authorId, false);
    }
};
