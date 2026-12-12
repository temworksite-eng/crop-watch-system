/**
 * Keep individual message IDs, attachments and delivery states inside each bubble.
 * @template {{sender_id: string | null, sender_role: string, sent_at: string}} T
 * @param {T[]} messages
 * @param {(timestamp: string) => string} formatDay
 * @returns {{day: string, entries: T[]}[]}
 */
export function groupMessages(messages, formatDay) {
  const groups = [];
  for (const message of messages) {
    const day = formatDay(message.sent_at);
    const previous = groups.at(-1);
    const sender = previous?.entries[0];
    // Deleted accounts can share a null ID but have different authors.
    if (message.sender_id && sender?.sender_id === message.sender_id &&
        sender.sender_role === message.sender_role && previous.day === day) {
      previous.entries.push(message);
    } else {
      groups.push({ day, entries: [message] });
    }
  }
  return groups;
}
