// Shared vocabulary for both clients and the API. Saving a plan has no case side effects.
export const plans = {
  coverage: {
    label: 'Check reporting coverage',
    hint: 'Compare outreach, reporting access and review delays in the two months before planning a visit.',
  },
  visit: {
    label: 'Prepare a field visit',
    hint: 'Open a recent case to check the evidence. Use Request field work in Case actions to contact its assigned technician.',
  },
  monitor: {
    label: 'Keep monitoring',
    hint: 'Check the next complete month and follow up on individual cases as usual.',
  },
};
export const comparisonHelp = 'A group needs five distinct farmers in each complete month. A doubling prompts review. Reports alone cannot confirm an outbreak.';
export const noComparisons = 'No comparable groups yet. A missing month can mean too few reports to show.';
export const planHelp = 'Saving a plan does not send a message or publish an advisory.';
