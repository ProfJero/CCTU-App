import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { ImagePicker } from '../../components/ImagePicker'
import { Avatar, Badge, EmptyState, ErrorState, Icon, Modal, Skeleton, Spinner, useConfirm, useToast } from '../../components/ui'
import { img } from '../../lib/media'
import { friendlyError, supabase, unwrap } from '../../lib/supabase'
import type { Comment, Post } from '../../lib/types'
import { timeAgo } from '../../lib/utils'

// A small first page paints quickly on 4G; later pages are bigger.
const FIRST_PAGE = 8
const PAGE = 15
const AUTHOR = 'author:profiles!posts_author_profile_fk(id,full_name,avatar_url,role,department,level)'
const POST_COLS = `id,author_id,content,image_url,hashtags,poll_options,poll_counts,likes_count,comments_count,is_hidden,is_announcement,created_at,${AUTHOR}`
const CACHE_KEY = 'cctu.feedCache.v1'

async function fetchFeedPage(tag: string | null, before: string | null): Promise<Post[]> {
  let q = supabase.from('posts').select(POST_COLS).order('created_at', { ascending: false }).limit(before ? PAGE : FIRST_PAGE)
  if (before) q = q.lt('created_at', before)
  if (tag) q = q.contains('hashtags', [tag])
  return unwrap(await q) as unknown as Post[]
}

/** Last first page seen on this device: shown instantly while the fresh one loads. */
function cachedFirstPage(): Post[] | undefined {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return undefined
    const { at, posts } = JSON.parse(raw) as { at: number; posts: Post[] }
    return Date.now() - at < 3 * 86_400_000 ? posts : undefined
  } catch { return undefined }
}
function rememberFirstPage(posts: Post[]) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), posts: posts.slice(0, FIRST_PAGE) })) } catch { /* quota / private mode */ }
}

const feedOptions = (tag: string | null) => ({
  queryKey: ['feed', tag] as const,
  initialPageParam: null as string | null,
  staleTime: 60_000,
  queryFn: ({ pageParam }: { pageParam: string | null }) => fetchFeedPage(tag, pageParam),
  getNextPageParam: (last: Post[], all: Post[][]) => (last.length === (all.length === 1 ? FIRST_PAGE : PAGE) ? last[last.length - 1].created_at : undefined),
})

/** Called on hover / touch of a Social Hub link (see AppShell). */
export function prefetchFeed(qc: QueryClient) {
  void qc.prefetchInfiniteQuery(feedOptions(null))
  void qc.prefetchQuery({ queryKey: ['trending'], staleTime: 15 * 60_000, queryFn: fetchTrending })
}
async function fetchTrending() {
  return unwrap(await supabase.rpc('trending_hashtags', { p_limit: 8 })) as { tag: string; uses: number }[]
}
const EMOJIS = ['😀', '😂', '🔥', '🎉', '🙏', '💪', '📚', '🎓', '❤️', '👏']

/** Render post text with clickable #hashtags. React escapes everything else. */
function RichText({ text, onTag }: { text: string; onTag: (t: string) => void }) {
  const parts: ReactNode[] = []
  const re = /#([A-Za-z0-9_]{2,30})/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index))
    const tag = m[1].toLowerCase()
    parts.push(<button key={m.index} onClick={() => onTag(tag)} className="font-semibold text-[#1f477b] hover:underline">#{m[1]}</button>)
    last = m.index + m[0].length
  }
  parts.push(text.slice(last))
  return <p className="whitespace-pre-line break-words text-sm leading-relaxed text-on-surface">{parts}</p>
}

function useMyReactions(ids: string[]) {
  const { profile } = useAuth()
  const me = profile?.id ?? ''
  return useQuery({
    queryKey: ['my-reactions', me, ids.join(',')],
    enabled: ids.length > 0 && !!me,
    staleTime: 5 * 60_000,
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const r = unwrap(await supabase.rpc('my_reactions', { p_ids: ids.slice(0, 50) })) as { likes: string[]; votes: Record<string, number> }
      return { likes: new Set(r.likes), votes: new Map(Object.entries(r.votes)) }
    },
  })
}

/** Shown instead of the composer / comment box to students who aren't verified yet. */
export function VerifyToJoin({ what }: { what: string }) {
  return (
    <div className="card mb-5 flex items-center gap-3 p-4 text-sm">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-secondary-fixed text-secondary"><Icon name="verified_user" /></span>
      <p className="flex-1 text-on-surface-variant">Only verified students can {what}. <Link to="/profile#verification" className="font-bold text-primary underline">Get verified</Link></p>
    </div>
  )
}

function Composer({ onPosted, autoFocus }: { onPosted: () => void; autoFocus?: boolean }) {
  const { profile, isAdmin } = useAuth()
  const [text, setText] = useState('')
  const [image, setImage] = useState<string | null>(null)
  const [poll, setPoll] = useState<string[] | null>(null)
  const [official, setOfficial] = useState(false)
  const [emoji, setEmoji] = useState(false)
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (autoFocus) ref.current?.focus() }, [autoFocus])

  async function submit() {
    const content = text.trim()
    if (!content) return toast('Write something first', true)
    const options = poll?.map((o) => o.trim()).filter(Boolean)
    if (poll && (!options || options.length < 2)) return toast('A poll needs at least 2 options', true)
    setBusy(true)
    try {
      unwrap(await supabase.from('posts').insert({ content, image_url: image, poll_options: options ?? null, is_announcement: isAdmin && official }))
      setText('')
      setImage(null)
      setPoll(null)
      setOfficial(false)
      toast('Posted to the CCTU community')
      onPosted()
    } catch (e) {
      toast(friendlyError(e), true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card mb-5 p-4">
      <div className="flex items-start gap-3">
        <Avatar name={profile?.full_name} url={profile?.avatar_url} size={40} />
        <textarea
          ref={ref}
          aria-label="Post content"
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, 1000))}
          placeholder="What's happening? Share your thoughts with the CCTU community..."
          className="h-16 flex-1 resize-none bg-transparent py-2 text-sm outline-none placeholder:text-outline"
        />
      </div>
      {poll && (
        <div className="mt-2 space-y-2 rounded-xl bg-surface-container-low p-3">
          {poll.map((o, i) => (
            <div key={i} className="flex gap-2">
              <input aria-label={`Poll option ${i + 1}`} className="input !py-1.5" placeholder={`Option ${i + 1}`} value={o} maxLength={60} onChange={(e) => setPoll(poll.map((x, j) => (j === i ? e.target.value : x)))} />
              {poll.length > 2 && <button aria-label="Remove option" onClick={() => setPoll(poll.filter((_, j) => j !== i))}><Icon name="close" className="text-outline" /></button>}
            </div>
          ))}
          <div className="flex justify-between">
            {poll.length < 4 ? <button className="text-xs font-semibold text-primary" onClick={() => setPoll([...poll, ''])}>+ Add option</button> : <span />}
            <button className="text-xs font-semibold text-error" onClick={() => setPoll(null)}>Remove poll</button>
          </div>
        </div>
      )}
      {emoji && (
        <div className="mt-2 flex flex-wrap gap-1">
          {EMOJIS.map((e) => <button key={e} className="rounded-lg px-1.5 py-1 text-lg hover:bg-surface-container-low" onClick={() => setText((t) => (t + e).slice(0, 1000))}>{e}</button>)}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/60 pt-3">
        <div className="flex flex-wrap items-center gap-1">
          <ImagePicker compact folder="posts" value={image} onChange={setImage} />
          <button title="Create poll" aria-label="Create poll" onClick={() => setPoll(poll ? null : ['', ''])} className={clsx('grid h-9 w-9 place-items-center rounded-full hover:bg-surface-container-low', poll ? 'bg-surface-container text-primary' : 'text-primary')}><Icon name="poll" /></button>
          <button title="Add emoji" aria-label="Add emoji" onClick={() => setEmoji(!emoji)} className="grid h-9 w-9 place-items-center rounded-full text-primary hover:bg-surface-container-low"><Icon name="sentiment_satisfied" /></button>
          {isAdmin && (
            <label className="ml-1 flex items-center gap-1 text-[11px] font-semibold text-secondary">
              <input type="checkbox" checked={official} onChange={(e) => setOfficial(e.target.checked)} className="accent-secondary" /> Official
            </label>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className={clsx('text-[10px]', text.length > 900 ? 'text-error' : 'text-outline')}>{text.length}/1000</span>
          <button onClick={submit} disabled={busy || !text.trim()} className="rounded-full bg-secondary-container px-6 py-1.5 text-xs font-bold tracking-wide text-primary transition hover:shadow active:scale-95 disabled:opacity-50">
            {busy ? <Spinner className="h-4 w-4" /> : 'Post'}
          </button>
        </div>
      </div>
    </section>
  )
}

function Comments({ post }: { post: Post }) {
  const { profile, isAdmin, isVerified } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const [text, setText] = useState('')
  const key = ['comments', post.id]
  const q = useQuery({
    queryKey: key,
    queryFn: async () =>
      unwrap(await supabase.from('comments').select('*, author:profiles!comments_author_profile_fk(id,full_name,avatar_url,role)').eq('post_id', post.id).order('created_at').limit(100)) as Comment[],
  })
  const add = useMutation({
    mutationFn: async () => unwrap(await supabase.from('comments').insert({ post_id: post.id, content: text.trim() })),
    onSuccess: () => { setText(''); void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: ['feed'] }) },
    onError: (e) => toast(friendlyError(e), true),
  })
  const del = useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.from('comments').delete().eq('id', id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  })
  return (
    <div className="border-t border-outline-variant/60 bg-surface-container-low/50 px-4 py-3">
      {q.isLoading && <Spinner className="h-4 w-4" />}
      <div className="space-y-3">
        {q.data?.map((c) => (
          <div key={c.id} className="flex gap-2">
            <Avatar name={c.author?.full_name} url={c.author?.avatar_url} size={28} />
            <div className="min-w-0 flex-1 rounded-2xl bg-white px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-primary">{c.author?.full_name ?? 'Student'}</span>
                <span className="text-[10px] text-outline">{timeAgo(c.created_at)}</span>
              </div>
              <p className="whitespace-pre-line break-words text-[13px]">{c.content}</p>
            </div>
            {(c.author_id === profile?.id || isAdmin) && (
              <button aria-label="Delete comment" onClick={() => del.mutate(c.id)} className="self-start text-outline hover:text-error"><Icon name="delete" className="text-base" /></button>
            )}
          </div>
        ))}
        {q.data?.length === 0 && <p className="text-xs text-outline">No comments yet. Start the conversation.</p>}
      </div>
      {!isVerified ? <p className="mt-3 text-xs text-on-surface-variant">Only verified students can comment. <Link to="/profile#verification" className="font-bold text-primary underline">Get verified</Link></p> : <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add.mutate() }}>
        <input aria-label="Write a comment" className="input !rounded-full !bg-white !py-2" value={text} onChange={(e) => setText(e.target.value.slice(0, 500))} placeholder="Write a comment…" />
        <button className="btn-navy !rounded-full !px-3" disabled={add.isPending || !text.trim()} aria-label="Send comment"><Icon name="send" className="text-base" /></button>
      </form>}
    </div>
  )
}

export function PostCard({ post, liked, vote, onTag }: { post: Post; liked: boolean; vote?: number; onTag: (t: string) => void }) {
  const { profile, isAdmin } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const [showComments, setShowComments] = useState(false)
  const [menu, setMenu] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [isLiked, setLiked] = useState(liked)
  const [likes, setLikes] = useState(post.likes_count)
  const [myVote, setMyVote] = useState<number | undefined>(vote)
  const [counts, setCounts] = useState(post.poll_counts ?? [])
  useEffect(() => { setLiked(liked) }, [liked])
  useEffect(() => { setMyVote(vote) }, [vote])

  const mine = post.author_id === profile?.id
  const refresh = () => qc.invalidateQueries({ queryKey: ['feed'] })

  async function toggleLike() {
    const next = !isLiked
    setLiked(next)
    setLikes((n) => n + (next ? 1 : -1))
    const res = next
      ? await supabase.from('post_likes').insert({ post_id: post.id })
      : await supabase.from('post_likes').delete().eq('post_id', post.id).eq('user_id', profile!.id)
    if (res.error && !/duplicate/i.test(res.error.message)) {
      setLiked(!next)
      setLikes((n) => n + (next ? -1 : 1))
      toast(friendlyError(res.error), true)
    }
  }
  async function castVote(i: number) {
    if (myVote !== undefined) return
    setMyVote(i)
    setCounts((c) => c.map((n, j) => (j === i ? n + 1 : n)))
    const { error } = await supabase.from('poll_votes').insert({ post_id: post.id, option_index: i })
    if (error) toast(friendlyError(error), true)
  }
  async function share() {
    const url = `${location.origin}/post/${post.id}`
    try {
      if (navigator.share) await navigator.share({ title: 'CCTU SRC', text: post.content.slice(0, 100), url })
      else { await navigator.clipboard.writeText(url); toast('Link copied') }
    } catch { /* cancelled */ }
  }
  async function remove() {
    setMenu(false)
    if (!(await confirm('Delete this post permanently?'))) return
    const { error } = await supabase.from('posts').delete().eq('id', post.id)
    if (error) return toast(friendlyError(error), true)
    toast('Post deleted')
    void refresh()
  }
  async function hide(hidden: boolean) {
    setMenu(false)
    const { error } = await supabase.from('posts').update({ is_hidden: hidden }).eq('id', post.id)
    if (error) return toast(friendlyError(error), true)
    toast(hidden ? 'Post hidden from the feed' : 'Post restored')
    void refresh()
  }

  const totalVotes = counts.reduce((a, b) => a + b, 0)
  return (
    <article className={clsx('overflow-hidden rounded-2xl border bg-white shadow-sm', post.is_announcement ? 'border-secondary-container' : 'border-outline-variant/70', post.is_hidden && 'opacity-60')}>
      <div className="flex items-start justify-between p-4 pb-2">
        <div className="flex gap-3">
          <Avatar name={post.author?.full_name} url={post.author?.avatar_url} size={42} />
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-bold text-primary">{post.author?.full_name ?? 'Student'}</span>
              {post.author?.role && post.author.role !== 'student' && <Icon name="verified" fill className="text-base text-[#1f477b]" />}
              {post.is_announcement && <Badge tone="gold">Official</Badge>}
              {post.is_hidden && <Badge tone="red">Hidden</Badge>}
            </div>
            <div className="text-[11px] text-on-surface-variant">
              {[post.author?.department, post.author?.level && `L${post.author.level}`].filter(Boolean).join(' · ')}
              {post.author?.department ? ' · ' : ''}{timeAgo(post.created_at)}
            </div>
          </div>
        </div>
        <div className="relative">
          <button aria-label="Post options" onClick={() => setMenu(!menu)} className="grid h-8 w-8 place-items-center rounded-full text-outline hover:bg-surface-container-low"><Icon name="more_horiz" /></button>
          {menu && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
              <div className="absolute right-0 z-20 w-44 overflow-hidden rounded-xl border border-surface-container bg-white text-sm shadow-xl">
                <button className="flex w-full items-center gap-2 px-3 py-2 hover:bg-surface-container-low" onClick={() => { setMenu(false); void share() }}><Icon name="link" className="text-base" /> Copy / share link</button>
                {!mine && <button className="flex w-full items-center gap-2 px-3 py-2 hover:bg-surface-container-low" onClick={() => { setMenu(false); setReporting(true) }}><Icon name="flag" className="text-base" /> Report</button>}
                {isAdmin && <button className="flex w-full items-center gap-2 px-3 py-2 hover:bg-surface-container-low" onClick={() => hide(!post.is_hidden)}><Icon name={post.is_hidden ? 'visibility' : 'visibility_off'} className="text-base" /> {post.is_hidden ? 'Unhide' : 'Hide post'}</button>}
                {(mine || isAdmin) && <button className="flex w-full items-center gap-2 px-3 py-2 text-error hover:bg-error-container/40" onClick={remove}><Icon name="delete" className="text-base" /> Delete</button>}
              </div>
            </>
          )}
        </div>
      </div>
      <div className="px-4 pb-3">
        <RichText text={post.content} onTag={onTag} />
        {post.image_url && (
          <a href={img(post.image_url, 1600)} target="_blank" rel="noopener noreferrer">
            <img src={img(post.image_url, 900)} alt="" loading="lazy" className="mt-3 max-h-[480px] w-full rounded-xl border border-outline-variant/60 object-cover" />
          </a>
        )}
        {post.poll_options && (
          <div className="mt-3 space-y-2">
            {post.poll_options.map((o, i) => {
              const pct = totalVotes ? Math.round(((counts[i] ?? 0) / totalVotes) * 100) : 0
              const voted = myVote !== undefined
              return (
                <button key={i} disabled={voted} onClick={() => castVote(i)} className={clsx('relative w-full overflow-hidden rounded-xl border px-3 py-2 text-left text-sm transition', myVote === i ? 'border-primary-container' : 'border-outline-variant hover:border-primary/40')}>
                  {voted && <span className="absolute inset-y-0 left-0 bg-primary-fixed/60 transition-all" style={{ width: `${pct}%` }} />}
                  <span className="relative flex justify-between gap-2 font-medium text-primary">
                    <span>{o} {myVote === i && <Icon name="check_circle" fill className="align-middle text-sm" />}</span>
                    {voted && <span>{pct}%</span>}
                  </span>
                </button>
              )
            })}
            <p className="text-[11px] text-outline">{totalVotes} vote{totalVotes === 1 ? '' : 's'}{myVote === undefined ? ' · tap an option to vote' : ''}</p>
          </div>
        )}
      </div>
      <div className="flex items-center justify-between border-t border-outline-variant/60 px-4 py-2 text-xs text-on-surface-variant">
        <span>❤️ {likes} like{likes === 1 ? '' : 's'}</span>
        <button onClick={() => setShowComments(!showComments)} className="hover:underline">💬 {post.comments_count} comment{post.comments_count === 1 ? '' : 's'}</button>
      </div>
      <div className="flex border-t border-outline-variant/60">
        {[
          { icon: isLiked ? 'favorite' : 'favorite_border', label: 'Like', fn: toggleLike, active: isLiked },
          { icon: 'chat_bubble', label: 'Comment', fn: () => setShowComments(!showComments), active: showComments },
          { icon: 'share', label: 'Share', fn: share, active: false },
        ].map((b) => (
          <button key={b.label} onClick={b.fn} className={clsx('flex flex-1 items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition hover:bg-surface-container-low', b.active ? 'text-[#c0263d]' : 'text-on-surface-variant')}>
            <Icon name={b.icon} fill={b.active} className="text-lg" /> {b.label}
          </button>
        ))}
      </div>
      {showComments && <Comments post={post} />}
      <ReportDialog open={reporting} onClose={() => setReporting(false)} targetType="post" targetId={post.id} />
      {dialog}
    </article>
  )
}

export function ReportDialog({ open, onClose, targetType, targetId }: { open: boolean; onClose: () => void; targetType: 'post' | 'comment' | 'lost_found' | 'listing'; targetId: string }) {
  const [reason, setReason] = useState('')
  const toast = useToast()
  const reasons = ['Spam or scam', 'Harassment or bullying', 'Hate speech', 'False information', 'Inappropriate content']
  return (
    <Modal open={open} onClose={onClose} title="Report content">
      <p className="mb-3 text-sm text-on-surface-variant">Reports are anonymous and reviewed by SRC moderators.</p>
      <div className="mb-3 flex flex-wrap gap-2">
        {reasons.map((r) => <button key={r} className={clsx('chip', reason === r && 'chip-active')} onClick={() => setReason(r)}>{r}</button>)}
      </div>
      <textarea aria-label="Report details" className="input h-20" placeholder="Add details (optional)" maxLength={300} value={reasons.includes(reason) ? '' : reason} onChange={(e) => setReason(e.target.value)} />
      <button
        className="btn-danger mt-3 w-full"
        disabled={reason.trim().length < 3}
        onClick={async () => {
          const { error } = await supabase.from('reports').insert({ target_type: targetType, target_id: targetId, reason: reason.trim() })
          if (error && !/duplicate/i.test(error.message)) return toast(friendlyError(error), true)
          toast('Thanks — moderators will review this.')
          setReason('')
          onClose()
        }}
      >
        Submit report
      </button>
    </Modal>
  )
}

export default function SocialHub() {
  const { isVerified } = useAuth()
  const [params, setParams] = useSearchParams()
  const tag = params.get('tag')
  const qc = useQueryClient()
  const trending = useQuery({ queryKey: ['trending'], staleTime: 15 * 60_000, queryFn: fetchTrending })
  const [cached] = useState(() => (tag ? undefined : cachedFirstPage()))
  const feed = useInfiniteQuery({
    ...feedOptions(tag),
    placeholderData: cached ? { pages: [cached], pageParams: [null] } : undefined,
  })
  useEffect(() => {
    const first = feed.data?.pages[0]
    if (!tag && first && !feed.isPlaceholderData) rememberFirstPage(first)
  }, [feed.data, feed.isPlaceholderData, tag])
  const posts = feed.data?.pages.flat() ?? []
  const reactions = useMyReactions(posts.map((p) => p.id))
  const setTag = (t: string | null) => setParams(t ? { tag: t } : {}, { replace: true })
  // Only real hashtags: the section hides until there are enough posts to trend.
  const tags = (trending.data ?? []).map((t) => t.tag)

  // infinite scroll sentinel
  const sentinel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const io = new IntersectionObserver((e) => e[0].isIntersecting && feed.hasNextPage && !feed.isFetchingNextPage && feed.fetchNextPage())
    io.observe(el)
    return () => io.disconnect()
  }, [feed])

  return (
    <div className="mx-auto max-w-2xl">
      {(tags.length > 0 || tag) && (
        <section className="mb-4" aria-label="Trending hashtags">
          <div className="mb-2 flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-on-surface-variant"><Icon name="trending_up" className="text-base" /> Trending on CCTU</div>
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            {tag && <button className="chip chip-active" onClick={() => setTag(null)} aria-label={`Clear #${tag} filter`}>#{tag} ✕</button>}
            {tags.filter((t) => t !== tag).map((t) => <button key={t} className="chip" onClick={() => setTag(t)}>#{t}</button>)}
          </div>
        </section>
      )}
      {isVerified
        ? <Composer autoFocus={params.get('compose') === '1'} onPosted={() => { try { localStorage.removeItem(CACHE_KEY) } catch { /* ignore */ } void qc.invalidateQueries({ queryKey: ['feed'] }) }} />
        : <VerifyToJoin what="post in the Social Hub" />}
      {feed.isPending && <div className="space-y-4" aria-busy="true" aria-label="Loading posts">{[1, 2].map((i) => <Skeleton key={i} className="h-48" />)}</div>}
      {feed.error && <ErrorState error={feed.error} retry={() => feed.refetch()} />}
      {feed.data && posts.length === 0 && <EmptyState icon="forum" title={tag ? `No posts with #${tag}` : 'No posts yet'}>Be the first to share something!</EmptyState>}
      <div className="stagger space-y-4">
        {posts.map((p) => (
          <PostCard key={p.id} post={p} liked={reactions.data?.likes.has(p.id) ?? false} vote={reactions.data?.votes.get(p.id)} onTag={setTag} />
        ))}
      </div>
      <div ref={sentinel} className="h-10" />
      {feed.isFetchingNextPage && <div className="grid place-items-center"><Spinner /></div>}
      {!feed.hasNextPage && posts.length > FIRST_PAGE && <p className="py-4 text-center text-xs text-outline">You’re all caught up ✨</p>}
    </div>
  )
}

/** /post/:id — shareable single post */
export function PostPage() {
  const { id } = useParams()
  const q = useQuery({
    queryKey: ['post', id],
    queryFn: async () => unwrap(await supabase.from('posts').select(POST_COLS).eq('id', id!).maybeSingle()) as unknown as Post | null,
  })
  const reactions = useMyReactions(q.data ? [q.data.id] : [])
  return (
    <div className="mx-auto max-w-2xl">
      <Link to="/community/social" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-primary"><Icon name="arrow_back" className="text-base" /> Social Hub</Link>
      {q.isLoading && <Skeleton className="h-48" />}
      {q.data === null && <EmptyState title="This post is no longer available" />}
      {q.data && <PostCard post={q.data} liked={reactions.data?.likes.has(q.data.id) ?? false} vote={reactions.data?.votes.get(q.data.id)} onTag={() => {}} />}
    </div>
  )
}
