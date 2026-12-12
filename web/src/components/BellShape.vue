<script setup lang="ts">
/** A modular dumbbell (or one half of it): steel grip, collars and bar ends; accent plates, each with its near face. */
import type { BellPiece } from '@/lib/rig'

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
}
defineProps<{ pieces: BellPieceDraw[]; uid: string }>()
</script>

<template>
  <g v-for="(p, i) in pieces" :key="i">
    <rect
      :x="p.x - p.w / 2" :y="p.y - p.h / 2" :width="p.w" :height="p.h" :rx="p.rx" :ry="p.ry"
      :transform="`rotate(${p.rot} ${p.x} ${p.y})`"
      :fill="p.kind === 'plate' ? `url(#iron${uid})` : p.kind === 'grip' ? 'var(--steel-lo)' : 'var(--steel)'"
      :stroke="p.kind === 'plate' ? 'color-mix(in oklab, var(--accent-2) 55%, black)' : 'color-mix(in oklch, var(--fg) 25%, var(--bg))'" stroke-width="0.5"
    />
    <template v-if="p.face">
      <ellipse :cx="p.face.x" :cy="p.face.y" :rx="p.face.rx" :ry="p.face.ry" :transform="`rotate(${p.rot} ${p.face.x} ${p.face.y})`" fill="color-mix(in oklab, var(--accent) 82%, white)" stroke="color-mix(in oklab, var(--accent-2) 55%, black)" stroke-width="0.45" />
      <ellipse :cx="p.face.x" :cy="p.face.y" :rx="p.face.rx * 0.72" :ry="p.face.ry * 0.72" :transform="`rotate(${p.rot} ${p.face.x} ${p.face.y})`" fill="none" stroke="color-mix(in oklab, var(--accent-2) 70%, black)" stroke-opacity="0.35" stroke-width="0.6" />
    </template>
  </g>
</template>
