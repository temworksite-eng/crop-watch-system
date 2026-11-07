// These describe the workflow, without interpreting crop symptoms.
const farmerSteps = {
  Submitted: ['Report received', 'The agriculture office has your report. Keep the reference number and check here for updates.'],
  'Under Review': ['The office is reviewing your report', 'Check for a request for more information. You can keep using your other reports.'],
  Assigned: ['A technician has been assigned', 'The assigned technician will review your observations. Check this report for released updates.'],
  'Under Investigation': ['A technician is investigating', 'Read the updates shared by the technician. Your suspected issue is still being assessed.'],
  'Needs More Information': ['Your reply is needed', 'Read the office’s question and send the requested details using Reply to MAO.'],
  Verified: ['Staff have recorded verification', 'Read the verification reason and any update released by the technician.'],
  Resolved: ['An outcome has been recorded', 'Read the case outcome in the timeline. Keep this report for your records.'],
  Rejected: ['This report was not accepted', 'Read the reason in the timeline before deciding whether to submit a different report.'],
  Closed: ['Case complete', 'Your report and its timeline remain available in My Reports.'],
};
const staffSteps = {
  Submitted: 'Start review', 'Under Review': 'Review details and assign a technician',
  Assigned: 'Start investigation', 'Under Investigation': 'Record findings or release an update',
  'Needs More Information': 'Waiting for the farmer’s reply', Verified: 'Review findings and record the outcome',
  Resolved: 'Read the outcome', Rejected: 'Read the rejection reason', Closed: 'View case history',
};
export function farmerGuidance(status) {
  const [title, message] = farmerSteps[status] || ['Report update', 'Open the timeline to read the latest update.'];
  return { title, message };
}
export function nextAction(status, role) {
  if (role === 'farmer') return status === 'Needs More Information' ? 'Reply to MAO' : 'View report';
  if (role === 'administrator' && status === 'Resolved') return 'Review outcome and close case';
  if (role === 'administrator' && ['Assigned', 'Under Investigation', 'Verified'].includes(status)) return 'Review case progress';
  return staffSteps[status] || 'Open report';
}
export function queueChoices(role) {
  if (role === 'farmer') return [['', 'All my reports'], ['needs-info', 'My reply needed']];
  return [['action', 'Staff action'], ['', 'All reports'], ['needs-info', 'Waiting for farmer'],
    ...(role === 'administrator' ? [['unassigned', 'Unassigned'], ['unmatched', 'Unmapped areas']] : []),
    ['follow-up', 'No update in 7 days']];
}
