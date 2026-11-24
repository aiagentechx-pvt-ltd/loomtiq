export {
  acceptBridgeData,
  assertTargetOrigin,
  attachBridge,
  BRIDGE_MAX_BYTES,
  createProxiedSource,
  isExactOrigin,
  openGuestBridge,
  openHostBridge,
  originAllowed,
  postBridgeMessage,
  receiveBridgeMessage,
} from './embed.js'
export type { AttachedBridge, BridgeMessage, BridgePort, BridgeReceive, BridgeSender, InboundBridgeEvent } from './embed.js'
export { EmbedGuest } from './embed-guest.js'
