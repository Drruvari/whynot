import { create } from "zustand"
import type Peer from "peerjs"
import type { DataConnection } from "peerjs"

import type { Player, PlayerSymbol } from "@/lib/types"
import { MAX_BEERS, MAX_BOMBS, MIN_BEERS, MIN_BOMBS, TOTAL_ROUNDS } from "@/games/beer-bomb/rules"
import { useBeerBomb } from "@/games/beer-bomb/store"
import type { BeerBombData } from "@/games/beer-bomb/types"
import { MAX_CHAMBERS, MIN_CHAMBERS } from "@/games/roulette/rules"
import { useRoulette } from "@/games/roulette/store"
import type { RouletteData } from "@/games/roulette/types"
import { currentViewerId } from "@/games/spy/rules"
import { useSpy } from "@/games/spy/store"
import type { SpyData } from "@/games/spy/types"
import { useApp } from "@/store/app"
import { useSession } from "@/store/session"

type RoomStatus = "idle" | "connecting" | "connected"
type RoomRole = "host" | "guest"

type GameSnapshot = {
  app: {
    screen: "home" | "play"
    activeGameId: "beer-bomb" | "roulette" | "spy" | null
  }
  players: Player[]
  beerBomb: BeerBombData
  roulette: RouletteData
  spy: {
    round: SpyData | null
    revealed: boolean
  }
}

export type SpyPrivateRole = {
  playerId: string
  isSpy: boolean
  category: string
  word: string | null
}

export type SpyAction = "role-seen" | "next-role" | "reveal" | "new-round"

type RoomMessage =
  | { type: "join"; name: string }
  | { type: "joined"; playerId: string }
  | { type: "snapshot"; state: unknown }
  | { type: "spy-private"; role: SpyPrivateRole | null }
  | { type: "spy-action"; action: SpyAction }
  | { type: "error"; message: string }

type RoomState = {
  status: RoomStatus
  role: RoomRole | null
  code: string
  localPlayerId: string | null
  players: Player[]
  spyRound: SpyData | null
  spyPrivateRole: SpyPrivateRole | null
  spyRevealed: boolean
  error: string | null
  create: (name: string) => void
  join: (code: string, name: string) => void
  requestSpyAction: (action: SpyAction) => void
  leave: () => void
  clearError: () => void
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
const PLAYER_COLORS = ["#C8F542", "#5CE1E6", "#FF6B9D", "#FF8A3D", "#A78BFA", "#F5D547", "#FF5C5C", "#7DD3FC"]
const PLAYER_SYMBOLS: PlayerSymbol[] = ["circle", "diamond", "triangle", "square", "hex", "star"]

let peer: Peer | null = null
const hostConnections = new Map<string, DataConnection>()
const participants = new Map<string, Player>()
let guestConnection: DataConnection | null = null
let previousPlayers: Player[] = []
let unsubscribeStores: Array<() => void> = []
let connectingTimeout: ReturnType<typeof setTimeout> | null = null
let applyingSnapshot = false

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function isPlayer(value: unknown): value is Player {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    value.name.length > 0 &&
    value.name.length <= 12 &&
    typeof value.color === "string" &&
    typeof value.symbol === "string" &&
    PLAYER_SYMBOLS.includes(value.symbol as PlayerSymbol)
  )
}

function isPlayerList(value: unknown): value is Player[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 10 && value.every(isPlayer)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
}

function isNumberRecord(value: unknown): value is Record<string, number> {
  return (
    isRecord(value) &&
    Object.values(value).every(
      (item) => typeof item === "number" && Number.isFinite(item) && item >= 0 && item <= 1_000_000
    )
  )
}

function isSpyData(value: unknown): value is SpyData {
  if (!isRecord(value)) return false
  const players = value.players
  const order = value.order
  const outcome = value.outcome

  if (
    !["reveal", "discussion", "vote", "guess", "result"].includes(String(value.phase)) ||
    !isPlayerList(players) ||
    players.length < 3 ||
    !isStringArray(order) ||
    order.length !== players.length ||
    !order.every((id) => players.some((player) => player.id === id)) ||
    typeof value.spyId !== "string" ||
    typeof value.category !== "string" ||
    typeof value.word !== "string" ||
    !Array.isArray(value.choices) ||
    value.choices.length > 4 ||
    !value.choices.every((choice) => typeof choice === "string") ||
    !isIntegerInRange(value.revealIndex, 0, order.length - 1) ||
    typeof value.revealSeen !== "boolean" ||
    !isIntegerInRange(value.voteIndex, 0, order.length) ||
    !isRecord(value.votes) ||
    Object.entries(value.votes).some(
      ([voter, target]) =>
        !order.includes(voter) || typeof target !== "string" || !order.includes(target)
    ) ||
    !isIntegerInRange(value.discussionSeconds, 60, 1800) ||
    (value.deadline !== null &&
      (typeof value.deadline !== "number" || !Number.isFinite(value.deadline))) ||
    !isIntegerInRange(value.roundNumber, 1, 1_000_000) ||
    !isNumberRecord(value.scores) ||
    (outcome !== null &&
      (!isRecord(outcome) ||
        (outcome.accusedId !== null && typeof outcome.accusedId !== "string") ||
        typeof outcome.tie !== "boolean" ||
        typeof outcome.spyCaught !== "boolean" ||
        (outcome.guess !== null && typeof outcome.guess !== "string") ||
        (outcome.spyGuessed !== null && typeof outcome.spyGuessed !== "boolean") ||
        !["spy", "civilians"].includes(String(outcome.winner)) ||
        !isNumberRecord(outcome.tally)))
  ) {
    return false
  }

  const playerIds = new Set(players.map((player) => player.id))
  return (
    playerIds.size === players.length &&
    new Set(order).size === order.length &&
    (value.spyId === "" || playerIds.has(value.spyId)) &&
    Object.keys(value.scores).every((id) => playerIds.has(id)) &&
    Object.keys(value.votes).length <= order.length
  )
}

function isSpyPrivateRole(value: unknown): value is SpyPrivateRole | null {
  return (
    value === null ||
    (isRecord(value) &&
      typeof value.playerId === "string" &&
      typeof value.isSpy === "boolean" &&
      typeof value.category === "string" &&
      (value.word === null || typeof value.word === "string"))
  )
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
}

function isBeerBombData(value: unknown): value is BeerBombData {
  return (
    isRecord(value) &&
    typeof value.inProgress === "boolean" &&
    ["play", "result", "round-over", "night-over"].includes(String(value.phase)) &&
    isIntegerInRange(value.round, 1, TOTAL_ROUNDS) &&
    value.totalRounds === TOTAL_ROUNDS &&
    isIntegerInRange(value.bombCount, MIN_BOMBS, MAX_BOMBS) &&
    isIntegerInRange(value.beerCount, MIN_BEERS, MAX_BEERS) &&
    Array.isArray(value.cells) &&
    value.cells.length <= MAX_BEERS &&
    (!value.inProgress || value.cells.length === value.beerCount) &&
    value.cells.every(
      (cell) =>
        isRecord(cell) &&
        typeof cell.id === "string" &&
        typeof cell.bomb === "boolean" &&
        typeof cell.opened === "boolean"
    ) &&
    Array.isArray(value.playerIds) &&
    value.playerIds.length <= 10 &&
    value.playerIds.every((id) => typeof id === "string") &&
    isIntegerInRange(value.turnIndex, 0, 1_000_000) &&
    (value.lastHit === null ||
      (isRecord(value.lastHit) &&
        typeof value.lastHit.playerId === "string" &&
        ["safe", "bomb"].includes(String(value.lastHit.kind)) &&
        isIntegerInRange(value.lastHit.drinks, 0, 3))) &&
    (value.streakPlayerId === null || typeof value.streakPlayerId === "string") &&
    isIntegerInRange(value.streakCount, 0, 1_000_000) &&
    isNumberRecord(value.bombHits) &&
    isNumberRecord(value.drinks)
  )
}

function isRouletteData(value: unknown): value is RouletteData {
  return (
    isRecord(value) &&
    typeof value.inProgress === "boolean" &&
    ["aim", "result"].includes(String(value.phase)) &&
    isIntegerInRange(value.chamberCount, MIN_CHAMBERS, MAX_CHAMBERS) &&
    isIntegerInRange(value.bullets, 1, value.chamberCount - 1) &&
    Array.isArray(value.chambers) &&
    value.chambers.length <= MAX_CHAMBERS &&
    (value.chambers.length === 0 || value.chambers.length === value.chamberCount) &&
    value.chambers.every((chamber) => typeof chamber === "boolean") &&
    isIntegerInRange(value.index, 0, value.chamberCount - 1) &&
    isIntegerInRange(value.shotsFired, 0, value.chamberCount) &&
    isIntegerInRange(value.cylinderNumber, 0, 1_000_000) &&
    isIntegerInRange(value.turnIndex, 0, 1_000_000) &&
    Array.isArray(value.playerIds) &&
    value.playerIds.length <= 10 &&
    value.playerIds.every((id) => typeof id === "string") &&
    (value.lastShot === null ||
      (isRecord(value.lastShot) &&
        typeof value.lastShot.playerId === "string" &&
        typeof value.lastShot.bang === "boolean" &&
        isIntegerInRange(value.lastShot.chamber, 1, value.chamberCount) &&
        isIntegerInRange(value.lastShot.cylinder, 1, 1_000_000) &&
        isIntegerInRange(value.lastShot.shotNumber, 1, 1_000_000))) &&
    isNumberRecord(value.bangs) &&
    isNumberRecord(value.pulls) &&
    isIntegerInRange(value.totalShots, 0, 1_000_000)
  )
}

function readSnapshot(value: unknown): GameSnapshot | null {
  if (
    !isRecord(value) ||
    !isRecord(value.app) ||
    !["home", "play"].includes(String(value.app.screen)) ||
    (value.app.activeGameId !== null &&
      value.app.activeGameId !== "beer-bomb" &&
      value.app.activeGameId !== "roulette" &&
      value.app.activeGameId !== "spy") ||
    !isPlayerList(value.players) ||
    !isBeerBombData(value.beerBomb) ||
    !isRouletteData(value.roulette) ||
    !isRecord(value.spy) ||
    typeof value.spy.revealed !== "boolean" ||
    (value.spy.round !== null && !isSpyData(value.spy.round))
  ) {
    return null
  }

  const spyRound = value.spy.round as SpyData | null
  if (
    spyRound &&
    ((!value.spy.revealed &&
      (spyRound.spyId !== "" ||
        spyRound.category !== "" ||
        spyRound.word !== "" ||
        spyRound.choices.length > 0 ||
        Object.keys(spyRound.votes).length > 0 ||
        spyRound.outcome !== null)) ||
      (value.spy.revealed && spyRound.spyId === ""))
  ) {
    return null
  }

  const playerIds = new Set(value.players.map((player) => player.id))
  if (
    (value.beerBomb.inProgress &&
      !value.beerBomb.playerIds.every((id) => playerIds.has(id))) ||
    (value.roulette.inProgress &&
      !value.roulette.playerIds.every((id) => playerIds.has(id))) ||
    (spyRound && !spyRound.players.every((player) => playerIds.has(player.id)))
  ) {
    return null
  }

  return {
    app: {
      screen: value.app.screen as GameSnapshot["app"]["screen"],
      activeGameId: value.app.activeGameId as GameSnapshot["app"]["activeGameId"],
    },
    players: value.players,
    beerBomb: value.beerBomb,
    roulette: value.roulette,
    spy: { round: spyRound, revealed: value.spy.revealed },
  }
}

function makePublicSpyRound(round: SpyData, revealed: boolean): SpyData {
  if (revealed) return round
  return {
    ...round,
    spyId: "",
    category: "",
    word: "",
    choices: [],
    votes: {},
    outcome: null,
  }
}

function captureSnapshot(): GameSnapshot {
  const app = useApp.getState()
  const beerBombState = useBeerBomb.getState()
  const rouletteState = useRoulette.getState()
  const spyState = useSpy.getState()
  const roomState = useRoom.getState()
  const activeSpyRound =
    roomState.role === "host" && app.activeGameId === "spy" ? spyState.round : null
  let spyRevealed = roomState.spyRevealed
  if (
    activeSpyRound?.phase === "reveal" &&
    spyRevealed
  ) {
    spyRevealed = false
    useRoom.setState({ spyRevealed: false })
  }
  const beerBomb: BeerBombData = {
    inProgress: beerBombState.inProgress,
    phase: beerBombState.phase,
    round: beerBombState.round,
    totalRounds: beerBombState.totalRounds,
    bombCount: beerBombState.bombCount,
    beerCount: beerBombState.beerCount,
    cells: beerBombState.cells,
    playerIds: beerBombState.playerIds,
    turnIndex: beerBombState.turnIndex,
    lastHit: beerBombState.lastHit,
    streakPlayerId: beerBombState.streakPlayerId,
    streakCount: beerBombState.streakCount,
    bombHits: beerBombState.bombHits,
    drinks: beerBombState.drinks,
  }
  const roulette: RouletteData = {
    inProgress: rouletteState.inProgress,
    phase: rouletteState.phase,
    chamberCount: rouletteState.chamberCount,
    bullets: rouletteState.bullets,
    chambers: rouletteState.chambers,
    index: rouletteState.index,
    shotsFired: rouletteState.shotsFired,
    cylinderNumber: rouletteState.cylinderNumber,
    turnIndex: rouletteState.turnIndex,
    playerIds: rouletteState.playerIds,
    lastShot: rouletteState.lastShot,
    bangs: rouletteState.bangs,
    pulls: rouletteState.pulls,
    totalShots: rouletteState.totalShots,
  }

  return {
    app: {
      screen: app.screen === "play" ? "play" : "home",
      activeGameId:
        app.activeGameId === "beer-bomb" || app.activeGameId === "roulette"
          ? app.activeGameId
          : app.activeGameId === "spy"
            ? "spy"
          : null,
    },
    players: useSession.getState().players,
    beerBomb,
    roulette,
    spy: {
      round:
        activeSpyRound
          ? makePublicSpyRound(activeSpyRound, spyRevealed)
          : null,
      revealed: spyRevealed,
    },
  }
}

function applySnapshot(snapshot: GameSnapshot, includePlayers: boolean) {
  applyingSnapshot = true
  try {
    useApp.setState({
      screen: snapshot.app.screen,
      activeGameId: snapshot.app.activeGameId,
      setupGameId: null,
      playersOpen: false,
    })
    if (includePlayers) {
      useSession.setState({ players: snapshot.players })
    }
    useBeerBomb.setState(snapshot.beerBomb)
    useRoulette.setState(snapshot.roulette)
  } finally {
    applyingSnapshot = false
  }
}

function send(connection: DataConnection, message: RoomMessage) {
  if (connection.open) {
    connection.send(message)
  }
}

function privateRoleFor(round: SpyData | null, playerId: string): SpyPrivateRole | null {
  if (!round || round.phase !== "reveal" || currentViewerId(round) !== playerId) return null
  const isSpy = round.spyId === playerId
  return {
    playerId,
    isSpy,
    category: round.category,
    word: isSpy ? null : round.word,
  }
}

function syncSpyPrivateRoles(round: SpyData | null) {
  const localPlayerId = useRoom.getState().localPlayerId
  useRoom.setState({ spyPrivateRole: localPlayerId ? privateRoleFor(round, localPlayerId) : null })
  for (const [peerId, connection] of hostConnections) {
    const player = participants.get(peerId)
    send(connection, {
      type: "spy-private",
      role: player ? privateRoleFor(round, player.id) : null,
    })
  }
}

function broadcastSnapshot() {
  const state = captureSnapshot()
  useRoom.setState({ spyRound: state.spy.round, spyRevealed: state.spy.revealed })
  const message: RoomMessage = { type: "snapshot", state }
  for (const connection of hostConnections.values()) {
    send(connection, message)
  }
  syncSpyPrivateRoles(
    useApp.getState().activeGameId === "spy" ? useSpy.getState().round : null
  )
}

function publishLocalSnapshot() {
  if (applyingSnapshot) return
  if (useRoom.getState().role === "host") {
    broadcastSnapshot()
  } else if (useRoom.getState().role === "guest" && guestConnection) {
    send(guestConnection, { type: "snapshot", state: captureSnapshot() })
  }
}

function subscribeToGameState() {
  unsubscribeStores.forEach((unsubscribe) => unsubscribe())
  unsubscribeStores = [
    useApp.subscribe(publishLocalSnapshot),
    useSession.subscribe(publishLocalSnapshot),
    useBeerBomb.subscribe(publishLocalSnapshot),
    useRoulette.subscribe(publishLocalSnapshot),
    useSpy.subscribe(publishLocalSnapshot),
  ]
}

function updateRoomPlayers() {
  const players = [...participants.values()]
  const playerIds = new Set(players.map((player) => player.id))
  applyingSnapshot = true
  try {
    useSession.setState({ players })
    const bomb = useBeerBomb.getState()
    const remainingBombPlayers = bomb.playerIds.filter((id) => playerIds.has(id))
    if (bomb.inProgress && remainingBombPlayers.length !== bomb.playerIds.length) {
      const current = bomb.playerIds[bomb.turnIndex % bomb.playerIds.length]
      const next = current && playerIds.has(current)
        ? current
        : bomb.playerIds
            .slice(bomb.turnIndex + 1)
            .find((id) => playerIds.has(id)) ?? remainingBombPlayers[0]
      useBeerBomb.setState({
        playerIds: remainingBombPlayers,
        turnIndex: Math.max(0, remainingBombPlayers.indexOf(next)),
      })
    }

    const roulette = useRoulette.getState()
    const remainingRoulettePlayers = roulette.playerIds.filter((id) => playerIds.has(id))
    if (roulette.inProgress && remainingRoulettePlayers.length !== roulette.playerIds.length) {
      const current = roulette.playerIds[roulette.turnIndex % roulette.playerIds.length]
      const next = current && playerIds.has(current)
        ? current
        : roulette.playerIds
            .slice(roulette.turnIndex + 1)
            .find((id) => playerIds.has(id)) ?? remainingRoulettePlayers[0]
      useRoulette.setState({
        playerIds: remainingRoulettePlayers,
        turnIndex: Math.max(0, remainingRoulettePlayers.indexOf(next)),
      })
    }

    const spyRound =
      useApp.getState().activeGameId === "spy" ? useSpy.getState().round : null
    const remainingSpyPlayers = spyRound?.players.filter((player) => playerIds.has(player.id)) ?? []
    if (spyRound && remainingSpyPlayers.length !== spyRound.players.length) {
      if (remainingSpyPlayers.length < 3 || !remainingSpyPlayers.some((player) => player.id === spyRound.spyId)) {
        if (remainingSpyPlayers.length >= 3) {
          useSpy.getState().start(remainingSpyPlayers, spyRound.discussionSeconds)
        } else {
          useSpy.getState().reset()
          useApp.getState().exitGame()
        }
      } else {
        const remainingOrder = spyRound.order.filter((id) => playerIds.has(id))
        const activeId =
          spyRound.phase === "reveal"
            ? spyRound.order[spyRound.revealIndex]
            : spyRound.order[spyRound.voteIndex]
        const nextActiveId = remainingOrder.includes(activeId)
          ? activeId
          : spyRound.order
              .slice(spyRound.phase === "reveal" ? spyRound.revealIndex + 1 : spyRound.voteIndex + 1)
              .find((id) => playerIds.has(id)) ?? remainingOrder[0]
        const nextIndex = Math.max(0, remainingOrder.indexOf(nextActiveId))
        useSpy.setState({
          round: {
            ...spyRound,
            players: remainingSpyPlayers,
            order: remainingOrder,
            revealIndex: spyRound.phase === "reveal" ? nextIndex : spyRound.revealIndex,
            revealSeen: spyRound.phase === "reveal" && nextActiveId === activeId ? spyRound.revealSeen : false,
            voteIndex: spyRound.phase === "vote" ? nextIndex : spyRound.voteIndex,
            votes: Object.fromEntries(
              Object.entries(spyRound.votes).filter(([voter, target]) =>
                playerIds.has(voter) && playerIds.has(target)
              )
            ),
            scores: Object.fromEntries(
              Object.entries(spyRound.scores).filter(([id]) => playerIds.has(id))
            ),
          },
        })
      }
    }
  } finally {
    applyingSnapshot = false
  }
  useRoom.setState({ players })
  broadcastSnapshot()
}

function addHostPlayer(peerId: string, rawName: string) {
  const name = rawName.trim().slice(0, 12)
  if (!name) return

  const existing = participants.get(peerId)
  if (existing) {
    participants.set(peerId, { ...existing, name })
  } else {
    const index = participants.size
    participants.set(peerId, {
      id: crypto.randomUUID(),
      name,
      color: PLAYER_COLORS[index % PLAYER_COLORS.length],
      symbol: PLAYER_SYMBOLS[index % PLAYER_SYMBOLS.length],
    })
  }
  updateRoomPlayers()
}

function applySpyAction(playerId: string, action: SpyAction) {
  const spy = useSpy.getState()
  const round = spy.round

  if (action === "role-seen" && round && currentViewerId(round) === playerId) {
    spy.markSeen(playerId)
    return
  }
  if (action === "next-role" && round && currentViewerId(round) === playerId) {
    spy.nextViewer(playerId)
    return
  }
  if (action === "reveal" && round?.phase === "discussion") {
    useRoom.setState({ spyRevealed: true })
    broadcastSnapshot()
    return
  }
  if (action === "new-round" && round) {
    if (spy.start(useSession.getState().players, round.discussionSeconds)) {
      useRoom.setState({ spyRevealed: false })
      broadcastSnapshot()
    }
  }
}

function isSpyAction(value: unknown): value is SpyAction {
  return ["role-seen", "next-role", "reveal", "new-round"].includes(String(value))
}

function handleHostMessage(connection: DataConnection, value: unknown) {
  if (!isRecord(value) || typeof value.type !== "string") return

  if (value.type === "join" && typeof value.name === "string") {
    if (!participants.has(connection.peer) && participants.size >= 10) {
      send(connection, { type: "error", message: "This room is full (10 players max)." })
      connection.close()
      return
    }
    hostConnections.set(connection.peer, connection)
    addHostPlayer(connection.peer, value.name)
    const player = participants.get(connection.peer)
    if (player) send(connection, { type: "joined", playerId: player.id })
    return
  }

  if (value.type === "spy-action" && isSpyAction(value.action)) {
    const player = participants.get(connection.peer)
    if (player) applySpyAction(player.id, value.action)
    return
  }

  if (value.type !== "snapshot" || !participants.has(connection.peer)) return
  const snapshot = readSnapshot(value.state)
  if (!snapshot) return
  const participantIds = new Set([...participants.values()].map((player) => player.id))
  if (
    (snapshot.beerBomb.inProgress &&
      !snapshot.beerBomb.playerIds.every((id) => participantIds.has(id))) ||
    (snapshot.roulette.inProgress &&
      !snapshot.roulette.playerIds.every((id) => participantIds.has(id)))
  ) {
    return
  }
  applySnapshot(snapshot, false)
  broadcastSnapshot()
}

function handleGuestMessage(value: unknown) {
  if (!isRecord(value) || typeof value.type !== "string") return
  if (value.type === "joined" && typeof value.playerId === "string") {
    useRoom.setState({
      localPlayerId: value.playerId,
      spyPrivateRole:
        useRoom.getState().spyPrivateRole?.playerId === value.playerId
          ? useRoom.getState().spyPrivateRole
          : null,
    })
    return
  }
  if (value.type === "spy-private" && isSpyPrivateRole(value.role)) {
    const localPlayerId = useRoom.getState().localPlayerId
    if (value.role && localPlayerId && value.role.playerId !== localPlayerId) return
    useRoom.setState({ spyPrivateRole: value.role })
    return
  }
  if (value.type === "error" && typeof value.message === "string") {
    useRoom.setState({ error: value.message })
    return
  }
  if (value.type !== "snapshot") return
  const snapshot = readSnapshot(value.state)
  if (!snapshot) return
  applySnapshot(snapshot, true)
  useRoom.setState({
    players: snapshot.players,
    spyRound: snapshot.spy.round,
    spyRevealed: snapshot.spy.revealed,
  })
}

function stopConnectionTimer() {
  if (connectingTimeout) {
    clearTimeout(connectingTimeout)
    connectingTimeout = null
  }
}

function friendlyPeerError(error: { type?: string }) {
  if (error.type === "unavailable-id") return "That room code is already in use. Try again."
  if (error.type === "peer-unavailable") return "Room not found. Check the code and try again."
  if (error.type === "network") return "Connection lost. Check your internet and try again."
  return "Could not connect. Check your internet and try again."
}

function failConnection(message: string) {
  cleanupTransport()
  useApp.getState().exitGame()
  useSession.setState({ players: previousPlayers })
  useRoom.setState({
    status: "idle",
    role: null,
    code: "",
    localPlayerId: null,
    players: [],
    spyRound: null,
    spyPrivateRole: null,
    spyRevealed: false,
    error: message,
  })
}

function cleanupTransport() {
  stopConnectionTimer()
  unsubscribeStores.forEach((unsubscribe) => unsubscribe())
  unsubscribeStores = []
  for (const connection of hostConnections.values()) connection.close()
  hostConnections.clear()
  participants.clear()
  guestConnection?.close()
  guestConnection = null
  if (peer && !peer.destroyed) peer.destroy()
  peer = null
  applyingSnapshot = false
}

function canUsePeerConnection() {
  return window.isSecureContext || window.location.hostname === "localhost"
}

function randomRoomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte & 31]).join("")
}

async function startHost(name: string) {
  if (!canUsePeerConnection()) {
    useRoom.setState({
      status: "idle",
      role: null,
      error: "Online rooms need a secure HTTPS connection.",
    })
    return
  }
  previousPlayers = useSession.getState().players
  const code = randomRoomCode()
  const roomPlayer: Player = {
    id: crypto.randomUUID(),
    name,
    color: PLAYER_COLORS[0],
    symbol: PLAYER_SYMBOLS[0],
  }

  try {
    const { default: PeerConstructor } = await import("peerjs")
    if (useRoom.getState().status !== "connecting") return
    peer = new PeerConstructor(`whynot-${code}`)
  } catch {
    if (useRoom.getState().status === "connecting") {
      useRoom.setState({
        status: "idle",
        role: null,
        error: "Could not start a room in this browser.",
      })
    }
    return
  }

  useRoom.setState({
    status: "connecting",
    role: "host",
    code,
    localPlayerId: roomPlayer.id,
    players: [roomPlayer],
    spyRound: null,
    spyPrivateRole: null,
    spyRevealed: false,
    error: null,
  })
  connectingTimeout = setTimeout(
    () => failConnection("Could not start a room. Check your internet and try again."),
    15_000
  )
  participants.set(peer.id, roomPlayer)
  useSession.setState({ players: [roomPlayer] })

  peer.on("open", () => {
    stopConnectionTimer()
    useRoom.setState({ status: "connected" })
    subscribeToGameState()
  })
  peer.on("connection", (connection) => {
    connection.on("data", (data) => handleHostMessage(connection, data))
    connection.on("close", () => {
      hostConnections.delete(connection.peer)
      if (participants.delete(connection.peer)) updateRoomPlayers()
    })
    connection.on("error", () => {
      useRoom.setState({ error: "A player connection was interrupted." })
    })
  })
  peer.on("error", (error) => {
    failConnection(friendlyPeerError(error))
  })
}

async function startGuest(rawCode: string, name: string) {
  if (!canUsePeerConnection()) {
    useRoom.setState({
      status: "idle",
      role: null,
      error: "Online rooms need a secure HTTPS connection.",
    })
    return
  }
  const code = rawCode.trim().toUpperCase()
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) {
    useRoom.setState({ status: "idle", role: null, error: "Enter the 6-character room code." })
    return
  }

  previousPlayers = useSession.getState().players
  try {
    const { default: PeerConstructor } = await import("peerjs")
    if (useRoom.getState().status !== "connecting") return
    peer = new PeerConstructor()
  } catch {
    if (useRoom.getState().status === "connecting") {
      useRoom.setState({
        status: "idle",
        role: null,
        error: "Could not connect from this browser.",
      })
    }
    return
  }
  useRoom.setState({
    status: "connecting",
    role: "guest",
    code,
    localPlayerId: null,
    spyPrivateRole: null,
    spyRevealed: false,
    error: null,
  })
  connectingTimeout = setTimeout(
    () => failConnection("Room not found. Check the code and try again."),
    15_000
  )

  peer.on("open", () => {
    if (!peer) return
    guestConnection = peer.connect(`whynot-${code}`, { reliable: true })
    guestConnection.on("open", () => {
      stopConnectionTimer()
      useRoom.setState({ status: "connected" })
      subscribeToGameState()
      send(guestConnection!, { type: "join", name })
    })
    guestConnection.on("data", handleGuestMessage)
    guestConnection.on("close", () => {
      if (useRoom.getState().status !== "idle") {
        failConnection(useRoom.getState().error ?? "The host disconnected.")
      }
    })
    guestConnection.on("error", () => {
      failConnection("Could not connect to that room.")
    })
  })
  peer.on("error", (error) => {
    failConnection(friendlyPeerError(error))
  })
}

export const useRoom = create<RoomState>((set) => ({
  status: "idle",
  role: null,
  code: "",
  localPlayerId: null,
  players: [],
  spyRound: null,
  spyPrivateRole: null,
  spyRevealed: false,
  error: null,
  create: (rawName) => {
    const name = rawName.trim().slice(0, 12)
    if (!name) {
      set({ error: "Add your name first." })
      return
    }
    set({ status: "connecting", error: null })
    void startHost(name)
  },
  join: (code, rawName) => {
    const name = rawName.trim().slice(0, 12)
    if (!name) {
      set({ error: "Add your name first." })
      return
    }
    set({ status: "connecting", error: null })
    void startGuest(code, name)
  },
  requestSpyAction: (action) => {
    const state = useRoom.getState()
    if (state.status !== "connected") return
    if (state.role === "host" && state.localPlayerId) {
      applySpyAction(state.localPlayerId, action)
    } else if (state.role === "guest" && guestConnection) {
      send(guestConnection, { type: "spy-action", action })
    }
  },
  leave: () => {
    cleanupTransport()
    useApp.getState().exitGame()
    useSession.setState({ players: previousPlayers })
    previousPlayers = []
    set({
      status: "idle",
      role: null,
      code: "",
      localPlayerId: null,
      players: [],
      spyRound: null,
      spyPrivateRole: null,
      spyRevealed: false,
      error: null,
    })
  },
  clearError: () => set({ error: null }),
}))
