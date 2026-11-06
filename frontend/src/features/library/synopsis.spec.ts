import { test, expect } from '@playwright/test';
import { cleanSynopsis } from './synopsis';

const story = 'This is the way the world ends, for the last time. A season of endings has begun, and it starts with the great red rift.';

test.describe('cleanSynopsis (R2-27)', () => {
  test('drops a press quote, its attribution and an award line', () => {
    const raw = `"Intricate and extraordinary." - New York Times on The Fifth Season (A New York Times Notable Book of 2015) WINNER OF THE HUGO AWARD FOR BEST NOVEL 2016 ${story}`;
    expect(cleanSynopsis(raw)).toBe(story);
  });

  test('drops a bestseller banner', () => {
    expect(cleanSynopsis(`NEW YORK TIMES BESTSELLER • ${story}`)).toBe(story);
    expect(cleanSynopsis(`THE EMOTIONAL NEW NOVEL FROM THE BESTSELLING AUTHOR In Tokyo, there is a street of bookshops where every reader eventually ends up, one way or another.`)).toBe(
      'In Tokyo, there is a street of bookshops where every reader eventually ends up, one way or another.',
    );
  });

  test('leaves ordinary descriptions, and ones that are a quotation, alone', () => {
    expect(cleanSynopsis(story)).toBe(story);
    const quoted = '"கல்கி கிருஷ்ணமூர்த்தி அவர்களின் புகழ் பெற்ற வரலாற்று நாவல்களுள் ஒன்று பார்த்திபன் கனவு." இந்த நாவல் சோழர்கள் காலத்தில் நடந்ததாக எழுதப்பட்டது.';
    expect(cleanSynopsis(quoted)).toBe(quoted);
    expect(cleanSynopsis('I AM NOT A MONSTER. I was born in the north and raised by wolves, as it happens, and nobody ever believed me.')).toBe(
      'I AM NOT A MONSTER. I was born in the north and raised by wolves, as it happens, and nobody ever believed me.',
    );
  });

  test('drops an award line and banner, a film tie-in, and a wall of review quotes (R18-09)', () => {
    expect(cleanSynopsis(`Winner of the 2021 Women's Prize for Fiction A SUNDAY TIMES & NEW YORK TIMES BESTSELLER… ______ ${story}`)).toBe(story);
    expect(cleanSynopsis(`PICTURE directed by Denis Villeneuve, starring Timothée Chalamet, Zendaya… ${story}`)).toBe(story);
    expect(cleanSynopsis(`'A marvel of imagination…' NEW YORK TIMES 'Spellbinding' — THE NEW YORK TIMES BOOK REVIEW ${story}`)).toBe(story);
    expect(cleanSynopsis('a victorian epic of one family across four generations, told with great warmth and a sharp, clear eye for detail.')).toBe(
      'A victorian epic of one family across four generations, told with great warmth and a sharp, clear eye for detail.',
    );
  });

  test('a description that opens with dialogue is left alone', () => {
    const dialogue = '"Come here," she said, and the whole village turned to look at the girl who had walked out of the sea in the night.';
    expect(cleanSynopsis(dialogue)).toBe(dialogue);
  });

  test('markdown emphasis is shown as plain text (R3-05)', () => {
    const raw = `**From the *New York Times* bestselling author of *Jonathan Strange & Mr. Norrell*, an intoxicating, hypnotic novel.** ${story}`;
    expect(cleanSynopsis(raw)).toBe(`From the New York Times bestselling author of Jonathan Strange & Mr. Norrell, an intoxicating, hypnotic novel. ${story}`);
    expect(cleanSynopsis(`${story} 2 * 3 * 4 stays maths.`)).toBe(`${story} 2 * 3 * 4 stays maths.`);
  });
});

test.describe('cleanSynopsis, round 19', () => {
  const story = "Piranesi's house is no ordinary building: its rooms are infinite, its corridors endless, its walls lined with thousands upon thousands of statues, each one different from all the others.";

  test('a tagline about the author, a review quote and a magazine name are all dropped', () => {
    const raw = `The spectacular new novel from the bestselling author of JONATHAN STRANGE & MR NORRELL, 'one of our greatest living authors' NEW YORK MAGAZINE ______ ${story}`;
    expect(cleanSynopsis(raw)).toBe(story);
  });

  test('a film tie-in banner and its cast list are dropped', () => {
    const dune = 'Set on the desert planet Arrakis, Dune is the story of the boy Paul Atreides, heir to a noble family tasked with ruling an inhospitable world where the only thing of value is the spice melange.';
    const raw = `MAJOR MOTION PICTURE directed by Denis Villeneuve, starring Timothée Chalamet, Zendaya, Jason Momoa, Oscar Isaac, Rebecca Ferguson, and Javier Bardem. ${dune}`;
    expect(cleanSynopsis(raw)).toBe(dune);
  });
});

test.describe('cleanSynopsis, round 23', () => {
  test('bookseller bullet points and a trailing edition note are dropped', () => {
    const blurb = "Harry Potter has never even heard of Hogwarts when the letters start dropping on the doormat at number four, Privet Drive, each one addressed in green ink.";
    expect(cleanSynopsis(`* Cult children's classic - 156,000 copies sold * Film deal soon to be signed * ${blurb} Reprint.`)).toBe(blurb);
  });
});
