import { generateVAPIDKeys, getVapidHeaders, sendNotification } from 'web-push';

// The push services of Chrome, Firefox, Safari and Edge. The server calls the address a browser
// hands in, so anything else is refused: it could point at a machine inside your own network.
const PUSH_SERVICES = [
  'fcm.googleapis.com', 'jmt17.google.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'
];
const WEEK = 7 * 24 * 60 * 60;

function isPushService(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || !URL.canParse(endpoint)) return false;
  const { protocol, hostname, port } = new URL(endpoint);
  return protocol === 'https:' && port === ''
    && PUSH_SERVICES.some((service) => hostname === service || hostname.endsWith(`.${service}`));
}

const isKey = (value, bytes) => typeof value === 'string' && Buffer.from(value, 'base64url').length === bytes;

// Returns what a browser's PushSubscription looks like in the database, or null if it is not a real one.
export function readSubscription({ endpoint, keys }) {
  if (!isPushService(endpoint) || !isKey(keys?.p256dh, 65) || !isKey(keys?.auth, 16)) return null;
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth };
}

const quote = (text) => `“${text}”`;

// `name` is always the opponent of the person who gets the message.
export const MESSAGES = {
  claimed: (name, point) => ({ title: `${name} claims you were wrong`, body: `${quote(point.reason)} Respond.`, url: '/disputes' }),
  confessed: (name, point) => ({ title: `${name} has admitted defeat`, body: `${quote(point.reason)} Screenshot this.`, url: '/history' }),
  approved: (name, point) => ({ title: `${name} approved your point`, body: `${quote(point.reason)} You were right. It is official.`, url: '/history' }),
  rejected: (name, point) => ({ title: `${name} rejected your claim`, body: `${quote(point.reason)} Fight it or let it go.`, url: '/disputes' }),
  dropped: (name, point) => ({ title: `${name} let it go`, body: `${quote(point.reason)} Your rejection stands.`, url: '/disputes' }),
  answered: (name, point) => ({ title: `${name} has an answer to that`, body: quote(point.answers.at(-1).body), url: '/disputes' }),
  summoned: (name, point) => ({ title: `${name} asked for a second opinion`, body: `${quote(point.reason)} The others decide now.`, url: '/disputes' }),
  juryDuty: (names, point) => ({ title: `Who is right, ${names}?`, body: `${quote(point.reason)} They need your verdict.`, url: '/disputes' }),
  wonVerdict: (name, point) => ({ title: `The verdict is in: ${name} was wrong`, body: `${quote(point.reason)} You were not.`, url: '/disputes' }),
  lostVerdict: (name, point) => ({ title: `The verdict is in: ${name} was right`, body: `${quote(point.reason)} You were not.`, url: '/disputes' }),
  reminder: (name, point, consequence) => ({ title: `${name} is still waiting for you`, body: `${quote(point.reason)} Answer soon, or ${consequence}.`, url: '/disputes' }),
  juryReminder: (names, point) => ({ title: 'Your verdict is still missing', body: `${quote(point.reason)} Who is right, ${names}?`, url: '/disputes' }),
  timeForJury: (name, point) => ({ title: 'Time is up, the others decide', body: `${quote(point.reason)} It is between you and ${name}.`, url: '/disputes' }),
  wonByClock: (name, point) => ({ title: `${name} ran out of time`, body: `${quote(point.reason)} That makes you right.`, url: '/disputes' }),
  lostByClock: (name, point) => ({ title: 'You ran out of time', body: `${quote(point.reason)} That makes ${name} right.`, url: '/disputes' }),
  disputed: (name, point) => ({ title: `${name} is contesting your victory`, body: quote(point.dispute), url: '/disputes' }),
  conceded: (name, point) => ({ title: `${name} lost the dispute`, body: `${quote(point.reason)} They gave in.`, url: '/disputes' }),
  salty: () => ({ title: 'You are now an Unreliable Source', body: 'Three defeats in a row. Salty Mode has been activated.', url: '/' })
};

export function createPush(db, { contact = 'https://example.com', send = sendNotification } = {}) {
  const save = db.prepare(`
    INSERT INTO push_subscriptions (endpoint, user_id, session_hash, p256dh, auth) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (endpoint) DO UPDATE SET
      user_id = excluded.user_id, session_hash = excluded.session_hash, p256dh = excluded.p256dh, auth = excluded.auth`);
  const ofUser = db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?');
  const remove = db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?');

  const { publicKey, privateKey } = loadKeys(db);
  const vapidDetails = { subject: contact, publicKey, privateKey };
  // Throws on an invalid contact, so that shows up at startup and not at the first defeat.
  getVapidHeaders('https://example.com', contact, publicKey, privateKey, 'aes128gcm');

  async function deliver({ endpoint, p256dh, auth }, payload) {
    try {
      await send({ endpoint, keys: { p256dh, auth } }, payload, { vapidDetails, TTL: WEEK, urgency: 'high', timeout: 10_000 });
    } catch (error) {
      // Gone: the app was removed or notifications were turned off in the browser.
      if (error.statusCode === 404 || error.statusCode === 410) remove.run(endpoint);
      else console.error(`Notification not delivered by ${new URL(endpoint).hostname}: ${error.statusCode ?? ''} ${error.body || error.message}`);
    }
  }

  return {
    publicKey,
    save: (userId, sessionHash, { endpoint, p256dh, auth }) => save.run(endpoint, userId, sessionHash, p256dh, auth),
    // Messages with the same tag replace each other on the device. Never throws and does not need to be awaited.
    notify(userId, message, tag) {
      const payload = JSON.stringify({ ...message, tag });
      return Promise.all(ofUser.all(userId).map((subscription) => deliver(subscription, payload)));
    }
  };
}

// Browsers tie a subscription to this key pair, so it is made once and then lives in the database.
function loadKeys(db) {
  const find = db.prepare('SELECT public_key AS publicKey, private_key AS privateKey FROM push_keys');
  if (!find.get()) {
    const { publicKey, privateKey } = generateVAPIDKeys();
    db.prepare('INSERT INTO push_keys (id, public_key, private_key) VALUES (1, ?, ?)').run(publicKey, privateKey);
  }
  return find.get();
}
