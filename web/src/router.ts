import { createRouter, createWebHistory } from 'vue-router'
import { useAuth } from '@/stores/auth'
import { pageLeave } from '@/lib/pageLeave'
import { takeUpdate } from '@/lib/pwa'
import { isDemo } from '@/lib/demo'

declare module 'vue-router' {
  interface RouteMeta {
    public?: boolean
    hideTabs?: boolean
    /** Admins only (everyone else goes Home). */
    admin?: boolean
  }
}

export const router = createRouter({
  history: createWebHistory(),
  // wait for the outgoing page to fade out before scrolling, or it jumps on screen (see lib/pageLeave)
  scrollBehavior: async (to, from, saved) => {
    if (from.matched.length && to.path !== from.path) await pageLeave()
    if (saved) return saved
    // the same page with another query (History's tabs): stay where the page is
    if (from.matched.length && to.path === from.path && to.hash === from.hash) return false
    // `/exercises/:id#progress`: open on that section (the page fades in already there)
    if (to.hash && document.querySelector(to.hash)) return { el: to.hash, top: 28 }
    return { top: 0 }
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
        { path: 'admin', component: () => import('@/views/AdminView.vue'), meta: { hideTabs: true, admin: true } },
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
  if (to.meta.admin && !auth.me.admin) return '/'
  if (to.path === '/password' && isDemo()) return '/' // no password in the demo
  return true
})

// A new deploy waiting (lib/pwa): load the next page fresh under it. After the guards above and any
// in-page "leave?" checks, so a cancelled navigation never reloads.
router.beforeResolve((to, from) => (from.matched.length && takeUpdate(to.fullPath) ? false : true))
