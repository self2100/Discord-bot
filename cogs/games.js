const {
    EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
    StringSelectMenuBuilder, ComponentType
} = require('discord.js');

// ═════════════════════════════ أدوات عامة ═════════════════════════════

const COLOR = 0x5865F2;
const PREFIX = '!';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const rand = n => Math.floor(Math.random() * n);
const pick = arr => arr[rand(arr.length)];
const shuffle = arr => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = rand(i + 1);
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
};
// توحيد النص العربي (همزات، تاء مربوطة، ياء، تشكيل)
const norm = s => String(s).trim().toLowerCase()
    .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/[\u064B-\u0652\u0640]/g, '').replace(/\s+/g, ' ');

const emb = (title, desc) => new EmbedBuilder().setColor(COLOR).setTitle(title).setDescription(desc);
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const btn = (id, label, style = ButtonStyle.Primary, emoji) => {
    const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
    if (emoji) b.setEmoji(emoji);
    return b;
};
const BTN = ComponentType.Button;
const SEL = ComponentType.StringSelect;

// ═════════════════════════════ غرفة الانتظار (Lobby) ═════════════════════════════

function lobbyEmbed(title, desc, players, max, endTs) {
    return emb(title,
        `${desc}\n\n👥 **اللاعبين (${players.size}/${max}):**\n${[...players.values()].map(u => `• ${u}`).join('\n')}\n\n⏳ تبدأ <t:${endTs}:R>`);
}

async function lobby(interaction, { title, desc, min = 2, max = 10, time = 25000 }) {
    const host = interaction.user;
    const players = new Map([[host.id, host]]);
    const endTs = Math.floor((Date.now() + time) / 1000);

    const msg = await interaction.reply({
        embeds: [lobbyEmbed(title, desc, players, max, endTs)],
        components: [row(
            btn('gm_join', 'انضم', ButtonStyle.Success, '✅'),
            btn('gm_leave', 'انسحب', ButtonStyle.Secondary, '🚪'),
            btn('gm_start', 'ابدأ الآن', ButtonStyle.Primary, '▶️')
        )],
        fetchReply: true
    });

    await new Promise(resolve => {
        const col = msg.createMessageComponentCollector({ componentType: BTN, time });
        col.on('collect', async i => {
            try {
                if (i.customId === 'gm_join') {
                    if (players.has(i.user.id)) return i.reply({ content: 'أنت منضم بالفعل ✅', ephemeral: true });
                    if (players.size >= max) return i.reply({ content: 'اللعبة ممتلئة 😅', ephemeral: true });
                    players.set(i.user.id, i.user);
                    await i.update({ embeds: [lobbyEmbed(title, desc, players, max, endTs)] });
                } else if (i.customId === 'gm_leave') {
                    if (!players.has(i.user.id)) return i.reply({ content: 'أنت مو منضم.', ephemeral: true });
                    if (i.user.id === host.id) return i.reply({ content: 'أنت صاحب اللعبة، ما تقدر تنسحب.', ephemeral: true });
                    players.delete(i.user.id);
                    await i.update({ embeds: [lobbyEmbed(title, desc, players, max, endTs)] });
                } else if (i.customId === 'gm_start') {
                    if (i.user.id !== host.id) return i.reply({ content: 'الزر لصاحب اللعبة فقط.', ephemeral: true });
                    await i.deferUpdate();
                    col.stop('start');
                }
            } catch (e) { /* تجاهل */ }
        });
        col.on('end', resolve);
    });

    await msg.edit({ components: [] }).catch(() => {});
    return { players: [...players.values()], msg };
}

// تحدي بين لاعبين (للعبة XO وحجرة)
async function challenge(interaction, { title, desc }) {
    const host = interaction.user;
    const msg = await interaction.reply({
        embeds: [emb(title, `${desc}\n\n${host} يتحداك! اضغط **قبول التحدي** خلال 30 ثانية.`)],
        components: [row(btn('gm_accept', 'قبول التحدي', ButtonStyle.Success, '⚔️'))],
        fetchReply: true
    });

    const opponent = await new Promise(resolve => {
        let found = null;
        const col = msg.createMessageComponentCollector({ componentType: BTN, time: 30000 });
        col.on('collect', async i => {
            if (i.user.id === host.id) return i.reply({ content: 'ما تقدر تلعب ضد نفسك 😅', ephemeral: true }).catch(() => {});
            found = i.user;
            await i.deferUpdate().catch(() => {});
            col.stop('joined');
        });
        col.on('end', () => resolve(found));
    });

    if (!opponent) {
        await msg.edit({ embeds: [emb(title, '😴 ما أحد قبل التحدي.')], components: [] }).catch(() => {});
        return null;
    }
    return { host, opponent, msg };
}

// ═════════════════════════════ ألعاب السيرفر ═════════════════════════════

// 🔫 روليت
async function roulette(interaction) {
    const ch = interaction.channel;
    const { players } = await lobby(interaction, {
        title: '🔫 روليت', desc: 'كل جولة يطلع لاعب عشوائي لين يبقى فائز واحد!', min: 2, max: 20
    });
    if (players.length < 2) return ch.send('❌ | لازم لاعبين اثنين على الأقل. انتهت اللعبة.');

    let alive = [...players];
    const log = [];
    let round = 1;
    const m = await ch.send({ embeds: [emb('🔫 روليت', '🎬 تبدأ اللعبة...')] });

    while (alive.length > 1) {
        await sleep(3000);
        const out = pick(alive);
        alive = alive.filter(u => u.id !== out.id);
        log.push(`🔫 جولة ${round++}: ${out} ❌`);
        await m.edit({
            embeds: [emb('🔫 روليت', `${log.slice(-8).join('\n')}\n\n🧍 المتبقين: ${alive.map(u => u.username).join('، ')}`)]
        }).catch(() => {});
    }
    await ch.send({ content: `🏆 الفائز بالروليت: ${alive[0]}`, allowedMentions: { users: [alive[0].id] } });
}

// ❌⭕ XO و 🔥 HotXO
const XO_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
function xoWinner(b) {
    for (const [a, c, d] of XO_LINES) {
        if (b[a] !== null && b[a] === b[c] && b[a] === b[d]) return b[a];
    }
    return null;
}

async function xo(interaction, hot) {
    const c = await challenge(interaction, {
        title: hot ? '🔥 HotXO' : '❌⭕ XO',
        desc: hot ? 'كل لاعب يقدر يحط 3 علامات بس، والأقدم تختفي!' : 'اجمع 3 علامات بصف واحد!'
    });
    if (!c) return;

    const players = [c.host, c.opponent];
    const board = Array(9).fill(null);
    const marks = [[], []];
    let turn = 0;

    const render = over => {
        const rows = [];
        for (let r = 0; r < 3; r++) {
            const btns = [];
            for (let k = 0; k < 3; k++) {
                const idx = r * 3 + k;
                const v = board[idx];
                const b = new ButtonBuilder().setCustomId(`gm_xo_${idx}`);
                if (v === null) {
                    b.setEmoji('▫️').setStyle(ButtonStyle.Secondary).setDisabled(over);
                } else {
                    b.setEmoji(v === 0 ? '❌' : '⭕').setDisabled(true);
                    const fading = hot && marks[v].length === 3 && marks[v][0] === idx;
                    b.setStyle(fading ? ButtonStyle.Secondary : (v === 0 ? ButtonStyle.Danger : ButtonStyle.Primary));
                }
                btns.push(b);
            }
            rows.push(row(...btns));
        }
        return rows;
    };
    const header = () => `${players[0]} ❌  🆚  ${players[1]} ⭕\n🎯 الدور: ${players[turn]}`;

    await c.msg.edit({ content: header(), embeds: [], components: render(false) });

    await new Promise(resolve => {
        const col = c.msg.createMessageComponentCollector({ componentType: BTN, idle: 60000 });
        col.on('collect', async i => {
            try {
                if (i.user.id !== players[turn].id) {
                    return i.reply({
                        content: i.user.id === players[1 - turn].id ? 'مو دورك ⏳' : 'أنت مو من اللاعبين.',
                        ephemeral: true
                    });
                }
                const idx = Number(i.customId.split('_')[2]);
                if (board[idx] !== null) return i.deferUpdate();

                board[idx] = turn;
                marks[turn].push(idx);
                if (hot && marks[turn].length > 3) {
                    const old = marks[turn].shift();
                    board[old] = null;
                }

                const w = xoWinner(board);
                if (w !== null) {
                    await i.update({ content: `🏆 الفائز: ${players[w]} ${w === 0 ? '❌' : '⭕'}`, components: render(true) });
                    col.stop('done');
                    return;
                }
                if (!hot && board.every(v => v !== null)) {
                    await i.update({ content: '🤝 تعادل!', components: render(true) });
                    col.stop('done');
                    return;
                }
                turn = 1 - turn;
                await i.update({ content: header(), components: render(false) });
            } catch (e) { /* تجاهل */ }
        });
        col.on('end', async (_, reason) => {
            if (reason !== 'done') {
                await c.msg.edit({ content: '⌛ انتهى الوقت.', components: render(true) }).catch(() => {});
            }
            resolve();
        });
    });
}

// 🕵️ مافيا
const MAFIA_ROLES = { mafia: '🔪 مافيا', doctor: '🩺 الدكتور', detective: '🕵️ المحقق', citizen: '👤 مواطن' };

async function mafia(interaction) {
    const ch = interaction.channel;
    const { players } = await lobby(interaction, {
        title: '🕵️ مافيا',
        desc: 'من 4 إلى 12 لاعب.\nالأدوار: مافيا 🔪 • دكتور 🩺 • محقق 🕵️ • مواطنين 👤\nصاحب اللعبة يضغط **ابدأ الآن** لما يكتمل العدد.',
        min: 4, max: 12, time: 60000
    });
    if (players.length < 4) return ch.send('❌ | لازم 4 لاعبين على الأقل. انتهت اللعبة.');

    const n = players.length;
    const roles = [...Array(Math.max(1, Math.floor(n / 4))).fill('mafia'), 'doctor'];
    if (n >= 5) roles.push('detective');
    while (roles.length < n) roles.push('citizen');
    const sh = shuffle(roles);

    const state = new Map();
    players.forEach((u, k) => state.set(u.id, { user: u, role: sh[k], alive: true }));
    const alive = () => [...state.values()].filter(p => p.alive);
    const checkWin = () => {
        const a = alive();
        const m = a.filter(p => p.role === 'mafia').length;
        if (m === 0) return 'citizens';
        if (m >= a.length - m) return 'mafia';
        return null;
    };

    // كشف الأدوار (سري)
    const revealMsg = await ch.send({
        content: '🎭 اضغط الزر لمعرفة دورك (سري) — 20 ثانية',
        components: [row(btn('gm_role', 'اعرف دورك', ButtonStyle.Primary, '🎭'))]
    });
    await new Promise(resolve => {
        const rc = revealMsg.createMessageComponentCollector({ componentType: BTN, time: 20000 });
        rc.on('collect', async i => {
            const p = state.get(i.user.id);
            if (!p) return i.reply({ content: 'أنت مو باللعبة.', ephemeral: true }).catch(() => {});
            let t = `دورك: **${MAFIA_ROLES[p.role]}**`;
            if (p.role === 'mafia') {
                const mates = [...state.values()].filter(x => x.role === 'mafia' && x.user.id !== i.user.id).map(x => x.user.username);
                if (mates.length) t += `\nشركاؤك: ${mates.join('، ')}`;
            }
            i.reply({ content: t, ephemeral: true }).catch(() => {});
        });
        rc.on('end', resolve);
    });
    await revealMsg.edit({ content: '🎭 بدأت اللعبة!', components: [] }).catch(() => {});

    let round = 1;
    while (round <= 12 && !checkWin()) {
        // ───── الليل ─────
        const nm = await ch.send({
            embeds: [emb(`🌙 الليل ${round}`, 'المافيا تختار ضحية 🔪 • الدكتور ينقذ 🩺 • المحقق يتحقق 🕵️\nأصحاب الأدوار اضغطوا الزر لتنفيذ دوركم (30 ثانية).\nالمواطنين: انتظروا بهدوء 😴')],
            components: [row(btn('gm_night', 'نفّذ دورك', ButtonStyle.Secondary, '🌙'))]
        });

        const mafiaVotes = new Map();
        let save = null;
        const acted = new Set();
        const special = alive().filter(p => p.role !== 'citizen').length;

        await new Promise(resolve => {
            const col = nm.createMessageComponentCollector({ componentType: BTN, time: 30000 });
            col.on('collect', async i => {
                const p = state.get(i.user.id);
                if (!p || !p.alive) return i.reply({ content: 'أنت مو باللعبة أو انطردت.', ephemeral: true }).catch(() => {});
                if (p.role === 'citizen') return i.reply({ content: 'أنت مواطن، نام بهدوء 😴', ephemeral: true }).catch(() => {});
                if (acted.has(i.user.id)) return i.reply({ content: 'نفذت دورك بالفعل ✅', ephemeral: true }).catch(() => {});

                let targets = alive();
                if (p.role === 'mafia') targets = targets.filter(x => x.role !== 'mafia');
                if (p.role === 'detective') targets = targets.filter(x => x.user.id !== p.user.id);
                if (targets.length === 0) return i.reply({ content: 'ما فيه أهداف.', ephemeral: true }).catch(() => {});

                const menu = new StringSelectMenuBuilder()
                    .setCustomId('gm_night_pick')
                    .setPlaceholder('اختر لاعب')
                    .addOptions(targets.map(x => ({ label: x.user.username.slice(0, 100), value: x.user.id })));
                const prompt = { mafia: '🔪 اختر ضحيتك', doctor: '🩺 اختر من تنقذه', detective: '🕵️ اختر من تتحقق منه' }[p.role];

                const r = await i.reply({ content: prompt, components: [row(menu)], ephemeral: true, fetchReply: true }).catch(() => null);
                if (!r) return;
                r.awaitMessageComponent({ componentType: SEL, time: 25000 }).then(async si => {
                    if (acted.has(i.user.id)) return si.update({ content: 'نفذت دورك بالفعل.', components: [] }).catch(() => {});
                    acted.add(i.user.id);
                    const tid = si.values[0];
                    if (p.role === 'mafia') mafiaVotes.set(i.user.id, tid);
                    else if (p.role === 'doctor') save = tid;
                    let txt = '✅ تم تسجيل اختيارك.';
                    if (p.role === 'detective') {
                        const t = state.get(tid);
                        txt = `🕵️ ${t.user.username}: ${t.role === 'mafia' ? '**مافيا** 🔪' : '**بريء** ✅'}`;
                    }
                    await si.update({ content: txt, components: [] }).catch(() => {});
                    if (acted.size >= special) col.stop('all');
                }).catch(() => {});
            });
            col.on('end', resolve);
        });
        await nm.edit({ components: [] }).catch(() => {});

        // نتيجة الليل
        let victim = null;
        if (mafiaVotes.size) {
            const cnt = {};
            for (const t of mafiaVotes.values()) cnt[t] = (cnt[t] || 0) + 1;
            const max = Math.max(...Object.values(cnt));
            victim = pick(Object.keys(cnt).filter(k => cnt[k] === max));
        }
        let txt;
        if (victim && victim !== save) {
            const vp = state.get(victim);
            vp.alive = false;
            txt = `☀️ أصبح الصباح... تم قتل ${vp.user} 💀\nكان دوره: **${MAFIA_ROLES[vp.role]}**`;
        } else if (victim) {
            txt = '☀️ حاولت المافيا القتل لكن الدكتور أنقذ الضحية! 🩺';
        } else {
            txt = '☀️ أصبح الصباح... ما صار شي الليلة.';
        }
        await ch.send({ embeds: [emb(`☀️ النهار ${round}`, txt)], allowedMentions: { parse: [] } });
        if (checkWin()) break;

        // ───── التصويت ─────
        const aliveNow = alive();
        const menu = new StringSelectMenuBuilder()
            .setCustomId('gm_vote')
            .setPlaceholder('صوّت لطرد مشتبه')
            .addOptions(aliveNow.map(p => ({ label: p.user.username.slice(0, 100), value: p.user.id })));
        const vm = await ch.send({
            embeds: [emb('🗳️ التصويت', `ناقشوا ثم صوّتوا لطرد شخص مشتبه! ⏳ 40 ثانية\n👥 الأحياء: ${aliveNow.map(p => p.user.username).join('، ')}`)],
            components: [row(menu)]
        });

        const votes = new Map();
        await new Promise(resolve => {
            const col = vm.createMessageComponentCollector({ componentType: SEL, time: 40000 });
            col.on('collect', async i => {
                const p = state.get(i.user.id);
                if (!p || !p.alive) return i.reply({ content: 'ما تقدر تصوّت.', ephemeral: true }).catch(() => {});
                votes.set(i.user.id, i.values[0]);
                await i.reply({ content: `✅ صوّتت لـ ${state.get(i.values[0]).user.username}`, ephemeral: true }).catch(() => {});
                if (votes.size >= aliveNow.length) col.stop('all');
            });
            col.on('end', resolve);
        });
        await vm.edit({ components: [] }).catch(() => {});

        const tally = {};
        for (const t of votes.values()) tally[t] = (tally[t] || 0) + 1;
        const vals = Object.values(tally);
        if (vals.length) {
            const max = Math.max(...vals);
            const top = Object.keys(tally).filter(k => tally[k] === max);
            if (top.length === 1) {
                const ep = state.get(top[0]);
                ep.alive = false;
                await ch.send({ embeds: [emb('⚖️ نتيجة التصويت', `تم طرد ${ep.user} بأغلبية ${max} صوت.\nكان دوره: **${MAFIA_ROLES[ep.role]}**`)], allowedMentions: { parse: [] } });
            } else {
                await ch.send({ embeds: [emb('⚖️ نتيجة التصويت', 'تعادل بالأصوات! ما انطرد أحد.')] });
            }
        } else {
            await ch.send({ embeds: [emb('⚖️ نتيجة التصويت', 'ما صوّت أحد! ما انطرد أحد.')] });
        }
        round++;
    }

    const w = checkWin();
    const roleList = [...state.values()].map(p => `${p.alive ? '🟢' : '💀'} ${p.user} — ${MAFIA_ROLES[p.role]}`).join('\n');
    const title = w === 'citizens' ? '🏆 فاز المواطنين!' : w === 'mafia' ? '🏆 فازت المافيا! 🔪' : '🤝 انتهت اللعبة بدون فائز';
    await ch.send({ embeds: [emb(title, `**الأدوار:**\n${roleList}`)], allowedMentions: { parse: [] } });
}

// 🪑 كراسي
async function chairs(interaction) {
    const ch = interaction.channel;
    const { players } = await lobby(interaction, {
        title: '🪑 كراسي', desc: 'لما توقف الموسيقى، اجلس بأسرع وقت! الكراسي أقل من اللاعبين بواحد كل جولة.', min: 2, max: 10
    });
    if (players.length < 2) return ch.send('❌ | لازم لاعبين اثنين على الأقل. انتهت اللعبة.');

    const chairRows = (count, taken, disabled) => {
        const btns = Array.from({ length: count }, (_, k) => {
            const b = new ButtonBuilder().setCustomId(`gm_chair_${k}`);
            if (taken.has(k)) b.setLabel(taken.get(k).username.slice(0, 12)).setStyle(ButtonStyle.Success).setDisabled(true);
            else b.setEmoji('🪑').setStyle(ButtonStyle.Secondary).setDisabled(disabled);
            return b;
        });
        const rows = [];
        for (let k = 0; k < btns.length; k += 5) rows.push(row(...btns.slice(k, k + 5)));
        return rows;
    };

    let alive = [...players];
    let round = 1;
    while (alive.length > 1) {
        const count = alive.length - 1;
        const taken = new Map();
        const seated = new Set();

        const m = await ch.send({
            content: `🎵 **جولة ${round}** — الموسيقى شغالة... (${alive.length} لاعبين، ${count} كراسي)`,
            components: chairRows(count, taken, true)
        });
        await sleep(2500 + rand(4000));
        await m.edit({ content: '🛑 **وقفت الموسيقى! اجلس بسرعة!**', components: chairRows(count, taken, false) });

        await new Promise(resolve => {
            const col = m.createMessageComponentCollector({ componentType: BTN, time: 8000 });
            col.on('collect', async i => {
                try {
                    if (!alive.some(u => u.id === i.user.id)) return i.reply({ content: 'أنت مو بالجولة.', ephemeral: true });
                    if (seated.has(i.user.id)) return i.reply({ content: 'جلست بالفعل!', ephemeral: true });
                    const idx = Number(i.customId.split('_')[2]);
                    if (taken.has(idx)) return i.reply({ content: 'الكرسي انحجز!', ephemeral: true });
                    taken.set(idx, i.user);
                    seated.add(i.user.id);
                    await i.update({ components: chairRows(count, taken, false) });
                    if (taken.size === count) col.stop('full');
                } catch (e) { /* تجاهل */ }
            });
            col.on('end', resolve);
        });

        await m.edit({ components: chairRows(count, taken, true) }).catch(() => {});
        const out = alive.filter(u => !seated.has(u.id));
        alive = alive.filter(u => seated.has(u.id));
        await ch.send({
            content: `❌ طلعوا من الجولة ${round}: ${out.join('، ') || 'لا أحد'}\n🧍 المتبقين: ${alive.map(u => u.username).join('، ') || 'لا أحد'}`,
            allowedMentions: { parse: [] }
        });
        round++;
        await sleep(1500);
    }

    if (alive.length === 1) await ch.send({ content: `🏆 الفائز بالكراسي: ${alive[0]}`, allowedMentions: { users: [alive[0].id] } });
    else await ch.send('😅 ما فاز أحد!');
}

// ✊ حجرة (حجرة ورقة مقص)
async function rps(interaction) {
    const c = await challenge(interaction, { title: '✊✋✌️ حجرة ورقة مقص', desc: 'اختاروا بسرية!' });
    if (!c) return;

    const names = { r: '✊ حجرة', p: '✋ ورقة', s: '✌️ مقص' };
    const beats = { r: 's', p: 'r', s: 'p' };
    const choices = {};

    await c.msg.edit({
        content: `${c.host} 🆚 ${c.opponent}\nاختاروا (اختياركم سري)! ⏳ 30 ثانية`,
        embeds: [],
        components: [row(
            btn('gm_rps_r', 'حجرة', ButtonStyle.Secondary, '✊'),
            btn('gm_rps_p', 'ورقة', ButtonStyle.Secondary, '✋'),
            btn('gm_rps_s', 'مقص', ButtonStyle.Secondary, '✌️')
        )]
    });

    await new Promise(resolve => {
        const col = c.msg.createMessageComponentCollector({ componentType: BTN, time: 30000 });
        col.on('collect', async i => {
            try {
                if (![c.host.id, c.opponent.id].includes(i.user.id)) return i.reply({ content: 'أنت مو من اللاعبين.', ephemeral: true });
                if (choices[i.user.id]) return i.reply({ content: 'اخترت بالفعل!', ephemeral: true });
                choices[i.user.id] = i.customId.split('_')[2];
                await i.reply({ content: `اخترت ${names[choices[i.user.id]]} ✅`, ephemeral: true });
                if (choices[c.host.id] && choices[c.opponent.id]) col.stop('done');
            } catch (e) { /* تجاهل */ }
        });
        col.on('end', resolve);
    });

    const a = choices[c.host.id], b = choices[c.opponent.id];
    let result;
    if (a && b) {
        const head = `${c.host}: ${names[a]}\n${c.opponent}: ${names[b]}\n\n`;
        if (a === b) result = `${head}🤝 تعادل!`;
        else if (beats[a] === b) result = `${head}🏆 الفائز: ${c.host}`;
        else result = `${head}🏆 الفائز: ${c.opponent}`;
    } else if (a) result = `⌛ ${c.opponent} ما اختار! 🏆 الفائز: ${c.host}`;
    else if (b) result = `⌛ ${c.host} ما اختار! 🏆 الفائز: ${c.opponent}`;
    else result = '⌛ ما أحد اختار، انتهت اللعبة.';

    await c.msg.edit({ content: result, components: [] }).catch(() => {});
}

// 🎲 نرد
async function dice(interaction) {
    const ch = interaction.channel;
    const { players } = await lobby(interaction, {
        title: '🎲 نرد', desc: 'كل لاعب يرمي نردين مرة وحدة، ومجموعه الأعلى يفوز!', min: 2, max: 10
    });
    if (players.length < 2) return ch.send('❌ | لازم لاعبين اثنين على الأقل. انتهت اللعبة.');

    const m = await ch.send({
        embeds: [emb('🎲 نرد', 'اضغط **ارمِ النرد** (مرة وحدة)! ⏳ 30 ثانية')],
        components: [row(btn('gm_roll', 'ارمِ النرد', ButtonStyle.Primary, '🎲'))]
    });
    const rolls = new Map();

    await new Promise(resolve => {
        const col = m.createMessageComponentCollector({ componentType: BTN, time: 30000 });
        col.on('collect', async i => {
            try {
                if (!players.some(u => u.id === i.user.id)) return i.reply({ content: 'أنت مو من اللاعبين.', ephemeral: true });
                if (rolls.has(i.user.id)) return i.reply({ content: 'رميت بالفعل!', ephemeral: true });
                const d1 = 1 + rand(6), d2 = 1 + rand(6);
                rolls.set(i.user.id, { u: i.user, d1, d2, t: d1 + d2 });
                const lines = [...rolls.values()].map(r => `• ${r.u}: 🎲${r.d1} 🎲${r.d2} = **${r.t}**`).join('\n');
                await i.update({ embeds: [emb('🎲 نرد', lines)] });
                if (rolls.size === players.length) col.stop('all');
            } catch (e) { /* تجاهل */ }
        });
        col.on('end', resolve);
    });
    await m.edit({ components: [] }).catch(() => {});

    if (rolls.size === 0) return ch.send('⌛ ما أحد رمى النرد.');
    const max = Math.max(...[...rolls.values()].map(r => r.t));
    const winners = [...rolls.values()].filter(r => r.t === max).map(r => r.u);
    await ch.send({
        content: winners.length === 1
            ? `🏆 الفائز: ${winners[0]} بمجموع **${max}**!`
            : `🤝 تعادل بين ${winners.join('، ')} بمجموع **${max}**!`,
        allowedMentions: { parse: [] }
    });
}

// 🎡 عجلة
async function wheel(interaction) {
    const ch = interaction.channel;
    const { players } = await lobby(interaction, {
        title: '🎡 عجلة', desc: 'العجلة تدور وتختار فائز عشوائي!', min: 2, max: 20
    });
    if (players.length < 2) return ch.send('❌ | لازم لاعبين اثنين على الأقل. انتهت اللعبة.');

    const m = await ch.send({ embeds: [emb('🎡 عجلة', '🌀 العجلة تدور...')] });
    for (let k = 0; k < 10; k++) {
        await sleep(500 + k * 130);
        await m.edit({ embeds: [emb('🎡 عجلة', `🌀 ${pick(players).username}`)] }).catch(() => {});
    }
    const w = pick(players);
    await m.edit({ embeds: [emb('🎡 عجلة', `🏆 وقفت العجلة على: ${w}`)] }).catch(() => {});
}

// 🙈 غميضة
const SPOTS = [
    ['🌳', 'الشجرة'], ['🏠', 'البيت'], ['🚗', 'السيارة'], ['⛺', 'الخيمة'],
    ['🗑️', 'الزبالة'], ['🪨', 'الصخرة'], ['🌵', 'الصبار'], ['🛏️', 'السرير'],
    ['🚪', 'الباب'], ['📦', 'الصندوق'], ['🪴', 'النبتة'], ['🛖', 'الكوخ']
];

async function hideSeek(interaction) {
    const ch = interaction.channel;
    const host = interaction.user;
    const msg = await interaction.reply({
        embeds: [emb('🙈 غميضة', `${host} راح يختبئ! المضيف يضغط الزر ويختار مكانه (30 ثانية).`)],
        components: [row(btn('gm_hide', 'اختبئ', ButtonStyle.Primary, '🙈'))],
        fetchReply: true
    });

    let hidden = null;
    await new Promise(resolve => {
        const col = msg.createMessageComponentCollector({ componentType: BTN, time: 30000 });
        col.on('collect', async i => {
            try {
                if (i.user.id !== host.id) return i.reply({ content: 'الزر للمضيف فقط.', ephemeral: true });
                const menu = new StringSelectMenuBuilder()
                    .setCustomId('gm_hidepick')
                    .setPlaceholder('اختر مكان الاختباء')
                    .addOptions(SPOTS.map((s, k) => ({ label: s[1], value: String(k), emoji: s[0] })));
                const r = await i.reply({ content: 'وين تبي تختبئ؟', components: [row(menu)], ephemeral: true, fetchReply: true });
                const si = await r.awaitMessageComponent({ componentType: SEL, time: 25000 });
                hidden = Number(si.values[0]);
                await si.update({ content: `✅ اختبأت في **${SPOTS[hidden][1]}**`, components: [] });
                col.stop('hid');
            } catch (e) { /* انتهى الوقت */ }
        });
        col.on('end', resolve);
    });

    if (hidden === null) {
        return msg.edit({ embeds: [emb('🙈 غميضة', '😴 المضيف ما اختبأ، انتهت اللعبة.')], components: [] }).catch(() => {});
    }

    const found = new Set();
    const render = (over, reveal) => {
        const rows = [];
        for (let r = 0; r < 3; r++) {
            const btns = [];
            for (let k = 0; k < 4; k++) {
                const idx = r * 4 + k;
                const b = new ButtonBuilder().setCustomId(`gm_seek_${idx}`);
                if (found.has(idx)) b.setEmoji('❌').setStyle(ButtonStyle.Danger).setDisabled(true);
                else if (reveal && idx === hidden) b.setEmoji(SPOTS[idx][0]).setStyle(ButtonStyle.Success).setDisabled(true);
                else b.setEmoji(SPOTS[idx][0]).setStyle(ButtonStyle.Secondary).setDisabled(over);
                btns.push(b);
            }
            rows.push(row(...btns));
        }
        return rows;
    };

    await msg.edit({
        embeds: [emb('🙈 غميضة', `${host} اختبأ! 🔍 دوّروا عليه — اضغطوا على الأماكن.\nأول واحد يلقاه يفوز! (المضيف ما يلعب)`)],
        components: render(false, false)
    });

    await new Promise(resolve => {
        const col = msg.createMessageComponentCollector({ componentType: BTN, time: 120000 });
        col.on('collect', async i => {
            try {
                if (i.user.id === host.id) return i.reply({ content: 'أنت المختبئ! 😂', ephemeral: true });
                const k = Number(i.customId.split('_')[2]);
                if (found.has(k)) return i.deferUpdate();
                if (k === hidden) {
                    await i.update({
                        embeds: [emb('🙈 غميضة', `🎉 ${i.user} لقى ${host} في **${SPOTS[k][1]}**! 🏆`)],
                        components: render(true, true)
                    });
                    col.stop('found');
                    return;
                }
                found.add(k);
                await i.update({ components: render(false, false) });
                if (found.size >= SPOTS.length - 1) col.stop('allfail');
            } catch (e) { /* تجاهل */ }
        });
        col.on('end', async (_, reason) => {
            if (reason !== 'found') {
                await msg.edit({
                    embeds: [emb('🙈 غميضة', `🏆 ${host} فاز! ما أحد لقاه — كان مختبئ في **${SPOTS[hidden][1]}**`)],
                    components: render(true, true)
                }).catch(() => {});
            }
            resolve();
        });
    });
}

// 🧠 ريبلكا (احفظ التسلسل وأعد كتابته)
async function replica(interaction) {
    const ch = interaction.channel;
    const EM = ['🔴', '🔵', '🟢', '🟡', '🟣', '🟠'];
    const seq = Array.from({ length: 6 }, () => pick(EM));
    const clean = s => s.replace(/[\s\uFE0F]/g, '');

    await interaction.reply({ embeds: [emb('🧠 ريبلكا', `احفظ التسلسل! 👇\n\n${seq.join(' ')}\n\nيختفي بعد 5 ثواني...`)] });
    await sleep(5000);
    await interaction.editReply({ embeds: [emb('🧠 ريبلكا', '❓ ❓ ❓ ❓ ❓ ❓\n\nاكتبوا التسلسل بنفس الترتيب! أول واحد يكتبه صح يفوز ⏳ 30 ثانية')] });

    const target = clean(seq.join(''));
    await new Promise(resolve => {
        const col = ch.createMessageCollector({ filter: m => !m.author.bot, time: 30000 });
        col.on('collect', async m => {
            if (clean(m.content) === target) {
                await ch.send({ content: `🏆 ${m.author} كتب التسلسل صح!\n${seq.join(' ')}`, allowedMentions: { users: [m.author.id] } });
                col.stop('win');
            }
        });
        col.on('end', async (_, reason) => {
            if (reason !== 'win') await ch.send(`⌛ انتهى الوقت! التسلسل كان:\n${seq.join(' ')}`);
            resolve();
        });
    });
}

// 🔢 خمن
async function guess(interaction) {
    const ch = interaction.channel;
    const target = 1 + rand(100);
    await interaction.reply({ embeds: [emb('🔢 خمن', 'خمنت رقم من **1** إلى **100**! اكتبوا تخميناتكم بالشات.\n⬆️ = أكبر • ⬇️ = أصغر\n⏳ 90 ثانية')] });

    await new Promise(resolve => {
        const col = ch.createMessageCollector({ filter: m => !m.author.bot && /^\d{1,3}$/.test(m.content.trim()), time: 90000 });
        col.on('collect', async m => {
            const n = Number(m.content.trim());
            if (n === target) {
                await ch.send({ content: `🎉 ${m.author} خمن الرقم صح: **${target}**! 🏆`, allowedMentions: { users: [m.author.id] } });
                col.stop('win');
            } else {
                m.react(n < target ? '⬆️' : '⬇️').catch(() => {});
            }
        });
        col.on('end', async (_, reason) => {
            if (reason !== 'win') await ch.send(`⌛ انتهى الوقت! الرقم كان **${target}**`);
            resolve();
        });
    });
}

// ═════════════════════════════ الألعاب الفردية ═════════════════════════════

const WORDS = ['مدرسة', 'سيارة', 'حاسوب', 'مستشفى', 'طائرة', 'مكتبة', 'شجرة', 'نافذة', 'قهوة', 'برمجة',
    'صحراء', 'سفينة', 'ثلاجة', 'جبال', 'نجمة', 'هاتف', 'مطعم', 'حديقة', 'ملعب', 'قطار'];

const PHRASES = ['سبحان الله وبحمده', 'الصبر مفتاح الفرج', 'العلم نور والجهل ظلام', 'من جد وجد ومن زرع حصد',
    'خير الكلام ما قل ودل', 'القناعة كنز لا يفنى', 'الوقت كالسيف إن لم تقطعه قطعك', 'اتق شر من أحسنت إليه'];

const FLAGS = [
    ['🇸🇦', ['السعودية', 'المملكة العربية السعودية']], ['🇪🇬', ['مصر']], ['🇮🇶', ['العراق']],
    ['🇰🇼', ['الكويت']], ['🇦🇪', ['الامارات']], ['🇶🇦', ['قطر']], ['🇧🇭', ['البحرين']],
    ['🇴🇲', ['عمان']], ['🇯🇴', ['الاردن']], ['🇱🇧', ['لبنان']], ['🇸🇾', ['سوريا']],
    ['🇵🇸', ['فلسطين']], ['🇲🇦', ['المغرب']], ['🇩🇿', ['الجزائر']], ['🇹🇳', ['تونس']],
    ['🇱🇾', ['ليبيا']], ['🇸🇩', ['السودان']], ['🇾🇪', ['اليمن']], ['🇹🇷', ['تركيا']],
    ['🇫🇷', ['فرنسا']], ['🇩🇪', ['المانيا']], ['🇮🇹', ['ايطاليا']], ['🇪🇸', ['اسبانيا']],
    ['🇬🇧', ['بريطانيا', 'انجلترا', 'المملكة المتحدة']], ['🇺🇸', ['امريكا', 'الولايات المتحدة']],
    ['🇯🇵', ['اليابان']], ['🇰🇷', ['كوريا', 'كوريا الجنوبية']], ['🇧🇷', ['البرازيل']],
    ['🇷🇺', ['روسيا']], ['🇨🇳', ['الصين']], ['🇮🇳', ['الهند']], ['🇦🇷', ['الارجنتين']],
    ['🇨🇦', ['كندا']], ['🇵🇰', ['باكستان']]
];

const EMOJIS = [
    ['🐘', ['فيل']], ['🦁', ['اسد']], ['🚗', ['سيارة']], ['✈️', ['طائرة']], ['🍎', ['تفاحة', 'تفاح']],
    ['🍌', ['موز', 'موزة']], ['🌙', ['قمر', 'هلال']], ['☀️', ['شمس']], ['🔥', ['نار']],
    ['🏠', ['بيت', 'منزل']], ['📱', ['جوال', 'هاتف']], ['⚽', ['كرة', 'كرة قدم']], ['🐪', ['جمل']],
    ['🐎', ['حصان']], ['🍕', ['بيتزا']], ['☕', ['قهوة']], ['📚', ['كتب', 'كتاب']],
    ['⌚', ['ساعة']], ['🎂', ['كيك', 'كعكة', 'تورتة']], ['🌧️', ['مطر']]
];

const COLORS = [
    ['🟥', ['احمر']], ['🟦', ['ازرق']], ['🟩', ['اخضر']], ['🟨', ['اصفر']], ['🟧', ['برتقالي']],
    ['🟪', ['بنفسجي', 'موف']], ['⬛', ['اسود']], ['⬜', ['ابيض']], ['🟫', ['بني']]
];

const FIXES = [
    ['انشاء الله', 'إن شاء الله'], ['لاكن', 'لكن'], ['هاذا', 'هذا'], ['ذالك', 'ذلك'],
    ['اللذي', 'الذي'], ['مسؤل', 'مسؤول'], ['اولائك', 'أولئك'], ['مدرسه جميله', 'مدرسة جميلة'],
    ['الي المدرسة', 'إلى المدرسة'], ['اسئله', 'أسئلة']
];

// لعبة نصية من 3 جولات: يكتب اللاعب الإجابة بالشات
async function soloText(interaction, title, gen, { rounds = 3, time = 20000 } = {}) {
    await interaction.reply({ embeds: [emb(title, `🎮 ${interaction.user} — **${rounds}** جولات، لكل جولة ${time / 1000} ثانية.\nاستعد... 👀`)] });
    await sleep(2500);

    let score = 0;
    let totalMs = 0;
    for (let r = 1; r <= rounds; r++) {
        const q = gen();
        await interaction.followUp({ embeds: [emb(`${title} — جولة ${r}/${rounds}`, q.prompt)] });
        const start = Date.now();
        const won = await new Promise(resolve => {
            const col = interaction.channel.createMessageCollector({
                filter: m => m.author.id === interaction.user.id, time
            });
            col.on('collect', m => {
                if (q.check(m.content)) { m.react('✅').catch(() => {}); col.stop('win'); }
                else m.react('❌').catch(() => {});
            });
            col.on('end', (_, reason) => resolve(reason === 'win'));
        });
        if (won) {
            const ms = Date.now() - start;
            score++;
            totalMs += ms;
            await interaction.followUp(`✅ صح! خلال **${(ms / 1000).toFixed(2)}** ثانية`);
        } else {
            await interaction.followUp(`⏰ انتهى الوقت! الإجابة: **${q.answer}**`);
        }
        await sleep(1200);
    }
    const avg = score ? ` • متوسط الوقت: **${(totalMs / score / 1000).toFixed(2)}** ثانية` : '';
    await interaction.followUp({ embeds: [emb(`${title} — النتيجة`, `🏁 ${interaction.user}: **${score}/${rounds}**${avg}`)] });
}

// 🔘 زر
async function buttonGame(interaction) {
    const mk = (label, style, disabled) => [row(new ButtonBuilder().setCustomId('gm_zr').setLabel(label).setStyle(style).setDisabled(disabled))];
    const msg = await interaction.reply({
        embeds: [emb('🔘 زر', '3 جولات! لما الزر يصير أخضر اضغطه بأسرع وقت.')],
        components: mk('انتظر...', ButtonStyle.Danger, true),
        fetchReply: true
    });
    await sleep(2000);

    const times = [];
    for (let r = 1; r <= 3; r++) {
        await interaction.editReply({ embeds: [emb('🔘 زر', `جولة ${r}/3 — استعد... 👀`)], components: mk('انتظر...', ButtonStyle.Danger, true) });
        await sleep(1500 + rand(3500));
        await interaction.editReply({ embeds: [emb('🔘 زر', `جولة ${r}/3 — **اضغط الآن!!**`)], components: mk('اضغط!', ButtonStyle.Success, false) });
        const t0 = Date.now();
        try {
            const i = await msg.awaitMessageComponent({
                componentType: BTN, filter: x => x.user.id === interaction.user.id, time: 5000
            });
            times.push(Date.now() - t0);
            await i.deferUpdate().catch(() => {});
        } catch (e) {
            times.push(null);
        }
    }

    const lines = times.map((t, k) => `جولة ${k + 1}: ${t === null ? '⏰ فاتتك' : `**${t}** ms`}`).join('\n');
    const valid = times.filter(t => t !== null);
    const avg = valid.length ? `\n\n⚡ المتوسط: **${Math.round(valid.reduce((a, b) => a + b, 0) / valid.length)}** ms` : '';
    await interaction.editReply({ embeds: [emb('🔘 زر — النتيجة', lines + avg)], components: [] });
}

// 🔍 اكشف (اكتشف المختلف)
async function oddGame(interaction) {
    const PAIRS = [['🙂', '🙃'], ['😀', '😃'], ['🐶', '🐕'], ['🍎', '🍏'], ['🌕', '🌖'],
        ['🔴', '🟠'], ['⭐', '🌟'], ['😎', '🤓'], ['🐱', '🐈'], ['🍇', '🫐']];

    const grid = (a, b, oddIdx, over, clicked) => {
        const rows = [];
        for (let r = 0; r < 4; r++) {
            const btns = [];
            for (let k = 0; k < 4; k++) {
                const idx = r * 4 + k;
                const bt = new ButtonBuilder().setCustomId(`gm_odd_${idx}`).setEmoji(idx === oddIdx ? b : a).setDisabled(over);
                let style = ButtonStyle.Secondary;
                if (over && idx === oddIdx) style = ButtonStyle.Success;
                else if (over && idx === clicked) style = ButtonStyle.Danger;
                bt.setStyle(style);
                btns.push(bt);
            }
            rows.push(row(...btns));
        }
        return rows;
    };

    const first = pick(PAIRS);
    const msg = await interaction.reply({
        embeds: [emb('🔍 اكشف', '3 جولات! اضغط على الإيموجي **المختلف** بأسرع وقت (8 ثواني).')],
        components: grid(first[0], first[1], rand(16), true, -1),
        fetchReply: true
    });
    await sleep(2500);

    let score = 0;
    for (let r = 1; r <= 3; r++) {
        let [a, b] = pick(PAIRS);
        if (rand(2)) [a, b] = [b, a];
        const oddIdx = rand(16);
        await interaction.editReply({ embeds: [emb('🔍 اكشف', `جولة ${r}/3 — وين المختلف؟ 👀`)], components: grid(a, b, oddIdx, false, -1) });
        let clicked = -1;
        try {
            const i = await msg.awaitMessageComponent({
                componentType: BTN, filter: x => x.user.id === interaction.user.id, time: 8000
            });
            clicked = Number(i.customId.split('_')[2]);
            await i.deferUpdate().catch(() => {});
        } catch (e) { /* انتهى الوقت */ }

        const ok = clicked === oddIdx;
        if (ok) score++;
        await interaction.editReply({
            embeds: [emb('🔍 اكشف', ok ? `جولة ${r}/3 — ✅ صح!` : `جولة ${r}/3 — ${clicked === -1 ? '⏰ انتهى الوقت' : '❌ غلط'}`)],
            components: grid(a, b, oddIdx, true, clicked)
        });
        await sleep(1800);
    }
    await interaction.editReply({ embeds: [emb('🔍 اكشف — النتيجة', `🏁 ${interaction.user}: **${score}/3**`)], components: [] });
}

// ═════════════════════════════ ربط الألعاب بالأوامر ═════════════════════════════

const SERVER = {
    'روليت': roulette,
    'xo': i => xo(i, false),
    'مافيا': mafia,
    'كراسي': chairs,
    'حجرة': rps,
    'نرد': dice,
    'عجلة': wheel,
    'hotxo': i => xo(i, true),
    'غميضة': hideSeek,
    'ريبلكا': replica,
    'خمن': guess
};

const SOLO = {
    'زر': buttonGame,

    'اسرع': i => soloText(i, '⚡ اسرع', () => {
        const p = pick(PHRASES);
        return { prompt: `اكتب العبارة بأسرع وقت:\n\n**${p}**`, answer: p, check: c => norm(c) === norm(p) };
    }),

    'فكك': i => soloText(i, '🔨 فكك', () => {
        const w = pick(WORDS);
        const letters = [...w];
        return {
            prompt: `فكك الكلمة إلى حروف مفصولة بمسافات:\n\n**${w}**`,
            answer: letters.join(' '),
            check: c => {
                const t = c.trim().split(/\s+/);
                return t.length === letters.length && t.every(x => [...x].length === 1) && norm(t.join('')) === norm(w);
            }
        };
    }),

    'ادمج': i => soloText(i, '🧩 ادمج', () => {
        const w = pick(WORDS);
        return { prompt: `ادمج الحروف لتكوين كلمة:\n\n**${[...w].join(' ')}**`, answer: w, check: c => norm(c) === norm(w) };
    }),

    'اعلام': i => soloText(i, '🏳️ اعلام', () => {
        const [flag, names] = pick(FLAGS);
        return { prompt: `وش اسم هذي الدولة؟\n\n# ${flag}`, answer: names[0], check: c => names.some(n => norm(n) === norm(c)) };
    }),

    'اعكس': i => soloText(i, '🔁 اعكس', () => {
        const w = pick(WORDS);
        const rev = [...w].reverse().join('');
        return { prompt: `اكتب الكلمة بالعكس (من آخر حرف لأول حرف):\n\n**${w}**`, answer: rev, check: c => norm(c) === norm(rev) };
    }),

    'حرف': i => soloText(i, '🔤 حرف', () => {
        const w = pick(WORDS);
        const letters = [...w];
        const idx = rand(letters.length);
        const shown = letters.map((l, k) => (k === idx ? '❓' : l)).join('');
        return { prompt: `وش الحرف الناقص؟\n\n**${shown}**`, answer: letters[idx], check: c => norm(c) === norm(letters[idx]) };
    }),

    'صحح': i => soloText(i, '✏️ صحح', () => {
        const [wrong, right] = pick(FIXES);
        return { prompt: `اكتب الصياغة الصحيحة:\n\n**${wrong}**`, answer: right, check: c => c.trim().replace(/\s+/g, ' ') === right };
    }),

    'ترتيب': i => soloText(i, '🔀 ترتيب', () => {
        const w = pick(WORDS);
        let s = w;
        for (let t = 0; t < 10 && s === w; t++) s = shuffle([...w]).join('');
        return { prompt: `رتب الحروف لتكوين كلمة:\n\n**${[...s].join(' ')}**`, answer: w, check: c => norm(c) === norm(w) };
    }),

    'الوان': i => soloText(i, '🎨 الوان', () => {
        const [e, names] = pick(COLORS);
        return { prompt: `وش اسم هذا اللون؟\n\n# ${e}`, answer: names[0], check: c => names.some(n => norm(n) === norm(c)) };
    }),

    'ايموجي': i => soloText(i, '😀 ايموجي', () => {
        const [e, names] = pick(EMOJIS);
        return { prompt: `وش هذا؟\n\n# ${e}`, answer: names[0], check: c => names.some(n => norm(n) === norm(c)) };
    }),

    'اكشف': oddGame
};

// ═════════════════════════════ أوامر البادئة (!) ═════════════════════════════

const SERVER_LIST = [
    ['روليت', 'طرد عشوائي لين يبقى فائز'],
    ['xo', 'إكس أو ضد لاعب'],
    ['مافيا', 'مافيا من 4 إلى 12 لاعب'],
    ['كراسي', 'الكراسي الموسيقية'],
    ['حجرة', 'حجرة ورقة مقص'],
    ['نرد', 'أعلى مجموع نرد يفوز'],
    ['عجلة', 'عجلة الحظ'],
    ['hotxo', 'إكس أو والعلامات القديمة تختفي'],
    ['غميضة', 'واحد يختبئ والباقي يدوّرون'],
    ['ريبلكا', 'احفظ التسلسل وأعد كتابته'],
    ['خمن', 'خمن الرقم من 1 إلى 100']
];

const SOLO_LIST = [
    ['زر', 'اضغط الزر بأسرع وقت'],
    ['اسرع', 'اكتب العبارة بأسرع وقت'],
    ['فكك', 'فكك الكلمة لحروف'],
    ['ادمج', 'ادمج الحروف بكلمة'],
    ['اعلام', 'خمن الدولة من علمها'],
    ['اعكس', 'اكتب الكلمة بالعكس'],
    ['حرف', 'اكتشف الحرف الناقص'],
    ['صحح', 'صحح الخطأ الإملائي'],
    ['ترتيب', 'رتب الحروف المبعثرة'],
    ['الوان', 'اكتب اسم اللون'],
    ['ايموجي', 'خمن اسم الإيموجي'],
    ['اكشف', 'اكتشف الإيموجي المختلف']
];

// اسم اللعبة (بعد التوحيد) -> بياناتها
const LOOKUP = new Map();
for (const [name, fn] of Object.entries(SERVER)) LOOKUP.set(norm(name), { name, fn, type: 'server' });
for (const [name, fn] of Object.entries(SOLO)) LOOKUP.set(norm(name), { name, fn, type: 'solo' });

function listEmbed() {
    const fmt = list => list.map(([n, d]) => `\`-\` **${PREFIX}${n}** — ${d}`).join('\n');
    return new EmbedBuilder()
        .setColor(COLOR)
        .setTitle('🎮 قائمة الألعاب')
        .setDescription('اكتب علامة التعجب مع اسم اللعبة، مثال: `!xo` أو `!روليت`')
        .addFields(
            { name: '👥 ألعاب السيرفر', value: fmt(SERVER_LIST) },
            { name: '🧍 ألعاب فردية', value: fmt(SOLO_LIST) }
        );
}

// يحوّل الرسالة لكائن يشبه الـ interaction عشان نستخدم نفس كود الألعاب
function wrap(message) {
    let first = null;
    const clean = opts => {
        const o = typeof opts === 'string' ? { content: opts } : { ...opts };
        delete o.fetchReply;
        delete o.ephemeral;
        return o;
    };
    return {
        user: message.author,
        channel: message.channel,
        channelId: message.channelId,
        guild: message.guild,
        deferred: false,
        replied: false,
        async reply(opts) { first = await message.channel.send(clean(opts)); return first; },
        async editReply(opts) { return first.edit(clean(opts)); },
        async followUp(opts) { return message.channel.send(clean(opts)); }
    };
}

const active = new Set();

// يرجع true إذا الرسالة كانت أمر ألعاب (عشان index يوقف باقي المعالجة)
async function handleMessage(message) {
    if (message.author.bot || !message.guild) return false;
    const content = message.content.trim();
    if (!content.startsWith(PREFIX)) return false;

    const word = norm(content.slice(PREFIX.length).split(/\s+/)[0] || '');
    if (!word) return false;

    if (word === 'العاب' || word === 'الالعاب') {
        await message.channel.send({ embeds: [listEmbed()] }).catch(() => {});
        return true;
    }

    const game = LOOKUP.get(word);
    if (!game) return false;

    const key = game.type === 'server' ? `ch:${message.channelId}` : `u:${message.author.id}`;
    if (active.has(key)) {
        await message.reply({
            content: game.type === 'server' ? '⚠️ | فيه لعبة شغالة بهالروم، انتظر تخلص.' : '⚠️ | عندك لعبة شغالة، كمّلها أول.',
            allowedMentions: { repliedUser: false }
        }).catch(() => {});
        return true;
    }

    active.add(key);
    try {
        await game.fn(wrap(message));
    } catch (e) {
        console.error(`خطأ في لعبة ${game.name}:`, e);
        await message.channel.send('❌ | صار خطأ أثناء اللعبة.').catch(() => {});
    } finally {
        active.delete(key);
    }
    return true;
}

module.exports = { handleMessage };
