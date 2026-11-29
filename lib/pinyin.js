// Pinyin for a line of Chinese subtitle text.
//
// pinyin-pro does the base work: it splits the line into dictionary words and looks up each
// word's reading, so 银行 is "yín háng" and 不行 is "bù xíng". This file adds what a plain
// dictionary lookup gets wrong in spoken dialogue:
//   - a larger word dictionary, which carries neutral tones (péng you, not péng yǒu)
//   - traditional characters are read through their simplified forms, so words still match
//   - spoken readings (谁 is shéi), a list of dialogue words the dictionary reads formally
//   - grammar particles, which depend on the words around them (得, 地, 还, 教)
//   - 儿 joined to the syllable before it (nǎr, not nǎ ér)
//   - each word written as one unit (péngyou), the way pinyin is normally written
import { segment, addDict, customPinyin } from 'pinyin-pro';
import Modern from '@pinyin-pro/data/modern';
import Traditional from '@pinyin-pro/data/traditional';

addDict(Modern);

// Words the dictionaries read in their formal or wrong-for-dialogue way. Written as spoken.
const WORDS = `
东西 dōng xi|告诉 gào su|地方 dì fang|时候 shí hou|先生 xiān sheng|明白 míng bai|意思 yì si|关系 guān xi|没关系 méi guān xi
对不起 duì bu qǐ|谢谢 xiè xie|朋友 péng you|喜欢 xǐ huan|认识 rèn shi|知道 zhī dào|漂亮 piào liang|便宜 pián yi|师父 shī fu|师傅 shī fu
功夫 gōng fu|工夫 gōng fu|大夫 dài fu|丈夫 zhàng fu|答应 dā ying|清楚 qīng chu|事情 shì qing|消息 xiāo xi|休息 xiū xi|衣服 yī fu
舒服 shū fu|眼睛 yǎn jing|耳朵 ěr duo|头发 tóu fa|脑袋 nǎo dai|嘴巴 zuǐ ba|尾巴 wěi ba|力气 lì qi|脾气 pí qi|客气 kè qi
运气 yùn qi|小气 xiǎo qi|福气 fú qi|麻烦 má fan|热闹 rè nao|厉害 lì hai|暖和 nuǎn huo|凉快 liáng kuai|聪明 cōng ming|糊涂 hú tu
窗户 chuāng hu|钥匙 yào shi|石头 shí tou|木头 mù tou|骨头 gǔ tou|拳头 quán tou|馒头 mán tou|舌头 shé tou|里头 lǐ tou|外头 wài tou
上头 shàng tou|后头 hòu tou|前头 qián tou|怎么 zěn me|什么 shén me|这么 zhè me|那么 nà me|多么 duō me|为什么 wèi shén me
我们 wǒ men|你们 nǐ men|他们 tā men|她们 tā men|它们 tā men|咱们 zán men|人们 rén men|孩子们 hái zi men|朋友们 péng you men
学生 xué sheng|医生 yī shēng|晚上 wǎn shang|早上 zǎo shang|身上 shēn shang|脸上 liǎn shang|地上 dì shang|路上 lù shang
故事 gù shi|本事 běn shi|心思 xīn si|部分 bù fen|名字 míng zi|记得 jì de|觉得 jué de|认得 rèn de|晓得 xiǎo de|懂得 dǒng de
显得 xiǎn de|舍得 shě de|免得 miǎn de|省得 shěng de|值得 zhí de|来得及 lái de jí|来不及 lái bu jí|了不起 liǎo bu qǐ
差不多 chà bu duō|受不了 shòu bu liǎo|不得了 bù dé liǎo|不得不 bù dé bù|总得 zǒng děi|还得 hái děi|就得 jiù děi|也得 yě děi
都得 dōu děi|必须得 bì xū děi|可得 kě děi|真得 zhēn děi|还是 hái shi|可是 kě shì|但是 dàn shì|要是 yào shi|就是 jiù shì
于是 yú shì|或是 huò shì|算是 suàn shì|倒是 dào shi|似的 shì de|是的 shì de|有的 yǒu de|别的 bié de|真的 zhēn de|目的 mù dì
的确 dí què|出来 chū lái|进来 jìn lái|回来 huí lái|起来 qǐ lái|过来 guò lái|下来 xià lái|上来 shàng lái|出去 chū qù|回去 huí qù
进去 jìn qù|下去 xià qù|上去 shàng qù|过去 guò qù|起床 qǐ chuáng|看见 kàn jiàn|听见 tīng jiàn|再见 zài jiàn
还给 huán gěi|还钱 huán qián|还债 huán zhài|还手 huán shǒu|还击 huán jī|还清 huán qīng|归还 guī huán|偿还 cháng huán|奉还 fèng huán
倒水 dào shuǐ|倒茶 dào chá|倒酒 dào jiǔ|倒车 dào chē|倒不如 dào bù rú|倒数 dào shǔ|有空 yǒu kòng|没空 méi kòng|空闲 kòng xián
教书 jiāo shū|教给 jiāo gěi|教会 jiāo huì|教教 jiāo jiao|睡觉 shuì jiào|午觉 wǔ jiào|睡着 shuì zháo|着急 zháo jí|着火 zháo huǒ
着凉 zháo liáng|找着 zhǎo zháo|猜着 cāi zháo|用不着 yòng bu zháo|犯不着 fàn bu zháo|怪不得 guài bu de|舍不得 shě bu de
恨不得 hèn bu de|巴不得 bā bu de|顾不得 gù bu de|由不得 yóu bu de|了不得 liǎo bu dé|长大 zhǎng dà|长得 zhǎng de|长老 zhǎng lǎo
成长 chéng zhǎng|生长 shēng zhǎng|队长 duì zhǎng|家长 jiā zhǎng|村长 cūn zhǎng|师长 shī zhǎng|船长 chuán zhǎng|长官 zhǎng guān
重来 chóng lái|重做 chóng zuò|重新 chóng xīn|重复 chóng fù|重逢 chóng féng|打中 dǎ zhòng|击中 jī zhòng|命中 mìng zhòng
中毒 zhòng dú|中计 zhòng jì|中奖 zhòng jiǎng|看中 kàn zhòng|当做 dàng zuò|当作 dàng zuò|当成 dàng chéng|上当 shàng dàng
投降 tóu xiáng|勉强 miǎn qiǎng|倔强 jué jiàng|可恶 kě wù|恶心 ě xin|厌恶 yàn wù|挑战 tiǎo zhàn|挑衅 tiǎo xìn|看守 kān shǒu
看管 kān guǎn|看门 kān mén|爱好 ài hào|好奇 hào qí|好客 hào kè|好学 hào xué|好胜 hào shèng|要求 yāo qiú|要挟 yāo xié
处理 chǔ lǐ|相处 xiāng chǔ|处罚 chǔ fá|处置 chǔ zhì|好处 hǎo chu|坏处 huài chu|到处 dào chù|模样 mú yàng|结实 jiē shi
为了 wèi le|因为 yīn wèi|为何 wèi hé|为啥 wèi shá|以为 yǐ wéi|认为 rèn wéi|成为 chéng wéi|作为 zuò wéi|为难 wéi nán|行为 xíng wéi
数数 shǔ shù|数一数 shǔ yi shǔ|看一看 kàn yi kàn|试一试 shì yi shì|想一想 xiǎng yi xiǎng|等一等 děng yi děng|听一听 tīng yi tīng
一会儿 yí huìr|一下子 yí xià zi|大王 dài wang|弟弟 dì di|哥哥 gē ge|姐姐 jiě jie|妹妹 mèi mei|爸爸 bà ba|妈妈 mā ma
爷爷 yé ye|奶奶 nǎi nai|叔叔 shū shu|伯伯 bó bo|舅舅 jiù jiu|姑姑 gū gu|婆婆 pó po|公公 gōng gong|太太 tài tai|宝宝 bǎo bao
娃娃 wá wa|星星 xīng xing|姥姥 lǎo lao|看看 kàn kan|试试 shì shi|想想 xiǎng xiang|听听 tīng ting|说说 shuō shuo|等等 děng deng
走走 zǒu zou|坐坐 zuò zuo|尝尝 cháng chang|问问 wèn wen|找找 zhǎo zhao|玩玩 wán wan|聊聊 liáo liao|瞧瞧 qiáo qiao|歇歇 xiē xie
一行人 yì xíng rén|干嘛 gàn má|干吗 gàn má|罢了 bà le|算了 suàn le|对了 duì le|完了 wán le|认真地 rèn zhēn de|慢慢地 màn màn de|轻轻地 qīng qīng de|好好地 hǎo hǎo de|静静地 jìng jìng de|默默地 mò mò de|悄悄地 qiāo qiāo de|偷偷地 tōu tōu de|渐渐地 jiàn jiàn de|狠狠地 hěn hěn de|高兴地 gāo xìng de|开心地 kāi xīn de|仔细地 zǐ xì de|努力地 nǔ lì de|安静地 ān jìng de|小心地 xiǎo xīn de|不停地 bù tíng de|深深地 shēn shēn de|突然地 tū rán de|轻松地 qīng sōng de|快乐地 kuài lè de|勇敢地 yǒng gǎn de|生气地 shēng qì de|紧紧地 jǐn jǐn de|远远地 yuǎn yuǎn de|不断地 bú duàn de|拼命地 pīn mìng de|尽情地 jìn qíng de|安全地 ān quán de|简单地 jiǎn dān de|大声地 dà shēng de|小声地 xiǎo shēng de|飞快地 fēi kuài de
笑笑 xiào xiao|猜猜 cāi cai|讲讲 jiǎng jiang|谈谈 tán tan|帮帮 bāng bang|让让 ràng rang|求求 qiú qiu|抱抱 bào bao|亲亲 qīn qin
`;
customPinyin(Object.fromEntries(WORDS.trim().split(/[|\n]/).filter(Boolean).map((w) => { const i = w.indexOf(' '); return [w.slice(0, i), w.slice(i + 1)]; })));

// Traditional characters whose simplified form merges two words with different readings.
const TRADITIONAL_READING = { 乾: 'gān', 幹: 'gàn', 隻: 'zhī', 髮: 'fà', 麼: 'me', 誰: 'shéi', 甚: 'shén' };
// Characters the dictionary reads wrongly whatever the context.
const CHARS = { 妳: 'nǐ', 牠: 'tā', 祂: 'tā' };
// The usual spoken reading of a character that stands alone, where the dictionary default is a rarer one.
const ALONE = { 应: 'yīng', 啦: 'la', 唉: 'āi', 喔: 'ō', 切: 'qiē', 钻: 'zuān', 划: 'huá', 夹: 'jiā' };
const COUNTED = new Set('一二两三四五六七八九十百千万几每这那哪半数双'.split(''));
const DRY = new Set('很太好真晒擦吹烘风弄喝吃抹烤变又'.split(''));
// 著 is the traditional form of 着, except in these words where it is zhù.
const ZHU_WORDS = /著[名作称述书者]|[显名巨编土论原专译合卓昭]著/;
const HAN = /[㐀-鿿]/;
const SUBJECT = new Set('我你您他她它咱们谁人家也都就还总可又才真只该非'.split(''));
const NOT_AFTER_DEI = new Set('了到过着的很不太多好出知意罪以分手'.split(''));
const DEI_AT_START = new Set('走去快赶先把想找等回让说看做要靠有给跟用学问'.split(''));
const NOT_AFTER_DE = new Set('上下里是有很的了方面球区点图址位板铁震狱名带道主盘步理形势'.split(''));
const NOT_BEFORE_DE = new Set('块片个这那的此当本该外内各两三土大天陆基领阵营'.split(''));
const HUAN_OBJECT = new Set('钱命的一清自公东书个'.split(''));
// Words where 儿 is its own syllable. Everywhere else after another character it is the "r" ending.
const ER_WORDS = /儿[子童女媳孙歌科戏时郎]|[女婴幼孤健少胎男宠孩小患弃妻]儿|[生运血]儿/;

function simplify(chars) {
  const isTraditional = chars.some((ch) => Traditional[ch]);
  return chars.map((ch, i) => {
    if (ch === '著' && isTraditional && !ZHU_WORDS.test(chars.slice(Math.max(0, i - 1), i + 2).join(''))) return '着';
    return Traditional[ch] || ch;
  });
}

// Whether a text is written in Traditional characters: a fair share of them have a Simplified form.
export function isTraditional(text) {
  let han = 0, traditional = 0;
  for (const ch of text) {
    if (!HAN.test(ch)) continue;
    han++;
    if (Traditional[ch]) traditional++;
  }
  return han > 0 && traditional / han > 0.05;
}

// Traditional text in Simplified characters. Text that is already Simplified is unchanged.
export const toSimplified = (text) => simplify([...text]).join('');

// Entries in the word list that are two words, so they are written apart: zǒng děi, dào shuǐ.
const PHRASES = new Set('总得 还得 就得 也得 都得 必须得 可得 真得 还给 还钱 还债 还清 倒水 倒茶 倒酒 有空 没空 教给 找着 猜着 数数 罢了 算了 对了 完了 一行人'.split(' '));
const PARTICLES = new Set(['de', 'le', 'zhe', 'guo', 'ma', 'ne', 'ba', 'a']);
const STARTS_WITH_VOWEL = /^[aoeāáǎàōóǒòēéěè]/;
// Syllables of one word are written together, with an apostrophe where a vowel would run on: xī'ān.
const joinWord = (syllables) => syllables.reduce((word, py) => word + (word && STARTS_WITH_VOWEL.test(py) ? "'" : '') + py, '');

export function toPinyin(line) {
  // Read traditional characters through their simplified forms so that word lookups match.
  const chars = [...line];
  const isTraditional = chars.some((ch) => Traditional[ch]);
  const simplified = simplify(chars);
  const words = segment(simplified.join(''), { format: 2, toneType: 'symbol' });

  // One entry per character: { ch, py, w } where w is the index of the word it belongs to.
  const out = [];
  words.forEach((word, w) => word.forEach((s) => out.push({ ch: s.origin, py: s.result, w, single: word.length === 1 })));
  if (out.length !== chars.length) return out.filter((s) => HAN.test(s.ch)).map((s) => s.py).join(' ');

  const at = (i) => out[i]?.ch;
  const han = (i) => HAN.test(at(i) || '');
  out.forEach((s, i) => {
    const original = chars[i];
    if (TRADITIONAL_READING[original] && (s.single || original === '誰')) s.py = TRADITIONAL_READING[original];
    if (s.ch === '谁') s.py = 'shéi';
    if (CHARS[original]) s.py = CHARS[original];
    // A run of 不 is someone saying "no, no, no".
    if (s.ch === '不' && (at(i - 1) === '不' || at(i + 1) === '不') && at(i + 1) !== '是') s.py = 'bù';
    if (!s.single) return;
    if (s.ch === '得') {
      const next = at(i + 1), prev = at(i - 1);
      const must = han(i + 1) && !NOT_AFTER_DEI.has(next) && (han(i - 1) ? SUBJECT.has(prev) : DEI_AT_START.has(next));
      // "must" before a verb, the neutral link after a verb or adjective, "obtain" otherwise.
      const obtain = SUBJECT.has(prev) && '了到过'.includes(next || '-');
      s.py = must ? 'děi' : han(i - 1) && prev !== '不' && !obtain ? 'de' : 'dé';
    }
    if (s.ch === '地' && han(i + 1) && han(i - 1) && !NOT_AFTER_DE.has(at(i + 1)) && !NOT_BEFORE_DE.has(at(i - 1))) {
      // After a two-character word or a doubled character it turns that into an adverb: 慢慢地走.
      const afterWord = out[i - 1] && !out[i - 1].single;
      const afterDouble = at(i - 1) === at(i - 2);
      if (afterWord || afterDouble) s.py = 'de';
    }
    if (s.ch === '教') s.py = 'jiāo';
    if (ALONE[s.ch]) s.py = ALONE[s.ch];
    // 只 counts animals and single things after a number (zhī). Otherwise it means "only" (zhǐ).
    // Traditional text writes the counting word as 隻, so 只 there is always "only".
    if (s.ch === '只') s.py = original === '隻' || (!isTraditional && COUNTED.has(at(i - 1))) ? 'zhī' : 'zhǐ';
    // 了 ends an action (le), but after 不 or 得 it means "able to" (liǎo): 受不了.
    if (s.ch === '了') s.py = at(i - 1) === '不' || (at(i - 1) === '得' && out[i - 1].py === 'de') ? 'liǎo' : 'le';
    // 干 alone is "to do" (gàn) unless it follows a word that makes it "dry" (gān).
    if (s.ch === '干' && original !== '乾' && original !== '幹') s.py = DRY.has(at(i - 1)) ? 'gān' : 'gàn';
    if (s.ch === '还' && '我你他她'.includes(at(i + 1) || '-') && (!han(i + 2) || HUAN_OBJECT.has(at(i + 2))) && !SUBJECT.has(at(i - 1))) s.py = 'huán';
  });

  // 儿 as an ending joins the syllable before it.
  const text = simplified.join('');
  for (let i = 1; i < out.length; i++) {
    if (out[i].ch !== '儿' || !han(i - 1) || ER_WORDS.test(text.slice(Math.max(0, i - 1), i + 2))) continue;
    out[i - 1].py += 'r';
    out[i].py = '';
  }

  // Write each word as one unit, as pinyin is normally written: péngyou, not péng you.
  const tokens = [];
  for (let i = 0; i < out.length; ) {
    let j = i;
    while (j < out.length && out[j].w === out[i].w) j++;
    const group = out.slice(i, j).filter((s) => HAN.test(s.ch));
    const said = group.filter((s) => s.py).map((s) => s.py);
    const text = group.map((s) => s.ch).join('');
    i = j;
    if (!said.length) continue;
    if (PHRASES.has(text)) tokens.push(...said);
    // Four-character sayings read more easily in pairs.
    else if (said.length >= 4) for (let k = 0; k < said.length; k += 2) tokens.push(joinWord(said.slice(k, k + 2)));
    // A grammar particle at the end of a longer entry is its own word: rènzhēn de.
    else if (said.length >= 3 && PARTICLES.has(said.at(-1))) tokens.push(joinWord(said.slice(0, -1)), said.at(-1));
    else tokens.push(joinWord(said));
  }
  return tokens.join(' ');
}
