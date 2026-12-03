const path = require('path');
const dotenv = require('dotenv');
const { createClient } = require('@supabase/supabase-js');
const webpush = require('web-push');

dotenv.config({ path: path.join(__dirname, '..', '.env.local') });
dotenv.config({ path: path.join(__dirname, '..', '.env') });

let adminClient;
let schedulerStarted = false;
let isCheckingReminders = false;

function getPushSetupError() {
  const requiredVariables = [
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'VAPID_PUBLIC_KEY',
    'VAPID_PRIVATE_KEY',
    'VAPID_SUBJECT',
  ];
  const missingVariables = requiredVariables.filter((name) => !process.env[name]);
  return missingVariables.length
    ? `Missing notification configuration: ${missingVariables.join(', ')}`
    : '';
}

function getNotificationAdminClient() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  if (!adminClient) {
    adminClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return adminClient;
}

function getPushPublicKey() {
  return process.env.VAPID_PUBLIC_KEY || '';
}

async function sendTestPush(userId) {
  const database = getNotificationAdminClient();
  if (!database) throw new Error('Supabase service-role access is unavailable.');

  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT,
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );

  const { data: subscriptions, error } = await database
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth')
    .eq('user_id', userId);
  if (error) throw error;

  let sentCount = 0;
  for (const subscription of subscriptions) {
    try {
      await webpush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      }, JSON.stringify({
        title: 'LifeOS test notification',
        body: 'Push notifications are working on this device.',
        tag: `lifeos-test-${Date.now()}`,
        url: '../?section=overview',
      }));
      sentCount += 1;
    } catch (sendError) {
      if (sendError.statusCode === 404 || sendError.statusCode === 410) {
        const { error: deleteError } = await database
          .from('push_subscriptions')
          .delete()
          .eq('user_id', userId)
          .eq('endpoint', subscription.endpoint);
        if (deleteError) throw deleteError;
        continue;
      }
      throw sendError;
    }
  }

  return sentCount;
}

function getLocalDateParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    hour: Number(values.hour),
  };
}

async function sendReminder(database, subscriptions, notificationId, payload) {
  for (const subscription of subscriptions) {
    const claim = {
      notification_id: notificationId,
      subscription_id: subscription.id,
      claimed_at: new Date().toISOString(),
    };
    const { error: claimError } = await database
      .from('notification_deliveries')
      .insert(claim);

    if (claimError?.code === '23505') {
      const { data: existing, error: existingError } = await database
        .from('notification_deliveries')
        .select('claimed_at, sent_at')
        .eq('notification_id', notificationId)
        .eq('subscription_id', subscription.id)
        .single();
      if (existingError) throw existingError;
      if (existing.sent_at || Date.now() - new Date(existing.claimed_at).getTime() < 5 * 60 * 1000) {
        continue;
      }

      const { data: reclaimed, error: reclaimError } = await database
        .from('notification_deliveries')
        .update({ claimed_at: claim.claimed_at })
        .eq('notification_id', notificationId)
        .eq('subscription_id', subscription.id)
        .eq('claimed_at', existing.claimed_at)
        .is('sent_at', null)
        .select('notification_id');
      if (reclaimError) throw reclaimError;
      if (!reclaimed.length) continue;
    } else if (claimError) {
      throw claimError;
    }

    try {
      await webpush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      }, JSON.stringify(payload));

      const { error: sentError } = await database
        .from('notification_deliveries')
        .update({ sent_at: new Date().toISOString() })
        .eq('notification_id', notificationId)
        .eq('subscription_id', subscription.id);
      if (sentError) throw sentError;
    } catch (error) {
      const { error: releaseError } = await database
        .from('notification_deliveries')
        .delete()
        .eq('notification_id', notificationId)
        .eq('subscription_id', subscription.id);
      if (releaseError) console.error('Could not release a failed notification delivery claim:', releaseError);

      if (error.statusCode === 404 || error.statusCode === 410) {
        const { error: removeError } = await database
          .from('push_subscriptions')
          .delete()
          .eq('endpoint', subscription.endpoint);
        if (removeError) console.error('Could not remove an expired push subscription:', removeError);
      } else {
        console.error('Could not send a push notification:', error);
      }
    }
  }
}

async function checkDueReminders() {
  if (isCheckingReminders) return;
  isCheckingReminders = true;

  try {
    const database = getNotificationAdminClient();
    const now = new Date();
    const subscriptionsResult = await database
      .from('push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth');
    if (subscriptionsResult.error) throw subscriptionsResult.error;
    if (!subscriptionsResult.data.length) return;

    const subscriptionsByUser = new Map();
    subscriptionsResult.data.forEach((subscription) => {
      const subscriptions = subscriptionsByUser.get(subscription.user_id) || [];
      subscriptions.push(subscription);
      subscriptionsByUser.set(subscription.user_id, subscriptions);
    });
    const userIds = [...subscriptionsByUser.keys()];

    const profilesResult = await database
      .from('profiles')
      .select('user_id, timezone')
      .in('user_id', userIds);
    if (profilesResult.error) throw profilesResult.error;
    const timeZones = new Map(profilesResult.data.map((profile) => [profile.user_id, profile.timezone || 'UTC']));

    const dateWindowStart = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const dateWindowEnd = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const tasksResult = await database
      .from('tasks')
      .select('id, user_id, title, due_date, status')
      .in('user_id', userIds)
      .in('status', ['pending', 'in_progress'])
      .gte('due_date', dateWindowStart)
      .lte('due_date', dateWindowEnd);
    if (tasksResult.error) throw tasksResult.error;

    for (const task of tasksResult.data) {
      const timeZone = timeZones.get(task.user_id) || 'UTC';
      const localTime = getLocalDateParts(now, timeZone);
      if (localTime.date !== task.due_date || localTime.hour < 9) continue;

      await sendReminder(
        database,
        subscriptionsByUser.get(task.user_id) || [],
        `task:${task.id}:${task.due_date}`,
        {
          title: 'Task due today',
          body: task.title,
          tag: `task-${task.id}`,
          url: '../?section=tasks',
        }
      );
    }

    const eventWindowEnd = new Date(now.getTime() + 16 * 60 * 1000).toISOString();
    const eventsResult = await database
      .from('events')
      .select('id, user_id, title, start_at')
      .in('user_id', userIds)
      .gt('start_at', now.toISOString())
      .lte('start_at', eventWindowEnd);
    if (eventsResult.error) throw eventsResult.error;

    for (const event of eventsResult.data) {
      await sendReminder(
        database,
        subscriptionsByUser.get(event.user_id) || [],
        `event:${event.id}:${event.start_at}`,
        {
          title: 'Event starting soon',
          body: event.title,
          tag: `event-${event.id}`,
          url: '../?section=events',
        }
      );
    }
  } finally {
    isCheckingReminders = false;
  }
}

function startNotificationScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const setupError = getPushSetupError();
  if (setupError) {
    console.error(`Notification scheduler is disabled. ${setupError}`);
    return;
  }

  const database = getNotificationAdminClient();
  if (!database) {
    console.error('Notification scheduler is disabled. Supabase service-role access is unavailable.');
    return;
  }

  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT,
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
  const checkAndLogErrors = () => {
    checkDueReminders().catch((error) => console.error('Notification reminder check failed:', error));
  };
  checkAndLogErrors();
  setInterval(checkAndLogErrors, 60 * 1000);
}

module.exports = {
  getNotificationAdminClient,
  getPushPublicKey,
  getPushSetupError,
  sendTestPush,
  startNotificationScheduler,
};
