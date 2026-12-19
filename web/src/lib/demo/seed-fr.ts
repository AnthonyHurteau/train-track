/**
 * The demo's program in French. A real account's workouts are its own data, kept as typed (seeded in English
 * at the first sign-in); the demo is a showcase, so a French visitor's starts out in French. Applied once, when
 * the demo's data is made (`freshState`): like an account's, it then stays as it is. Demo chunk only.
 */
import type { Rotations, Workout } from '../types'

const WORKOUTS: Record<string, { name: string; focus: string; notes: string }> = {
  a: {
    name: 'Haut du corps · Poussée',
    focus: 'Pectoraux · Épaules · Triceps',
    notes:
      'Supersets : faites l’exercice 1, puis le 2, reposez-vous 60–75 s et recommencez, 3 tours. Finissez chaque série en sentant qu’il ne vous reste qu’une ou deux répétitions propres.',
  },
  b: {
    name: 'Jambes et gainage',
    focus: 'Quadriceps · Fessiers · Ischios · Mollets',
    notes: 'Jamais la veille d’un match. Supersets : 1+2, 3+4, puis le dead bug et le vélo.',
  },
  c: {
    name: 'Haut du corps · Tirage',
    focus: 'Dos · Biceps · Épaules postérieures',
    notes: 'Supersets : 1+2, 3+4, puis le curl marteau et le gainage latéral.',
  },
  d: {
    name: 'Circuit corps entier',
    focus: 'Semaines de hockey · plus léger pour les jambes',
    notes:
      'Facultatif. À faire à la place de B quand un match approche. 40 s d’effort / 20 s de repos par exercice, 4 tours, puis 10 min de vélo à allure régulière.',
  },
  forearm: {
    name: 'Finisher avant-bras',
    focus: 'Prise · Tir · Maniement de la crosse',
    notes:
      'Environ 10 minutes, deux fois par semaine, après A ou C. Les tendons du coude récupèrent plus lentement que les muscles. Une douleur vive au coude ou au poignet : arrêtez cet exercice pendant une semaine.',
  },
}

const NOTES: Record<string, string> = {
  Easy: 'Facile',
  'Feet on the couch if easy': 'Pieds sur le canapé si c’est trop facile',
  Slow: 'Lentement',
  '20 sec hard / 40 sec easy': '20 s intense / 40 s facile',
  Steady: 'Allure régulière',
  '2–3 sets': '2–3 séries',
  '2–3 sets, lighter weight': '2–3 séries, charge plus légère',
  '45–60 sec': '45–60 s',
}

/** The seed workouts in French (what has no French stays as it is). */
export function workoutsInFrench(workouts: Workout[]): Workout[] {
  return workouts.map((w) => ({
    ...w,
    ...WORKOUTS[w.id],
    blocks: w.blocks.map((b) => ({ ...b, items: b.items.map((i) => (i.note && NOTES[i.note] ? { ...i, note: NOTES[i.note] } : i)) })),
  }))
}

/** The seed rotation in French. */
export function rotationsInFrench(r: Rotations): Rotations {
  return { ...r, rotations: r.rotations.map((x) => (x.id === 'main' && x.name === 'Main' ? { ...x, name: 'Principale' } : x)) }
}

/** For the test: every seed workout and note has its French. */
export const FRENCH = { workouts: WORKOUTS, notes: NOTES }
