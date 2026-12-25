<script setup lang="ts">
/**
 * A dumbbell (or one half of it): steel grip, collars and bar ends; accent plates, each with its near face.
 * A fixed dumbbell's hex heads are prisms: their side is the hull of the two end hexagons (a corner up), with
 * the edges that face the camera, and their near face a hexagon.
 */
import type { BellPiece, Vec } from '@/lib/rig'

export interface BellPieceDraw {
  kind: BellPiece['kind']
  x: number
  y: number
  w: number
  h: number
  rx: number
  ry: number
  rot: number
  face?: { x: number; y: number; rx: number; ry: number }
  /** An ab wheel's spokes, on screen. */
  spokes?: { a: Vec; b: Vec }[]
}
defineProps<{ pieces: BellPieceDraw[]; uid: string }>()

/** Hexagon corners, one pointing up (as a hex head is often held): cos/sin of 30°, 90°, … */
const HEX = [30, 90, 150, 210, 270, 330].map((d) => [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)] as const)
const K = Math.sqrt(3) / 2
const pts = (xy: [number, number][]) => xy.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ')
/** Half the distance between a hex head's two end centres (each end's half-width `rx` comes off the length). */
const half = (p: BellPieceDraw) => Math.max(0, p.w / 2 - p.rx)
/** Side of a hex head, unrotated: the hull of its two end hexagons, a corner up and down. */
function hexSide(p: BellPieceDraw): string {
  const h = half(p)
  const e = K * p.rx
  return pts([
    [p.x - h - e, p.y - p.ry / 2], [p.x - h, p.y - p.ry], [p.x + h, p.y - p.ry], [p.x + h + e, p.y - p.ry / 2],
    [p.x + h + e, p.y + p.ry / 2], [p.x + h, p.y + p.ry], [p.x - h, p.y + p.ry], [p.x - h - e, p.y + p.ry / 2],
  ])
}
/** The upper face, which catches the light. */
const hexTop = (p: BellPieceDraw) => pts([[p.x - half(p), p.y - p.ry], [p.x + half(p), p.y - p.ry], [p.x + half(p), p.y - p.ry / 2], [p.x - half(p), p.y - p.ry / 2]])
/** The two edges along the head that face the camera. */
const hexEdges = (p: BellPieceDraw) =>
  [-0.5, 0.5].map((k) => ({ x1: p.x - half(p), x2: p.x + half(p), y: p.y + k * p.ry }))
const hexFace = (f: NonNullable<BellPieceDraw['face']>, scale = 1) => pts(HEX.map(([c, s]) => [f.x + c * f.rx * scale, f.y + s * f.ry * scale]))
const EDGE = 'color-mix(in oklab, var(--accent-2) 55%, black)'
/** Turns drawn across a coil spring seen from the side. */
const COIL_TURNS = 4
/** The bike's tubes and flywheel: muted like the chair, so the figure stays in front. */
const FRAME = 'color-mix(in oklch, var(--fg) 30%, var(--bg-elev))'
const FRAME_FACE = 'color-mix(in oklch, var(--fg) 24%, var(--bg-elev))'
/** An ab wheel: a dark rubber tyre round an accent rim. */
const TYRE = 'color-mix(in oklch, var(--fg) 26%, var(--bg-elev))'
const TYRE_EDGE = 'color-mix(in oklch, var(--fg) 12%, var(--bg))'
</script>

<template>
  <g v-for="(p, i) in pieces" :key="i">
    <template v-if="p.kind === 'hex'">
      <polygon :points="hexSide(p)" :transform="`rotate(${p.rot} ${p.x} ${p.y})`" :fill="`url(#iron${uid})`" :stroke="EDGE" stroke-width="0.5" stroke-linejoin="round" />
      <g :transform="`rotate(${p.rot} ${p.x} ${p.y})`">
        <polygon :points="hexTop(p)" fill="white" fill-opacity="0.14" />
        <line v-for="(l, j) in hexEdges(p)" :key="j" :x1="l.x1" :x2="l.x2" :y1="l.y" :y2="l.y" :stroke="EDGE" stroke-opacity="0.45" stroke-width="0.4" />
      </g>
      <template v-if="p.face">
        <polygon :points="hexFace(p.face)" :transform="`rotate(${p.rot} ${p.face.x} ${p.face.y})`" fill="color-mix(in oklab, var(--accent) 82%, white)" :stroke="EDGE" stroke-width="0.45" stroke-linejoin="round" />
        <polygon :points="hexFace(p.face, 0.62)" :transform="`rotate(${p.rot} ${p.face.x} ${p.face.y})`" fill="none" :stroke="EDGE" stroke-opacity="0.3" stroke-width="0.5" stroke-linejoin="round" />
      </template>
    </template>
    <rect
      v-else
      :x="p.x - p.w / 2" :y="p.y - p.h / 2" :width="p.w" :height="p.h" :rx="p.rx" :ry="p.ry"
      :transform="`rotate(${p.rot} ${p.x} ${p.y})`"
      :fill="p.kind === 'plate' ? `url(#iron${uid})` : p.kind === 'grip' ? 'var(--steel-lo)' : p.kind === 'frame' ? FRAME : p.kind === 'tyre' ? TYRE : 'var(--steel)'"
      :stroke="p.kind === 'plate' ? 'color-mix(in oklab, var(--accent-2) 55%, black)' : 'color-mix(in oklch, var(--fg) 25%, var(--bg))'" stroke-width="0.5"
    />
    <g v-if="p.kind === 'coil'" :transform="`rotate(${p.rot} ${p.x} ${p.y})`">
      <line v-for="k in COIL_TURNS" :key="k" :x1="p.x + (k / (COIL_TURNS + 1) - 0.5) * (p.w - 2 * p.rx)" :x2="p.x + (k / (COIL_TURNS + 1) - 0.5) * (p.w - 2 * p.rx)" :y1="p.y - p.ry" :y2="p.y + p.ry" stroke="color-mix(in oklch, var(--fg) 25%, var(--bg))" stroke-width="0.35" />
    </g>
    <template v-if="p.face && p.kind === 'frame'">
      <ellipse :cx="p.face.x" :cy="p.face.y" :rx="p.face.rx" :ry="p.face.ry" :transform="`rotate(${p.rot} ${p.face.x} ${p.face.y})`" :fill="FRAME_FACE" stroke="color-mix(in oklch, var(--fg) 25%, var(--bg))" stroke-width="0.5" />
      <ellipse :cx="p.face.x" :cy="p.face.y" :rx="p.face.rx * 0.82" :ry="p.face.ry * 0.82" :transform="`rotate(${p.rot} ${p.face.x} ${p.face.y})`" fill="none" stroke="color-mix(in oklch, var(--fg) 25%, var(--bg))" stroke-opacity="0.5" stroke-width="0.5" />
      <ellipse :cx="p.face.x" :cy="p.face.y" :rx="p.face.rx * 0.16" :ry="p.face.ry * 0.16" :transform="`rotate(${p.rot} ${p.face.x} ${p.face.y})`" fill="var(--steel)" stroke="color-mix(in oklch, var(--fg) 25%, var(--bg))" stroke-width="0.4" />
    </template>
    <template v-else-if="p.face && p.kind === 'tyre'">
      <ellipse :cx="p.face.x" :cy="p.face.y" :rx="p.face.rx" :ry="p.face.ry" :transform="`rotate(${p.rot} ${p.face.x} ${p.face.y})`" :fill="TYRE" :stroke="TYRE_EDGE" stroke-width="0.5" />
      <ellipse :cx="p.face.x" :cy="p.face.y" :rx="p.face.rx * 0.74" :ry="p.face.ry * 0.74" :transform="`rotate(${p.rot} ${p.face.x} ${p.face.y})`" :fill="`url(#iron${uid})`" :stroke="EDGE" stroke-width="0.45" />
      <line v-for="(s, j) in p.spokes" :key="j" :x1="s.a.x" :y1="s.a.y" :x2="s.b.x" :y2="s.b.y" :stroke="EDGE" stroke-opacity="0.75" stroke-width="1.3" stroke-linecap="round" />
      <ellipse :cx="p.face.x" :cy="p.face.y" :rx="p.face.rx * 0.2" :ry="p.face.ry * 0.2" :transform="`rotate(${p.rot} ${p.face.x} ${p.face.y})`" fill="var(--steel)" :stroke="TYRE_EDGE" stroke-width="0.4" />
    </template>
    <template v-else-if="p.face && p.kind === 'coil'">
      <ellipse :cx="p.face.x" :cy="p.face.y" :rx="p.face.rx" :ry="p.face.ry" :transform="`rotate(${p.rot} ${p.face.x} ${p.face.y})`" fill="var(--steel)" stroke="color-mix(in oklch, var(--fg) 25%, var(--bg))" stroke-width="0.45" />
      <ellipse :cx="p.face.x" :cy="p.face.y" :rx="p.face.rx * 0.5" :ry="p.face.ry * 0.5" :transform="`rotate(${p.rot} ${p.face.x} ${p.face.y})`" fill="var(--bg)" stroke="color-mix(in oklch, var(--fg) 25%, var(--bg))" stroke-width="0.4" />
    </template>
    <template v-else-if="p.face && p.kind !== 'hex'">
      <ellipse :cx="p.face.x" :cy="p.face.y" :rx="p.face.rx" :ry="p.face.ry" :transform="`rotate(${p.rot} ${p.face.x} ${p.face.y})`" fill="color-mix(in oklab, var(--accent) 82%, white)" stroke="color-mix(in oklab, var(--accent-2) 55%, black)" stroke-width="0.45" />
      <ellipse :cx="p.face.x" :cy="p.face.y" :rx="p.face.rx * 0.72" :ry="p.face.ry * 0.72" :transform="`rotate(${p.rot} ${p.face.x} ${p.face.y})`" fill="none" stroke="color-mix(in oklab, var(--accent-2) 70%, black)" stroke-opacity="0.35" stroke-width="0.6" />
    </template>
  </g>
</template>
