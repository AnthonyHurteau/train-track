import { createRouter, createWebHistory } from 'vue-router'
import { useAuth } from '@/stores/auth'
import { pageLeave } from '@/lib/pageLeave'

declare module 'vue-router' {
  interface RouteMeta {
    public?: boolean
    hideTabs?: boolean
  }
}

export const router = createRouter({
  history: createWebHistory(),
  // wait for the outgoing page to fade out before scrolling, or it jumps on screen (see lib/pageLeave)
  scrollBehavior: async (to, from, saved) => {
    if (from.matched.length && to.path !== from.path) await pageLeave()
    return saved ?? { top: 0 }
  },
  routes: [
    { path: '/login', component: () => import('@/views/LoginView.vue'), meta: { public: true } },
    { path: '/password', component: () => import('@/views/PasswordView.vue') },
    {
      path: '/',
      component: () => import('@/layouts/AppShell.vue'),
      children: [
        { path: '', component: () => import('@/views/HomeView.vue') },
        { path: 'workouts', component: () => import('@/views/WorkoutsView.vue') },
        { path: 'workouts/:id', component: () => import('@/views/WorkoutView.vue'), props: true, meta: { hideTabs: true } },
        { path: 'exercises', component: () => import('@/views/ExercisesView.vue') },
        { path: 'history', component: () => import('@/views/HistoryView.vue') },
        { path: 'session', component: () => import('@/views/SessionView.vue'), meta: { hideTabs: true } },
        { path: 'exercises/:id', component: () => import('@/views/ExerciseView.vue'), props: true, meta: { hideTabs: true } },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.beforeEach(async (to) => {
  const auth = useAuth()
  if (!auth.checked) await auth.refresh().catch(() => {})
  if (to.meta.public) return auth.me ? '/' : true
  if (!auth.me) return { path: '/login', query: to.fullPath !== '/' ? { next: to.fullPath } : {} }
  if (auth.me.mustChangePassword && to.path !== '/password') return '/password'
  return true
})
