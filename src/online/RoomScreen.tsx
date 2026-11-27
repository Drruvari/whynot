import { useEffect, useRef, useState } from "react"
import { ArrowLeftIcon, CopyIcon, WifiHighIcon, WifiSlashIcon } from "@phosphor-icons/react"

import { GameSetupDrawer } from "@/components/game/GameSetupDrawer"
import { GameIcon } from "@/components/game/GameIcon"
import { Logo } from "@/components/Logo"
import { GAMES } from "@/games/catalog"
import { useApp } from "@/store/app"
import { useSession } from "@/store/session"
import { useRoom } from "@/online/store"

const ONLINE_NAME_KEY = "whynot-online-name"

export function RoomScreen() {
  const status = useRoom((state) => state.status)
  const role = useRoom((state) => state.role)
  const code = useRoom((state) => state.code)
  const players = useRoom((state) => state.players)
  const error = useRoom((state) => state.error)
  const create = useRoom((state) => state.create)
  const join = useRoom((state) => state.join)
  const leave = useRoom((state) => state.leave)
  const clearError = useRoom((state) => state.clearError)
  const goHome = useApp((state) => state.goHome)
  const openSetup = useApp((state) => state.openSetup)
  const savedName =
    window.localStorage.getItem(ONLINE_NAME_KEY) ||
    useSession.getState().players[0]?.name ||
    ""
  const [name, setName] = useState(() => savedName)
  const [roomCode, setRoomCode] = useState(
    () => new URLSearchParams(window.location.search).get("room")?.toUpperCase() ?? ""
  )
  const [copied, setCopied] = useState(false)
  const autoJoinAttempted = useRef(false)
  const connected = status === "connected"
  const isHost = role === "host"

  useEffect(() => {
    if (
      autoJoinAttempted.current ||
      status !== "idle" ||
      !savedName.trim() ||
      !/^[A-HJ-NP-Z2-9]{6}$/.test(roomCode)
    ) {
      return
    }
    autoJoinAttempted.current = true
    join(roomCode, savedName)
  }, [join, roomCode, savedName, status])

  function createRoom() {
    const displayName = name.trim().slice(0, 12)
    if (!displayName) return
    window.localStorage.setItem(ONLINE_NAME_KEY, displayName)
    create(displayName)
  }

  function joinRoom() {
    const displayName = name.trim().slice(0, 12)
    if (!displayName) return
    autoJoinAttempted.current = true
    window.localStorage.setItem(ONLINE_NAME_KEY, displayName)
    join(roomCode, displayName)
  }

  function backToHome() {
    const url = new URL(window.location.href)
    url.searchParams.delete("room")
    window.history.replaceState(window.history.state, "", url)
    goHome()
  }

  function leaveRoom() {
    if (status !== "idle") leave()
    backToHome()
  }

  async function copyInvite() {
    const inviteUrl = new URL(window.location.href)
    inviteUrl.searchParams.set("room", code)
    try {
      await navigator.clipboard.writeText(inviteUrl.toString())
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      clearError()
      useRoom.setState({ error: "Could not copy the invite link. Share the room code instead." })
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <header className="flex h-12 shrink-0 items-center justify-between">
        <button
          type="button"
          aria-label="Back"
          onClick={leaveRoom}
          className="flex size-11 items-center justify-center text-muted-foreground"
        >
          <ArrowLeftIcon weight="bold" size={20} />
        </button>
        <Logo />
        <span className="flex size-11 items-center justify-center text-go" aria-label="Online play">
          {connected ? <WifiHighIcon weight="bold" size={20} /> : <WifiSlashIcon size={20} />}
        </span>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="mt-5 font-display text-3xl font-extrabold tracking-tight uppercase">
          {connected ? "Game room" : "Play online"}
        </p>
        <p className="mt-2 text-sm/relaxed text-muted-foreground">
          {connected
            ? "Share the code and get your crew in."
            : "Create a room or join a friend. No account needed."}
        </p>

        {error ? (
          <p role="alert" className="mt-4 border-l-2 border-danger bg-danger/10 px-3 py-2 text-sm text-danger">
            {error}
          </p>
        ) : null}

        {!connected && status === "idle" ? (
          <div className="mt-6 flex flex-col gap-3">
            <label className="flex min-h-14 flex-col justify-center bg-elevated px-4">
              <span className="text-[0.65rem] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                Your name
              </span>
              <input
                autoComplete="nickname"
                autoFocus={Boolean(roomCode) && !name}
                maxLength={12}
                value={name}
                onChange={(event) => {
                  setName(event.target.value)
                  clearError()
                }}
                placeholder="PLAYER"
                className="h-8 bg-transparent text-lg font-semibold uppercase outline-none placeholder:text-muted-foreground/60"
              />
            </label>

            <button
              type="button"
              disabled={!name.trim()}
              onClick={createRoom}
              className="min-h-14 bg-go px-4 text-sm font-bold tracking-[0.16em] text-background uppercase disabled:opacity-40"
            >
              Create room
            </button>

            <div className="mt-2 border-t border-border pt-5">
              <label className="flex min-h-14 flex-col justify-center bg-elevated px-4">
                <span className="text-[0.65rem] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                  Room code
                </span>
                <input
                  autoComplete="off"
                  maxLength={6}
                  value={roomCode}
                  onChange={(event) => {
                    setRoomCode(event.target.value.toUpperCase())
                    clearError()
                  }}
                  placeholder="ABC123"
                  className="h-8 bg-transparent font-pixel text-lg uppercase outline-none placeholder:text-muted-foreground/60"
                />
              </label>
              <button
                type="button"
                disabled={!name.trim() || roomCode.trim().length !== 6}
                onClick={joinRoom}
                className="mt-3 min-h-14 w-full border border-border bg-card px-4 text-sm font-bold tracking-[0.16em] uppercase disabled:opacity-40"
              >
                Join room
              </button>
            </div>
            <p className="mt-2 text-center text-xs/relaxed text-muted-foreground">
              Friends need internet and an HTTPS version of the app to connect.
            </p>
          </div>
        ) : null}

        {status === "connecting" ? (
          <div className="mt-8 bg-card p-5 text-center">
            <p className="font-pixel text-sm tracking-wider">CONNECTING...</p>
            {code ? <p className="mt-3 font-pixel text-2xl tracking-[0.2em]">{code}</p> : null}
            <button type="button" onClick={leave} className="mt-5 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
              Cancel
            </button>
          </div>
        ) : null}

        {connected ? (
          <>
            <section className="mt-6 bg-card p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[0.65rem] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                    Room code
                  </p>
                  <p className="mt-1 font-pixel text-2xl tracking-[0.2em] text-go">{code}</p>
                </div>
                {isHost ? (
                  <button
                    type="button"
                    onClick={copyInvite}
                    className="flex min-h-11 items-center gap-2 border border-border px-3 text-xs font-semibold uppercase"
                  >
                    <CopyIcon size={16} />
                    {copied ? "Copied" : "Invite"}
                  </button>
                ) : null}
              </div>
            </section>

            <section className="mt-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                  Players
                </p>
                <p className="font-pixel text-xs">{players.length}/10</p>
              </div>
              <div className="mt-2 flex flex-col gap-1">
                {players.map((player, index) => (
                  <div key={player.id} className="flex min-h-12 items-center gap-3 bg-card px-3">
                    <span className="size-3" style={{ backgroundColor: player.color }} />
                    <span className="flex-1 text-sm font-semibold uppercase">{player.name}</span>
                    {index === 0 ? (
                      <span className="text-[0.6rem] font-semibold tracking-widest text-go uppercase">
                        Host
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>

            {isHost ? (
              <section className="mt-6 pb-5">
                <p className="text-xs font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                  Pick a game
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {GAMES.filter((game) => game.id === "beer-bomb" || game.id === "roulette" || game.id === "spy").map((game) => (
                    <button
                      key={game.id}
                      type="button"
                      disabled={players.length < game.minPlayers || players.length > game.maxPlayers}
                      onClick={() => openSetup(game.id)}
                      className="flex min-h-28 flex-col justify-between bg-card p-3 text-left disabled:opacity-40"
                    >
                      <GameIcon id={game.id} size={26} />
                      <span>
                        <span className="block font-display text-sm font-extrabold">{game.name}</span>
                        <span className="mt-1 block text-[0.65rem] tracking-wider text-muted-foreground uppercase">
                          {game.minPlayers}–{game.maxPlayers} players
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-xs/relaxed text-muted-foreground">
                  Spy sends each role privately to its player's device. Wobble and Pantomime stay local for now.
                </p>
              </section>
            ) : (
              <p className="mt-6 bg-elevated p-4 text-center text-xs font-semibold tracking-widest text-muted-foreground uppercase">
                Waiting for the host to choose a game
              </p>
            )}
          </>
        ) : null}
      </div>
      <GameSetupDrawer />
    </div>
  )
}
