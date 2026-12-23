// index.js - POUNDZ-XD v1
// Made by Dev Poundz - 263776196948
// Normal form - you can read every line, nothing hidden

require('dotenv').config();
const fs = require('fs');
const path = require('path');
process.chdir(__dirname);

const pino = require('pino');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  Browsers
} = require('@whiskeysockets/baileys');

// ================= LOAD PLUGINS =================
let mainHandler = null;
let chatbotHandler = null;

try {
  mainHandler = require('./plugins/main');
  console.log('[POUNDZ-XD] Loaded plugins/main.js');
} catch (err) {
  console.log('[POUNDZ-XD] main.js failed:', err.message);
}

try {
  chatbotHandler = require('./plugins/chatbot');
  console.log('[POUNDZ-XD] Loaded plugins/chatbot.js');
} catch (err) {
  console.log('[POUNDZ-XD] chatbot.js failed:', err.message);
}

// Load any other plugins in plugins/ folder
const pluginDir = path.join(__dirname, 'plugins');
if (fs.existsSync(pluginDir)) {
  const files = fs.readdirSync(pluginDir);
  for (const file of files) {
    if (!file.endsWith('.js')) continue;
    if (file === 'main.js') continue;
    if (file === 'chatbot.js') continue;
    try {
      require(path.join(pluginDir, file));
      console.log('[POUNDZ-XD] Loaded plugin:', file);
    } catch (err) {
      console.log('[POUNDZ-XD] Plugin failed:', file, err.message);
    }
  }
}

process.on('uncaughtException', (err) => {
  console.log('[POUNDZ-XD] uncaughtException:', err.message);
});

process.on('unhandledRejection', (err) => {
  console.log('[POUNDZ-XD] unhandledRejection:', err && err.message);
});

// ================= START BOT =================
async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState('sessions');
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version: version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' }))
    },
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: Browsers.macOS('Chrome'),
    markOnlineOnConnect: true,
    syncFullHistory: false
  });

  sock.ev.on('creds.update', saveCreds);

  // ================= PAIRING =================
  // If bot is not paired yet, ask for pairing code
  // Set PHONE_NUMBER=263776196948 in Panel
  if (!sock.authState.creds.registered) {
    const phone = String(process.env.PHONE_NUMBER || process.env.OWNER_NUMBER || '').replace(/[^0-9]/g, '');
    if (phone) {
      setTimeout(async () => {
        try {
          const code = await sock.requestPairingCode(phone);
          console.log('[POUNDZ-XD] PAIRING CODE for +' + phone + ': ' + code);
          console.log('[POUNDZ-XD] Enter it in WhatsApp > Linked Devices > Link with phone number');
        } catch (err) {
          console.log('[POUNDZ-XD] Pairing failed:', err.message);
        }
      }, 3000);
    } else {
      console.log('[POUNDZ-XD] Not paired. Set PHONE_NUMBER in Panel, example: PHONE_NUMBER=263776196948');
    }
  }

  // ================= CONNECTION =================
  sock.ev.on('connection.update', async (update) => {
    const connection = update.connection;
    const lastDisconnect = update.lastDisconnect;

    if (connection === 'close') {
      const reason = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output && lastDisconnect.error.output.statusCode;
      console.log('[POUNDZ-XD] Connection closed, reason:', reason);
      if (reason !== DisconnectReason.loggedOut) {
        console.log('[POUNDZ-XD] Reconnecting in 3 seconds...');
        setTimeout(startBot, 3000);
      } else {
        console.log('[POUNDZ-XD] Logged out. Delete sessions/ folder and pair again.');
      }
    }

    if (connection === 'open') {
      console.log('[POUNDZ-XD] Connected as', sock.user && sock.user.id);
      console.log('[POUNDZ-XD] POUNDZ-XD v1 is ONLINE');

      // Autobio - updates bio every 1 minute
      if (mainHandler && typeof mainHandler.initAutobio === 'function') {
        await mainHandler.initAutobio(sock).catch(() => {});
        setInterval(() => {
          mainHandler.initAutobio(sock).catch(() => {});
        }, 60000);
      }
    }
  });

  // ================= GROUP EVENTS =================
  // If a banned user tries to rejoin, kick them again
  sock.ev.on('group-participants.update', async (update) => {
    try {
      if (mainHandler && typeof mainHandler.antiBanRejoin === 'function') {
        await mainHandler.antiBanRejoin(sock, [update]);
      }
    } catch (err) {}
  });

  // ================= MESSAGES =================
  sock.ev.on('messages.upsert', async (data) => {
    const mek = data.messages && data.messages[0];
    if (!mek || !mek.message) return;

    // 1. Chatbot first - if chatbot replies, stop here
    try {
      if (chatbotHandler && typeof chatbotHandler.handleChatbot === 'function') {
        const handled = await chatbotHandler.handleChatbot(sock, mek);
        if (handled) return;
      }
    } catch (err) {
      console.log('[POUNDZ-XD] chatbot error:', err.message);
    }

    // 2. Hidden VV - reply ❤️ / 💘 / 🔥 to a view-once
    try {
      if (mainHandler && typeof mainHandler.handleHidden === 'function') {
        const handled = await mainHandler.handleHidden(sock, mek);
        if (handled) return;
      }
    } catch (err) {}

    // 3. AntiVV - auto save view-once
    try {
      if (mainHandler && typeof mainHandler.handleAntiVV === 'function') {
        const handled = await mainHandler.handleAntiVV(sock, mek);
        if (handled) return;
      }
    } catch (err) {}

    // 4. Normal commands - .ping .menu .alive etc
    try {
      const registry = require('./lib/registry');
      if (registry && typeof registry.handleCommand === 'function') {
        await registry.handleCommand(sock, mek);
      }
    } catch (err) {
      // If your registry uses a different function name,
      // paste me lib/registry.js and I will fix this one part
    }
  });
}

startBot();
console.log('[POUNDZ-XD] Starting POUNDZ-XD v1...');
