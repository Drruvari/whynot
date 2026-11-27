import { useState } from "react"
import { ArrowRightIcon, EyeIcon, FingerprintIcon, ShieldCheckIcon } from "@phosphor-icons/react"

import type { Player } from "@/lib/types"
import { haptic } from "@/lib/haptic"
import { playSound } from "@/lib/sound"
import type { SpyData } from "../types"
import type { SpyPrivateRole } from "@/online/store"
import { SPY_WORD_DETAILS_SQ } from "../word-details-sq"

export function OnlineRolePass({
  round,
  player,
  role,
  onSeen,
  onNext,
  onReset,
}: {
  round: SpyData
  player: Player
  role: SpyPrivateRole
  onSeen: () => void
  onNext: () => void
  onReset: () => void
}) {
  const [visible, setVisible] = useState(false)
  const details = SPY_WORD_DETAILS_SQ[role.word ?? ""]
  const isLast = round.revealIndex === round.order.length - 1

  function reveal() {
    setVisible(true)
    haptic("tap")
    playSound("spyReveal")
    onSeen()
  }

  function next() {
    if (!visible || !round.revealSeen) return
    haptic("tap")
    onNext()
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col items-center justify-between gap-4 py-3 text-center">
      <div>
        <p className="font-pixel text-xs tracking-widest text-muted-foreground">
          PRIVATE ROLE · PLAYER {round.revealIndex + 1} / {round.order.length}
        </p>
        <h1 className="mt-3 font-display text-2xl font-extrabold">{player.name}</h1>
      </div>

      <div className="flex w-full flex-1 flex-col justify-center bg-card px-5 py-6">
        {!visible ? (
          <>
            <FingerprintIcon size={48} weight="duotone" className="mx-auto text-secret" />
            <p className="mt-4 font-pixel text-xs tracking-widest text-secret">ONLY YOU SHOULD LOOK</p>
            <p className="mt-3 text-sm text-muted-foreground">
              Your role is delivered only to this player's device.
            </p>
          </>
        ) : (
          <>
            {role.isSpy ? (
              <FingerprintIcon size={32} weight="fill" className="mx-auto text-secret" />
            ) : (
              <ShieldCheckIcon size={32} weight="fill" className="mx-auto text-go" />
            )}
            <p className="mt-3 font-pixel text-xs tracking-widest text-muted-foreground">YOUR ROLE</p>
            <h2 className="mt-2 font-display text-2xl font-black">
              {role.isSpy ? "YOU'RE THE SPY" : "CIVILIAN"}
            </h2>
            <p className="mt-4 font-pixel text-xs tracking-widest text-muted-foreground">
              CATEGORY · {role.category.toUpperCase()}
            </p>
            {role.isSpy ? (
              <p className="mt-4 text-sm/relaxed text-muted-foreground">
                You don't know the word. Listen carefully, ask questions and blend in.
              </p>
            ) : (
              <>
                <p className="mt-3 font-display text-2xl font-bold">{role.word}</p>
                <div className="mt-4 border-t border-border pt-3" lang="sq">
                  <p className="font-pixel text-[0.65rem] tracking-widest text-muted-foreground">
                    NË SHQIP
                  </p>
                  <p className="mt-1 text-sm font-bold">{details?.translation ?? role.word}</p>
                  <p className="mt-2 text-xs/relaxed text-muted-foreground">
                    {details?.description ?? "Përshkrimi nuk është i disponueshëm."}
                  </p>
                </div>
              </>
            )}
          </>
        )}
      </div>

      <div className="w-full space-y-2">
        {visible ? (
          <button
            type="button"
            disabled={!round.revealSeen}
            onClick={next}
            className="flex min-h-14 w-full items-center justify-center gap-2 bg-secret px-4 font-semibold tracking-widest text-white uppercase disabled:opacity-40"
          >
            {isLast ? "START DISCUSSION" : "DONE — NEXT PLAYER"}
            <ArrowRightIcon size={20} weight="bold" />
          </button>
        ) : (
          <button
            type="button"
            onClick={reveal}
            className="flex min-h-14 w-full items-center justify-center gap-2 bg-secret px-4 font-semibold tracking-widest text-white uppercase"
          >
            <EyeIcon size={20} weight="fill" />
            Reveal my role
          </button>
        )}
        <button
          type="button"
          onClick={onReset}
          className="min-h-10 w-full text-xs font-semibold tracking-widest text-muted-foreground uppercase"
        >
          Reset round
        </button>
      </div>
    </section>
  )
}
