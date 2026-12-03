// ----------------------------------------------------------------------------
// pendingOpenAdd.js — open an add form on a screen that may not be mounted yet.
//
// Screens open another screen's add form with the `transactions:openAdd`
// event. When the target list is still mounting (a jump to Investments, say),
// nobody is listening when the event fires and the tap does nothing. The
// request is kept here for a few seconds so the list can pick it up when it
// mounts; whichever comes first (event or mount) takes it.
// ----------------------------------------------------------------------------

import { DeviceEventEmitter } from 'react-native';

const KEEP_MS = 4000;
let pending = null;

export function requestOpenAdd(payload, delayMs = 60) {
  pending = { payload, at: Date.now() };
  setTimeout(() => DeviceEventEmitter.emit('transactions:openAdd', payload), delayMs);
}

/** The waiting request for `type`, removed so it opens only once. */
export function takePendingOpenAdd(type, now = Date.now()) {
  if (!pending) return null;
  if (now - pending.at > KEEP_MS) {
    pending = null;
    return null;
  }
  if (pending.payload?.type !== type) return null;
  const { payload } = pending;
  pending = null;
  return payload;
}

/** Drop the waiting request once the event has been handled. */
export function clearPendingOpenAdd(type) {
  if (pending?.payload?.type === type) pending = null;
}
