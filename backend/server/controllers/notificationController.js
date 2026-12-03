const {
  getNotificationAdminClient,
  getPushPublicKey,
  getPushSetupError,
  sendTestPush,
} = require('../services/notificationService');

const PUSH_SERVICE_HOSTS = new Set([
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'web.push.apple.com',
]);

function isSupportedPushService(hostname) {
  const host = hostname.toLowerCase();
  return PUSH_SERVICE_HOSTS.has(host)
    || host.endsWith('.notify.windows.com')
    || host.endsWith('.push.apple.com');
}

function getVapidPublicKey(req, res) {
  const setupError = getPushSetupError();
  if (setupError) return res.status(503).json({ error: setupError });
  return res.json({ publicKey: getPushPublicKey() });
}

async function sendTestNotification(req, res) {
  const setupError = getPushSetupError();
  if (setupError) return res.status(503).json({ error: setupError });

  try {
    const sentCount = await sendTestPush(req.user.id);
    if (!sentCount) {
      return res.status(404).json({ error: 'No active push subscriptions found for this account.' });
    }
    return res.json({ status: 'sent', sentCount });
  } catch (error) {
    console.error('Could not send a test notification:', error);
    return res.status(500).json({ error: 'Could not send the test notification.' });
  }
}

async function saveSubscription(req, res) {
  const setupError = getPushSetupError();
  if (setupError) return res.status(503).json({ error: setupError });

  const { endpoint, keys } = req.body || {};
  if (typeof endpoint !== 'string' || endpoint.length > 2048
    || typeof keys?.p256dh !== 'string' || typeof keys?.auth !== 'string'
    || !/^[A-Za-z0-9_-]{20,256}$/.test(keys.p256dh)
    || !/^[A-Za-z0-9_-]{10,256}$/.test(keys.auth)) {
    return res.status(400).json({ error: 'A valid push subscription is required.' });
  }

  let endpointUrl;
  try {
    endpointUrl = new URL(endpoint);
  } catch {
    return res.status(400).json({ error: 'The push subscription endpoint is invalid.' });
  }
  if (endpointUrl.protocol !== 'https:' || endpointUrl.port || endpointUrl.username || endpointUrl.password) {
    return res.status(400).json({ error: 'The push subscription endpoint must use HTTPS.' });
  }
  if (!isSupportedPushService(endpointUrl.hostname)) {
    return res.status(400).json({ error: 'The push subscription endpoint is not a supported browser push service.' });
  }

  const database = getNotificationAdminClient();
  const { data: existing, error: findError } = await database
    .from('push_subscriptions')
    .select('user_id')
    .eq('endpoint', endpoint)
    .maybeSingle();
  if (findError) return res.status(500).json({ error: findError.message });
  if (existing && existing.user_id !== req.user.id) {
    return res.status(409).json({ error: 'This push subscription belongs to another account.' });
  }

  const { error } = await database
    .from('push_subscriptions')
    .upsert({
      endpoint,
      user_id: req.user.id,
      p256dh: keys.p256dh,
      auth: keys.auth,
    }, { onConflict: 'endpoint' });
  if (error) return res.status(500).json({ error: error.message });
  return res.status(201).json({ status: 'subscribed' });
}

async function removeSubscription(req, res) {
  const setupError = getPushSetupError();
  if (setupError) return res.status(503).json({ error: setupError });

  const { endpoint } = req.body || {};
  if (typeof endpoint !== 'string' || endpoint.length > 2048) {
    return res.status(400).json({ error: 'A valid push subscription endpoint is required.' });
  }

  const { error } = await getNotificationAdminClient()
    .from('push_subscriptions')
    .delete()
    .eq('user_id', req.user.id)
    .eq('endpoint', endpoint);
  if (error) return res.status(500).json({ error: error.message });
  return res.status(204).end();
}

module.exports = {
  getVapidPublicKey,
  removeSubscription,
  saveSubscription,
  sendTestNotification,
};
