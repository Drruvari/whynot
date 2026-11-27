# WhyNot

WhyNot is a small party-game app built with React, TypeScript, and Vite.

## Online rooms

Create a room from **Play online**, then share the invite link or six-character code. Friends can join without creating accounts. Beer Bomb and Roulette synchronize their game state across the room. Spy sends each role privately to its player's device. Wobble and Pantomime are still local-only.

Open an invite link to go straight to the room; returning players join automatically, and first-time players only need to enter a name. Rooms use PeerJS's public signaling service and browser WebRTC connections, so no project keys or server setup are needed. Everyone needs internet access, and the deployed app must use HTTPS (localhost is fine for development). Some restrictive networks may block direct peer connections, and the public signaling service does not guarantee availability. The host's browser must stay open for the room to remain active.
