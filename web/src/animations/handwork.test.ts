import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ExerciseAnimation from '@/components/ExerciseAnimation.vue'
import { BUILT_IN } from '.'
import { forearmsOnThighs, handsTogether } from './seated'
import { handOf, layers } from '@/lib/layers'
import { BASE_BOX, BONES, CHAIR, GRIPPER, PROFILES, bells, frameBox, gripperPieces, heldItems, poseAlong, sampleProfile, solve3, type Pose, type Vec3 } from '@/lib/rig'

const origin = { x: 116, y: 206 }
const U = [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1]
const sub = (a: Vec3, b: Vec3) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z
const len = (a: Vec3) => Math.hypot(a.x, a.y, a.z)
const unit = (a: Vec3) => {
  const l = len(a)
  return { x: a.x / l, y: a.y / l, z: a.z / l }
}
const stand = (near: Partial<Pose['near']>): Pose => ({ lean: 0, neck: 0, near: { upperArm: 0, forearm: 0, thigh: 0, shin: 0, foot: 90, ...near } })

describe('the hand', () => {
  it('is neutral by default: thumb along the forearm front, palm to the middle, hand in line with the forearm', () => {
    const b = solve3(stand({ forearm: 90 })) // forearm level, forwards
    const s = b.left
    expect(s.thumb.y).toBeCloseTo(-1, 6) // thumb up
    expect(s.palm.x).toBeCloseTo(1, 6) // the left palm faces the body's middle (+x)
    expect(dot(s.handU, unit(sub(s.wrist, s.elbow)))).toBeCloseTo(1, 6)
    expect(len(sub(s.hand, s.wrist))).toBeCloseTo(BONES.hand, 6)
  })

  it('twist turns the palm: supinated up, pronated down, on both sides', () => {
    for (const s of ['left', 'right'] as const) {
      expect(solve3(stand({ forearm: 90, twist: 90 }))[s].palm.y).toBeCloseTo(-1, 6)
      expect(solve3(stand({ forearm: 90, twist: -90 }))[s].palm.y).toBeCloseTo(1, 6)
    }
  })

  it('wrist flexion bends the hand towards the palm, deviation towards the thumb', () => {
    const up = solve3(stand({ forearm: 90, twist: 90, wrist: 40 })).left
    expect(up.hand.y).toBeLessThan(up.wrist.y - 3) // palm up + flexed: the hand rises
    const tilt = solve3(stand({ wristDev: 25 })).left // arm hanging, thumb forwards
    expect(tilt.handU.z).toBeGreaterThan(0.35) // the hand swings forwards
    expect(tilt.thumb.y).toBeLessThan(-0.35) // and the thumb points up
    // the frame stays orthonormal
    expect(dot(tilt.handU, tilt.thumb)).toBeCloseTo(0, 6)
    expect(dot(tilt.handU, tilt.palm)).toBeCloseTo(0, 6)
  })

  it('a neutral handle runs along the thumb; held at the end, the bell sticks out past it', () => {
    const b = solve3(stand({ forearm: 90 }))
    const [mid] = bells(b, 'near', 'neutral')
    const [end] = bells(b, 'near', 'end')
    expect(mid!.axis.y).toBeCloseTo(-1, 6)
    expect(dot(sub(mid!.center, b.left.hand), mid!.axis)).toBeCloseTo(0, 6)
    expect(dot(sub(end!.center, b.left.hand), b.left.thumb)).toBeGreaterThan(2)
    // an across handle is unchanged
    expect(bells(b, 'near')[0]!.axis).toEqual({ x: 1, y: 0, z: 0 })
  })
})

describe('wrist curls', () => {
  const curl = BUILT_IN['wrist-curl']!
  const rev = BUILT_IN['reverse-wrist-curl']!

  it('sit with the forearms along the tops of the thighs, wrists past the knees', () => {
    for (const p of [...curl.keyframes, ...rev.keyframes]) {
      const b = solve3(p)
      const s = b.left
      expect(s.wrist.z).toBeGreaterThan(s.knee.z + 2)
      // the forearm's underside on the thigh's top, halfway along it
      const t = 0.75
      const thighTop = s.hip.y + (s.knee.y - s.hip.y) * t - sampleProfile(PROFILES.thigh, t).r - (sampleProfile(PROFILES.thigh, t).s ?? 0)
      const fz = s.hip.z + (s.knee.z - s.hip.z) * t
      const k = (fz - s.elbow.z) / (s.wrist.z - s.elbow.z)
      const forearmY = s.elbow.y + (s.wrist.y - s.elbow.y) * k
      expect(Math.abs(thighTop - (forearmY + sampleProfile(PROFILES.forearm, 0.5).r))).toBeLessThan(2.5)
    }
  })

  it('curl palms up, reverse curl palms down; the bells go up and down with the wrist', () => {
    const top = solve3(curl.keyframes[0]!)
    const bottom = solve3(curl.keyframes.at(-1)!)
    expect(top.left.palm.y).toBeLessThan(-0.6)
    expect(solve3(rev.keyframes[0]!).left.palm.y).toBeGreaterThan(0.6)
    const [bt] = bells(top, 'pair', 'neutral')
    const [bb] = bells(bottom, 'pair', 'neutral')
    expect(bb!.center.y - bt!.center.y).toBeGreaterThan(6)
  })

  it('keep the two bells clear of each other between the knees', () => {
    for (const u of U) {
      const b = solve3(poseAlong(curl.keyframes, u))
      const [l, r] = bells(b, 'pair', 'neutral')
      const inner = (bell: typeof l) => Math.min(...[-1, 1].map((k) => Math.abs(bell!.center.x + bell!.axis.x * k * bell!.halfLen)))
      expect(inner(l) + inner(r)).toBeGreaterThan(4)
    }
  })

  it('frame a close-up of the forearms, never more than 1.6 times the standard scale', () => {
    const [, , w] = frameBox(curl, 'side', origin).split(' ').map(Number) as [number, number, number]
    expect(w).toBeLessThan(BASE_BOX.w)
    expect(w).toBeGreaterThanOrEqual(BASE_BOX.w / 1.6 - 0.1)
  })

  it('forearmsOnThighs keeps the given hand', () => {
    const p = forearmsOnThighs({ twist: 30, wrist: 10 })
    expect(p.near.twist).toBe(30)
    expect(p.near.wrist).toBe(10)
  })
})

describe('overhead triceps extension', () => {
  const ex = BUILT_IN['overhead-triceps-extension']!

  it('keeps both hands on the bell, elbows up by the head, only the forearms moving', () => {
    for (const p of ex.keyframes) {
      const b = solve3(p)
      expect(Math.abs(b.left.hand.x + 3.4)).toBeLessThan(0.05)
      expect(b.right.hand.x).toBeCloseTo(-b.left.hand.x, 6)
      expect(b.left.elbow.y).toBeLessThan(b.left.shoulder.y - 20)
    }
    const top = solve3(ex.keyframes[0]!)
    const bottom = solve3(ex.keyframes.at(-1)!)
    expect(top.left.hand.y).toBeLessThan(top.head.y - 30) // locked out overhead
    expect(bottom.left.hand.z).toBeLessThan(bottom.head.z - 8) // the bell behind the head
  })

  it('handsTogether solves the forearm swing for a hand position', () => {
    const arm = handsTogether({ upperArm: 170, armOut: 0, forearm: 200 }, 6)
    expect(solve3(stand(arm)).left.hand.x).toBeCloseTo(-6, 2)
  })
})

describe('standing wrist work', () => {
  it('hammer tilts: a bell in each hand, held at one end, tilts up then down with the wrist only', () => {
    const ex = BUILT_IN['hammer-tilt']!
    expect(ex.dumbbell).toEqual({ grip: 'pair', handle: 'end' })
    expect(bells(solve3(ex.keyframes[0]!), 'pair', 'end')).toHaveLength(2)
    const [top] = bells(solve3(ex.keyframes[0]!), 'near', 'end')
    const [bottom] = bells(solve3(ex.keyframes.at(-1)!), 'near', 'end')
    expect(top!.axis.y).toBeLessThan(-0.3) // front end up
    expect(bottom!.axis.y).toBeGreaterThan(0.4) // front end down
    expect(solve3(ex.keyframes[0]!).left.wrist).toEqual(solve3(ex.keyframes.at(-1)!).left.wrist)
  })

  it('wrist rotations: a bell in each hand, elbows at 90°, standing up, then turned out flat', () => {
    const ex = BUILT_IN['wrist-rotation']!
    expect(ex.dumbbell).toEqual({ grip: 'pair', handle: 'end' })
    const b0 = solve3(ex.keyframes[0]!)
    const b1 = solve3(ex.keyframes.at(-1)!)
    expect(Math.abs(b0.left.wrist.y - b0.left.elbow.y)).toBeLessThan(2) // forearm level
    expect(bells(b0, 'near', 'end')[0]!.axis.y).toBeLessThan(-0.95) // standing up
    const flat = bells(b1, 'near', 'end')[0]!.axis
    expect(Math.abs(flat.y)).toBeLessThan(0.1)
    expect(flat.x).toBeLessThan(-0.9) // out to the (left) side
  })

  it('forearm muscles turn with the twist', () => {
    const ex = BUILT_IN['wrist-curl']!
    expect(solve3(ex.keyframes[0]!).left.twist).toBeGreaterThan(80)
  })
})

describe('gripper', () => {
  const ex = BUILT_IN['gripper']!

  it('is a built-in: a hand gripper in the near hand, no dumbbell', () => {
    expect(ex.gripper).toBe(true)
    expect(ex.dumbbell).toBeUndefined()
    expect(heldItems(ex, solve3(ex.keyframes[0]!)).map((b) => b.key)).toEqual(['bell-l:palm', 'bell-l:fingers', 'bell-l:spring'])
  })

  it('its handles spread as the fingers open; the spring stays above the thumb', () => {
    const gap = (p: Pose) => {
      const [palm, fingers] = gripperPieces(solve3(p))
      const end = (b: typeof palm) => ({ x: b!.center.x + b!.axis.x * b!.halfLen, y: b!.center.y + b!.axis.y * b!.halfLen, z: b!.center.z + b!.axis.z * b!.halfLen })
      return len(sub(end(fingers), end(palm)))
    }
    const shut = gap(ex.keyframes[0]!)
    const open = gap(ex.keyframes.at(-1)!)
    expect(open - shut).toBeGreaterThan(GRIPPER.open * 0.8)
    for (const p of ex.keyframes) {
      const b = solve3(p)
      const spring = gripperPieces(b)[2]!
      expect(dot(sub(spring.center, b.left.hand), b.left.thumb)).toBeGreaterThan(5)
    }
  })

  it('layers with the hand that holds it, behind the fist', () => {
    expect(handOf('bell-l:spring')).toBe('farm-l')
    expect(handOf('bell-r')).toBe('farm-r')
    expect(handOf('bell')).toBeUndefined()
    const parts = [{ key: 'trunk', depth: 0 }, { key: 'farm-l', depth: 1, group: 'arm-l' }]
    const out = layers(parts, [{ key: 'bell-l:palm', depth: 9, hand: 'farm-l', half: 'back' as const }])
    expect(out).toHaveLength(2)
    expect(out[1]!.kind === 'run' && out[1]!.under.length).toBe(1)
  })

  it('draws without a timeline glitch', () => {
    const html = mount(ExerciseAnimation, { props: { spec: ex, at: 0.5, timeline: false } }).html()
    expect(html).not.toMatch(/NaN/)
  })
})

describe('chair family', () => {
  it('Bulgarian split squat: front sole on the floor, rear ankle resting on the seat, all the way down', () => {
    const ex = BUILT_IN['bulgarian-split-squat']!
    expect(ex.plant).toBe('far')
    for (const u of U) {
      const b = solve3(poseAlong(ex.keyframes, u))
      const floor = b.right.ankle.y + BONES.ankleHeight
      const seatTop = floor - CHAIR.height
      // rear (near) ankle just above the seat, within a unit (keyframes are solved every quarter)
      expect(Math.abs(seatTop - b.left.ankle.y - 6.5), `ankle ${u}`).toBeLessThan(1.2)
      // the rear knee drops below the hip, never through the floor
      expect(b.left.knee.y).toBeGreaterThan(b.left.hip.y)
      expect(b.left.knee.y).toBeLessThan(floor - 4)
    }
    const top = solve3(ex.keyframes[0]!)
    const bottom = solve3(ex.keyframes.at(-1)!)
    expect(bottom.pelvis.y - top.pelvis.y).toBe(0) // (pelvis is the origin)
    expect(bottom.right.ankle.y - top.right.ankle.y).toBeLessThan(-20) // the hips sink: the floor comes up
  })

  it('one-arm row: both soles on the floor, the free hand flat on the seat, the rowing elbow pulled past the torso', () => {
    const ex = BUILT_IN['one-arm-row']!
    expect(ex.hands).toBe('flat')
    expect(ex.chair?.facing).toBe(180)
    for (const p of ex.keyframes) {
      const b = solve3(p)
      expect(b.left.ankle.y).toBeCloseTo(b.right.ankle.y, 1)
      const floor = b.left.ankle.y + BONES.ankleHeight
      expect(b.right.wrist.y).toBeCloseTo(floor - CHAIR.height - 3.5, 1)
    }
    const top = solve3(ex.keyframes[0]!)
    expect(top.left.elbow.y).toBeLessThan(top.left.shoulder.y + 9) // up by the torso
  })
})

describe('close-ups', () => {
  it('a one-hand close-up frames just that arm, tighter than a two-hand one', () => {
    const one = Number(frameBox(BUILT_IN['gripper']!, 'side', origin).split(' ')[2])
    const two = Number(frameBox(BUILT_IN['wrist-curl']!, 'side', origin).split(' ')[2])
    expect(one).toBeLessThan(two)
    expect(one).toBeGreaterThanOrEqual(BASE_BOX.w / 2.6 - 0.1)
  })
})
