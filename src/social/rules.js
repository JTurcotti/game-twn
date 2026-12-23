// The social puzzle (B4): which player action works on which cat, from its traits x its current mood class.
// Pure data + one function, so docs/social.md can mirror it and tests can reason about it.
// Each cell: [trustDelta, reaction, moodNudge] ; a function cell gets (cat, info) and returns the same shape.
// info = { dist, trust, greeted }   (greeted: a successful sniff on this cat in the last 30 s)

export const RANGE = { slowBlink: 6, meow: 6, sit: 6, sniff: 1.2, headBump: 1.2, pounce: 1.2, groom: 1.2 };
export const TOUCHING = new Set(['sniff', 'headBump', 'pounce', 'groom']);

const F = (v) => ({ fear: v }), I = (v) => ({ irritation: v });
const calm = { fear: -0.1, contentment: 0.08 };

export const RULES = {
  slowBlink: {
    fearful: (c, i) => (i.dist >= 2 ? [9, 'accept', { fear: -0.25, contentment: 0.05 }, 'from a distance']
      : [-2, 'avoid', F(0.1), 'from up close']),
    irritated: [3, 'accept', I(-0.15)],
    sleepy: [1, 'ignore', null],
    playful: [2, 'accept', null],
    interested: [4, 'accept', calm],
    content: [5, 'accept', { contentment: 0.1 }],
    aloof: [4, 'accept', { interest: 0.08 }],
  },
  sniff: {
    fearful: [-6, 'flee', F(0.3)],
    irritated: [-5, 'hiss', I(0.2)],
    sleepy: [-4, 'hiss', { irritation: 0.3, fear: 0.1 }],
    playful: [4, 'accept', { interest: 0.05 }],
    interested: [7, 'approach', { interest: 0.1, fear: -0.1 }],
    content: [5, 'accept', { contentment: 0.05 }],
    aloof: (c) => (c.traits.boldness >= 0.5 ? [3, 'accept', { interest: 0.1 }, ': it is bold enough'] : [-2, 'avoid', F(0.1), ': too shy for that yet']),
  },
  headBump: {
    fearful: [-9, 'flee', F(0.35)],
    irritated: [-8, 'swat', I(0.25)],
    sleepy: [-6, 'hiss', I(0.3)],
    playful: [4, 'accept', null],
    interested: [9, 'purr', { contentment: 0.2, interest: 0.05 }],
    content: [9, 'purr', { contentment: 0.15 }],
    aloof: (c) => (c.traits.sociability >= 0.45 ? [5, 'accept', { contentment: 0.1 }] : [-3, 'avoid', I(0.1), ': not a cuddly cat']),
  },
  pounce: {
    fearful: [-10, 'flee', F(0.4)],
    irritated: [-9, 'swat', I(0.3)],
    sleepy: [-8, 'hiss', { irritation: 0.35, fear: 0.15 }],
    playful: [10, 'play', { interest: 0.1, contentment: 0.1 }],
    interested: [-3, 'avoid', I(0.1)],
    content: [-3, 'ignore', I(0.1)],
    aloof: [-4, 'avoid', I(0.15)],
  },
  groom: {
    fearful: [-7, 'flee', F(0.3)],
    irritated: [-8, 'swat', I(0.25)],
    sleepy: (c, i) => (i.trust >= 50 ? [5, 'purr', { contentment: 0.1 }, 'once it trusts you'] : [-5, 'hiss', I(0.25), 'before it trusts you']),
    playful: [-2, 'ignore', I(0.05)],
    interested: (c, i) => (i.trust >= 45 && c.traits.sociability >= 0.6 ? [6, 'accept', { contentment: 0.15 }, 'once it trusts you']
      : [-2, 'avoid', I(0.08), 'before it trusts you']),
    content: (c, i) => (i.trust >= 35 && c.traits.sociability >= 0.5 ? [10, 'purr', { contentment: 0.2 }, 'once it trusts you']
      : [-3, 'avoid', I(0.1), c.traits.sociability >= 0.5 ? 'before it trusts you' : ': not a cuddly cat']),
    aloof: [-3, 'avoid', I(0.1)],
  },
  meow: {
    fearful: [1, 'ignore', null], irritated: [-1, 'ignore', I(0.05)], sleepy: [0, 'ignore', null],
    playful: [3, 'accept', { interest: 0.1 }], interested: [3, 'accept', { interest: 0.1 }],
    content: [3, 'accept', { interest: 0.08 }], aloof: [3, 'accept', { interest: 0.1 }],
  },
  sit: {
    fearful: [3, 'accept', F(-0.15)], irritated: [1, 'ignore', I(-0.1)], sleepy: [1, 'ignore', null],
    playful: [3, 'accept', null], interested: [3, 'accept', { interest: 0.05 }],
    content: [3, 'accept', { contentment: 0.05 }], aloof: [3, 'accept', { interest: 0.08 }],
  },
};

// Headbumps need a sniff hello first: without one, a friendly cat simply steps back.
const NO_GREETING = [-4, 'avoid', I(0.08), 'without a sniff hello first'];

// Resolve an action against a cat. Returns { delta, reaction, nudge, qualifier }. delta is before diminishing returns.
export function resolve(name, cls, cat, info) {
  let cell = RULES[name][cls];
  if (name === 'headBump' && !info.greeted && (cls === 'interested' || cls === 'content' || cls === 'aloof')) cell = NO_GREETING;
  if (typeof cell === 'function') cell = cell(cat, info);
  const [delta, reaction, nudge, qualifier] = cell;
  return { delta, reaction, nudge: nudge || null, qualifier: qualifier || null };
}

const VERB = { slowBlink: 'slow blinks', sniff: 'a sniff hello', headBump: 'head-bumps', pounce: 'play-pounces',
  groom: 'being groomed', meow: 'meows', sit: 'you sitting nearby', sprint: 'being sprinted at' };
const WHEN = { sleepy: 'while napping', fearful: 'when scared', irritated: 'when irritated', playful: 'when playful',
  interested: 'when curious', content: 'when content', aloof: 'when aloof', any: '' };

// Journal fact, e.g. "likes slow blinks from a distance when scared", "hates play-pounces when irritated".
export function factFor(name, cls, delta, qualifier) {
  if (Math.abs(delta) < 1.5 && name !== 'slowBlink') return null;   // shrugs teach nothing
  const verb = delta >= 6 ? 'loves' : delta > 0 ? 'likes' : delta <= -6 ? 'hates' : 'dislikes';
  const inline = qualifier && !qualifier.startsWith(':') ? ' ' + qualifier : '';
  const tail = qualifier && qualifier.startsWith(':') ? qualifier : '';
  return `${verb} ${VERB[name]}${inline}${WHEN[cls] ? ' ' + WHEN[cls] : ''}${tail}`;
}
