import { isUuid } from '../validation.js';

export function workspaceReturn({ incident, draft, conversation, messenger, messengerThread } = {}) {
  if (messenger === 'connect') return '/messenger/connect' + (isUuid(messengerThread) ? '?thread=' + messengerThread : '');
  if (isUuid(incident)) return '/incidents/' + incident;
  if (isUuid(draft)) return '/farmer/report?draft=' + draft;
  if (isUuid(conversation)) return '/conversations?id=' + conversation;
  return null;
}
