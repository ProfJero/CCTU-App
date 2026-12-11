import { expect, test, type Page } from '@playwright/test'

const PW = process.env.E2E_PASSWORD ?? ''
const STUDENT = process.env.E2E_STUDENT_ID ?? '0999000101'
const UNVERIFIED = process.env.E2E_UNVERIFIED_EMAIL ?? 'e2e.unverified@test.local'
const SUPER = process.env.E2E_SUPER_EMAIL ?? 'e2e.super@test.local'
const SHOTS = process.env.E2E_SHOTS // directory for screenshots, optional
const stamp = Date.now().toString(36)

function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message + (process.env.E2E_STACK ? '\n' + e.stack : '')))
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_BLOCKED|net::/.test(m.text())) errors.push(m.text()) })
  return errors
}
async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png`, fullPage: false })
}
async function login(page: Page, id: string) {
  await page.goto('/login')
  await page.getByLabel('Student ID or Email').fill(id)
  await page.getByLabel('Password', { exact: true }).fill(PW)
  await page.getByRole('button', { name: /sign in|log in|login/i }).first().click()
  await expect(page).toHaveURL(/\/home/)
}
const noHorizontalScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)

test.describe('public', () => {
  test('protected pages redirect to login', async ({ page }) => {
    await page.goto('/toolkit')
    await expect(page).toHaveURL(/\/login/)
    await expect(page.getByLabel('Student ID or Email')).toBeVisible()
    await noHorizontalScroll(page)
    await shot(page, 'login')
  })
  test('register form validates passwords', async ({ page }) => {
    await page.goto('/register')
    await page.getByLabel('Full Name').fill('Test Person')
    await page.getByLabel('Student ID').fill('0999123456')
    await page.getByLabel('Email', { exact: true }).fill('someone@example.com')
    await page.locator('#reg-password').fill('abcdefgh1')
    await page.getByLabel('Confirm Password').fill('different1')
    await shot(page, 'register')
    // Browser-native validation or our toast must stop submission: still on /register.
    await page.getByRole('button', { name: /create|sign up|register/i }).first().click()
    await expect(page).toHaveURL(/\/register/)
  })
  test('wrong password is rejected', async ({ page }) => {
    await page.goto('/login')
    await page.getByLabel('Student ID or Email').fill(STUDENT)
    await page.getByLabel('Password', { exact: true }).fill('wrong-password-123')
    await page.getByRole('button', { name: /sign in|log in|login/i }).first().click()
    await expect(page.getByText(/invalid|incorrect/i).first()).toBeVisible()
    await expect(page).toHaveURL(/\/login/)
  })
  test('unknown pages show a friendly 404', async ({ page }) => {
    await page.goto('/this-page-does-not-exist')
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
    await expect(page.getByRole('link', { name: /sign in|go home|home/i }).first()).toBeVisible()
    await noHorizontalScroll(page)
  })
  test('external links go through the leaving page', async ({ page }) => {
    await page.goto('/out?to=' + encodeURIComponent('https://example.com/page'))
    await expect(page.getByRole('heading', { name: /leaving CCTU SRC for example\.com/i })).toBeVisible()
    await page.goto('/out?to=' + encodeURIComponent('javascript:alert(1)'))
    await expect(page.getByRole('heading', { name: /can’t be opened/ })).toBeVisible()
    await page.goto('/out?to=' + encodeURIComponent('http://example.com'))
    await expect(page.getByRole('heading', { name: /can’t be opened/ })).toBeVisible()
  })
  test('unknown SRC card codes say so', async ({ page }) => {
    await page.goto('/c/AAAAAAAAAAAAAAAAAAAAAAAA')
    await expect(page.getByRole('heading', { name: 'Card not found' })).toBeVisible()
    await noHorizontalScroll(page)
  })
  test('PWA manifest and service worker', async ({ page }) => {
    const r = await page.request.get('/manifest.webmanifest')
    const m = await r.json()
    expect(m.id).toBeTruthy()
    expect(m.icons.some((i: { purpose?: string }) => i.purpose?.includes('maskable'))).toBe(true)
    expect(m.shortcuts.map((s: { url: string }) => s.url)).toEqual(expect.arrayContaining(['/community/social', '/community/marketplace']))
    expect(m.screenshots.length).toBeGreaterThanOrEqual(2)
    for (const s of m.screenshots) expect((await page.request.get(s.src)).status()).toBe(200)
    expect((await page.request.get('/sw.js')).status()).toBe(200)
    expect((await page.request.get('/push-sw.js')).status()).toBe(200)
    await page.goto('/login')
    await page.waitForFunction(() => navigator.serviceWorker?.controller !== undefined && navigator.serviceWorker.ready.then(() => true))
  })
  test('guidelines page is public', async ({ page }) => {
    await page.goto('/guidelines')
    await expect(page.getByRole('heading', { name: /community guidelines/i })).toBeVisible()
  })
  test('security headers and API guards', async ({ page }) => {
    const r = await page.goto('/guidelines')
    const h = r!.headers()
    expect(h['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(h['x-frame-options']).toBe('DENY')
    expect(h['strict-transport-security']).toContain('max-age')
    const status = (path: string, init?: RequestInit) => page.evaluate(async ([p, i]) => (await fetch(p as string, i as RequestInit)).status, [path, init ?? {}] as const)
    expect(await status('/api/auth/student-login', { method: 'POST', body: JSON.stringify({ studentId: '<script>', password: 'x' }) })).toBe(400)
    expect([401, 503]).toContain(await status('/api/media/sign', { method: 'POST', body: JSON.stringify({ folder: 'news' }) }))
    expect(await status('/api/dev/usage')).toBe(403)
    expect(await status('/api/nope')).toBe(404)
    expect(await status('/api/push/broadcast', { method: 'POST', body: JSON.stringify({ title: 'hi' }) })).toBe(403)
    expect(await status('/api/account/delete', { method: 'POST', body: JSON.stringify({ confirm: 'DELETE' }) })).toBe(401)
    expect(await status('/api/verification/photo?user=00000000-0000-0000-0000-000000000000')).toBe(403)
    expect(await status('/api/cards/report', { method: 'POST', body: JSON.stringify({ code: 'x', reason: 'x' }) })).toBe(400)
    expect(h['content-security-policy']).not.toContain('unsplash')
  })
})

test.describe('student', () => {
  test.skip(!PW, 'E2E_PASSWORD not set')

  test('core student journey', async ({ page }) => {
    const errors = watchErrors(page)
    await login(page, STUDENT) // Student-ID login goes through the API Worker
    await expect(page.getByText(/E2E/).filter({ visible: true }).first()).toBeVisible()
    await noHorizontalScroll(page)
    await shot(page, 'home')

    // Social Hub: post with hashtag + poll, like, comment
    await page.goto('/community?tab=social')
    await expect(page).toHaveURL(/\/community\/social$/)
    const content = `Hello from e2e ${stamp} #e2etest`
    await page.getByPlaceholder(/what's on your mind|share/i).first().fill(content)
    await page.getByRole('button', { name: /^post$|^share$|publish/i }).first().click()
    const post = page.locator('article', { hasText: content }).first()
    await expect(post).toBeVisible()
    await post.getByRole('button', { name: /like/i }).first().click()
    await shot(page, 'social')

    // Lost & found
    await page.goto('/community?tab=lostfound')
    await expect(page).toHaveURL(/\/community\/lost-found$/)
    await page.getByRole('button', { name: 'Report Lost' }).click()
    await page.getByLabel('Item Name *').fill(`E2E bag ${stamp}`)
    await page.getByLabel('Category *').selectOption('Other')
    await page.getByLabel('Description *').fill('A test item from the automated suite')
    await page.getByLabel('Location *').fill('Library')
    await page.getByRole('button', { name: 'Submit' }).click()
    await expect(page.getByText(`E2E bag ${stamp}`)).toBeVisible()

    // Toolkit: task + today's schedule section
    await page.goto('/toolkit')
    await expect(page.getByRole('heading', { name: /today’s schedule/i })).toBeVisible()
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await page.getByLabel('Task *').fill(`E2E task ${stamp}`)
    await page.getByRole('button', { name: 'Save task' }).click()
    await expect(page.getByText(`E2E task ${stamp}`)).toBeVisible()
    await noHorizontalScroll(page)
    await shot(page, 'toolkit')

    // Timetable preselects Computer Science
    await page.goto('/toolkit/timetable')
    await expect(page.getByRole('heading', { name: /Computer Science — Level 100/ })).toBeVisible()

    // GPA (client-side only)
    await page.goto('/toolkit/gpa')
    await page.getByLabel('Score').first().fill('85')
    await page.getByLabel('Score').nth(1).fill('62')
    await expect(page.getByText('3.00').first()).toBeVisible()
    await shot(page, 'gpa')

    // SRC Voice anonymous feedback
    await page.goto('/voice')
    await page.getByLabel('Subject *').fill(`E2E concern ${stamp}`)
    await page.getByLabel('Details *').fill('This is an automated test submission, please ignore.')
    await page.getByText('Submit anonymously').click()
    await page.getByRole('button', { name: 'Send to SRC' }).click()
    await expect(page.getByRole('heading', { name: `E2E concern ${stamp}` })).toBeVisible()

    // Hostels, events, clubs, docs, directory, profile render
    for (const [path, heading] of [['/hostels', /find your hostel/i], ['/events', /events/i], ['/clubs', /clubs/i], ['/documents', /src documents/i], ['/directory', /campus directory/i], ['/toolkit/past-questions', /past questions/i], ['/profile', /my profile/i]] as const) {
      await page.goto(path)
      await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible()
      await noHorizontalScroll(page)
    }
    await expect(page.getByAltText('SRC card QR code')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'My QR link' })).toBeVisible()
    await shot(page, 'profile')
    // The QR opens the public card page, which shows no student ID or email.
    const cardHref = await page.getByRole('link', { name: /preview what people see/i }).getAttribute('href')
    expect(cardHref).toMatch(/^https:\/\/cctu\.pages\.dev\/c\/[A-Za-z0-9_-]{20,40}$/)
    await page.goto(new URL(cardHref!).pathname)
    await expect(page.getByRole('heading', { name: /E2E Student/ })).toBeVisible()
    await expect(page.getByText(STUDENT)).toHaveCount(0)
    await shot(page, 'card')

    // More sheet groups and the new routes
    await page.goto('/home')
    if (test.info().project.name === 'mobile') {
      await page.getByRole('button', { name: 'More' }).click()
      for (const g of ['Community', 'Campus', 'SRC', 'Services', 'Me']) await expect(page.getByRole('heading', { name: g, exact: true })).toBeVisible()
      await shot(page, 'more')
      await page.keyboard.press('Escape')
    } else {
      // Desktop: the sidebar carries the same groups.
      for (const g of ['Community', 'Campus', 'SRC', 'Services', 'Me']) await expect(page.getByRole('button', { name: g, exact: true })).toBeVisible()
    }
    // Community has two tabs; Lost & Found and the Marketplace get their own title instead.
    await page.goto('/community/executives')
    await expect(page.getByRole('navigation', { name: 'Community' }).getByRole('link')).toHaveText(['Social Hub', 'Executives'])
    await expect(page.getByRole('navigation', { name: 'Community' }).getByRole('link', { name: /executives/i }).and(page.locator('[aria-current="page"]'))).toBeVisible()
    for (const [path, title] of [['/community/marketplace', 'Marketplace'], ['/community/lost-found', 'Lost & Found']]) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
      await expect(page.getByRole('navigation', { name: 'Community' })).toHaveCount(0)
      await noHorizontalScroll(page)
    }

    // Home keeps four quick actions next to the Student Portal card
    await page.goto('/home')
    await expect(page.locator('section', { has: page.getByRole('heading', { name: 'Quick Actions' }) }).getByRole('link')).toHaveCount(5)

    // Data & SMS: live bundle list, network picked from the number, checkout hands over to ProfJero Connect
    await page.goto('/connect')
    await expect(page.getByRole('heading', { name: 'Data & SMS' })).toBeVisible()
    await page.getByLabel('Phone number to receive data').fill('0241234567')
    await expect(page.getByRole('radio', { name: /MTN/, checked: true })).toBeVisible()
    await page.getByRole('radiogroup', { name: /bundles/ }).getByRole('radio').first().click()
    const checkout = page.getByRole('link', { name: /checkout/i })
    await expect(checkout).toHaveAttribute('href', /^https:\/\/profjeroconnect\.pages\.dev\/data\?network=MTN&bundle=[A-Za-z0-9_-]+&number=0241234567$/)
    await expect(checkout).toHaveAttribute('target', '_blank')
    await expect(page.getByRole('link', { name: /Send SMS/ })).toHaveAttribute('href', 'https://profjeroconnect.pages.dev/messaging/bulk-sms')
    await noHorizontalScroll(page)
    await shot(page, 'connect')
    await page.goto('/community/executives')
    await expect(page.getByText(/Executive profiles coming soon/)).toBeVisible()
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Delete my account' })).toBeVisible()
    await noHorizontalScroll(page)
    await page.goto('/hostels')
    await page.locator('button', { hasText: 'GH₵' }).nth(1).click()
    await shot(page, 'hostel-detail')

    // Students cannot open admin or developer pages
    await page.goto('/admin')
    await expect(page).toHaveURL(/\/home/)
    await page.goto('/dev')
    await expect(page).toHaveURL(/\/home/)

    expect(errors).toEqual([])
  })

  test('unverified students can browse but not post', async ({ page }) => {
    const errors = watchErrors(page)
    await login(page, UNVERIFIED)
    await expect(page.getByText(/verification is with the SRC/)).toBeVisible()
    await expect(page.getByRole('link', { name: 'View status' })).toBeVisible()
    await page.goto('/community/social')
    await expect(page.getByText(/Only verified students can/).first()).toBeVisible()
    await expect(page.getByPlaceholder(/what's on your mind|share/i)).toHaveCount(0)
    await page.goto('/profile')
    await expect(page.getByText('Pending verification').first()).toBeVisible()
    await expect(page.getByAltText('SRC card QR code')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Get verified' })).toBeVisible()
    await shot(page, 'unverified-profile')
    expect(errors).toEqual([])
  })
})

test.describe('super admin', () => {
  test.skip(!PW, 'E2E_PASSWORD not set')

  test('admin panel and developer dashboard', async ({ page }) => {
    const errors = watchErrors(page)
    await login(page, SUPER) // email login goes directly to Supabase
    await page.goto('/admin')
    await expect(page.getByRole('heading', { name: 'Admin Panel' })).toBeVisible()
    await expect(page.getByText('Registered students')).toBeVisible()
    await shot(page, 'admin')
    await page.goto('/admin?tab=feedback')
    const fb = page.locator('form', { hasText: 'E2E concern' }).first()
    await expect(fb).toBeVisible()
    await expect(fb.getByText('Anonymous student')).toBeVisible()
    await page.goto('/admin?tab=news')
    await expect(page.getByRole('button', { name: 'New', exact: true })).toBeVisible()
    await page.goto('/admin?tab=users')
    await expect(page.getByText('E2E Student').filter({ visible: true }).first()).toBeVisible()
    await page.goto('/admin?tab=verification')
    await expect(page.getByText('E2E Unverified').filter({ visible: true }).first()).toBeVisible()
    await shot(page, 'verification')
    await page.goto('/admin?tab=banners')
    await expect(page.getByRole('button', { name: 'New slide' })).toBeVisible()
    await page.goto('/admin?tab=cards')
    await expect(page.getByText('No card reports')).toBeVisible()
    // Hostel requests load for admins (they used to fail with "permission denied for table profiles")
    await page.goto('/admin?tab=bookings')
    await expect(page.getByText('E2E test request, please ignore')).toBeVisible()
    await expect(page.getByText(/Couldn.t load|permission denied/)).toHaveCount(0)
    await page.getByRole('button', { name: 'Approve' }).first().click()
    await expect(page.getByRole('dialog', { name: 'Approve request' })).toBeVisible()
    await page.keyboard.press('Escape')
    await noHorizontalScroll(page)

    // Phones and tablets pick sections from a side drawer; desktops get a sticky side nav.
    if (test.info().project.name === 'mobile') {
      await page.getByRole('button', { name: /Sections menu/ }).click()
      const drawer = page.getByRole('dialog', { name: 'Admin Panel sections' })
      await drawer.getByRole('button', { name: /Audit log/ }).click()
      await expect(drawer).toHaveCount(0)
      await expect(page).toHaveURL(/tab=audit/)
    } else {
      await page.getByRole('navigation', { name: /SRC administration sections/ }).getByRole('button', { name: /Audit log/ }).click()
      await expect(page).toHaveURL(/tab=audit/)
    }

    await page.goto('/dev')
    await expect(page.getByRole('heading', { name: 'Developer Dashboard' })).toBeVisible()
    await expect(page.getByText('Database size')).toBeVisible()
    await noHorizontalScroll(page)
    await shot(page, 'dev')
    await page.goto('/dev?section=jobs')
    await expect(page.getByText('cctu-retention')).toBeVisible()
    await page.goto('/dev?section=activity')
    await expect(page.getByText('Daily activity')).toBeVisible()
    await noHorizontalScroll(page)
    await page.goto('/dev?section=festive')
    await expect(page.getByRole('switch', { name: 'Christmas: turn on automatically' })).toBeChecked()
    await page.getByRole('button', { name: 'Preview' }).filter({ visible: true }).last().click()
    await expect(page.getByRole('note', { name: 'Christmas greeting' })).toBeVisible()
    await page.getByRole('button', { name: 'Close preview' }).click()
    await expect(page.getByRole('note', { name: 'Christmas greeting' })).toHaveCount(0)
    await noHorizontalScroll(page)
    await shot(page, 'festive')
    expect(errors).toEqual([])
  })
})
