import type { PreRouteInput, PreRouteOutcome } from '../../../domain/DomainPack';
import { IntentParameterType } from '../../../intent/IntentParameterType';
import type { AIIntent } from '../../../intent/AIIntent';
import recentExchanges from '../../../conversation/RecentExchanges';
import { isConfirmReply } from '../../../conversation/PendingConfirmationStore';
import openQuestions, { bareStars } from '../../../conversation/OpenQuestions';
import { BookIntent } from '../intent/BookIntent';
import { loadLibrary, loadShelves, snapshotOf } from '../data/library';
import { answerFromLibrary } from '../conversation/libraryAnswers';
import { parseCommands } from '../conversation/quickCommands';
import { dropPointerLead, normalizeSlang, withPageBook } from '../conversation/normalize';
import { isQuestionOnly, lastNamedTitle } from './planChecks';
import { DISCOVERY_ASK, EXPLICIT_ACTION, LOOKS_LIKE_QUESTION, MENTIONS_POINTER, POINTS_BACK, RECOMMEND_ASK } from './patterns';
import { IntentTargetType } from '../../../intent/IntentTargetType';
import { matchShelf, namedTitles, norm } from '../text/match';
import { describeCandidate, externalFactsFor, titlesAsked } from '../conversation/externalFacts';
import { discussedBook } from '../conversation/discussed';
import {
  asksToLogSession,
  chapterSummaryAsk,
  chapterNamedIn,
  chapterSummaryReply,
  factsAboutBooks,
  FIT_ASK,
  isBookTalk,
  splitCommandAndQuestion,
  tasteSummary,
} from '../conversation/bookTalk';
import { undoFacets, undoLastChange, UNDO_ASK, UNDO_SCOPED } from './undo';
import { MOOD_STOPWORDS } from '../actions/readTools';
import { mainTitle as mainTitleOf } from '../text/match';
import { answerFromChaptersRead } from '../../../../ai/spoiler-answer.service';
import { AppError } from '../../../../../lib/app-error';
import { searchAuthorWorks, searchBookMetadata } from '../../../../metadata/metadata.service';
import { bestCandidate, ownedCopyOf } from '../actions/libraryTools';
import pendingConfirmations from '../../../conversation/PendingConfirmationStore';
import { confirmationResponse } from '../../../pipeline/Replies';
import { AddBookTool, sameAuthors } from '../actions/libraryTools';
import { deleteWork, updateWork } from '../../../../library/library.service';

/**
 * Everything before (and instead of) the model: questions answered from the reader's own
 * data, recommendations, plain commands, undo -- then the model for the rest. Each of these
 * is instant and costs nothing against the daily allowance.
 */
// "can you put klara on my comfort reads shelf" is a request, not a question about shelves (R4-15).
const POLITE_REQUEST =
  /^\s*(?:hey|hi|ok|okay)?[\s,]*(?:can|could|would|will)\s+you\s+(?:please\s+)?(?=(?:put|add|mark|set|move|rate|remove|delete|take|create|make|note|review|start|shelve|file|undo)\b)/i;

// "it" / "that one" in a command: the book the reader themselves last named.
const POINTER_WORD = /\b(it|that one|this one|that book)\b/i;

export async function preRoute({ userId, requestId, message: said, client, session, requestContext, model }: PreRouteInput): Promise<PreRouteOutcome> {
  const [books, shelves] = await Promise.all([loadLibrary(userId), loadShelves(userId)]);
  // A shelf named with shorthand ("Winter tbr") must reach the commands as typed, not spelled out as a status.
  const raw = requestContext.rawMessage ?? said;
  const keep = new Set(
    shelves.filter((s) => norm(raw).includes(norm(s.name)) && !norm(said).includes(norm(s.name))).flatMap((s) => s.name.toLowerCase().split(/\s+/)),
  );
  // A shelf being made takes its name as typed too ("make a new shelf called summer tbr").
  for (const word of (/\b(?:called|named)\s+(.+)$/i.exec(raw)?.[1] ?? '').toLowerCase().split(/\s+/)) if (word) keep.add(word);
  const typed = keep.size > 0 ? normalizeSlang(raw, keep) : said;
  let message = dropPointerLead(typed).replace(POLITE_REQUEST, '').replace(/\?\s*$/, (q) => (POLITE_REQUEST.test(typed) ? '' : q));
  requestContext.library = snapshotOf(books, shelves);
  requestContext.recentExchanges = recentExchanges.get(userId);
  const pageTitle = client.pageBookId ? books.find((b) => b._id === client.pageBookId)?.title : undefined;
  requestContext.page = pageTitle ? { bookTitle: pageTitle } : {};

  const titles = books.map((b) => b.title);
  const recent = recentExchanges.get(userId);
  const lastReply = recent.slice(-1)[0]?.assistant ?? '';
  const lastUserMessage = recent.slice(-1)[0]?.user ?? '';
  // The book the reader themselves last named or asked about, held or not ("who wrote the name of the
  // wind" -> "add it"): not whichever book the assistant's own reply, or an older turn, happened to name.
  const lastUserBook = namedTitles(lastUserMessage, titles)[0] ?? titlesAsked(lastUserMessage)[0] ?? null;
  const lastUserOwned = lastUserBook && titles.includes(lastUserBook) ? lastUserBook : null;
  // On a book's page, "it" and "this one" are that book, before whatever was discussed last.
  const currentTitle = pageTitle ?? lastUserOwned ?? lastNamedTitle(lastReply, titles) ?? session.references.currentBook?.displayName ?? null;
  const shelfNames = shelves.map((s) => s.name);
  // For a question, "that book" is the one they last asked about, even one they don't own.
  const talkedAbout = pageTitle ?? discussedBook(recent, titles) ?? currentTitle;
  const reply = (text: string): PreRouteOutcome => ({ kind: 'reply', response: { success: true, message: text } });
  const plan = (intents: AIIntent[]): PreRouteOutcome => ({ kind: 'plan', plan: { id: requestId, requestId, intents } });

  // "undo" / "undo that": put back what the last message changed.
  if (UNDO_ASK.test(message) || UNDO_SCOPED.test(message)) return reply(await undoLastChange(userId, undoFacets(message), message));

  // "5" after "what would you like to rate Dune?": still the answer, even when another question came in between.
  {
    const stars = bareStars(message);
    const asked = stars ? openQuestions.ratingTitle(userId) : undefined;
    const held = asked ? books.find((b) => b.title === asked) : undefined;
    if (stars && held) {
      openQuestions.clear(userId);
      const rated = plan([{ type: BookIntent.RateBook, confidence: 1, targets: [{ type: IntentTargetType.Book, name: held.title }], parameters: [{ type: IntentParameterType.Rating, value: stars }] }]);
      return { ...rated, pinned: `rate ${held.title} ${stars}` } as PreRouteOutcome;
    }
  }

  // A "yes" with nothing waiting for one (the question expired, or the server restarted).
  if (isConfirmReply(message)) {
    return reply("There's nothing waiting for a yes right now; that question may have expired. Tell me again what you'd like and I'll ask once more.");
  }

  // "started klara, im on page 50 now": the rest is done; the page is the reader's own to record, and the reply says so.
  const pageProgress = /(?:[.;,]\s*|\s+and\s+)\s*(?:i'?m|im|i am|now)\s+(?:on|at)\s+(?:page|p\.?)\s*\d+(?:\s+now)?\s*[.!]*$/i.exec(message);
  if (pageProgress && pageProgress.index > 0) {
    const note = 'I can’t set your page from here: the reader keeps your place as you read, or end a session from the book’s page and say where you stopped.';
    const rest = message.slice(0, pageProgress.index).trim();
    requestContext.rawMessage = rest;
    const inner = await preRoute({ userId, requestId, message: rest, client, session, requestContext, model });
    return inner.kind === 'reply'
      ? { ...inner, response: { ...inner.response, message: `${inner.response.message}\n\n${note}` } }
      : { ...inner, notice: `${inner.notice ?? ''}${note}\n\n` };
  }

  // "read dune for 20 mins yesterday": a session can only be logged in the Journal; say so, don't guess a status.
  // Only that part of the message: "finished circe, 5 stars. also read 40 mins of the hobbit" still does the first part.
  if (asksToLogSession(message)) {
    const note = 'I can’t log a reading session from here yet: add it in the Journal with “Log reading”.';
    const rest = message.replace(/(?:[.;,]\s*|\s+)(?:and\s+|also\s+|plus\s+)*(?:read|reading|spent)\b[^.?!]*?\b\d+(?:\.\d+)?\s*(?:min|mins|minutes|hr|hrs|hours?)\b[^.?!]*$/i, '').trim();
    if (!rest || rest === message.trim() || asksToLogSession(rest)) return reply(`${note} Start a session from the book’s page, or tell me what else you’d like done.`);
    requestContext.rawMessage = rest;
    const inner = await preRoute({ userId, requestId, message: rest, client, session, requestContext, model });
    return inner.kind === 'reply'
      ? { ...inner, response: { ...inner.response, message: `${inner.response.message}\n\n${note}` } }
      : { ...inner, notice: `${inner.notice ?? ''}${note}\n\n` };
  }

  // Two questions in one message ("is it a trilogy? and who wrote piranesi"): each is answered, one after the other.
  const QUESTION_WORD = "(?:who|what|when|where|why|how|which|is|are|was|does|did|do|can|whats|what's|whos|who's|hows|wheres)\\b";
  const twoQuestions =
    new RegExp(`^(.{6,}?\\?)\\s*(?:(?:and|also)\\s+)*(${QUESTION_WORD}[^?]{4,}\\??)$`, 'i').exec(message.trim()) ??
    new RegExp(`^(${QUESTION_WORD}[^?]{3,}?)\\s*[,;]?\\s+(?:(?:and|also)\\s+)+(${QUESTION_WORD}[^?]{4,}\\??)$`, 'i').exec(message.trim());
  if (twoQuestions && !EXPLICIT_ACTION.test(message)) {
    const first = await preRoute({ userId, requestId, message: twoQuestions[1]!, client, session, requestContext: { ...requestContext, rawMessage: twoQuestions[1]! }, model });
    const second = await preRoute({ userId, requestId, message: twoQuestions[2]!, client, session, requestContext: { ...requestContext, rawMessage: twoQuestions[2]! }, model });
    if (first.kind === 'reply' && second.kind === 'reply') {
      return reply(`${first.response.message}\n\n${second.response.message}`);
    }
    // The first is answered from the library; the second needs the model or a plan: that outcome carries the first answer in front.
    if (first.kind === 'reply' && second.kind === 'plan') return { ...second, notice: `${first.response.message}\n\n${second.notice ?? ''}` };
  }

  // "remove the Winter tbr shelf": a shelf, not a book. Deleting one is done from the Shelves page.
  if (/\b(?:delete|remove|get rid of|trash|scrap)\b[^.?!]*\bshel(?:f|ves)\b/i.test(message) && (namedTitles(message, titles).length === 0 || /^(?:please\s+)?(?:delete|remove|get rid of)\s+(?:the\s+|my\s+)?shel(?:f|ves)\b/i.test(message))) {
    const named = shelves.find((s) => norm(message).includes(norm(s.name))) ?? matchShelf(message.replace(/^.*?\b(?:the|my)\s+/i, ''), shelves);
    return reply(
      named
        ? `I can’t delete shelves yet. Open the ⋯ menu beside “${named.name}” on the Shelves page and choose Delete shelf; the books on it stay in your library.`
        : 'I can’t delete shelves yet. Open the ⋯ menu beside the shelf’s name on the Shelves page and choose Delete shelf; the books on it stay in your library.',
    );
  }

  // "rate dune 10 stars": stars only go to 5, so ask instead of quietly picking one.
  {
    const over = message.match(/\b(\d+(?:\.\d+)?)\s*stars?\b/i);
    if (over && Number(over[1]) > 5 && !/\b(?:out of|\/)\s*(?:10|100)\b/i.test(message) && /\b(rate|rated|rating|give|gave|make|set|change|update)\b/i.test(message)) {
      const about = namedTitles(message, titles)[0];
      return reply(`Ratings in Bunko are whole stars from 1 to 5, so I didn’t change anything${about ? ` on ${about}` : ''}. Which would you like, 1 to 5?`);
    }
  }

  // "and the other one too", "same for the stand": which book, and what to do, is not said.
  if (/^(?:and\s+|also\s+)?(?:the\s+)?(?:other|same)\s+(?:one|book)(?:\s+too)?[.!]*$|^(?:and\s+|also\s+)?same for\b|^(?:and\s+)?the other one too[.!]*$/i.test(message.trim()) && namedTitles(message, titles).length === 0) {
    return reply('Which book do you mean, and what should I do with it? Tell me the title, like “mark Circe as finished” or “rate Dune 4”.');
  }

  // "undo that too", "undo the last 3 things": only the latest change can be taken back.
  if (/^undo\b.*\b(?:too|also|again|everything|all|last\s+(?:\d+|two|three|few)|\d+\s+things)\b/i.test(message.trim())) {
    return reply('I can only undo my latest change, one at a time, for half an hour after I make it. Say “undo” to take back the last one.');
  }

  // "where can i buy dune", "buy link for circe": the book's page has "Get a copy" links; the assistant points there.
  {
    const buy = /^(?:(?:hey|ok|so)[,\s]+)?(?:where|how)\s+(?:can|could|do|would|should)\s+(?:i|we)\s+(?:buy|get|order|purchase|find)\s+(?:a\s+|the\s+)?(?:(?:physical\s+)?cop(?:y|ies)\s+of\s+)?(.+?)\s*\??$|^(?:(?:a\s+)?(?:buy|purchase|shop(?:ping)?)\s+links?\s+(?:for|to)|i\s+(?:want|wanna|would like)\s+to\s+buy)\s+(.+?)\s*[.?!]*$/i.exec(message.trim());
    if (buy) {
      const said = (buy[1] ?? buy[2] ?? '').replace(/\b(?:physical|paper|hard\s?back|paperback)\b|\b(?:copy|copies)\b/gi, '').replace(/\s+/g, ' ').trim();
      const held = namedTitles(said, titles)[0] ?? (POINTER_WORD.test(said) ? currentTitle : null);
      if (held) {
        return reply(`Open ${held} from your library: under the title there’s “Get a copy”, with links to Bookshop.org and Amazon.`);
      }
      if (said && !POINTER_WORD.test(said)) {
        return reply(`Add ${said} to your library first (say “add ${said}”). Its page then shows “Get a copy”, with links to Bookshop.org and Amazon.`);
      }
    }
  }

  // "delete my account": not something the assistant can touch.
  if (/\b(?:delete|close|remove|cancel)\s+my\s+(?:account|profile|data)\b/i.test(message)) {
    return reply('I can’t change your account from here. Account and data settings are in Settings.');
  }

  // "put it on a shelf": which one is not said, so none is made up.
  if (/\b(?:put|add|move|stick|place|throw)\b[^.?!]*\b(?:on|to|in|into)\s+(?:a|an|some|the|my)\s+(?:new\s+)?(?:shelf|shelves)\s*[.!]*$/i.test(message.trim()) && !shelves.some((s) => norm(message).includes(norm(s.name)))) {
    return reply(
      shelves.length
        ? `Which shelf? You have ${shelves.map((s) => `“${s.name}”`).join(', ')}. Or say “make a shelf called …” for a new one.`
        : 'You don’t have any shelves yet. Say “make a shelf called …” and I’ll put it there.',
    );
  }

  // "rename space shelf to sci fi faves": renaming is done on the Shelves page.
  if (/\b(?:rename|change the name of|retitle)\b[^.?!]*\bshel(?:f|ves)\b/i.test(message) || (/^(?:(?:can|could|would) you\s+)?(?:please\s+)?rename\b/i.test(message.trim()) && shelves.some((s) => norm(message).includes(norm(s.name))))) {
    const named = shelves.find((s) => norm(message).includes(norm(s.name)));
    return reply(
      `I can’t rename shelves yet. Open the ⋯ menu beside ${named ? `“${named.name}”` : 'the shelf’s name'} on the Shelves page and choose Rename shelf.`,
    );
  }

  // "im about halfway through piranesi, on page 120": where the reader is stays with the reader.
  if (/^(?:i'?m|im|i am)\s+(?:about\s+|around\s+|just\s+)?(?:halfway|half way|(?:on|at)\s+(?:page|p\.?|chapter)\s*\d+|\d+\s*%|(?:a\s+)?(?:third|quarter)\s+(?:of the way\s+)?through)\b/i.test(message.trim()) && !/\?|\b(?:what'?s|whats|what is|what happens|what happened|who|why|how|recap|catch me up)\b/i.test(message)) {
    return reply('I can’t record how far you are from here: the reader keeps your place as you read, or end a session from the book’s page and say where you stopped. Tell me if you’d like the book marked as Reading.');
  }

  // A question about what happens in a book: not answered here, so no spoilers leak and nothing is made up.
  const PLOT_ASK = /\b(?:turn out|twist|spoil\w*|what'?s going on|whats going on|what is going on|what happened|catch me up|recap|who (?:is|was|are|were|did|killed)\b(?!\s+the (?:author|writer|narrator|translator|publisher|illustrator))|villain|(?:the )?ending|how does (?:it|the book) end|does \w+ die|what happens (?:next|at the end|to \w+))/i;
  if (PLOT_ASK.test(message) && !EXPLICIT_ACTION.test(message) && (namedTitles(message, titles).length > 0 || MENTIONS_POINTER.test(message) || pageTitle)) {
    // Answered only from the chapters this reader has read (or all of it, once finished). Nothing past their place is used.
    const subject = namedTitles(message, titles)[0] ?? (MENTIONS_POINTER.test(message) ? currentTitle : undefined) ?? pageTitle ?? undefined;
    const held = subject ? books.find((b) => b.title === subject) : undefined;
    if (held) {
      try {
        const result = await answerFromChaptersRead(userId, held._id, message);
        const scope = held.status === 'FINISHED' ? 'the whole book' : `what you’ve read, up to ${result.readThrough}`;
        return reply(`${result.answer}\n\n(From ${scope}, so nothing later is given away. Answered by AI.)`);
      } catch (error) {
        if (error instanceof AppError) return reply(error.message);
      }
    }
    return reply('I don’t answer questions about what happens in a book here, so nothing gets spoiled or made up. To catch up safely, ask for a summary of a chapter you’ve read, like “summarize chapter 2 of Piranesi”, or open the book and use its chapter summaries.');
  }

  // Fixing the book that was just added: "no, i mean the susanna clarke one", "swap piranesi for piranesi by susanna clarke".
  const swap = /^(?:swap|replace|change)\s+(.+?)\s+(?:for|with|to)\s+(.+)$/i.exec(message.trim());
  const meant = /^(?:no[,.!\s]+)?(?:wait[,.!\s]+)?(?:i\s+(?:mean|meant)\s+(?:the\s+)?(.+?)(?:\s+(?:one|version|edition|book))?|(?:it'?s|its|it is)\s+the\s+(.+?)\s+(?:one|version|edition))\s*[.!]*$/i.exec(message.trim());
  const otherEdition =
    /^(?:no[,.!\s]+)?(?:(?:the|a)\s+)?(?:other|different|another)\s+(?:edition|version|one|book)\b/i.test(message.trim()) ||
    // "thats the wrong edition of emma, can you swap it"
    /\b(?:wrong|different)\s+(?:edition|version|copy)\b/i.test(message);
  if ((swap || meant || otherEdition) && !EXPLICIT_ACTION.test(message.replace(/^(?:swap|replace|change)\b/i, ''))) {
    const old = swap ? namedTitles(swap[1]!, titles)[0] : (otherEdition ? namedTitles(message, titles)[0] : undefined) ?? currentTitle;
    if (!old) return reply('Which book should I swap? Tell me its title, like “swap Piranesi for Piranesi by Susanna Clarke”.');
    if (otherEdition || !(swap || meant)) {
      return reply(`Tell me more about the ${old} you meant, like its author (“${old} by …”), and I’ll swap it.`);
    }
    const detail = (swap ? swap[2]! : (meant![1] ?? meant![2])!).trim();
    // "susanna clarke" is an author; "piranesi by susanna clarke" is the whole thing.
    const wanted = /\bby\b/i.test(detail) ? detail : `${mainTitleOf(old)} by ${detail}`;
    // Asked first, then done in one step: the new book is added, and only then is the old copy taken out by its
    // own id (the two can share a title, so a name would pick the wrong one).
    const heldOld = books.find((b) => b.title === old);
    if (!heldOld) return reply('Which book should I swap? Tell me its title, like “swap Piranesi for Piranesi by Susanna Clarke”.');
    const wantedBy = /\s+by\s+(.+)$/i.exec(wanted)?.[1];
    if (wantedBy && heldOld.authors.length > 0 && sameAuthors(heldOld.authors, [wantedBy])) {
      return reply(`${heldOld.title} by ${heldOld.authors[0]} is already the one in your library.`);
    }
    const label = `${heldOld.title}${heldOld.authors[0] ? ` by ${heldOld.authors[0]}` : ''}`;
    pendingConfirmations.put(userId, {
      label,
      cancelMessage: `Okay, ${label} stays in your library.`,
      run: async () => {
        const added = await new AddBookTool().execute({ bookName: wanted }, { userId, requestId });
        if (!added.success) return added.message ?? `I couldn't find "${wanted}", so ${label} stays.`;
        if (added.data?.workId && added.data.workId !== heldOld._id) {
          // The new copy carries on where the old one was.
          if (heldOld.status !== 'WANT_TO_READ') await updateWork(userId, added.data.workId, { status: heldOld.status });
          await deleteWork(userId, heldOld._id);
        }
        return `${added.message ?? ''} I took ${label} out of your library.`.trim();
      },
    });
    return {
      kind: 'reply',
      response: confirmationResponse(requestId, message, `Swap ${label} for “${wanted}”?`, 'Yes, swap it', 'Your reading history, notes and review of the old copy stay.'),
    };
  }

  // "add it to my tbr" after a question about a book the reader doesn't hold: "it" is that book.
  if (!pageTitle && lastUserBook && POINTER_WORD.test(message) && EXPLICIT_ACTION.test(message) && namedTitles(message, titles).length === 0) {
    message = message.replace(POINTER_WORD, lastUserBook);
  }

  // What the model is given to answer about a book: the reader's record of it and what the catalogues say.
  const answerAbout = async (subject: string[], asked: string): Promise<string> => {
    const catalogue = await externalFactsFor(subject.length > 0 ? subject : titlesAsked(message), titles);
    // "Is it for me?": what this reader loved and gave up on, so the verdict is theirs and not generic.
    const taste = FIT_ASK.test(asked) || FIT_ASK.test(message) ? tasteSummary(books) : undefined;
    requestContext.facts =
      [await factsAboutBooks(books.filter((b) => subject.includes(b.title))), catalogue && `From the book catalogues:\n${catalogue}`, taste && `About this reader's taste:\n${taste}`]
        .filter(Boolean)
        .join('\n') || undefined;
    // A book the library doesn't hold and the catalogues don't know: the model would only be guessing (and, for a
    // lesser-known title, making up an author and a plot), so it isn't asked.
    const wanted = subject.length > 0 ? subject : titlesAsked(message);
    if (!catalogue && wanted.length > 0 && !wanted.some((t) => titles.includes(t))) {
      return `I couldn’t find “${wanted[0]}” in the book catalogues just now, so I won’t guess what it’s about. Try again in a minute, check the spelling, or add it by hand and I’ll go by your own notes.`;
    }
    return (await model.answerSafely(asked, requestContext).catch(() => '')).trim();
  };

  // "give me some books of X": X's books from the catalogues when the library has none by them (the planner would
  // only search the library, and answer "nothing matches").
  const booksBy = /\b(?:books?|novels?|works|titles|stories)\s+(?:of|by|from|written by)\s+(.+?)\s*[?.!]*$/i.exec(message.trim());
  if (booksBy && !EXPLICIT_ACTION.test(message) && !/\bmy\b/i.test(booksBy[1]!)) {
    const who = booksBy[1]!.trim();
    const squash = (t: string) => norm(t).replace(/ /g, '');
    const whoKey = squash(who);
    const inLibrary = books.some((b) => b.authors.some((a) => squash(a).includes(whoKey) || whoKey.includes(squash(a))));
    if (whoKey.length >= 3 && !inLibrary) {
      // The author's own record first (their books by number of editions); a plain search when no record matches.
      const byRecord = await Promise.race([searchAuthorWorks(who).catch(() => []), new Promise<never[]>((resolve) => setTimeout(() => resolve([]), 6_000))]);
      const found = byRecord.length >= 3 ? byRecord : await Promise.race([searchBookMetadata(who).catch(() => []), new Promise<never[]>((resolve) => setTimeout(() => resolve([]), 9_000))]);
      // Their own books, best known first: no interviews, collections or box sets, one line per title.
      const NOT_A_BOOK = /\b(interviews?|conversations?|collected|collection|omnibus|box(?:ed)? set|anthology|selected|reader|companion|biography|guide to|essays?|letters|trilogy|saga|quartet)\b/i;
      const seen = new Set<string>();
      const theirs = found
        .filter((c) => c.authors.some((a) => squash(a).includes(whoKey) || whoKey.includes(squash(a))))
        .filter((c) => !NOT_A_BOOK.test(c.title) && (c.authors.length === 1 || squash(c.authors[0]!).includes(whoKey) || whoKey.includes(squash(c.authors[0]!))))
        .map((c, at) => ({ c, at }))
        .sort((x, y) => (y.c.readers ?? 0) - (x.c.readers ?? 0) || x.at - y.at)
        .map((x) => x.c)
        .filter((c) => (seen.has(norm(c.title)) ? false : (seen.add(norm(c.title)), true)))
        .slice(0, 6);
      if (theirs.length === 0) {
        return reply(`I couldn’t find books by “${who}” in the book catalogues, so I won’t guess. Try the name as it’s printed on the cover, or add a book of theirs by title.`);
      }
      const lines = theirs.map((c) => `- ${c.title}${c.firstPublishYear ? ` (${c.firstPublishYear})` : ''}`);
      return reply(`Books by ${theirs[0]!.authors[0] ?? who} from the catalogues:\n${lines.join('\n')}\nSay “add” and a title to put one on your list.`);
    }
  }

  // A line in another script with nothing else to it ("போர்த் தொழில் பழகு") is a title, not a command or a question:
  // looked up, not answered with "I'm not sure what to change".
  if (/[^\u0000-\u024F\s\p{P}\p{S}]/u.test(message) && message.trim().split(/\s+/).length <= 8 && !EXPLICIT_ACTION.test(message) && !isBookTalk(message) && namedTitles(message, titles).length === 0) {
    const title = message.trim();
    const found = await Promise.race([searchBookMetadata(title).catch(() => []), new Promise<never[]>((resolve) => setTimeout(() => resolve([]), 9_000))]);
    const best = bestCandidate(title, found)?.candidate;
    if (best) return reply(`${describeCandidate(best)}\nSay “add ${best.title}” to put it on your list.`);
    return reply(`I couldn’t find “${title}” in the book catalogues just now. Try again in a minute, or add it by hand.`);
  }

  // "summarize chapter 3 of this book": that chapter's text, summarized -- never a library search
  // (the planner once read "Chapter 1" as a title and found nothing).
  const chapterAsk = chapterSummaryAsk(message) ?? chapterSummaryAsk(withPageBook(message, pageTitle));
  if (chapterAsk) {
    const named = namedTitles(message, titles)[0];
    const title = named ?? pageTitle ?? currentTitle;
    const book = books.find((b) => b.title === title);
    if (!book) {
      return reply('Which book is that chapter in? Tell me its title, like "summarize chapter 1 of Piranesi", or open the book first and say "this book".');
    }
    return reply(await chapterSummaryReply(userId, book, chapterAsk, client.pageChapterId));
  }

  // "what happens in the customs house": a chapter named in the message, of the book on the page or the one named.
  if (/\b(?:summar\w*|recap|what happens|what happened|tell me about|explain|gist)\b/i.test(message)) {
    const aboutTitle = namedTitles(message, titles)[0] ?? pageTitle ?? currentTitle;
    const aboutBook = books.find((b) => b.title === aboutTitle);
    const chapter = aboutBook ? await chapterNamedIn(userId, aboutBook._id, message) : null;
    if (aboutBook && chapter) return reply(await chapterSummaryReply(userId, aboutBook, { name: chapter.label }));
  }

  // "add the hobbit to my tbr and tell me what its about": do the command, and answer the question first.
  const compound = splitCommandAndQuestion(message);
  if (compound && !RECOMMEND_ASK.test(compound.question)) {
    const command = withPageBook(compound.command, pageTitle);
    const quick = parseCommands(command, titles, shelfNames);
    const planned = quick ? { id: requestId, requestId, intents: quick } : await model.planWithRetry(command, requestContext);
    const about = planned.intents[0]?.targets?.[0]?.name;
    const answer = await answerAbout(about ? [about] : [], about ? `${compound.question} (the book in question: ${about})` : compound.question);
    return { kind: 'plan', plan: planned, ...(answer ? { notice: `${answer}\n\n` } : {}) };
  }

  // "tell me about X", "is it worth reading?": a question about a book itself, answered by the
  // model from the book's own details -- not a record of the reader's, and not a command.
  // "Who wrote X" is the library's to answer for a book it holds; for one it doesn't, the catalogues are.
  const asksAuthorOfOther = /\bwho (?:wrote|is the author of)\b/i.test(message) && namedTitles(message, titles).length === 0 && titlesAsked(message).length > 0;
  if ((isBookTalk(message) || asksAuthorOfOther) && !RECOMMEND_ASK.test(message)) {
    const named = namedTitles(message, titles);
    // "it" / "this one" means the book on the page, or the one just discussed.
    const pointer = named.length === 0 && MENTIONS_POINTER.test(message) ? talkedAbout : null;
    const answer = await answerAbout(pointer ? [pointer] : named, pointer ? `${message} (the book in question: ${pointer})` : withPageBook(message, pageTitle));
    if (answer) return reply(answer);
  }

  // Questions about the reader's own records, answered from their data.
  const isQuestion = LOOKS_LIKE_QUESTION.test(message.trim()) || isQuestionOnly(message);
  if (isQuestion) {
    // "whats on my tbr and what have i rated 4 or higher?": each part is answered, none dropped.
    const parts = message.split(/\?\s+|\s+and\s+(?=(?:what|which|how|who|whats|what's|where|do|did|have|show)\b)|\s*,\s*and\s+(?=(?:what|which|how|who|whats|what's|where|do|did|have|show)\b)/i).map((p) => p.trim().replace(/\?+$/, '')).filter((p) => p.split(/\s+/).length >= 2);
    if (parts.length >= 2 && parts.length <= 4) {
      const answers: string[] = [];
      const unanswered: string[] = [];
      for (const part of parts) {
        const one = await answerFromLibrary(withPageBook(part + '?', pageTitle), { userId, books, shelves, currentTitle });
        if (one) answers.push(one);
        else unanswered.push(part);
      }
      if (answers.length === parts.length) return reply(answers.join(' '));
      if (answers.length > 0) {
        // A part about a book the library does not hold ("whats ponniyin selvan about") is the catalogues' to answer.
        const stillUnanswered: string[] = [];
        if (titlesAsked(message).length > 0 || talkedAbout) {
          for (const part of unanswered) {
            const about = await answerAbout(talkedAbout && MENTIONS_POINTER.test(part) ? [talkedAbout] : [], part);
            if (about) answers.push(about);
            else stillUnanswered.push(part);
          }
        } else stillUnanswered.push(...unanswered);
        if (stillUnanswered.length === 0) return reply(answers.join(' '));
        return reply(`${answers.join(' ')} I couldn’t answer “${stillUnanswered.join('”, “')}” from your library, so I left that part out.`);
      }
    }
    const answer = await answerFromLibrary(withPageBook(message, pageTitle), { userId, books, shelves, currentTitle });
    if (answer) return reply(answer);
  }

  // A question about a book the records couldn't answer ("who's the narrator in X", "how many pages is X"):
  // the model, with what is known about the book, instead of the planner (which only searches the library).
  if (isQuestion && !RECOMMEND_ASK.test(message) && !EXPLICIT_ACTION.test(message)) {
    const named = namedTitles(message, titles);
    const pointer = named.length === 0 && MENTIONS_POINTER.test(message) ? talkedAbout : null;
    const subject = pointer ? [pointer] : named;
    if (subject.length > 0) {
      const answer = await answerAbout(subject, pointer ? `${message} (the book in question: ${pointer})` : message);
      if (answer) return reply(answer);
    }
  }

  // "what should I read next?" needs no planning.
  if (RECOMMEND_ASK.test(message) && !EXPLICIT_ACTION.test(message)) {
    // What this reader loved and gave up on, so a suggestion is theirs and not generic.
    // "something like X": what the catalogues say X is, so "like" means something even for a book not on their shelves.
    const likeCatalogue = DISCOVERY_ASK.test(message) ? await externalFactsFor(titlesAsked(message).slice(0, 1)) : undefined;
    requestContext.facts = [tasteSummary(books), likeCatalogue && `The book they want something like (catalogue):\n${likeCatalogue}`].filter(Boolean).join('\n') || undefined;
    const intents: AIIntent[] = [
      { type: BookIntent.RecommendBook, confidence: 1, targets: [], parameters: [{ type: IntentParameterType.Text, value: message }] },
    ];
    // "something like Piranesi": their own list first, then the model for books beyond it.
    // Beyond their own list: books like one they named, a mood or topic they gave, or no waiting list to pick from at all.
    const hasMood = norm(message).split(' ').some((w) => w.length >= 4 && !MOOD_STOPWORDS.has(w));
    // A mood nothing on the waiting list is described as: the list would only be padding, so the model answers alone.
    const moodWords = norm(message).split(' ').filter((w) => w.length >= 4 && !MOOD_STOPWORDS.has(w));
    const listMatchesMood = books.some((b) => b.status === 'WANT_TO_READ' && moodWords.some((w) => norm([b.title, ...b.authors, ...b.genres, b.seriesName ?? ''].join(' ')).includes(w)));
    if (hasMood && !DISCOVERY_ASK.test(message) && !listMatchesMood) intents.splice(0, 1);
    if (DISCOVERY_ASK.test(message) || hasMood || !books.some((b) => b.status === 'WANT_TO_READ')) {
      intents.push({ type: BookIntent.AskQuestion, confidence: 1, targets: [], parameters: [] });
    }
    return plan(intents);
  }

  // "rate dune 4", "finished circe", "put dune on my sci-fi shelf": no model needed.
  const quick = parseCommands(withPageBook(message, pageTitle), titles, shelfNames);
  if (quick) {
    // "finished circe, 4 stars and put it on comfort reads": "it" is the book this message
    // names, not whatever the last turn was about.
    const named = namedTitles(message, titles);
    if (named.length === 1) {
      for (const i of quick) {
        i.targets = i.targets.map((t) => (t.type === IntentTargetType.Book && POINTS_BACK.test(t.name.trim()) ? { ...t, name: named[0]! } : t));
      }
    }
    await splitUnownedLists(quick, books);
    // "make that 4 stars", "note: ...": "that" is the book the conversation is about.
    const POINTER_NAME = /^(?:it|this|that|this one|that one|that book|this book)$/i;
    if (currentTitle) {
      for (const i of quick) {
        i.targets = i.targets.map((t) => (t.type === IntentTargetType.Book && POINTER_NAME.test(t.name.trim()) ? { ...t, name: currentTitle } : t));
      }
    }
    // "i want to rate piranesi" for a book not in the library: nothing is added without being asked.
    const lone = quick.length === 1 && quick[0]!.type === BookIntent.RateBook && quick[0]!.parameters.some((p) => p.type === IntentParameterType.Rating) ? quick[0]!.targets[0]?.name : undefined;
    if (lone && !POINTER_NAME.test(lone.trim()) && !titles.some((t) => norm(t) === norm(lone) || namedTitles(lone, titles).length > 0)) {
      return reply(`${lone} isn't in your library yet. Have you read it? Say “finished ${lone}, 4 stars” and I'll add it with your rating, or “add ${lone}” first.`);
    }
    return plan(quick);
  }

  try {
    return { kind: 'plan', plan: await model.planWithRetry(withPageBook(message, pageTitle), requestContext) };
  } catch (error) {
    // The planner couldn't produce a plan; a question still deserves an answer.
    if ((error as { code?: string })?.code === 'PROVIDER_VALIDATION_ERROR' && LOOKS_LIKE_QUESTION.test(message)) {
      const answer = await model.answerSafely(message, requestContext).catch(() => '');
      if (answer) return reply(answer);
    }
    throw error;
  }
}

/**
 * "finished emma and circe", "add the hobbit and the martian to my tbr": when the whole text is not a book anyone
 * has (nor one the catalogue knows), it is a list, and each part becomes its own command. Titles that hold an "and"
 * ("Pride and Prejudice") are known to the catalogue as a whole, so they stay together.
 */
async function splitUnownedLists(intents: AIIntent[], books: { title: string }[]): Promise<void> {
  const separators = /\s*,\s*(?:and\s+)?|\s+(?:and|&)\s+/i;
  for (let at = 0; at < intents.length; at++) {
    const intent = intents[at]!;
    const target = intent.targets.find((t) => t.type === IntentTargetType.Library || t.type === IntentTargetType.Book);
    if (!target || ![BookIntent.AddBook, BookIntent.SetStatus].includes(intent.type as BookIntent)) continue;
    const whole = target.name.trim();
    const pieces = whole.split(separators).map((p) => p.trim()).filter(Boolean);
    if (pieces.length < 2 || ownedCopyOf(whole, books)) continue;
    if (pieces.every((p) => ownedCopyOf(p, books))) continue;
    // "piranesi and klara and the sun" where both books are owned: split at the "and" that separates them, whatever the catalogue says.
    const owned = ownedSegments(whole, books);
    if (owned) {
      intents.splice(at, 1, ...owned.map((name) => ({ ...intent, parameters: intent.parameters.map((p) => ({ ...p })), targets: intent.targets.map((t) => (t === target ? { ...t, name } : t)) })));
      at += owned.length - 1;
      continue;
    }
    const found = bestCandidate(whole, await searchBookMetadata(whole).catch(() => []));
    if (found && found.score >= 90) continue;
    intents.splice(at, 1, ...pieces.map((name) => ({ ...intent, parameters: intent.parameters.map((p) => ({ ...p })), targets: intent.targets.map((t) => (t === target ? { ...t, name } : t)) })));
    at += pieces.length - 1;
  }
}

// Cuts "a and b and c" into pieces that are each a book already in the library, or null when it cannot be done.
function ownedSegments(whole: string, books: { title: string }[]): string[] | null {
  const parts = whole.split(/(\s*,\s*(?:and\s+)?|\s+(?:and|&)\s+)/i);
  const words = parts.filter((_, i) => i % 2 === 0);
  const seps = parts.filter((_, i) => i % 2 === 1);
  const best: (string[] | null)[] = new Array(words.length + 1).fill(null);
  best[words.length] = [];
  for (let i = words.length - 1; i >= 0; i--) {
    for (let j = i; j < words.length; j++) {
      const rest = best[j + 1];
      if (!rest) continue;
      let name = words[i]!.trim();
      for (let k = i; k < j; k++) name += seps[k]! + words[k + 1]!.trim();
      if (ownedCopyOf(name, books)) {
        best[i] = [name, ...rest];
        break;
      }
    }
  }
  return best[0] && best[0].length >= 2 ? best[0] : null;
}
