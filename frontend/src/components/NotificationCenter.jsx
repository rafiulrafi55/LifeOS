import { useEffect, useMemo, useState } from 'react';
import { Bell, Check, X } from 'lucide-react';
import { notificationsApi } from '../lib/api';
import {
  encodeApplicationServerKey,
  getNotificationItems,
  getPushServiceWorker,
} from '../lib/notifications';

function NotificationCenter({ tasks, events, userId, accessToken, onOpen }) {
  const storageKey = `lifeos.notifications.dismissed.${userId}`;
  const [isOpen, setIsOpen] = useState(false);
  const [dismissedIds, setDismissedIds] = useState(() => {
    const saved = window.localStorage.getItem(storageKey);
    return saved ? JSON.parse(saved) : [];
  });
  const [pushEnabled, setPushEnabled] = useState(false);
  const [isUpdatingPush, setIsUpdatingPush] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [pushError, setPushError] = useState('');
  const [pushStatus, setPushStatus] = useState('');
  const notifications = useMemo(() => getNotificationItems(tasks, events), [tasks, events]);
  const visibleNotifications = notifications.filter((item) => !dismissedIds.includes(item.id));

  useEffect(() => {
    let active = true;

    if ('serviceWorker' in navigator && 'PushManager' in window) {
      getPushServiceWorker()
        .then((registration) => registration.pushManager.getSubscription())
        .then((subscription) => {
          if (active) setPushEnabled(Boolean(subscription));
        })
        .catch((error) => {
          if (active) setPushError(error.message);
        });
    }

    return () => {
      active = false;
    };
  }, []);

  function dismiss(id) {
    const nextIds = [...new Set([...dismissedIds, id])];
    setDismissedIds(nextIds);
    window.localStorage.setItem(storageKey, JSON.stringify(nextIds));
  }

  function dismissAll() {
    const nextIds = [...new Set([...dismissedIds, ...notifications.map((item) => item.id)])];
    setDismissedIds(nextIds);
    window.localStorage.setItem(storageKey, JSON.stringify(nextIds));
  }

  async function togglePush() {
    setPushError('');
    setPushStatus('');
    setIsUpdatingPush(true);

    try {
      const registration = await getPushServiceWorker();
      const currentSubscription = await registration.pushManager.getSubscription();

      if (currentSubscription) {
        await notificationsApi.removeSubscription(accessToken, currentSubscription.endpoint);
        await currentSubscription.unsubscribe();
        setPushEnabled(false);
        return;
      }

      if (!('Notification' in window)) {
        throw new Error('Browser notifications are not supported.');
      }

      const permission = Notification.permission === 'default'
        ? await Notification.requestPermission()
        : Notification.permission;
      if (permission !== 'granted') {
        throw new Error('Allow notifications in your browser settings to enable push alerts.');
      }

      const publicKey = await notificationsApi.getVapidPublicKey();
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: encodeApplicationServerKey(publicKey.publicKey),
      });

      try {
        await notificationsApi.saveSubscription(accessToken, subscription.toJSON());
      } catch (error) {
        await subscription.unsubscribe();
        throw error;
      }

      setPushEnabled(true);
    } catch (error) {
      setPushError(error.message || 'Could not update push notification settings.');
    } finally {
      setIsUpdatingPush(false);
    }
  }

  async function sendTestNotification() {
    setPushError('');
    setPushStatus('');
    setIsSendingTest(true);

    try {
      const { sentCount } = await notificationsApi.sendTest(accessToken);
      setPushStatus(`Test notification sent to ${sentCount} device${sentCount === 1 ? '' : 's'}.`);
    } catch (error) {
      setPushError(error.message || 'Could not send a test notification.');
    } finally {
      setIsSendingTest(false);
    }
  }

  return (
    <div className="notification-center">
      <button
        className="notification-trigger"
        type="button"
        aria-label={`Notifications${visibleNotifications.length ? `, ${visibleNotifications.length} unread` : ''}`}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
      >
        <Bell size={18} />
        {visibleNotifications.length > 0 && <span className="notification-count">{visibleNotifications.length}</span>}
      </button>

      {isOpen && (
        <section className="notification-popover" aria-label="Notifications">
          <div className="notification-heading">
            <div>
              <p className="eyebrow">Stay on top of what matters</p>
              <h2>Notifications</h2>
            </div>
            <button className="icon-action" type="button" onClick={() => setIsOpen(false)} aria-label="Close notifications">
              <X size={17} />
            </button>
          </div>

          <div className="push-settings">
            <div>
              <strong>Browser push alerts</strong>
              <p>{pushEnabled ? 'Enabled on this device' : 'Get reminders even when LifeOS is closed'}</p>
            </div>
            <div className="push-actions">
              {pushEnabled && (
                <button
                  className="secondary-button"
                  type="button"
                  disabled={isSendingTest || isUpdatingPush}
                  onClick={sendTestNotification}
                >
                  {isSendingTest ? 'Sending...' : 'Send test'}
                </button>
              )}
              <button className="secondary-button" type="button" disabled={isUpdatingPush || isSendingTest} onClick={togglePush}>
                {isUpdatingPush ? 'Updating...' : pushEnabled ? 'Turn off' : 'Enable'}
              </button>
            </div>
          </div>
          {pushError && <p className="status-message error">{pushError}</p>}
          {pushStatus && <p className="status-message success">{pushStatus}</p>}

          <div className="notification-list-heading">
            <strong>Coming up</strong>
            {visibleNotifications.length > 0 && (
              <button type="button" onClick={dismissAll}>Mark all read</button>
            )}
          </div>
          {visibleNotifications.length === 0 ? (
            <p className="empty-state">You’re all caught up for the next 7 days.</p>
          ) : (
            <ul className="notification-list">
              {visibleNotifications.map((item) => (
                <li key={item.id}>
                  <button
                    className="notification-item"
                    type="button"
                    onClick={() => {
                      onOpen(item.section);
                      setIsOpen(false);
                    }}
                  >
                    <span className="notification-item-icon"><Bell size={15} /></span>
                    <span className="notification-item-copy">
                      <strong>{item.title}</strong>
                      <span>{item.detail} · {new Date(item.timestamp).toLocaleString()}</span>
                    </span>
                  </button>
                  <button className="icon-action" type="button" onClick={() => dismiss(item.id)} aria-label={`Dismiss ${item.title}`}>
                    <Check size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

export default NotificationCenter;
