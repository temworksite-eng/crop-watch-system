import { isUuid } from '../validation.js';

export function workspaceReturn({ incident, draft, conversation } = {}) {
  if (isUuid(incident)) return '/incidents/' + incident;
  if (isUuid(draft)) return '/farmer/report?draft=' + draft;
  if (isUuid(conversation)) return '/conversations?id=' + conversation;
  return null;
}
