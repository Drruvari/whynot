import { HomeScreen } from "@/screens/HomeScreen"
import { PlayScreen } from "@/screens/PlayScreen"
import { PlayersDrawer } from "@/screens/PlayersScreen"
import { SettingsScreen } from "@/screens/SettingsScreen"
import { RoomScreen } from "@/online/RoomScreen"
import { useWakeLock } from "@/hooks/use-wake-lock"
import { useApp } from "@/store/app"
import { useRoom } from "@/online/store"

export function App() {
  const screen = useApp((state) => state.screen)
  const roomStatus = useRoom((state) => state.status)
  useWakeLock(screen === "play")
  const hasRoomInvite = new URLSearchParams(window.location.search).has("room")
  const showRoom =
    screen === "room" ||
    (roomStatus === "connected" && screen !== "play") ||
    (screen === "home" && roomStatus === "idle" && hasRoomInvite)

  return (
    <div className="flex size-full min-h-0 flex-col bg-background">
      {showRoom ? <RoomScreen /> : null}
      {!showRoom && screen === "home" ? <HomeScreen /> : null}
      {screen === "settings" ? <SettingsScreen /> : null}
      {screen === "play" ? <PlayScreen /> : null}
      <PlayersDrawer />
    </div>
  )
}

export default App
