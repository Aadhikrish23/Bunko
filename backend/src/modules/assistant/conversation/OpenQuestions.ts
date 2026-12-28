/**
 * A question the assistant asked that wants a short answer ("What would you like to rate Dune, from 1 to 5?").
 * It stays open for a while, so the answer still lands on the right book when another question came in between.
 */
interface OpenRating {
  kind: 'rating';
  title: string;
  expiresAt: number;
}

const TTL_MS = 10 * 60 * 1000;

class OpenQuestions {
  private readonly byUser = new Map<string, OpenRating>();

  /** Reads the assistant's own reply and remembers a rating question, or forgets it once a rating was saved. */
  noteReply(userId: string, reply: string): void {
    const asked =
      /What would you like to rate (.+?), from 1 to 5 stars\?/.exec(reply) ??
      /so I didn[’']t rate (.+?)\. Would you like /.exec(reply) ??
      /so I didn[’']t change anything on (.+?)\. Which would you like, 1 to 5\?/.exec(reply);
    if (asked) {
      this.byUser.set(userId, { kind: 'rating', title: asked[1]!, expiresAt: Date.now() + TTL_MS });
      return;
    }
    if (/\bI[’']ve rated .+? \d stars?\b/.test(reply)) this.byUser.delete(userId);
  }

  /** The book a bare "5" is about, if a rating question is still open. */
  ratingTitle(userId: string): string | undefined {
    const open = this.byUser.get(userId);
    if (!open || open.expiresAt <= Date.now()) {
      this.byUser.delete(userId);
      return undefined;
    }
    return open.title;
  }

  clear(userId: string): void {
    this.byUser.delete(userId);
  }
}

export default new OpenQuestions();

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };

/** "5", "4 stars", "five", "make it 3": the stars alone, 1 to 5. Anything longer is a message of its own. */
export function bareStars(message: string): number | undefined {
  const m = /^(?:make it\s+|give it\s+|a\s+)?([1-5]|one|two|three|four|five)(?:\s*(?:stars?|\/\s*5))?[.!]*$/i.exec(message.trim());
  if (!m) return undefined;
  const raw = m[1]!.toLowerCase();
  return WORDS[raw] ?? Number(raw);
}
