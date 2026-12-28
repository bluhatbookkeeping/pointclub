import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Camera, Clapperboard, Crown, ExternalLink, FolderOpen, Link2, RotateCcw, Volume2, VolumeX, UserRound, Eye, Check, Circle, MessageSquare, MessageSquareOff, ArrowRight, SkipForward, ListChecks, Undo2, Plus, Minus, Trash2, Mail, ArrowUpToLine, Music, BellRing, Palette } from 'lucide-react'
import { Avatar } from '@/components/Avatar'
import { PokerTable } from '@/components/PokerTable'
import { TicketCard, label } from '@/components/TicketCard'
import { Celebration, Countdown, Verdict } from '@/components/RevealFx'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Throws } from '@/components/Throws'
import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { SortableList } from '@/components/SortableList'
import { NewSprint } from './NewSprint'
import { Credits } from './Credits'
import { CAST, castById } from '@/lib/cast'
import { resetWalkIn, setMusicOff, stopAllSound, setVoicesEnabled, voice, voicesEnabled, votingMusic, walkInMusic } from '@/lib/voice'
import { blockbusterBurst, clearFx, sparkleBurst } from '@/lib/fx'
import { isMuted, setMuted, sfx } from '@/lib/sounds'
import { cn, sessionDate, sessionIso, sessionName } from '@/lib/utils'
import { DECK, NUMERIC, Outcome } from '@/lib/types'
import { isOnlineAt, isOpen, type RoomApi } from '@/lib/useRoom'
import { REACTIONS } from '@/lib/reactions'
import { Nudge } from '@/components/Nudge'
import { numberFromLink } from '@/lib/parseStories'

type Phase = 'voting' | 'countdown' | 'shown'

/** "+ Add a story" at the table: number and title, straight onto the table. Anyone can use it. */
function QuickAdd({ onAdd }: { onAdd: (number: string, title: string) => Promise<unknown> }) {
  const [open, setOpen] = useState(false)
  const [num, setNum] = useState('')
  const [title, setTitle] = useState('')
  if (!open) return <Button variant="outline" size="sm" className="mt-3 w-full justify-start" onClick={() => setOpen(true)} data-testid="quick-add"><Plus /> Add a story</Button>
  return (
    <form className="mt-3 grid gap-1.5 rounded-md border p-2" onSubmit={async (e) => { e.preventDefault(); if (!num.trim() || !title.trim()) return; await onAdd(num.trim(), title.trim()); setNum(''); setTitle('') }}>
      <div className="text-xs font-medium">Add a story to this session</div>
      <Input autoFocus autoComplete="off" data-lpignore="true" className="h-8 font-mono" placeholder="Story #" inputMode="numeric" value={num} onChange={(e) => setNum(e.target.value.replace(/\D/g, ''))} aria-label="Quick story number" />
      <Input autoComplete="off" data-lpignore="true" className="h-8" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Quick story title" />
      <div className="flex gap-1.5"><Button type="submit" size="sm" className="flex-1" disabled={!num.trim() || !title.trim()}>Add</Button><Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Done</Button></div>
    </form>
  )
}

/** Music note with a slash, for "music off". */
const MusicOff = () => <span className="relative inline-grid"><Music /><span className="absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 rotate-45 bg-current" /></span>

function IconBtn({ tip, children, ...p }: React.ComponentProps<typeof Button> & { tip: string }) {
  return <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" aria-label={tip} {...p}>{children}</Button></TooltipTrigger><TooltipContent>{tip}</TooltipContent></Tooltip>
}

export function Theater({ api, openVault, openPlanner, onLobby }: { api: RoomApi; openVault: () => void; openPlanner: () => void; onLobby: () => void }) {
  const { room, members, me, current, lineup, backlog, upNext, isDealer, begun, roundVotes, myVote, isHost, result, actions, activeSprint, sprints, mode } = api
  // A seat shows only for people who have the table open right now (their screen checks in every 30 seconds).
  // Teammates who joined in an earlier week but haven't opened the link today are listed as "Not here yet".
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t) }, [])
  const isOnline = (m: { id: string; lastSeen: number }) => m.id === me?.id || isOnlineAt(m, now)
  const here = members.filter((m) => m.status === 'here' && isOnline(m)).sort((a, b) => a.name.localeCompare(b.name))
  const notYet = members.filter((m) => m.status === 'here' && !isOnline(m)).sort((a, b) => a.name.localeCompare(b.name))
  // Who votes: everyone here except the dealer (the host), unless the host turned on "Vote too".
  const voters = here.filter((m) => room?.hostVotes || m.id !== room?.hostId)
  const allIn = voters.length > 0 && voters.every((m) => roundVotes.some((v) => v.memberId === m.id))
  // Nudge: once everyone but one or two has voted, call the missing people out by name. Once per person per story,
  // automatically ~3 seconds after the others are in (sent by the dealer's screen so it only happens once).
  const missing = voters.filter((m) => !roundVotes.some((v) => v.memberId === m.id))
  const nudged = useRef(new Set<string>())
  const nudgeKey = (id: string) => `${current?.id}:${room?.round}:${id}`
  const [bump, setBump] = useState<string[]>([])
  const onNudged = (ids: string[]) => { ids.forEach((id) => nudged.current.add(nudgeKey(id))); setBump(ids); setTimeout(() => setBump([]), 2500) }
  const sendNudge = (ids: string[]) => {
    const fresh = ids.filter((id) => !nudged.current.has(nudgeKey(id)))
    if (!fresh.length || !me) return
    fresh.forEach((id) => nudged.current.add(nudgeKey(id)))
    actions.send({ kind: 'nudge', from: me.id, to: fresh, line: Math.floor(Math.random() * 1000) })
  }
  const missingKey = missing.map((m) => m.id).join(',')
  useEffect(() => {
    if (!isHost || !begun || !current || current.points || current.skipped || room?.revealed) return
    if (!roundVotes.length || !missing.length || missing.length > 2) return
    const t = setTimeout(() => sendNudge(missing.map((m) => m.id)), 3000)
    return () => clearTimeout(t)
  }, [isHost, begun, current?.id, room?.round, room?.revealed, missingKey, roundVotes.length]) // eslint-disable-line react-hooks/exhaustive-deps
  // Lounge music while people are voting; it fades out once every card is in or the hand is shown.
  // Intro music while people arrive, until the dealer picks the first story. The dealer can switch music off for everyone.
  const musicOff = !!room?.musicOff
  useEffect(() => { setMusicOff(musicOff) }, [musicOff])
  useEffect(() => { resetWalkIn() }, [activeSprint?.id])
  useEffect(() => { walkInMusic(!begun && me?.status === 'here' && !musicOff) }, [begun, me?.status, activeSprint?.id, musicOff])
  useEffect(() => () => walkInMusic(false), [])
  // Voting music starts with the first card played and stops once everyone has voted (or the hand is shown).
  const votingNow = begun && !musicOff && !!current && !current.points && !current.skipped && !room?.revealed && !allIn && roundVotes.length > 0 && me?.status === 'here'
  useEffect(() => { votingMusic(votingNow) }, [votingNow])
  useEffect(() => () => votingMusic(false), [])
  const away = members.filter((m) => m.status === 'away')
  const [phase, setPhase] = useState<Phase>(room?.revealed ? 'shown' : 'voting')
  const [verdict, setVerdict] = useState<Outcome | null>(null)
  const [muted, setMute] = useState(isMuted())
  const [voices, setVoices] = useState(voicesEnabled())
  const [invite, setInvite] = useState<string | null>(null)
  const [showNewSprint, setShowNewSprint] = useState(false)
  const [creditsFor, setCreditsFor] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const key = `${current?.id}:${room?.round}`
  const prev = useRef({ key, revealed: room?.revealed, sprint: room?.activeSprintId })

  // Reveal choreography runs on every screen when the host shows the cards.
  useEffect(() => {
    const p = prev.current
    if (room?.revealed && !(p.revealed && p.key === key)) { setPhase('countdown'); setVerdict(null) }
    else if (!room?.revealed) { setPhase('voting'); setVerdict(null) }
    if (p.sprint && room?.activeSprintId !== p.sprint) setCreditsFor(p.sprint)
    prev.current = { key, revealed: room?.revealed, sprint: room?.activeSprintId }
  }, [room?.revealed, key, room?.activeSprintId])

  useEffect(() => { voice.preload(CAST.map((c) => c.id)) }, [])

  // A teammate's voice line plays on every screen when they put down a card (not on first load).
  const seenVotes = useRef<{ key: string; ids: Set<string> } | null>(null)
  useEffect(() => {
    const ids = new Set(roundVotes.map((v) => v.id))
    const seen = seenVotes.current
    if (seen && seen.key === key && !room?.revealed) {
      for (const v of roundVotes) if (!seen.ids.has(v.id)) {
        const m = members.find((x) => x.id === v.memberId)
        if (m) voice.vote(m.character)
      }
    }
    seenVotes.current = { key, ids }
  }, [roundVotes, key, room?.revealed, members])

  // The narrator reacts when the host locks in points.
  const seenPoints = useRef<Map<string, string | null> | null>(null)
  useEffect(() => {
    const now = new Map(lineup.map((s) => [s.id, s.points] as const))
    const before = seenPoints.current
    if (before) for (const [id, pts] of now) if (pts && !before.get(id)) voice.lockedIn(pts)
    seenPoints.current = now
  }, [lineup])

  useEffect(() => { if (phase === 'countdown') voice.reveal() }, [phase])

  // "Let's vote." when the room moves to a new story that still needs points (not on first load).
  const lastStory = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    const id = current?.id ?? null
    if (lastStory.current !== undefined && id && id !== lastStory.current && !current?.points) voice.nextStory()
    lastStory.current = id
  }, [current?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const finishCountdown = () => {
    setPhase('shown')
    const o = result?.outcome ?? 'none'
    setVerdict(o)
    if (o === 'blockbuster') { voice.cleanJob(); blockbusterBurst() }
    else if (o === 'critics') { sfx.sparkle(); voice.closeEnough(); sparkleBurst() }
    else if (o === 'plottwist') { clearFx(); voice.compromised() }
    setTimeout(() => setVerdict(null), 1800)
  }

  const voteOf = (id: string) => roundVotes.find((v) => v.memberId === id)?.value ?? null
  const shown = phase === 'shown'
  const spotlight = shown && result?.outcome === 'plottwist' ? new Set([result.low, result.high]) : null
  const openAdo = () => {
    if (!current?.url) return
    const w = Math.min(960, screen.availWidth / 2)
    window.open(current.url, 'pointclub-ado', `width=${w},height=${screen.availHeight},left=${screen.availWidth - w},top=0`)
  }
  const copyLink = () => navigator.clipboard?.writeText(`${location.origin}/${room?.id ?? ''}`).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })
  const pointedCount = lineup.filter((s) => s.points).length
  const nextUnpointed = lineup.find((s) => isOpen(s) && s.id !== current?.id && s.order > (current?.order ?? -1)) ?? lineup.find((s) => isOpen(s) && s.id !== current?.id)
  const skippedCount = lineup.filter((s) => s.skipped).length
  const allDone = lineup.length > 0 && !current && !lineup.some(isOpen)
  const [skipNote, setSkipNote] = useState('')
  const [celebrate, setCelebrate] = useState(false)
  const [agendaCopied, setAgendaCopied] = useState(false)
  // Celebrate once when the last story is finished (not when the page loads already done).
  const wasDone = useRef<boolean | null>(null)
  useEffect(() => {
    if (wasDone.current === false && allDone) { setCelebrate(true); voice.done(); blockbusterBurst() }
    wasDone.current = allDone
  }, [allDone])
  /** The team's short link: pointclub-virid.vercel.app/abc123 (same link for new and returning people). */
  const roomLink = () => `${location.origin}/${room?.id ?? ''}`
  const inviteStories = () => { const open = lineup.filter((s) => !s.points); return open.length ? open : upNext }
  const inviteIntro = () => `Here are the stories we'll point${activeSprint ? ` on ${sessionDate(activeSprint)} (${sessionName(activeSprint.name)})` : ' in our next session'}:`
  const joinLine = 'Join here (same link every week; if you have joined before, you go straight to your seat):'
  /** Plain-text invite (for the email app button): each link sits right under its title. */
  const inviteEmail = () => {
    const list = inviteStories()
    return [
      'Hi team,', '', inviteIntro(), '',
      ...(list.length ? list.map((s, i) => `${i + 1}. ${s.number ? `#${s.number} ` : ''}${s.title}${s.url ? `\n${s.url}` : ''}${s.note ? `\nNote: ${s.note}` : ''}`) : ['(No stories picked yet.)']),
      '', 'Please read through them before the meeting.', '', joinLine, roomLink(), '', 'Thanks!',
    ].join('\n')
  }
  /** The same invite as rich text: each story title is the clickable ADO link. */
  const inviteHtml = () => {
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    const items = inviteStories().map((s) => {
      const label = `${s.number ? `#${s.number} ` : ''}${s.title}`
      return `<li>${s.url ? `<a href="${esc(s.url)}">${esc(label)}</a>` : esc(label)}${s.note ? `<br><i>Note: ${esc(s.note)}</i>` : ''}</li>`
    }).join('')
    return `<p>Hi team,</p><p>${esc(inviteIntro())}</p>${items ? `<ol>${items}</ol>` : '<p>(No stories picked yet.)</p>'}<p>Please read through them before the meeting.</p><p><a href="${esc(roomLink())}"><b>Get access to the room</b></a> (same link every week; if you've joined before, you go straight to your seat)</p><p>Thanks!</p>`
  }
  /** Copies the invite with clickable titles (paste into Outlook, Gmail or Teams); plain text as a fallback. */
  const copyInvite = async () => {
    // Copy as rich text so titles and "Get access to the room" stay clickable when pasted into Outlook, Gmail or Teams.
    let done = false
    try {
      const box = document.createElement('div')
      box.contentEditable = 'true'; box.innerHTML = inviteHtml()
      Object.assign(box.style, { position: 'fixed', left: '-9999px', top: '0', opacity: '0' })
      document.body.appendChild(box)
      const range = document.createRange(); range.selectNodeContents(box)
      const sel = window.getSelection(); sel?.removeAllRanges(); sel?.addRange(range)
      done = document.execCommand('copy')
      sel?.removeAllRanges(); box.remove()
    } catch { /* try the next way */ }
    if (!done) {
      try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([inviteHtml()], { type: 'text/html' }), 'text/plain': new Blob([inviteEmail()], { type: 'text/plain' }) })]); done = true } catch { /* plain text */ }
    }
    if (!done) await navigator.clipboard?.writeText(inviteEmail())
    setAgendaCopied(true); setTimeout(() => setAgendaCopied(false), 1800)
  }
  const totalPts = lineup.reduce((s, x) => s + (Number(x.points) || 0), 0)
  const hostHere = !!room && here.some((m) => m.id === room.hostId)

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="flex h-14 items-center gap-2 px-2 whitespace-nowrap sm:gap-3 sm:px-4">
          <Logo />
          <Separator orientation="vertical" className="hidden h-5 sm:block" />
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <span className="hidden font-medium sm:inline">{sessionName(activeSprint?.name)}</span>
            {activeSprint && <Popover>
              <PopoverTrigger asChild><button className="hidden rounded px-1 text-muted-foreground sm:inline hover:bg-secondary hover:text-foreground" title="Change the meeting date" data-testid="session-date">· {sessionDate(activeSprint)}</button></PopoverTrigger>
              <PopoverContent className="w-auto p-3">
                <label className="grid gap-1.5 text-sm"><span className="font-medium">Meeting date</span>
                  <Input type="date" defaultValue={sessionIso(activeSprint)} aria-label="Meeting date" onChange={(e) => e.target.value && actions.renameSprint({ meetingDate: e.target.value })} /></label>
              </PopoverContent>
            </Popover>}
            {activeSprint?.title && <span className="hidden truncate text-muted-foreground 2xl:inline">{activeSprint.title}</span>}
            <Badge variant="secondary" className="hidden whitespace-nowrap md:inline-flex">{pointedCount}/{lineup.length} pointed · {totalPts} pts</Badge>
            {mode === 'local' && <Tooltip><TooltipTrigger asChild><Badge variant="destructive" className="whitespace-nowrap">Demo mode</Badge></TooltipTrigger><TooltipContent className="max-w-xs whitespace-normal">Team mode is off, so only tabs in this browser share the room. This only happens when running Point Club on your own computer.</TooltipContent></Tooltip>}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {!isHost && me && <Button variant="outline" size="sm" data-testid="be-dealer" title="Take over as dealer: run the voting and show the hand"
              onClick={() => { const cur = members.find((m) => m.id === room?.hostId); if (!cur || confirm(`Take over as dealer from ${cur.name}?`)) actions.claimHost() }}><Crown /><span className="hidden lg:inline">Be the dealer</span></Button>}
            {<Button variant="outline" size="sm" className="hidden md:inline-flex" onClick={openPlanner} title="Plan stories: add stories, rank the backlog, pick the next session"><ListChecks /><span className="hidden lg:inline">Plan stories</span></Button>}
            {isHost && <Button variant="outline" size="sm" className="hidden md:inline-flex" onClick={() => setShowNewSprint(true)} title="Finish this session and save it to Past stories"><Clapperboard /><span className="hidden lg:inline">Finish session</span></Button>}
            {isHost && (
              <Popover onOpenChange={(o) => o && setInvite(inviteEmail())}>
                <PopoverTrigger asChild><Button variant="ghost" size="sm" className="hidden md:inline-flex" title="Copy an email inviting the team, with this session's stories and links"><Mail /><span className="hidden lg:inline">Invite team</span></Button></PopoverTrigger>
                <PopoverContent align="end" className="w-[30rem] grid gap-2">
                  <div className="text-sm font-medium">Invite the team</div>
                  <p className="text-xs text-muted-foreground">Click <b>Copy email</b>, then paste into Outlook, Gmail or Teams. Each story title links to ADO, and "Get access to the room" links to the table.</p>
                  <div className="max-h-64 overflow-y-auto rounded-md border bg-background p-3 text-sm [&_a]:text-primary [&_a]:underline [&_li]:mb-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-2" data-testid="invite-preview" dangerouslySetInnerHTML={{ __html: inviteHtml() }} />
                  <Textarea readOnly className="sr-only" value={invite ?? ''} aria-label="Invite text" />
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={copyInvite} data-testid="copy-invite">{agendaCopied ? <Check /> : <Mail />} {agendaCopied ? 'Copied' : 'Copy email'}</Button>
                    <Button size="sm" variant="outline" asChild><a href={`mailto:?subject=${encodeURIComponent(`Story pointing: ${activeSprint ? `${sessionName(activeSprint.name)}, ${sessionDate(activeSprint)}` : 'this week'}`)}&body=${encodeURIComponent(invite ?? '')}`}>Open in email app (plain text)</a></Button>
                    <Button size="sm" variant="ghost" onClick={() => navigator.clipboard?.writeText(roomLink())}><Link2 /> Copy join link</Button>
                  </div>
                </PopoverContent>
              </Popover>
            )}
            <Button variant="ghost" size="sm" className="hidden md:inline-flex" onClick={openVault} title="Past stories (every session's stories and votes)"><FolderOpen /><span className="hidden lg:inline">Past stories</span></Button>
            <IconBtn className="hidden md:inline-flex" tip={copied ? 'Copied!' : 'Copy room link'} onClick={copyLink}>{copied ? <Check /> : <Link2 />}</IconBtn>
            <IconBtn className="hidden md:inline-flex" tip={voices ? 'Turn voice lines off' : 'Turn voice lines on'} onClick={() => { setVoicesEnabled(!voices); setVoices(!voices) }}>{voices ? <MessageSquare /> : <MessageSquareOff />}</IconBtn>
            {isHost && <Popover>
              <PopoverTrigger asChild><Button variant="ghost" size="icon" className="hidden md:inline-flex" aria-label="Table style" title="Table style and name" data-testid="table-style"><Palette /></Button></PopoverTrigger>
              <PopoverContent align="end" className="grid w-72 gap-3">
                <div className="text-sm font-medium">Table style</div>
                <div className="grid grid-cols-2 gap-2">
                  {([['vegas', 'Vegas green', 'radial-gradient(#12804f,#07462a)'], ['leidos', 'Leidos purple', 'radial-gradient(#901588,#251846)']] as const).map(([k, label, bg]) => (
                    <button key={k} onClick={() => actions.setTableStyle({ theme: k })} data-testid={`style-${k}`}
                      className={cn('grid gap-1.5 rounded-lg border p-2 text-xs font-medium', (room?.theme ?? 'vegas') === k ? 'border-primary ring-2 ring-primary/30' : 'hover:bg-secondary')}>
                      <span className="h-10 rounded-full" style={{ background: bg }} />{label}
                    </button>
                  ))}
                </div>
                <label className="grid gap-1.5 text-sm"><span className="font-medium">Name on the table</span>
                  <Input defaultValue={room?.tableName ?? ''} placeholder="e.g. Team 2" maxLength={30} aria-label="Table name"
                    onBlur={(e) => actions.setTableStyle({ tableName: e.target.value.trim() })} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} /></label>
              </PopoverContent>
            </Popover>}
            {isHost ? <IconBtn tip={musicOff ? 'Music is off for everyone. Click to turn it on' : 'Music is on for everyone. Click to turn it off'} data-testid="music-switch" onClick={() => actions.setMusicOff(!musicOff)}>{musicOff ? <MusicOff /> : <Music />}</IconBtn>
              : musicOff && <span className="text-xs text-muted-foreground" data-testid="music-off-note">Music off</span>}
            <IconBtn tip={muted ? 'Unmute' : 'Mute'} onClick={() => { setMuted(!muted); setMute(!muted); if (!muted) stopAllSound(); votingMusic(muted ? votingNow : false); walkInMusic(muted ? !begun : false) }}>{muted ? <VolumeX /> : <Volume2 />}</IconBtn>
            <IconBtn tip="My seat (lobby)" onClick={onLobby}>{me ? <Avatar character={me.character} name={me.name} size={26} /> : <UserRound />}</IconBtn>
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        {/* Sidebar */}
        <aside className="hidden w-64 shrink-0 border-r md:block">
          <div className="sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto overflow-x-hidden p-3">
            <div className="mb-2 flex items-baseline justify-between px-2">
              <span className="label" data-testid="session-label">{(() => { const done = lineup.filter((x) => x.points).length; const n = lineup.length
                const nm = activeSprint ? `${sessionName(activeSprint.name)} · ${sessionDate(activeSprint, true)}` : 'Refinement session'
                return n === 0 ? nm : `${nm} · ${done} of ${n} pointed` })()}</span>
            </div>
            {lineup.length === 0 && <p className="text-sm text-muted-foreground px-2">{isHost ? (upNext.length ? `${upNext.length} ${upNext.length === 1 ? 'story is' : 'stories are'} waiting in Next session.` : 'Pick stories on the Plan stories page.') : 'Waiting for stories. Anyone can click + Add a story.'}</p>}
            <nav className="grid gap-0.5">
              <SortableList items={lineup} enabled={isHost} canDrag={(s) => !s.points && !s.skipped} onReorder={actions.reorder}
                renderItem={(s, _i, handle) => (
                <div role="button" tabIndex={isHost ? 0 : -1} onClick={() => isHost && actions.selectStory(s.id)} data-testid="session-row"
                  onKeyDown={(e) => { if (isHost && e.key === 'Enter') actions.selectStory(s.id) }}
                  title={s.points ? `Done: ${s.points} points. Click to view or revote.` : s.skipped ? `Skipped, back in the backlog${s.note ? `: ${s.note}` : ''}` : s.note || undefined}
                  className={cn('group flex items-start gap-1.5 rounded-md px-1.5 py-1.5 text-left text-sm transition-colors', isHost ? 'cursor-pointer' : 'cursor-default', isHost && !begun && !s.points && 'ring-1 ring-primary/40 animate-pulse',
                    s.id === current?.id ? 'bg-secondary font-medium' : 'hover:bg-secondary/60 text-muted-foreground',
                    (s.points || s.skipped) && s.id !== current?.id && 'opacity-55')}>
                  {isHost && handle}
                  {s.points ? <Check className="mt-0.5 h-4 w-4 text-emerald-600 shrink-0" />
                    : s.skipped ? <SkipForward className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/50" />}
                  <span className="flex-1 min-w-0">
                    <span className="block font-mono text-xs text-muted-foreground">{s.number ? `#${s.number}` : 'No # yet'}</span>
                    <span className={cn('block line-clamp-2 break-words leading-snug', s.id === current?.id && 'text-foreground')} title={s.title}>{s.title}</span>
                    {isHost && !s.url && !s.points && <span className="block text-[11px] text-amber-700">No ADO link</span>}
                  </span>
                  {s.points && <Badge variant="secondary" className="font-mono">{label(s.points)}</Badge>}
                  {s.skipped && !s.points && <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800">Skipped</Badge>}
                  {isHost && !s.points && <span role="button" tabIndex={0} title="Move back to backlog" className="mt-0.5 hidden text-muted-foreground/60 hover:text-foreground group-hover:inline"
                    onClick={(e) => { e.stopPropagation(); actions.moveToBacklog(s.id) }}><Undo2 className="h-3.5 w-3.5" /></span>}
                </div>
              )} />
            </nav>
            {me && <QuickAdd onAdd={(number, title) => actions.addStories([{ number, title }], room?.adoPattern ?? '', 'session')} />}
            <button onClick={openPlanner} className="mt-3 w-full rounded-md border border-dashed px-2 py-2 text-left text-sm text-muted-foreground hover:bg-secondary/60 hover:text-foreground" data-testid="backlog-link">
              Backlog: {backlog.length} {backlog.length === 1 ? 'story' : 'stories'} · <span className="font-medium text-primary">Plan stories →</span>
            </button>
            {notYet.length > 0 && <>
              <Separator className="my-4" />
              <div className="label px-2 mb-2">Not here yet</div>
              <div className="grid gap-1 px-2" data-testid="not-yet">{notYet.map((m) => <div key={m.id} className="group flex items-center gap-2 text-sm text-muted-foreground"><Avatar character={m.character} name={m.name} size={22} dim /> <span className="flex-1">{m.name}</span>
                {isHost && <button className="opacity-0 hover:text-destructive group-hover:opacity-100" title={`Remove ${m.name} from this table`} aria-label={`Remove ${m.name}`}
                  onClick={() => confirm(`Remove ${m.name} from this table?\nUse this for test players or people who left the team. Their past votes stay in Past stories.`) && actions.removeMember(m.id)}><Trash2 className="h-3.5 w-3.5" /></button>}</div>)}</div>
            </>}
            {away.length > 0 && <>
              <Separator className="my-4" />
              <div className="label px-2 mb-2">Away</div>
              <div className="grid gap-1 px-2">{away.map((m) => <div key={m.id} className="flex items-center gap-2 text-sm text-muted-foreground"><Avatar character={m.character} name={m.name} size={22} dim /> {m.name}</div>)}</div>
            </>}
          </div>
        </aside>

        {/* Main */}
        <main className="flex-1 min-w-0 flex flex-col gap-3 p-3 md:gap-4 md:p-6">
          {!begun && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-primary/30 bg-primary/[0.06] px-4 py-3 md:gap-4 md:px-5 md:py-4" data-testid="start-banner">
              <div className="flex-1">
                <div className="text-lg font-semibold">{activeSprint ? sessionName(activeSprint.name) : 'Refinement session'} · {sessionDate(activeSprint)}</div>
                <div className="text-sm text-muted-foreground">{isHost
                  ? (lineup.length ? <>Everyone here? <b className="text-foreground">Click any story on the left</b><span className="md:hidden"> (on a computer)</span> to start pointing it. The music stops when you do.</> : 'Everyone here? Add stories with + Add a story or Plan stories, then click one to start.')
                  : 'Grab a seat. The dealer will pick the first story.'}</div>
              </div>
              {!isHost && <span className="text-sm font-medium text-muted-foreground">Waiting for the dealer</span>}
            </div>
          )}
          <Card>
            <CardContent className="px-4 py-3 flex flex-wrap items-start gap-3 md:px-5 md:py-4 md:gap-4">
              {current ? <>
                <div className="flex-1 min-w-0">
                  <div className="label"><span className="text-accent">Now pointing</span> · Story {lineup.findIndex((s) => s.id === current.id) + 1} of {lineup.length}{room && room.round > 1 ? ` · Revote ${room.round - 1}` : ''}</div>
                  <h1 className={cn('mt-1 font-semibold tracking-tight break-words line-clamp-3', current.title.length > 70 ? 'text-base md:text-lg' : 'text-lg md:text-2xl')} title={current.title}>
                    <span className="font-mono text-accent">{current.number ? `#${current.number}` : ''}</span> {current.title}
                  </h1>
                  {current.note && <p className="mt-1 text-sm text-amber-800">Note: {current.note}</p>}
                </div>
                {current.url ? <Button variant="outline" className="shrink-0" onClick={openAdo}>Open in ADO <ExternalLink /></Button>
                  : isHost ? (
                    <Popover>
                      <PopoverTrigger asChild><Button variant="ghost" size="sm" className="shrink-0 text-muted-foreground">Add ADO link</Button></PopoverTrigger>
                      <PopoverContent align="end" className="w-96">
                        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); const url = String(new FormData(e.currentTarget).get('url') ?? '').trim(); if (url) actions.editStory({ ...current, url, number: current.number || numberFromLink(url) }) }}>
                          <div className="text-sm font-medium">ADO link for {current.number ? `#${current.number}` : 'this story'}</div>
                          <Input name="url" autoFocus placeholder="Paste the story's link from ADO" />
                          <Button type="submit" size="sm">Save link</Button>
                        </form>
                      </PopoverContent>
                    </Popover>
                  ) : null}
              </> : allDone ? (
                <div className="flex flex-1 flex-wrap items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="label text-emerald-700">All stories done</div>
                    <div className="mt-1 text-2xl font-semibold tracking-tight">{pointedCount} pointed · {totalPts} points</div>
                    {skippedCount > 0 && <div className="text-sm text-amber-800">{skippedCount} skipped · back in the backlog with notes</div>}
                  </div>
                  <Button variant="outline" onClick={openPlanner}><ListChecks /> Plan stories</Button>
                  {isHost && <Button onClick={() => setShowNewSprint(true)}><Clapperboard /> Finish session</Button>}
                </div>
              ) : <div className="flex flex-1 items-center gap-4"><span className="flex-1 text-muted-foreground">{lineup.length ? 'Pick a story on the left to start.' : isHost ? (upNext.length ? `${upNext.length} ${upNext.length === 1 ? 'story is' : 'stories are'} ready in Next session.` : backlog.length ? 'Pick the stories for this meeting on the Plan stories page.' : 'No stories yet. Add some to start.') : 'Waiting for the dealer…'}</span>
                  {isHost && !lineup.length && (upNext.length
                    ? <Button onClick={() => actions.putOnTable()} data-testid="table-put">Put {upNext.length} {upNext.length === 1 ? 'story' : 'stories'} on the table <ArrowRight /></Button>
                    : <Button onClick={openPlanner}><ListChecks /> Plan stories <ArrowRight /></Button>)}
                  {isHost && lineup.length > 0 && nextUnpointed && <Button onClick={() => actions.selectStory(nextUnpointed.id)}>Start with #{nextUnpointed.number} <ArrowRight /></Button>}
                </div>}
            </CardContent>
          </Card>

          {/* The table */}
          <PokerTable theme={room?.theme === 'leidos' ? 'leidos' : 'vegas'} tableName={room?.tableName} faceUp={shown} votesIn={roundVotes.length} seats={here.map((m) => {
            const v = voteOf(m.id)
            return {
              member: m, vote: v, isMe: m.id === me?.id, isHost: room?.hostId === m.id, dealer: room?.hostId === m.id && !room?.hostVotes,
              spotlight: !!(spotlight && v && spotlight.has(v)),
              mood: shown && verdict === 'blockbuster' ? 'cheer' : shown && verdict === 'plottwist' ? 'shock' : !v && current && !shown ? 'thinking' : 'idle',
              nudged: bump.includes(m.id),
              menu: m.id === me?.id ? undefined : <>
                {begun && current && !current.points && !room?.revealed && missing.some((x) => x.id === m.id) && !nudged.current.has(nudgeKey(m.id)) && <><Button variant="ghost" size="sm" onClick={() => sendNudge([m.id])} aria-label={`Nudge ${m.name}`}><BellRing /> Nudge</Button><Separator orientation="vertical" className="h-6 mx-1" /></>}
                <span className="px-1 text-xs font-medium text-muted-foreground">Throw at {m.name}:</span>
                {REACTIONS.map((r) => <Button key={r.item} variant="ghost" className="h-auto flex-col gap-0 px-2 py-1" title={`${r.name}: ${r.meaning}`} aria-label={`Throw ${r.name} at ${m.name}`}
                  onClick={() => actions.send({ kind: 'throw', from: me!.id, to: m.id, item: r.item })}><span className="text-xl leading-none">{r.item}</span><span className="text-[10px] font-normal text-muted-foreground">{r.meaning}</span></Button>)}
                {isHost && <><Separator orientation="vertical" className="h-6 mx-1" /><Button variant="ghost" size="sm" onClick={() => actions.makeHost(m.id)}><Crown /> Make dealer</Button>
                  <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" aria-label={`Remove ${m.name} from the table`}
                    onClick={() => confirm(`Remove ${m.name} from the table?\nThey can join again from the link. Their past votes stay in Past stories.`) && actions.removeMember(m.id)}><Trash2 /> Remove</Button></>}
              </>,
            }
          })} />
          {room && !hostHere && <div className="text-center"><Button variant="outline" size="sm" onClick={actions.claimHost}><Crown /> No dealer right now. Be the dealer</Button></div>}

          {/* Results sit under the table, never on the felt where they would cover cards. */}
          {shown && result && <div className="flex justify-center" data-testid="results"><Results result={result} /></div>}

          {/* Results + host controls */}
          {current && current.points && !room?.revealed && (
            // A story that already has points: voting is locked until someone chooses to revote it.
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Badge variant="secondary" className="px-3 py-1 text-sm"><Check className="mr-1 h-4 w-4 text-emerald-600" /> Done · <span className="ml-1 font-mono font-semibold">{label(current.points)}</span>&nbsp;points</Badge>
              {isHost && <Button variant="outline" size="sm" onClick={actions.revoteStory}><RotateCcw /> Revote this story</Button>}
              {isHost && nextUnpointed && <Button size="sm" onClick={() => actions.selectStory(nextUnpointed.id)}>Next story <ArrowRight /></Button>}
            </div>
          )}
          {current && current.skipped && !current.points && (
            // Skipped this session: show why, and let the host bring it back now.
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Badge variant="outline" className="border-amber-300 bg-amber-50 px-3 py-1 text-sm text-amber-800"><SkipForward className="mr-1 h-4 w-4" /> Skipped · back in the backlog{current.note ? `: ${current.note}` : ''}</Badge>
              {isHost && <Button variant="outline" size="sm" onClick={actions.unskipStory}><Undo2 /> Point it now</Button>}
              {isHost && nextUnpointed && <Button size="sm" onClick={() => actions.selectStory(nextUnpointed.id)}>Next story <ArrowRight /></Button>}
            </div>
          )}
          {begun && current && !current.points && !current.skipped && (
            <div className="flex flex-col items-center gap-3">
              {isHost ? (
                <div className="flex flex-wrap gap-2 justify-center items-center">
                  {!room?.revealed && <Button size="lg" disabled={roundVotes.length === 0} onClick={actions.reveal} className={cn(allIn && 'animate-pulse ring-4 ring-primary/30')} data-testid="show-hand"><Eye /> Show hand <Badge variant="secondary" className="ml-1">{roundVotes.length}/{voters.length}</Badge></Button>}
                  <Popover onOpenChange={(o) => o && setSkipNote(current.note ?? '')}>
                    <PopoverTrigger asChild><Button variant="ghost" size={room?.revealed ? 'lg' : 'lg'} className="text-muted-foreground"><SkipForward /> Skip · needs more info</Button></PopoverTrigger>
                    <PopoverContent className="w-80">
                      <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); actions.skipStory(skipNote) }}>
                        <div className="text-sm font-medium">Skip this story for now?</div>
                        <p className="text-xs text-muted-foreground">It goes straight back to the top of the backlog with this note, for your next backlog refinement.</p>
                        <Input autoFocus placeholder="e.g. Waiting on API details from Sam" value={skipNote} onChange={(e) => setSkipNote(e.target.value)} maxLength={300} />
                        <Button type="submit" size="sm">Skip &amp; next story <ArrowRight /></Button>
                      </form>
                    </PopoverContent>
                  </Popover>
                  {shown && result?.suggested && <>
                    <Button size="lg" onClick={() => actions.lockIn(result.suggested!)}>
                      Save {result.suggested} {result.suggested === '1' ? 'point' : 'points'} · {nextUnpointed ? 'Next story' : 'Finish'} <ArrowRight />
                    </Button>
                    <Button variant="outline" size="lg" onClick={actions.revote}><RotateCcw /> Revote</Button>
                  </>}
                  {shown && !result?.suggested && <Button size="lg" variant="outline" onClick={actions.revote}><RotateCcw /> No numbers yet · Revote</Button>}
                </div>
              ) : <p className="text-sm text-muted-foreground">{!room?.revealed ? `${roundVotes.length}/${voters.length} voted · the dealer shows the hand` : 'Waiting for the dealer to save the points…'}</p>}
              {isHost && shown && (
                <div className="flex flex-wrap items-center justify-center gap-1.5 text-sm text-muted-foreground">
                  Or save a different number:
                  {NUMERIC.map((n) => <Button key={n} size="sm" variant="ghost" className="h-7 w-9 px-0 font-mono" onClick={() => actions.lockIn(n)}>{n}</Button>)}
                </div>
              )}
            </div>
          )}

          {/* Hand */}
          {!begun || !current || current.points || current.skipped ? null : isDealer ? (
            <div className="flex flex-wrap items-center justify-center gap-3 pb-4 text-sm text-muted-foreground" data-testid="dealer-panel">
              <span>You're the dealer: the team votes, you show the hand.</span>
              <span className="font-medium text-foreground">{allIn ? 'All cards are in.' : `${roundVotes.length} of ${voters.length} cards in. You can show the hand anytime; missing cards are left out.`}</span>
              <Button size="sm" variant="ghost" onClick={() => actions.setHostVotes(true)}>Vote too</Button>
            </div>
          ) : me?.status === 'here' ? (
            <div className={cn(room?.revealed && 'hidden md:grid')}><div className="sticky bottom-0 z-10 -mx-3 grid justify-items-center gap-1 border-t bg-background/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:px-0 md:pb-2 md:backdrop-blur-none" data-testid="hand">
            {isHost && <Button size="sm" variant="ghost" className="text-xs text-muted-foreground" onClick={() => actions.setHostVotes(false)}>Just deal, don't vote</Button>}
            {current && !room?.revealed && (myVote === 'pass'
              ? <div className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="sitting-out">You're sitting this one out. <Button size="sm" variant="ghost" onClick={() => actions.vote('pass')}>Vote after all</Button></div>
              : <Button size="sm" variant="ghost" className="text-xs text-muted-foreground" data-testid="sit-out" title="Skip voting on this story (e.g. you wrote it). Counts as done; left out of the result." onClick={() => actions.vote('pass')}>Sit this one out</Button>)}
            <div className={cn('flex flex-wrap justify-center gap-1.5 rounded-xl transition md:flex-nowrap md:gap-3', me && bump.includes(me.id) && 'animate-pulse ring-4 ring-primary/40')}>
              {DECK.map((v) => <TicketCard key={v} value={v} color={me ? castById(me.character).color : undefined} selected={myVote === v} disabled={!current || !!current.points || !!room?.revealed} onClick={() => { sfx.pick(); actions.vote(v) }} />)}
            </div>
            </div></div>
          ) : (
            <div className="flex items-center justify-center gap-3 pb-4 text-sm text-muted-foreground">You're marked away, so you're watching. <Button size="sm" onClick={() => actions.setStatus('here')}>Take my seat</Button></div>
          )}
        </main>
      </div>

      <Throws api={api} />
      <Nudge api={api} onNudged={onNudged} />
      <AnimatePresence>{phase === 'countdown' && <Countdown onDone={finishCountdown} />}</AnimatePresence>
      <AnimatePresence>{verdict && verdict !== 'none' && <Verdict outcome={verdict} points={result?.suggested ?? ''} />}</AnimatePresence>
      <AnimatePresence>{celebrate && <Celebration points={totalPts} stories={pointedCount} skipped={skippedCount} onClose={() => setCelebrate(false)} />}</AnimatePresence>
      <NewSprint api={api} open={showNewSprint} onClose={() => setShowNewSprint(false)} />
      {creditsFor && <Credits api={api} sprint={sprints.find((s) => s.id === creditsFor)!} onClose={() => setCreditsFor(null)} />}
    </div>
  )
}

function Results({ result }: { result: NonNullable<RoomApi['result']> }) {
  const entries = DECK.filter((v) => result.counts[v])
  const max = Math.max(...entries.map((v) => result.counts[v]), 1)
  return (
    <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.6 }}>
      <Card className="bg-background/95"><CardContent className="px-5 py-3 flex flex-wrap items-end justify-center gap-x-6 gap-y-2">
        <div><div className="label">Average</div><div className="text-2xl font-semibold tabular-nums">{result.average ?? '–'}</div></div>
        <div><div className="label">Most votes</div><div className="text-2xl font-semibold text-accent tabular-nums">{result.suggested ?? '–'}</div></div>
        <Separator orientation="vertical" className="h-12" />
        <div className="flex items-end gap-2 h-14">
          {entries.map((v) => (
            <div key={v} className="flex flex-col items-center gap-1">
              <motion.div initial={{ height: 0 }} animate={{ height: (result.counts[v] / max) * 36 }} className="w-6 rounded-sm bg-primary" />
              <div className="text-xs font-mono">{label(v)}<span className="text-muted-foreground">×{result.counts[v]}</span></div>
            </div>
          ))}
        </div>
      </CardContent></Card>
    </motion.div>
  )
}
