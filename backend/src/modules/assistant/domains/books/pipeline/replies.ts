import type { IntentPlan } from '../../../intent/IntentPlan';
import { IntentParameterType } from '../../../intent/IntentParameterType';
import pendingConfirmations from '../../../conversation/PendingConfirmationStore';
import { confirmationResponse, type RuntimeResponse } from '../../../pipeline/Replies';
import type { FollowUpOffer } from '../../../domain/DomainPack';
import { updateWork } from '../../../../library/library.service';
import { BookIntent } from '../intent/BookIntent';
import { prisma } from '../../../../../config/prisma';
import { loadLibrary } from '../data/library';
import { listJoin } from '../text/match';
import { STATUS_LABEL } from '../data/status';

interface ResolvedPlanLike {
  intents: { type: string; resolvedTargets: { originalTarget: { name: string }; resolution?: { entity?: { title?: string } } }[] }[];
}

/**
 * Removing a book always asks first (SRS §20.6), naming exactly which books, so "yes" removes
 * exactly those. Bunko keeps reading history, notes and reviews when a book leaves the
 * library, and the question says so.
 */
export async function askBeforeRemoving(
  plan: IntentPlan,
  resolved: ResolvedPlanLike,
  { userId, requestId, message }: { userId: string; requestId: string; message: string },
): Promise<RuntimeResponse | undefined> {
  const removals = resolved.intents.filter((i) => i.type === BookIntent.RemoveBook);
  const titleByName = new Map<string, string>();
  for (const removal of removals) {
    for (const rt of removal.resolvedTargets) {
      const title = rt.resolution?.entity?.title;
      if (title) titleByName.set(rt.originalTarget.name, title);
    }
  }
  const titles = [...new Set(titleByName.values())];
  if (titles.length === 0) return undefined;

  const exact: IntentPlan = JSON.parse(JSON.stringify(plan));
  for (const i of exact.intents) {
    if (i.type !== BookIntent.RemoveBook) continue;
    i.targets = i.targets.map((t) => ({ ...t, name: titleByName.get(t.name) ?? t.name }));
  }
  const label = listJoin(titles);
  pendingConfirmations.put(userId, { plan: exact, label, cancelMessage: `Okay, ${label} ${titles.length === 1 ? 'stays' : 'stay'} in your library.` });

  const books = await loadLibrary(userId);
  const onShelves = books.filter((b) => titles.includes(b.title) && b.shelves.length > 0).length > 0;
  const question = `Remove ${label} from your library?${onShelves ? ` ${titles.length === 1 ? 'It comes' : 'They come'} off your shelves too.` : ''}`;
  // An uploaded EPUB or PDF goes with the book, and cannot be searched for again: say so before it is gone.
  const ids = books.filter((b) => titles.includes(b.title)).map((b) => b._id);
  const digital = ids.length
    ? await prisma.copy.count({ where: { userId, edition: { workId: { in: ids }, format: { in: ['EPUB', 'PDF'] } } } })
    : 0;
  const reason = digital > 0
    ? `Your reading history, notes and review stay, but the uploaded book file goes with it and would need uploading again. If you only gave up on ${titles.length === 1 ? 'it' : 'them'}, say "mark ${titles.length === 1 ? 'it' : 'them'} as did not finish" instead.`
    : 'Your reading history, notes and review stay, and you can add it back any time.';
  return confirmationResponse(requestId, message, question, titles.length === 1 ? 'Yes, remove it' : 'Yes, remove them', reason);
}

const STATUS_WORDS = 'Finished|Reading|Want to Read|Did Not Finish';

/**
 * "I've added X to your library as Want to Read. ... I've marked X as Reading." reads as one step: "I've added X to
 * your library as Reading." Each add is matched with the mark of the same book wherever it stands in the reply, so
 * with several books in one message no book is given another's status.
 */
function foldMarksIntoAdds(message: string): string {
  const added = [...message.matchAll(/I've added (.+?) to your library as Want to Read\./g)];
  const marked = [...message.matchAll(new RegExp(`I've marked (.+?) as (${STATUS_WORDS})((?:, [^.!]+?)?)\\.( Congratulations on finishing it!)?`, 'g'))];
  const edits: { start: number; end: number; text: string }[] = [];
  const taken = new Set<number>();
  for (const add of added) {
    const named = add[1]!;
    const at = marked.findIndex((m, i) => !taken.has(i) && (named === m[1] || named.startsWith(`${m[1]} by `)));
    if (at < 0) continue;
    taken.add(at);
    const mark = marked[at]!;
    edits.push({ start: add.index!, end: add.index! + add[0].length, text: `I've added ${named} to your library as ${mark[2]}${mark[3] ?? ''}.${mark[4] ?? ''}` });
    // The mark's own sentence goes, with the space before it.
    const start = Math.max(0, mark.index! - (message[mark.index! - 1] === ' ' ? 1 : 0));
    edits.push({ start, end: mark.index! + mark[0].length, text: '' });
  }
  let out = message;
  for (const e of edits.sort((x, y) => y.start - x.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

export function tidyReply(message: string): string {
  if (typeof message !== 'string') return message;
  // Squeeze doubled spaces only; line breaks carry lists and paragraphs.
  return foldMarksIntoAdds(message).replace(/[ \t]{2,}/g, ' ').trim();
}

/** After a high rating of a book that isn't marked Finished: "Want me to mark it Finished?" */
export async function followUpOffer(userId: string, plan: IntentPlan, message: string): Promise<FollowUpOffer | undefined> {
  if (/\b(finish|finished|read it|reading|started|dnf|gave up|status)\b/i.test(message)) return undefined;
  const rated = plan.intents.find((i) => i.type === BookIntent.RateBook && Number(i.parameters?.find((p) => p.type === IntentParameterType.Rating)?.value) >= 4);
  const title = rated?.targets?.[0]?.name;
  if (!title) return undefined;
  const book = (await loadLibrary(userId)).find((b) => b.title === title);
  if (!book || book.status === 'FINISHED' || book.status === 'DID_NOT_FINISH') return undefined;
  return {
    question: `It's marked ${STATUS_LABEL[book.status]}; want me to mark it Finished?`,
    label: book.title,
    cancelMessage: `Okay, ${book.title} stays as ${STATUS_LABEL[book.status]}.`,
    run: async () => {
      await updateWork(userId, book._id, { status: 'FINISHED' });
      return `I've marked ${book.title} as Finished.`;
    },
  };
}
