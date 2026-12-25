const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const month = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' });

export const formatDateTime = (iso) => dateTime.format(new Date(iso));
export const formatDate = (iso) => date.format(new Date(iso));
export const formatMonth = (key) => month.format(new Date(`${key}-15T12:00:00`));
export const twoDigits = (number) => String(number).padStart(2, '0');

// A no without a word, that nobody has fought yet.
export const isBareRejection = ({ status, dispute, answers, juryAt }) =>
  status === 'disputed' && dispute === '' && !answers.length && !juryAt;

export function openTag(point) {
  if (point.status === 'pending') return 'PENDING';
  if (isBareRejection(point)) return 'REJECTED?';
  return point.disputedAt || point.answers.length ? 'DISPUTED' : 'IGNORED';
}
