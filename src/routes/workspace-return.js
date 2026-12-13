import { toolKeys, toolsPath } from '../../public/assets/cropwatch-tools.js';
import { isUuid } from '../validation.js';

export function workspaceReturn({ incident, draft, conversation, tools } = {}) {
  if (isUuid(incident)) return '/incidents/' + incident;
  if (isUuid(draft)) return '/farmer/report?draft=' + draft;
  if (isUuid(conversation)) return '/conversations?id=' + conversation;
  return tools === '' || toolKeys.includes(tools) ? toolsPath(tools) : null;
}
