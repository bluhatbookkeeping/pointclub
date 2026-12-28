import { useState } from 'react'
import { ArrowLeft, Armchair, Palmtree, Pencil, LogOut, ArrowRight } from 'lucide-react'
import { Avatar } from '@/components/Avatar'
import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CAST, castById } from '@/lib/cast'
import { isOnlineAt } from '@/lib/useRoom'
import { cn, sessionDate, sessionName } from '@/lib/utils'
import type { RoomApi } from '@/lib/useRoom'

export function Lobby({ api, onEnter }: { api: RoomApi; onEnter: () => void }) {
  const { me, members, activeSprint, actions, room } = api
  // People on this table's roster who aren't at the table right now: someone on a new computer can tap their name.
  const returning = members.filter((m) => m.id !== me?.id && !isOnlineAt(m, Date.now())).sort((a, b) => a.name.localeCompare(b.name))
  const taken = new Set(members.filter((m) => m.id !== me?.id).map((m) => m.character))
  const [name, setName] = useState(me?.name ?? '')
  // Nobody gets an avatar by default: each person picks one before taking a seat.
  const [character, setCharacter] = useState<string>(me?.character ?? '')
  const ready = !!name.trim() && !!character && !taken.has(character)
  const [editing, setEditing] = useState(!me)
  const sprintLine = <>{sessionName(activeSprint?.name)}{activeSprint ? ` · ${sessionDate(activeSprint)}` : ''}</>

  if (me && !editing) {
    const c = castById(me.character)
    return (
      <div className="min-h-screen grid place-items-center p-3 sm:p-6">
        <Card className="relative w-full max-w-[440px]">
          <button className="absolute left-4 top-4 flex items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground" data-testid="back-to-table"
            onClick={async () => { await actions.setStatus('here'); onEnter() }}><ArrowLeft className="h-4 w-4" /> Back to the table</button>
          <CardHeader className="items-center pt-12 text-center">
            <Avatar character={me.character} name={me.name} size={112} mood="cheer" />
            <CardTitle className="text-2xl pt-3">{me.name}</CardTitle>
            <CardDescription>{me.status === "away" ? "You're marked away." : "Your seat at the table."}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            <Button size="lg" onClick={async () => { await actions.setStatus('here'); onEnter() }}><Armchair /> {me.status === 'away' ? "I'm here, take my seat" : 'Back to the table'}</Button>
            <div className="grid grid-cols-3 gap-2">
              <Button variant="outline" onClick={async () => { await actions.setStatus('away'); onEnter() }}><Palmtree /> Away</Button>
              <Button variant="outline" onClick={() => setEditing(true)}><Pencil /> Change</Button>
              <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => confirm('Remove yourself from this room? You can always join again.') && actions.leave()}><LogOut /> Remove</Button>
            </div>
          </CardContent>
          <CardFooter className="flex-col gap-1 text-xs text-muted-foreground">
            <span>Now: {sprintLine}</span>
            <button className="underline hover:text-foreground" data-testid="switch-person" onClick={actions.switchPerson}>Not {me.name}? Join as someone new (shared computer)</button>
            {room?.hostId === me.id && members.length > 1 && (
              <button className="mt-2 text-destructive underline hover:opacity-80" data-testid="clear-roster"
                onClick={() => confirm(`Remove all ${members.length - 1} other people from this table?\nYour stories and Past stories stay. Everyone rejoins by opening the link and picking an avatar.`) && actions.removeEveryoneElse()}>
                Dealer: remove everyone else from this table ({members.length - 1})
              </button>
            )}
          </CardFooter>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen grid place-items-center p-3 sm:p-6">
      <Card className="w-full max-w-[880px]">
        <CardHeader>
          <Logo />
          <CardTitle className="text-2xl pt-4">Pick your avatar</CardTitle>
          <CardDescription>Now: {sprintLine}. No login: this browser remembers you next time.</CardDescription>
        </CardHeader>
        <CardContent>
          {!me && returning.length > 0 && (
            <div className="mb-5 rounded-lg border bg-secondary/40 p-3" data-testid="returning">
              <div className="mb-2 text-sm font-medium">Been here before? Tap your name</div>
              <div className="flex flex-wrap gap-2">
                {returning.map((m) => (
                  <button key={m.id} onClick={() => actions.becomeMember(m.id)} aria-label={`I'm ${m.name}`}
                    className="flex items-center gap-2 rounded-full border bg-background py-1 pl-1 pr-3 text-sm hover:border-primary hover:bg-secondary">
                    <Avatar character={m.character} name={m.name} size={28} /> {m.name}
                  </button>
                ))}
              </div>
              <div className="mt-3 text-sm font-medium">New here? Pick an avatar and type your name</div>
            </div>
          )}
          <div className="grid grid-cols-4 gap-1 sm:grid-cols-6 sm:gap-2">
            {CAST.map((c) => {
              const isTaken = taken.has(c.id), sel = character === c.id
              return (
                <button key={c.id} disabled={isTaken} onClick={() => setCharacter(c.id)}
                  className={cn('rounded-lg border p-1.5 sm:p-3 flex flex-col items-center gap-2 transition-colors disabled:opacity-40', sel ? 'border-primary bg-secondary ring-1 ring-primary' : 'border-transparent hover:bg-secondary')}>
                  <Avatar character={c.id} size={60} mood={sel ? 'cheer' : 'idle'} dim={isTaken} />
                  {isTaken && <span className="text-[10px] text-muted-foreground leading-tight">Taken</span>}
                </button>
              )
            })}
          </div>
        </CardContent>
        <CardFooter>
          <form className="flex w-full flex-wrap items-end gap-3" onSubmit={async (e) => { e.preventDefault(); if (!ready) return; if (me) await actions.updateMe({ name: name.trim(), character }); else await actions.join(name, character); onEnter() }}>
            <div className="grid gap-1.5 flex-1 min-w-[12rem] sm:max-w-sm">
              <Label htmlFor="name">First name</Label>
              <Input id="name" placeholder="Your first name" value={name} onChange={(e) => setName(e.target.value)} autoFocus={typeof window !== 'undefined' && window.innerWidth >= 768} maxLength={24} />
            </div>
            <div className="grid justify-items-end gap-1">
              {!character && <span className="text-xs text-amber-700" data-testid="pick-hint">Pick an avatar above first.</span>}
              <Button disabled={!ready}>Take my seat <ArrowRight /></Button>
            </div>
          </form>
        </CardFooter>
      </Card>
    </div>
  )
}
