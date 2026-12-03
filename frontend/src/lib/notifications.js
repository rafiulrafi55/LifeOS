const PUSH_SERVICE_WORKER = `${import.meta.env.BASE_URL}lifeos-push/service-worker.js`;
const PUSH_SERVICE_WORKER_SCOPE = `${import.meta.env.BASE_URL}lifeos-push/`;
const WEEK_IN_MS = 7 * 24 * 60 * 60 * 1000;

export function getNotificationItems(tasks, events, now = new Date()) {
  const endOfWindow = now.getTime() + WEEK_IN_MS;
  const items = [];

  tasks.forEach((task) => {
    if (!task.due_date || ['completed', 'cancelled'].includes(task.status)) return;

    const dueAt = new Date(`${task.due_date}T00:00:00`);
    if (dueAt.getTime() > endOfWindow) return;

    items.push({
      id: `task:${task.id}:${task.due_date}`,
      kind: 'task',
      title: task.title,
      detail: dueAt < new Date(now.toDateString()) ? 'Overdue task' : 'Task due',
      timestamp: dueAt.getTime(),
      section: 'tasks',
    });
  });

  events.forEach((event) => {
    const startAt = new Date(event.start_at);
    if (startAt.getTime() < now.getTime() || startAt.getTime() > endOfWindow) return;

    items.push({
      id: `event:${event.id}:${event.start_at}`,
      kind: 'event',
      title: event.title,
      detail: 'Upcoming event',
      timestamp: startAt.getTime(),
      section: 'events',
    });
  });

  return items.sort((first, second) => first.timestamp - second.timestamp);
}

export function getPushServiceWorker() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Push notifications are not supported by this browser.');
  }

  return navigator.serviceWorker.register(PUSH_SERVICE_WORKER, {
    scope: PUSH_SERVICE_WORKER_SCOPE,
  });
}

export function encodeApplicationServerKey(base64Key) {
  const padding = '='.repeat((4 - (base64Key.length % 4)) % 4);
  const base64 = `${base64Key}${padding}`.replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  return Uint8Array.from(rawData, (character) => character.charCodeAt(0));
}
