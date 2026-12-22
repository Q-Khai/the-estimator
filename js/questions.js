// Questions to send back to the client for each piece of missing scope.
// Template text, no AI: works for everyone, every time, in the same words.

export const QUESTIONS = {
  pages: 'How many pages is the full subscription package, including annexes and investor questionnaires?',
  fields: 'Roughly how many fields does an investor fill in? If unsure, could you send the latest draft so we can count them?',
  investor_types: 'Which investor types need their own path (for example individuals, entities, trusts, IRAs)?',
  signers: 'How many different signer roles are there (for example investor, joint investor, authorized signatory, GP countersignature)?',
  tax_forms: 'Which tax and AML/KYC forms must investors complete (for example W-9, W-8BEN, W-8BEN-E, CRS self-certification)?',
  side_letters: 'Are there side letters or investor-specific variants whose terms must be reflected in the flow? If so, how many?',
  review_rounds: 'How many review rounds should we plan for with your team and counsel?',
  integration: 'Does the completed data need to go to another system, such as your fund administrator or CRM, or is a completed PDF enough?',
  conditional_logic: 'How much of the form depends on earlier answers (for example sections that only apply to certain investor types or jurisdictions)?',
  source_quality: 'Are the documents final digital files, scans, or drafts that may still change?',
  languages: 'Does the flow need to be available in any language other than English?',
};

/** One question per assumption, in the order the assumptions are listed. */
export function questionsFor(assumptions) {
  return assumptions
    .filter((a) => QUESTIONS[a.id])
    .map((a) => ({ id: a.id, label: a.label, assumed: a.value, question: QUESTIONS[a.id] }));
}

/** A short email the estimator can paste into a reply. */
export function questionsEmail(questions, total) {
  if (!questions.length) return '';
  const lines = questions.map((q, i) => `${i + 1}. ${q.question}`);
  return [
    'Hi,',
    '',
    `Thank you for the request. Our preliminary estimate is ${total} hours, but it rests on a few assumptions. Could you help us confirm the following?`,
    '',
    ...lines,
    '',
    'Once we have these, we will send a firm estimate.',
    '',
    'Best regards,',
  ].join('\n');
}
