export const toolKeys = ['dashboard', 'report', 'reports', 'conversations', 'knowledge', 'monitoring', 'analytics',
  'users', 'audit', 'notifications', 'profile', 'support'];

export function toolsPath(task) {
  return toolKeys.includes(task) ? '/open?task=' + task : '/open';
}

export function workspaceTools(role) {
  const shared = [
    ['dashboard', 'Dashboard', '/' + role],
    ['conversations', 'Conversations', '/conversations'],
    ['notifications', 'Notifications', '/notifications'],
    ['knowledge', 'Knowledge Center', '/knowledge'],
    ['profile', 'Profile', '/profile'],
    ['support', 'Help and feedback', '/support'],
  ];
  if (role === 'farmer') return [
    ['report', 'Report a crop problem', '/farmer/report'], ['reports', 'My Reports', '/farmer/reports'], ...shared,
  ];
  if (role === 'technician' || role === 'administrator') return [
    ['reports', role === 'technician' ? 'My assignments' : 'Review Reports', '/' + role + '/reports'],
    ...shared, ['monitoring', 'Monitoring Map', '/monitoring'], ['analytics', 'Report analytics', '/analytics'],
    ...(role === 'administrator' ? [
      ['users', 'Manage Users', '/administrator/users'], ['audit', 'Audit Log', '/administrator/audit'],
    ] : []),
  ];
  return [];
}
