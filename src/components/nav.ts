// One place for every navigation entry, so the phone bar, the More sheet,
// the desktop sidebar and the Home quick actions never drift apart.
export interface NavItem {
  to: string
  label: string
  icon: string
  desc: string
}
export interface NavGroup {
  id: string
  title: string
  items: NavItem[]
}

export const SOCIAL: NavItem = { to: '/community/social', label: 'Social Hub', icon: 'forum', desc: 'Posts, polls and campus chatter' }
export const LOST_FOUND: NavItem = { to: '/community/lost-found', label: 'Lost & Found', icon: 'search', desc: 'Report or find lost items' }
export const MARKET: NavItem = { to: '/community/marketplace', label: 'Marketplace', icon: 'storefront', desc: 'Buy and sell with students' }
export const CONNECT: NavItem = { to: '/connect', label: 'Data & SMS', icon: 'signal', desc: 'Buy data bundles, send bulk SMS' }
export const EXECUTIVES: NavItem = { to: '/community/executives', label: 'Executives', icon: 'diversity_3', desc: 'Meet your SRC leaders' }

/** The phone bottom bar (More is added by the shell). */
export const PRIMARY: NavItem[] = [
  { to: '/home', label: 'Home', icon: 'dashboard', desc: 'Your day at a glance' },
  { ...SOCIAL, label: 'Community' },
  { to: '/toolkit', label: 'Toolkit', icon: 'terminal', desc: 'Timetable, GPA and study tools' },
  { to: '/hostels', label: 'Hostels', icon: 'home_work', desc: 'Find and book accommodation' },
]

export const GROUPS: NavGroup[] = [
  {
    id: 'community',
    title: 'Community',
    items: [SOCIAL, LOST_FOUND, MARKET, { to: '/clubs', label: 'Clubs', icon: 'groups', desc: 'Societies and associations' }],
  },
  {
    id: 'campus',
    title: 'Campus',
    items: [
      { to: '/events', label: 'Events', icon: 'event', desc: 'What’s on and RSVPs' },
      { to: '/hostels', label: 'Hostels', icon: 'home_work', desc: 'Find and book accommodation' },
      { to: '/directory', label: 'Directory', icon: 'contact_phone', desc: 'Offices and contacts' },
      { to: '/documents', label: 'Documents', icon: 'description', desc: 'SRC policies and forms' },
    ],
  },
  {
    id: 'src',
    title: 'SRC',
    items: [
      { to: '/voice', label: 'SRC Voice', icon: 'support_agent', desc: 'Raise a concern, track replies' },
      EXECUTIVES,
    ],
  },
  {
    id: 'services',
    title: 'Services',
    items: [CONNECT],
  },
  {
    id: 'me',
    title: 'Me',
    items: [
      { to: '/profile', label: 'Profile & ID', icon: 'badge', desc: 'Your SRC card and QR link' },
      { to: '/toolkit#tasks', label: 'Tasks', icon: 'task_alt', desc: 'Assignments and deadlines' },
      { to: '/settings', label: 'Settings', icon: 'settings', desc: 'Notifications, password, account' },
    ],
  },
]

export const STAFF = {
  admin: { to: '/admin', label: 'Admin panel', icon: 'admin_panel_settings', desc: 'Moderate, verify, publish' },
  dev: { to: '/dev', label: 'Developer', icon: 'monitoring', desc: 'Health and usage' },
} satisfies Record<string, NavItem>

/** Old `/community?tab=` links keep working. Unknown or missing tabs open the Social Hub. */
const TAB_PATHS: Record<string, string> = {
  social: 'social',
  lostfound: 'lost-found',
  'lost-found': 'lost-found',
  market: 'marketplace',
  marketplace: 'marketplace',
  executives: 'executives',
}
export function communityRedirect(search: string): string {
  const params = new URLSearchParams(search)
  const sub = TAB_PATHS[params.get('tab') ?? ''] ?? 'social'
  params.delete('tab')
  const rest = params.toString()
  return `/community/${sub}${rest ? `?${rest}` : ''}`
}

/** Is `pathname` inside this nav item (ignoring any #hash)? */
export function isActivePath(pathname: string, to: string) {
  if (to.includes('#')) return false // shortcuts into a page section never own the highlight
  const base = to
  if (base === '/community/social' && pathname.startsWith('/post/')) return true
  return pathname === base || pathname.startsWith(base + '/')
}
