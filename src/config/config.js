// ============================================================
//  Master Config — no Firebase, no login, no payments.
//  Everything here is optional: the bot starts with zero env vars.
// ============================================================

'use strict';

require('dotenv').config();

// ─── OPTIONAL API KEY WARNINGS ───────────────────────────
const OPTIONAL_KEYS = [
  { key: 'RAPIDAPI_KEY',    commands: '.ytmp3 .ytmp4 .fb .ig .tiktok2 .weather2 .song (+ .tiktok backup)' },
  { key: 'OMDB_API_KEY',    commands: '.movie' },
  { key: 'OPENWEATHER_KEY', commands: '.weather3' },
];
OPTIONAL_KEYS.forEach(({ key, commands }) => {
  if (!process.env[key]) {
    console.warn(`[CONFIG WARN] ⚠️  ${key} is not set — ${commands} command will not work.`);
  }
});

const config = {
  env:  process.env.NODE_ENV || 'production',
  port: parseInt(process.env.PORT, 10) || 3000,

  owner: {
    name:   process.env.OWNER_NAME   || 'Team313',
    number: (process.env.OWNER_NUMBER || '923494807155').replace(/\D/g, ''),   // 03494807155 -> 923494807155
    backup: (process.env.OWNER_BACKUP || '').replace(/\D/g, ''),
    groupLink: process.env.GROUP_LINK || 'https://chat.whatsapp.com/Gsqu5syeLIn6DPSwUmSswt?s=cl&p=a&iam=2',
  },

  bot: {
    name:              process.env.BOT_NAME   || '𝐓𝐄𝐀𝐌 𝟑𝟏𝟑 𝐁𝐎𝐓',
    prefix:            process.env.BOT_PREFIX || '.',
    version:           '4.3.0',
    maxSessions:       parseInt(process.env.MAX_SESSIONS, 10) || 20,
    reconnectDelay:    5000,
    keepAliveInterval: 25000,
    connectTimeout:    60000,
  },

  apis: {
    // ─── RapidAPI Master Key ─────────────────────────────
    rapidApiKey:  process.env.RAPIDAPI_KEY,

    // ─── YouTube MP3 ─────────────────────────────────────
    youtubeMP3Host: 'youtube-mp3-audio-video-downloader.p.rapidapi.com',

    // ─── YouTube MP4 (NEW) ───────────────────────────────
    youtubeMP4Host: 'youtube-video-fast-downloader-24-7.p.rapidapi.com',

    // ─── Facebook (NEW) ──────────────────────────────────
    facebookHost: 'facebook-media-downloader1.p.rapidapi.com',

    // ─── Instagram (NEW) ─────────────────────────────────
    instagramHost: 'instagram-downloader-download-instagram-stories-videos4.p.rapidapi.com',

    // ─── TikTok Primary (no key) ─────────────────────────
    tiktokPrimary: 'https://www.tikwm.com/api/',

    // ─── TikTok2 Backup RapidAPI (NEW) ───────────────────
    tiktok2Host: 'tiktok-api23.p.rapidapi.com',

    // ─── TikTok No-Watermark RapidAPI (yi005) — .tiktok backup ──
    // Host ko RapidAPI ke Code Snippet (x-rapidapi-host) se confirm karke
    // Railway Variable TIKTOK_RAPID_HOST mein daal sakte hain.
    tiktokNoWmHost: process.env.TIKTOK_RAPID_HOST || 'tiktok-video-no-watermark2.p.rapidapi.com',

    // ─── Weather Primary (no key — wttr.in) ──────────────
    weather: 'https://wttr.in',

    // ─── Weather2 RapidAPI Weatherbit (NEW) ──────────────
    weatherRapidHost: 'weatherbit-v1-mashape.p.rapidapi.com',

    // ─── Weather3 OpenWeather (needs OPENWEATHER_KEY) ────
    openWeatherKey: process.env.OPENWEATHER_KEY,

    // ─── OMDB Movie (NEW) ────────────────────────────────
    omdbApiKey: process.env.OMDB_API_KEY,

    // ─── Hadith (No Key — Free API) ──────────────────────
    hadith: 'https://api.hadith.gading.dev',

    // ─── Islamic APIs (No Key) ───────────────────────────
    quran:  'https://api.alquran.cloud/v1',
    prayer: 'https://api.aladhan.com/v1/timingsByCity',
    dua:    'https://raw.githubusercontent.com/nawajalqari/duaa-api/main/duaa.json',

    // ─── General APIs (No Key) ───────────────────────────
    news:       'https://rss2json.com/api.json?rss_url=https://feeds.bbci.co.uk/news/rss.xml',
    translate:  'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=',
    urlShorten: 'https://tinyurl.com/api-create.php?url=',
    crypto:     'https://api.coingecko.com/api/v3/simple/price',
    currency:   'https://api.exchangerate-api.com/v4/latest/',
    wikipedia:  'https://en.wikipedia.org/api/rest_v1/page/summary/',
    dictionary: 'https://api.dictionaryapi.dev/api/v2/entries/en/',
    simDb:      'https://ammar-sim-database-api-786.vercel.app/api/database?number=',
    tts:        'https://translate.google.com/translate_tts?ie=UTF-8&tl=en&client=tw-ob&q=',

    timeout: 15000,
  },

  reactEmojis: ['❤️','🔥','😍','👏','🎉','💯','⚡','🌟','💪','👌','😂','🥰','🤩','🙌','✨','💥','🎊','🏆','💎','🚀','😎','🤣','💀','👀','🫶','🥳','😘','🫡','🤙','💫'],

  reactKeywords: {
    sad:   { words: ['sad','cry','broken','crying'],                              emoji: '😢' },
    happy: { words: ['happy','congrats','birthday','celebrate','congratulation'], emoji: '🎉' },
    love:  { words: ['love','heart','lovely'],                                    emoji: '❤️' },
    funny: { words: ['lol','haha','funny','joke','laugh'],                        emoji: '😂' },
    angry: { words: ['angry','mad','furious'],                                    emoji: '😡' },
    wow:   { words: ['wow','amazing','incredible','unbelievable'],                emoji: '🤩' },
    food:  { words: ['food','pizza','hungry','eat','burger'],                     emoji: '😋' },
    fire:  { words: ['fire','lit','beast','hot'],                                 emoji: '🔥' },
    win:   { words: ['win','champ','legend','victory'],                           emoji: '🏆' },
  },

  rateLimit: {
    general: { windowMs: 60 * 1000,      max: 30, message: { error: 'Too many requests. Please slow down.' } },
    pairing: { windowMs: 10 * 60 * 1000, max: 5,  message: { error: 'Too many pairing attempts. Try again in 10 minutes.' } },
  },

};

module.exports = config;

// ─── EXTENDED CONFIG ─────────────────────────────────────

config.botMode = 'public';

config.features = {
  autoReact:   process.env.AUTO_REACT    !== 'false',
  autoReply:   process.env.AUTO_REPLY    !== 'false',
  autoRead:    process.env.AUTO_READ     !== 'false',
  antiDelete:  process.env.ANTI_DELETE   !== 'false',
  welcomeMsg:  process.env.WELCOME_MSG   !== 'false',
  goodbyeMsg:  process.env.GOODBYE_MSG   !== 'false',
  antiSpam:    process.env.ANTI_SPAM     !== 'false',
  antiLink:    process.env.ANTI_LINK     === 'true',
  antiBot:     process.env.ANTI_BOT      !== 'false',
  antiBadWord: process.env.ANTI_BAD_WORD === 'true',
  autoStatus:  false,
  chatbot:     process.env.CHATBOT       === 'true',
  tts:         process.env.TTS           !== 'false',
  viewOnce:    process.env.VIEW_ONCE     !== 'false',
  antiDelete2: process.env.ANTI_DELETE2  !== 'false',
};

// Per-session chatbot state (in-memory)
config.chatbotSessions = new Map();

config.chatbot = {
  enabled: false,
  smartReplies: {
    greetings:  { words: ['hi','hello','hey','salam','assalam','aoa'],          reply: '👋 𝑯𝒆𝒍𝒍𝒐! 𝑯𝒐𝒘 𝒄𝒂𝒏 𝑰 𝒉𝒆𝒍𝒑 𝒚𝒐𝒖 𝒕𝒐𝒅𝒂𝒚? 😊' },
    howAreYou:  { words: ['how are you','kya haal','kaisa','kaise ho'],         reply: '😊 𝑰 𝒂𝒎 𝒅𝒐𝒊𝒏𝒈 𝒈𝒓𝒆𝒂𝒕! 𝑻𝒉𝒂𝒏𝒌𝒔 𝒇𝒐𝒓 𝒂𝒔𝒌𝒊𝒏𝒈 🌟' },
    thanks:     { words: ['thanks','thank you','shukriya','jazakallah'],        reply: '🙏 𝑾𝒆𝒍𝒄𝒐𝒎𝒆! 𝑨𝒍𝒘𝒂𝒚𝒔 𝒉𝒆𝒓𝒆 𝒇𝒐𝒓 𝒚𝒐𝒖 ❤️' },
    bye:        { words: ['bye','goodbye','khuda hafiz','allah hafiz'],         reply: '👋 𝑮𝒐𝒐𝒅𝒃𝒚𝒆! 𝑻𝒂𝒌𝒆 𝒄𝒂𝒓𝒆 😊' },
    love:       { words: ['i love you','love you','pyar'],                      reply: '😊 𝑻𝒉𝒂𝒏𝒌𝒔! 𝑺𝒑𝒓𝒆𝒂𝒅 𝒍𝒐𝒗𝒆 ❤️' },
    bored:      { words: ['bored','bore','kuch nahi'],                          reply: '🎮 𝑻𝒓𝒚 .𝒋𝒐𝒌𝒆 .𝒓𝒊𝒅𝒅𝒍𝒆 .𝒕𝒓𝒊𝒗𝒊𝒂 𝒕𝒐 𝒉𝒂𝒗𝒆 𝒇𝒖𝒏! 😄' },
    help:       { words: ['help','madad','kya kar'],                            reply: '📋 𝑻𝒚𝒑𝒆 .𝒎𝒆𝒏𝒖 𝒕𝒐 𝒔𝒆𝒆 𝒂𝒍𝒍 𝒄𝒐𝒎𝒎𝒂𝒏𝒅𝒔! ⚡' },
    name:       { words: ['your name','tera naam','aap ka naam','who are you'], reply: '🤖 𝑰 𝒂𝒎 𝑺𝑨𝑯𝑰𝑳 𝟖𝟎𝟒 𝑩𝑶𝑻! 👑' },
    age:        { words: ['your age','teri umar','kitne saal'],                 reply: '😄 𝑰 𝒂𝒎 𝒂𝒍𝒘𝒂𝒚𝒔 𝒚𝒐𝒖𝒏𝒈! 𝑩𝒐𝒕𝒔 𝒅𝒐𝒏𝒕 𝒂𝒈𝒆 😂' },
    good:       { words: ['good','great','nice','mast','zabardast'],            reply: '🔥 𝑨𝒘𝒆𝒔𝒐𝒎𝒆! 𝑲𝒆𝒆𝒑 𝒊𝒕 𝒖𝒑! 💪' },
  },
};

config.spam = {
  maxMessages: 10,
  timeWindow:  10000,
  warnBefore:  7,
};

