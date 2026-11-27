import { useState } from "react"

import { GameButton } from "@/components/game/GameButton"
import { GameHeader, GameScreen } from "@/components/game/GameScreen"
import { DiscussionClock } from "@/games/spy/components/DiscussionClock"
import { OnlineRolePass } from "@/games/spy/components/OnlineRolePass"
import { useRoom } from "@/online/store"

export function OnlineSpyGame() {
  const round = useRoom((state) => state.spyRound)
  const role = useRoom((state) => state.spyPrivateRole)
  const localPlayerId = useRoom((state) => state.localPlayerId)
  const revealed = useRoom((state) => state.spyRevealed)
  const requestSpyAction = useRoom((state) => state.requestSpyAction)
  const [confirmReset, setConfirmReset] = useState(false)

  const currentPlayerId = round?.order[round.revealIndex]
  const currentPlayer = round?.players.find((player) => player.id === currentPlayerId)

  return (
    <GameScreen>
      <GameHeader title="SPY · ONLINE" />

      {confirmReset ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 text-center">
          <h1 className="font-display text-2xl font-black">RESET THIS ROUND?</h1>
          <p className="max-w-xs text-sm text-muted-foreground">
            Everyone will receive a new private role on their own device.
          </p>
          <div className="w-full space-y-3">
            <GameButton
              tone="secret"
              onClick={() => {
                setConfirmReset(false)
                requestSpyAction("new-round")
              }}
            >
              YES, DEAL NEW ROLES
            </GameButton>
            <GameButton tone="muted" onClick={() => setConfirmReset(false)}>
              CANCEL
            </GameButton>
          </div>
        </div>
      ) : !round ? (
        <div className="flex min-h-0 flex-1 items-center justify-center text-center">
          <p className="font-pixel text-xs tracking-widest text-muted-foreground">
            DEALING PRIVATE ROLES...
          </p>
        </div>
      ) : localPlayerId && !round.players.some((player) => player.id === localPlayerId) ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 text-center">
          <p className="font-pixel text-xs tracking-widest text-muted-foreground">
            ROUND {round.roundNumber} IN PROGRESS
          </p>
          <h1 className="font-display text-2xl font-extrabold">YOU JOINED MID-ROUND</h1>
          <p className="max-w-xs text-sm/relaxed text-muted-foreground">
            You can join the next round. Starting it now will give everyone a fresh private role.
          </p>
          <GameButton tone="secret" onClick={() => requestSpyAction("new-round")}>
            START NEXT ROUND
          </GameButton>
        </div>
      ) : round.phase === "reveal" ? (
        currentPlayer && currentPlayerId === localPlayerId && role?.playerId === localPlayerId ? (
          <OnlineRolePass
            key={`${round.roundNumber}:${round.revealIndex}`}
            round={round}
            player={currentPlayer}
            role={role}
            onSeen={() => requestSpyAction("role-seen")}
            onNext={() => requestSpyAction("next-role")}
            onReset={() => setConfirmReset(true)}
          />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 text-center">
            <p className="font-pixel text-xs tracking-widest text-muted-foreground">
              PRIVATE ROLE · PLAYER {round.revealIndex + 1} / {round.order.length}
            </p>
            <h1 className="font-display text-3xl font-extrabold">
              {currentPlayer?.name ?? "Next player"}
            </h1>
            <p className="max-w-xs text-sm/relaxed text-muted-foreground">
              {currentPlayerId === localPlayerId
                ? "Your private role is being delivered to this device."
                : "They can reveal their role on their own device. Yours stays private."}
            </p>
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="mt-4 min-h-10 text-xs font-semibold tracking-widest text-muted-foreground uppercase"
            >
              Reset round
            </button>
          </div>
        )
      ) : !revealed ? (
        <DiscussionClock
          round={round}
          onReveal={() => requestSpyAction("reveal")}
          onReset={() => setConfirmReset(true)}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-y-auto py-4 text-center">
          <p className="font-pixel text-xs tracking-widest text-muted-foreground">
            ROUND {round.roundNumber} · CASE CLOSED
          </p>
          <h1 className="font-display text-3xl font-black">THE SPY WAS</h1>
          <p className="font-display text-3xl font-extrabold text-secret">
            {round.players.find((player) => player.id === round.spyId)?.name}
          </p>
          <div className="w-full bg-card px-5 py-6">
            <p className="font-pixel text-xs tracking-widest text-muted-foreground">
              SECRET WORD · {round.category}
            </p>
            <p className="mt-3 font-display text-2xl font-bold">{round.word}</p>
          </div>
          <div className="w-full space-y-3">
            <GameButton
              tone="secret"
              onClick={() => requestSpyAction("new-round")}
            >
              NEXT ROUND
            </GameButton>
            <GameButton tone="muted" onClick={() => setConfirmReset(true)}>
              RESET ROUND
            </GameButton>
          </div>
        </div>
      )}
    </GameScreen>
  )
}
